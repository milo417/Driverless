import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { listMigrations, migratePostgres, openPostgres, RETRY_DELAYS_MS } from '../server/postgres.mjs';

const error = (code, message = code) => Object.assign(new Error(message), { code });
// Startup checks this ledger; the fixture reports every migration as applied.
const ledger = (await listMigrations()).map(name => ({ name }));
function fixture(t, fail) {
  const clients = [],
    releases = [],
    queries = [];
  let ended = 0;
  class Client extends EventEmitter {
    async query(text) {
      queries.push(text);
      await fail?.(this, text, clients.length);
      if (text === 'SELECT name FROM _mouselab_migrations') return { rowCount: ledger.length, rows: ledger };
      return { rowCount: 1, rows: [] };
    }
    release(reason) {
      releases.push({ client: this, reason });
    }
  }
  class Pool extends EventEmitter {
    async connect() {
      const client = new Client();
      clients.push(client);
      return client;
    }
    async end() {
      ended++;
    }
  }
  const original = pg.Pool;
  pg.Pool = Pool;
  t.after(() => {
    pg.Pool = original;
  });
  return { clients, releases, queries, ended: () => ended };
}

test('PG acquired migration handles socket errors and retains the primary query failure', async t => {
  const primary = error('57P01'),
    socket = error('ECONNRESET');
  const f = fixture(t, (client, text) => {
    if (text.includes('advisory')) {
      client.emit('error', socket);
      throw primary;
    }
  });
  await assert.rejects(migratePostgres('unused-fixture'), cause => cause === primary);
  assert.equal(f.ended(), 1);
  assert.equal(f.releases.length, 1);
  assert.equal(f.releases[0].reason, socket);
  assert.equal(f.clients[0].listenerCount('error'), 0);
});

test('PG acquired transaction discards a broken connection without retrying its 40001 query', async t => {
  const primary = error('40001'),
    socket = error('ECONNRESET');
  const f = fixture(t, (client, text) => {
    if (text === 'SELECT broken') {
      client.emit('error', socket);
      throw primary;
    }
  });
  const db = await openPostgres('unused-fixture');
  try {
    await assert.rejects(
      db.transaction(client => client.query('SELECT broken')),
      cause => cause === primary
    );
    assert.equal(f.clients.length, 2);
    assert.equal(f.releases[1].reason, socket);
    assert.ok(f.clients.every(client => client.listenerCount('error') === 0));
  } finally {
    await db.close();
  }
});

test('PG error-only event cannot produce a successful commit', async t => {
  const socket = error('ECONNRESET');
  const f = fixture(t);
  const db = await openPostgres('unused-fixture');
  try {
    const before = f.queries.filter(q => q === 'COMMIT').length;
    await assert.rejects(
      db.transaction(async () => {
        f.clients.at(-1).emit('error', socket);
      }),
      cause => cause === socket
    );
    assert.equal(f.queries.filter(q => q === 'COMMIT').length, before);
    assert.equal(f.releases[1].reason, socket);
  } finally {
    await db.close();
  }
});

test('PG acquired listeners are removed after each healthy use and preserve unrelated listeners', async t => {
  const observer = () => {};
  const f = fixture(t, client => {
    if (!client.listeners('error').includes(observer)) client.on('error', observer);
    assert.equal(client.listenerCount('error'), 2);
  });
  const db = await openPostgres('unused-fixture');
  try {
    for (let i = 0; i < 12; i++) await db.transaction(client => client.query('SELECT 1'));
    assert.equal(f.releases.length, 13);
    for (const { client, reason } of f.releases) {
      assert.equal(reason, undefined);
      assert.deepEqual(client.listeners('error'), [observer]);
    }
  } finally {
    await db.close();
  }
});

test('PG healthy 40P01 retries stay bounded', async t => {
  const primary = error('40P01');
  const f = fixture(t, (_client, text) => {
    if (text === 'SELECT retry') throw primary;
  });
  const db = await openPostgres('unused-fixture');
  try {
    await assert.rejects(
      db.transaction(client => client.query('SELECT retry')),
      cause => cause === primary
    );
    const attempts = RETRY_DELAYS_MS.length + 1;
    assert.equal(f.clients.length, attempts + 1);
    assert.equal(f.queries.filter(q => q === 'ROLLBACK').length, attempts);
    assert.ok(f.releases.every(({ reason }) => reason === undefined));
    assert.ok(f.clients.every(client => client.listenerCount('error') === 0));
  } finally {
    await db.close();
  }
});

for (const phase of ['migration', 'transaction'])
  test(`PG asynchronous ${phase} disconnect does not crash Node`, { timeout: 30000 }, () => {
    const code = `
    import assert from 'node:assert/strict';
    import {EventEmitter} from 'node:events';
    import pg from 'pg';
    import {listMigrations,migratePostgres,openPostgres} from './server/postgres.mjs';
    const ledger=(await listMigrations()).map(name=>({name}));
    const primary=Object.assign(new Error('server terminated query'),{code:'57P01'});
    const socket=Object.assign(new Error('connection terminated unexpectedly'),{code:'ECONNRESET'});
    const released=[];let index=0,ended=0;
    class Client extends EventEmitter {
      constructor(){super();this.index=index++;}
      async query(text){
        if((${JSON.stringify(phase)}==='migration'&&text.includes('advisory'))||text==='SELECT crash'){
          return new Promise((_resolve,reject)=>setImmediate(()=>{reject(primary);this.emit('error',socket);}));
        }
        if(text==='SELECT name FROM _mouselab_migrations')return {rowCount:ledger.length,rows:ledger};
        return {rowCount:1,rows:[]};
      }
      release(reason){released.push(reason);}
    }
    class Pool extends EventEmitter {async connect(){return new Client();}async end(){ended++;}}
    pg.Pool=Pool;
    if(${JSON.stringify(phase)}==='migration'){
      await assert.rejects(migratePostgres('unused-fixture'),e=>e===primary);
    }else{
      const db=await openPostgres('unused-fixture');
      try{await assert.rejects(db.transaction(client=>client.query('SELECT crash')),e=>e===primary);}finally{await db.close();}
    }
    assert.equal(released.at(-1),socket);assert.equal(ended,1);console.log('disconnect handled');
  `;
    const argv = ['--input-type=module', '-e', code];
    const result = spawnSync(process.execPath, argv, {
      cwd: new URL('../', import.meta.url),
      env: { PATH: process.env.PATH },
      encoding: 'utf8',
      timeout: 20000,
      killSignal: 'SIGKILL'
    });
    console.log(
      JSON.stringify({
        argv: [process.execPath, ...argv],
        timeoutSeconds: 20,
        exitCode: result.status,
        signal: result.signal
      })
    );
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /disconnect handled/);
  });
