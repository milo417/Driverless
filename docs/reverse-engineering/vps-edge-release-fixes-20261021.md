# VPS routes, capture uploads and packaged API startup

2026-10-21. This batch repairs three observed deployment-path failures. All execution used temporary local servers, SQLite databases and copied release directories. No external service, production database, SSH deployment, real HID or Docker engine was used.

## Page paths

A missing VPS documentation slug previously returned HTTP200 and displayed the mouse workspace; an encoded valid slug such as `/docs/%70rivacy` did the same. The Next documentation component already rejected unknown slugs. A shared page resolver now explicitly recognizes the home, mouse, keyboard, catalog, admin and known documentation paths. It decodes valid path characters once, rejects encoded separators and leaves unknown pages as a localized not-found view. The server returns matching404 HTML for missing pages,404 for missing assets and400 for malformed URI encoding. API dispatch, API_ONLY isolation and security headers retain their prior handling. `/index.html` is an explicit home alias.

Eleven actual component/server regressions pass. Independent checks cover65 HTTP cases and22 actual entry-selection React cases, including eight unknown paths loading none of the lazy workspace/documentation leaves. Those independent entry tests stub the heavy leaf pages, while the parent's documentation regressions mount the actual Documentation component. The parent verified64 release hashes and reproduced all65+22 cases. Known demo/query/tab behavior is retained; unknown-document fallback intentionally changes.

## Configured edge upload limit

The configured `worker/edge.ts` proxy applied64KiB to every write, while the capture API accepts768KiB. A valid84,978-byte stopped capture was accepted by the origin but rejected by the proxy before forwarding. Only canonical POST `/api/v1/protocol-captures` (including its existing single trailing slash/query behavior) now uses shared CAPTURE_MAX_BODY. Other methods/routes remain64KiB. Declared-length and streamed-byte checks are unchanged.

The implementation's new matrix moved from6pass/4fail to10pass; its real proxy-to-isolated-origin replay changed413/zero forwards into201/one forward, with duplicate200 and matching content hash. An independent24-case proxy matrix also passed, alongside the existing10 tests. Its85,031-byte UTF-8 capture was stored through the actual proxy and local API, read back in full through the admin route and submitted again as a duplicate. The parent reproduced the24 cases,10 tests and actual round trip. Oversized, inconsistent length, encoded/extra path and other method cases remain rejected or under the ordinary limit.

These checks do not add a signal-only client-disconnect guarantee: the existing bounded reader handles reader errors, and upstream fetch timeout still starts after the body is read. No Cloudflare deployment was contacted.

## Packaged API dependency

Both Dockerfile's runtime COPY list and the API archive builder omitted `lib/protocol-capture.mjs`, which the shared capture schema imports. A copied runtime reproduced ERR_MODULE_NOT_FOUND before startup, including API_ONLY mode. Both packaging paths now include that exact dependency.

Two regression tests pass: one runs the real archive builder in a temporary source directory, extracts its tarball and starts the resulting API; the other copies exactly the Dockerfile runtime declarations and starts that directory. Both check health and capture-schema rejection using temporary in-memory SQLite. Installed ordinary runtime dependencies are copied locally; no install/network step occurs. The tests do not use the source checkout to resolve relative runtime modules. Temporary outputs are removed and the real outputs/latest-api-release.json is untouched. This is archive/COPY-closure validation, not a Docker image build or deployment.

VPS build and TypeScript pass. Scoped lint has no errors (one pre-existing unused readFile warning in the release builder). Full-project verify wave7 predates this batch. See [fixed hashes and evidence](../../research/artifacts/vps-edge-release-fixes-20261021.json).
