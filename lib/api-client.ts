/** Request the versioned Driverless HTTP API from the current origin. */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  try {
    const response = await fetch(`/api/v1${path}`, { ...options, signal: controller.signal, headers });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || `请求失败 (${response.status})`);
    return body;
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('请求超时，输入已保留，可以安全重试。');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
