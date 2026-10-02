import { spawn, fork } from 'node:child_process';
import { resolve } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { Agent, request as httpRequest } from 'node:http';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTestDatabase } from '../tests/helpers/test-database.mjs';
import { API_MAX_BODY, CAPTURE_MAX_BODY } from '../shared/http-body-limits.mjs';

function logUploadFailure(error, probe, request, response, chunkBytes) {
  console.error('HTTP upload failure:', {
    probe,
    method: request.method,
    path: request.path,
    chunkBytes,
    contentLength: request.getHeader('content-length'),
    code: error.code,
    syscall: error.syscall,
    reusedSocket: request.reusedSocket,
    requestFinished: request.writableFinished,
    requestEnded: request.writableEnded,
    requestDestroyed: request.destroyed,
    response: response && {
      status: response.statusCode,
      complete: response.complete,
      ended: response.readableEnded,
      bufferedBytes: response.readableLength,
      aborted: response.aborted,
      destroyed: response.destroyed
    }
  });
}

function chunkedPost(url, headers, chunks, method = 'POST', agent) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, {
      method,
      agent,
      headers: { ...headers, 'Transfer-Encoding': 'chunked' }
    });
    let observedResponse;
    request.on('error', error => {
      logUploadFailure(
        error,
        'chunkedPost request',
        request,
        observedResponse,
        chunks.map(chunk => Buffer.byteLength(chunk))
      );
      reject(error);
    });
    request.setTimeout(3000, () => request.destroy(new Error('HTTP upload timeout')));
    request.on('response', response => {
      observedResponse = response;
      let body = '';
      response.on('error', error => {
        logUploadFailure(
          error,
          'chunkedPost response',
          request,
          response,
          chunks.map(chunk => Buffer.byteLength(chunk))
        );
        reject(error);
      });
      response.on('data', chunk => (body += chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode, body, reusedSocket: request.reusedSocket })
      );
    });
    for (const chunk of chunks) request.write(chunk);
    request.end();
  });
}

// A rejected upload succeeds only after response end and socket closure. The
// HTTP parser can finish before buffered body data reaches its listeners, so
// a write EPIPE is allowed only after parser completion; all other errors fail.
function closedUploadResponse(url, headers, agent, send, chunkBytes) {
  let timer;
  return new Promise((resolve, reject) => {
    let result;
    let closed = false;
    let observedResponse;
    const uploadErrors = [];
    const request = httpRequest(url, { method: 'POST', agent, headers });
    request.on('error', error => {
      if (observedResponse?.complete !== true || error.code !== 'EPIPE' || error.syscall !== 'write') {
        logUploadFailure(error, 'closedUploadResponse request', request, observedResponse, chunkBytes);
        reject(error);
      } else {
        uploadErrors.push({ code: error.code, syscall: error.syscall, message: error.message });
        console.info('Upload writer stopped after HTTP parser completion:', uploadErrors.at(-1));
      }
    });
    timer = setTimeout(() => {
      const error = new Error('Size rejection must close without draining');
      reject(error);
      request.destroy(error);
    }, 3000);
    request.on('socket', socket =>
      socket.once('close', () => {
        closed = true;
        if (result) resolve(result);
      })
    );
    request.on('response', response => {
      observedResponse = response;
      let body = '';
      response.on('error', error => {
        logUploadFailure(error, 'closedUploadResponse response', request, response, chunkBytes);
        reject(error);
      });
      response.on('data', chunk => (body += chunk));
      response.on('end', () => {
        if (!response.complete) {
          reject(new Error('Incomplete size-rejection response'));
          return;
        }
        result = {
          status: response.statusCode,
          body,
          connection: response.headers.connection,
          uploadErrors
        };
        if (closed) resolve(result);
      });
    });
    send(request);
  }).finally(() => clearTimeout(timer));
}

test('VPS API authentication, reporting, body limits and stored rows', { timeout: 15000 }, async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(r => probe.close(r));
  const database = await createTestDatabase();
  await database.migrate();
  const token = 'integration-test-only-admin-token-00000000000000';
  const origin = `http://localhost:${port}`;
  const child = spawn(process.execPath, ['server/vps.mjs'], {
    cwd: resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: database.url,
      ORIGIN_SHARED_SECRET: '',
      PORT: String(port),
      PUBLIC_ORIGIN: origin,
      ADMIN_TOKEN: token,
      RATE_LIMIT_SALT: 'integration-test-only-rate-salt'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const exited = once(child, 'exit');
  let diagnostic = '';
  child.stderr.on('data', d => (diagnostic += d.toString()));
  try {
    await Promise.race([
      once(child.stdout, 'data'),
      exited.then(() => {
        throw Error(diagnostic);
      }),
      new Promise((_, reject) => {
        const t = setTimeout(() => reject(Error('startup timeout')), 5000);
        t.unref();
      })
    ]);
    const framingDenied = response => {
      assert.ok(response.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
      assert.equal(response.headers.get('x-frame-options'), 'DENY');
    };
    const health = await fetch(`${origin}/api/v1/health`);
    assert.equal(health.status, 200);
    framingDenied(health);
    assert.deepEqual(await health.json(), { ok: true });
    // Without WEBSITE_ORIGIN the API serves no pages.
    for (const path of ['/', '/mouse', '/assets/index.js']) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 404);
      framingDenied(response);
    }
    assert.equal((await fetch(origin + '/api/v1/admin/devices')).status, 401);
    assert.equal(
      (await fetch(origin + '/api/v1/admin/devices', { headers: { Authorization: `Bearer ${token}` } }))
        .status,
      200
    );
    const fixture = {
      schemaVersion: 1,
      consentVersion: 'device-report-v1',
      consent: true,
      submissionId: crypto.randomUUID(),
      device: {
        vendorId: 1000,
        productId: 1001,
        productName: 'HTTP test',
        collections: [{ path: '0', usagePage: 65280, usage: 1, input: [], output: [], feature: [] }]
      },
      context: { model: '', connection: 'unknown', firmware: '', notes: '' }
    };
    assert.equal(
      (
        await fetch(origin + '/api/v1/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: origin },
          body: JSON.stringify(fixture)
        })
      ).status,
      201
    );
    const capture = {
      format: 'driverless-hid-capture',
      version: 1,
      captureId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      sourceOrigin: 'https://vendor.test',
      device: {
        vendorId: 1000,
        productId: 1001,
        collections: [
          {
            path: '0',
            usagePage: 65535,
            usage: 0,
            input: [],
            output: [],
            feature: [{ id: 0, items: [{ size: 8, count: 2048 }] }]
          }
        ]
      },
      stopReason: 'manual',
      frames: Array.from({ length: 20 }, (_, sequence) => ({
        sequence,
        elapsedMs: sequence,
        operation: 'sendFeatureReport',
        reportId: 0,
        label: 'HTTP body limit fixture',
        status: 'ok',
        hex: 'aa'.repeat(2048)
      }))
    };
    const captureBody = JSON.stringify({ consent: true, consentVersion: 'protocol-capture-v1', capture });
    assert.ok(captureBody.length > 65536);
    assert.equal(
      (
        await fetch(origin + '/api/v1/protocol-captures', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: origin },
          body: captureBody
        })
      ).status,
      201
    );
    assert.equal(
      (
        await fetch(origin + '/api/v1/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: origin },
          body: captureBody
        })
      ).status,
      413
    );
    // Undici can fail its concurrent upload writer before parsing an early
    // rejection. Probe the HTTP contract directly, including the full JSON.
    const oversized = await closedUploadResponse(
      origin + '/api/v1/protocol-captures',
      {
        'Content-Type': 'application/json',
        Origin: origin,
        'Content-Length': String(CAPTURE_MAX_BODY + 1)
      },
      agent,
      request => request.end(' '.repeat(CAPTURE_MAX_BODY + 1)),
      [CAPTURE_MAX_BODY + 1]
    );
    assert.equal(oversized.status, 413);
    assert.deepEqual(JSON.parse(oversized.body), { error: '上报内容超过 768 KB。' });
    assert.equal(oversized.connection, 'close');
    const afterOversized = await chunkedPost(origin + '/api/v1/health', {}, [], 'GET', agent);
    assert.equal(afterOversized.status, 200);
    assert.equal(afterOversized.reusedSocket, false);
    const headers = { 'Content-Type': 'application/json', Origin: origin };
    const reportBody = JSON.stringify(fixture);
    // Real chunked HTTP has no declared size. Both limits accept their exact
    // boundary, including the capture route's existing trailing-slash alias.
    assert.equal(
      (
        await chunkedPost(origin + '/api/v1/reports', headers, [
          reportBody,
          ' '.repeat(API_MAX_BODY - Buffer.byteLength(reportBody))
        ])
      ).status,
      200
    );
    assert.equal(
      (
        await chunkedPost(origin + '/api/v1/protocol-captures/', headers, [
          captureBody,
          ' '.repeat(CAPTURE_MAX_BODY - Buffer.byteLength(captureBody))
        ])
      ).status,
      200
    );
    for (const [path, maximum] of [
      ['/api/v1/reports', API_MAX_BODY],
      ['/api/v1/protocol-captures/', CAPTURE_MAX_BODY],
      ['/api/v1/unknown', API_MAX_BODY]
    ]) {
      const response = await chunkedPost(origin + path, headers, [' '.repeat(maximum), ' ']);
      assert.equal(response.status, 413);
      assert.equal(JSON.parse(response.body).error, `上报内容超过 ${maximum / 1024} KB。`);
    }
    assert.equal((await chunkedPost(origin + '/api/v1/unknown', headers, ['{}'])).status, 404);
    for (const method of ['GET', 'HEAD']) {
      const response = await chunkedPost(
        origin + '/api/v1/health',
        {},
        [' '.repeat(API_MAX_BODY), ' '],
        method
      );
      assert.equal(response.status, 413);
      if (method === 'GET') assert.deepEqual(JSON.parse(response.body), { error: '上报内容超过 64 KB。' });
    }
    assert.equal((await fetch(origin + '/api/v1/health')).status, 200);
    const reusableHealth = () => chunkedPost(origin + '/api/v1/health', {}, [], 'GET', agent);
    assert.equal((await reusableHealth()).status, 200);
    assert.equal((await reusableHealth()).reusedSocket, true);
    assert.equal(
      (await chunkedPost(origin + '/api/v1/reports', headers, [' '.repeat(API_MAX_BODY), ' '], 'POST', agent))
        .status,
      413
    );
    assert.equal((await reusableHealth()).status, 200);
    assert.equal((await reusableHealth()).reusedSocket, true);
    // Do not finish the upload: size rejection must respond without draining a
    // declared oversized body or waiting for an already overflowing stream.
    for (const [path, maximum] of [
      ['/api/v1/reports', API_MAX_BODY],
      ['/api/v1/protocol-captures', CAPTURE_MAX_BODY]
    ]) {
      for (const declared of [true, false]) {
        const response = await closedUploadResponse(
          origin + path,
          {
            ...headers,
            ...(declared ? { 'Content-Length': String(maximum + 1) } : { 'Transfer-Encoding': 'chunked' })
          },
          agent,
          request => request.write(declared ? ' ' : ' '.repeat(maximum + 1)),
          [declared ? 1 : maximum + 1]
        );
        assert.equal(response.status, 413);
        assert.deepEqual(JSON.parse(response.body), { error: `上报内容超过 ${maximum / 1024} KB。` });
        assert.equal(response.connection, 'close');
        const health = await reusableHealth();
        assert.equal(health.status, 200);
        assert.equal(health.reusedSocket, false);
        assert.equal((await reusableHealth()).reusedSocket, true);
      }
    }
    const empty = await chunkedPost(origin + '/api/v1/reports', headers, []);
    assert.equal(empty.status, 400);
    assert.deepEqual(JSON.parse(empty.body), { error: 'JSON 格式无效。' });
    assert.equal(
      (await chunkedPost(origin + '/api/v1/reports', { ...headers, Origin: 'https://attacker.test' }, ['{}']))
        .status,
      403
    );
    assert.equal(
      (await chunkedPost(origin + '/api/v1/reports', { ...headers, 'Content-Type': 'text/plain' }, ['{}']))
        .status,
      415
    );
    // A client that disconnects halfway through JSON cannot persist a report
    // or prevent the same server process from handling the next request.
    await new Promise(resolve => {
      const request = httpRequest(origin + '/api/v1/reports', { method: 'POST', headers });
      request.on('error', () => {});
      request.on('close', resolve);
      request.on('socket', socket => {
        socket.once('connect', () => {
          request.write('{"schemaVersion":');
          setImmediate(() => request.destroy());
        });
      });
    });
    assert.equal((await fetch(origin + '/api/v1/health')).status, 200);
    const stored = await database.open();
    try {
      assert.equal((await stored.query('SELECT COUNT(*) AS n FROM reports')).rows[0].n, 1);
      assert.equal((await stored.query('SELECT COUNT(*) AS n FROM protocol_captures')).rows[0].n, 1);
    } finally {
      await stored.close();
    }
  } finally {
    agent.destroy();
    if (child.exitCode === null) child.kill('SIGTERM');
    await exited;
    await database.drop();
  }
});

test(
  'the origin authenticates the edge, preserves admin auth and trusts only its client IP',
  { timeout: 15000 },
  async () => {
    const database = await createTestDatabase();
    await database.migrate();
    const token = 'integration-test-only-admin-token-00000000000000';
    const originToken = 'integration-test-only-origin-token-000000000000';
    const origin = 'https://mouselab.test';
    const child = fork(resolve(import.meta.dirname, 'vps.mjs'), [], {
      env: {
        ...process.env,
        DATABASE_URL: database.url,
        PORT: '0',
        HOST: '127.0.0.1',
        PUBLIC_ORIGIN: origin,
        ADMIN_TOKEN: token,
        RATE_LIMIT_SALT: 'integration-test-only-rate-salt',
        ORIGIN_SHARED_SECRET: originToken
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc']
    });
    const exited = once(child, 'exit');
    let diagnostic = '';
    child.stderr.on('data', data => (diagnostic += data.toString()));
    try {
      const [ready] = await Promise.race([
        once(child, 'message'),
        exited.then(() => {
          throw Error(diagnostic);
        }),
        new Promise((_, reject) => {
          const timer = setTimeout(() => reject(Error('startup timeout')), 5000);
          timer.unref();
        })
      ]);
      const base = `http://127.0.0.1:${ready.port}`;
      const trusted = { 'x-mouselab-origin-token': originToken, 'x-mouselab-client-ip': '203.0.113.2' };
      assert.equal((await fetch(base + '/api/v1/health')).status, 401);
      assert.equal(
        (await fetch(base + '/api/v1/health', { headers: { 'x-mouselab-origin-token': 'wrong' } })).status,
        401
      );
      assert.equal((await fetch(base + '/api/v1/health', { headers: trusted })).status, 200);
      assert.equal((await fetch(base + '/api/v1/admin/devices', { headers: trusted })).status, 401);
      assert.equal(
        (
          await fetch(base + '/api/v1/admin/devices', {
            headers: { ...trusted, Authorization: `Bearer ${token}` }
          })
        ).status,
        200
      );
      assert.equal((await fetch(base)).status, 404);
      const fixture = () => ({
        schemaVersion: 1,
        consentVersion: 'device-report-v1',
        consent: true,
        submissionId: crypto.randomUUID(),
        device: {
          vendorId: 1000,
          productId: 1001,
          productName: 'HTTP test',
          collections: [{ path: '0', usagePage: 65280, usage: 1, input: [], output: [], feature: [] }]
        },
        context: { model: '', connection: 'unknown', firmware: '', notes: '' }
      });
      const post = headers =>
        fetch(base + '/api/v1/reports', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...trusted, ...headers },
          body: JSON.stringify(fixture())
        });
      assert.equal((await post({})).status, 403);
      for (let index = 0; index < 20; index++)
        assert.equal(
          (
            await post({
              Origin: origin,
              'cf-connecting-ip': `198.51.100.${index}`,
              'x-forwarded-for': `198.51.100.${index}`
            })
          ).status,
          201
        );
      assert.equal(
        (
          await post({
            Origin: origin,
            'cf-connecting-ip': '198.51.100.254',
            'x-forwarded-for': '198.51.100.254'
          })
        ).status,
        429
      );
      assert.equal((await post({ Origin: origin, 'x-mouselab-client-ip': '203.0.113.3' })).status, 201);
    } finally {
      if (child.exitCode === null) child.kill('SIGTERM');
      await exited;
      await database.drop();
    }
  }
);

// Starts server/vps.mjs with a complete configuration plus overrides and
// resolves when it exits, which a refused configuration does at startup.
async function refusedStartup(overrides) {
  const env = {
    ...process.env,
    PORT: '0',
    HOST: '127.0.0.1',
    ADMIN_TOKEN: 'integration-test-only-admin-token-00000000000000',
    RATE_LIMIT_SALT: 'integration-test-only-rate-salt',
    ...overrides
  };
  const child = fork(resolve(import.meta.dirname, 'vps.mjs'), [], {
    env,
    stdio: ['ignore', 'ignore', 'pipe', 'ipc']
  });
  let diagnostics = '';
  child.stderr.on('data', chunk => {
    diagnostics += chunk;
  });
  let started = false;
  child.on('message', () => {
    started = true;
    child.kill('SIGTERM');
  });
  const [code] = await once(child, 'exit');
  return { code, diagnostics, started };
}

test(
  'VPS requires a rate-limit salt before connecting to PostgreSQL or listening',
  { timeout: 15000 },
  async () => {
    let connections = 0;
    const databaseProbe = createServer(socket => {
      connections++;
      socket.destroy();
    });
    databaseProbe.listen(0, '127.0.0.1');
    await once(databaseProbe, 'listening');
    const databaseUrl = `postgresql://fixture:fixture@127.0.0.1:${databaseProbe.address().port}/fixture`;
    try {
      for (const [salt, message] of [
        [undefined, /Set RATE_LIMIT_SALT/],
        ['', /Set RATE_LIMIT_SALT/],
        ['REPLACE_fixture', /Replace example secrets/]
      ]) {
        const result = await refusedStartup({
          DATABASE_URL: databaseUrl,
          PUBLIC_ORIGIN: 'http://127.0.0.1',
          ORIGIN_SHARED_SECRET: '',
          RATE_LIMIT_SALT: salt
        });
        assert.notEqual(result.code, 0);
        assert.match(result.diagnostics, message);
        assert.equal(result.started, false);
      }
      assert.equal(connections, 0);
    } finally {
      await new Promise(resolve => databaseProbe.close(resolve));
    }
  }
);

test('a public origin never runs without the Worker shared secret', { timeout: 15000 }, async () => {
  const database = await createTestDatabase();
  await database.migrate();
  try {
    const missing = await refusedStartup({
      DATABASE_URL: database.url,
      PUBLIC_ORIGIN: 'https://driverless.test',
      ORIGIN_SHARED_SECRET: ''
    });
    assert.notEqual(missing.code, 0);
    assert.match(missing.diagnostics, /Set ORIGIN_SHARED_SECRET/);
    const short = await refusedStartup({
      DATABASE_URL: database.url,
      PUBLIC_ORIGIN: 'https://driverless.test',
      ORIGIN_SHARED_SECRET: 'too-short'
    });
    assert.notEqual(short.code, 0);
    assert.match(short.diagnostics, /at least 32 characters/);
  } finally {
    await database.drop();
  }
});

test(
  'only a loopback origin served on a loopback host may skip the Worker secret',
  { timeout: 15000 },
  async () => {
    const database = await createTestDatabase();
    await database.migrate();
    const local = {
      DATABASE_URL: database.url,
      PUBLIC_ORIGIN: 'http://127.0.0.1:4173',
      ORIGIN_SHARED_SECRET: ''
    };
    try {
      const exposed = await refusedStartup({ ...local, HOST: '0.0.0.0' });
      assert.notEqual(exposed.code, 0);
      assert.match(exposed.diagnostics, /Set ORIGIN_SHARED_SECRET/);
      // The same configuration on 127.0.0.1 starts, then stops on SIGTERM.
      const started = await refusedStartup({ ...local, HOST: '127.0.0.1', RATE_LIMIT_SALT: 'x' });
      assert.equal(started.code, 0);
      assert.equal(started.started, true);
    } finally {
      await database.drop();
    }
  }
);

test(
  'the API refuses to start without PostgreSQL or on an unmigrated schema',
  { timeout: 15000 },
  async () => {
    const origin = {
      PUBLIC_ORIGIN: 'https://driverless.test',
      ORIGIN_SHARED_SECRET: 'integration-test-only-origin-token-000000000000'
    };
    const noDatabase = await refusedStartup({ ...origin, DATABASE_URL: '' });
    assert.notEqual(noDatabase.code, 0);
    assert.match(noDatabase.diagnostics, /DATABASE_URL is required/);
    const database = await createTestDatabase();
    try {
      const unmigrated = await refusedStartup({ ...origin, DATABASE_URL: database.url });
      assert.notEqual(unmigrated.code, 0);
      assert.match(unmigrated.diagnostics, /missing migrations: 0001_devices\.sql/);
      assert.match(unmigrated.diagnostics, /node server\/migrate\.mjs/);
    } finally {
      await database.drop();
    }
  }
);
