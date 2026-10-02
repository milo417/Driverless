// Minimal runtime contract used by the Cloudflare gateway. The implementation is supplied by Workers.
interface Fetcher {
  fetch(request: Request | string | URL, init?: RequestInit): Promise<Response>;
}
