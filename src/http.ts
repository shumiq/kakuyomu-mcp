/**
 * Minimal HTTP client for kakuyomu.jp.
 * - Honest identifying User-Agent (overridable via KAKUYOMU_USER_AGENT)
 * - Request timeout (KAKUYOMU_TIMEOUT_MS, default 30s)
 * - One retry on network errors / 5xx
 * - In-memory TTL cache (KAKUYOMU_CACHE_TTL_MS, default 300s, 0 disables).
 *
 * Kakuyomu has no public API, so all data comes from its server-rendered
 * pages. Caching matters both for interactive speed and for being polite to
 * the site.
 */

export class KakuyomuError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "KakuyomuError";
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly cache = new Map<string, { expires: number; body: string }>();

  constructor(opts?: { fetchFn?: typeof fetch }) {
    this.fetchFn = opts?.fetchFn ?? fetch;
    this.userAgent =
      process.env.KAKUYOMU_USER_AGENT ??
      "kakuyomu-mcp/0.1.0 (+https://github.com/shumiq/kakuyomu-mcp)";
    this.timeoutMs = Number(process.env.KAKUYOMU_TIMEOUT_MS ?? 30_000);
    this.cacheTtlMs = Number(process.env.KAKUYOMU_CACHE_TTL_MS ?? 300_000);
  }

  async getText(url: string, opts?: { cache?: boolean }): Promise<string> {
    const useCache = opts?.cache !== false && this.cacheTtlMs > 0;
    if (useCache) {
      const hit = this.cache.get(url);
      if (hit && hit.expires > Date.now()) return hit.body;
      if (hit) this.cache.delete(url);
    }
    const body = await this.fetchWithRetry(url);
    if (useCache) {
      // Simple size cap: evict oldest insertions first.
      if (this.cache.size >= 200) {
        const oldest = this.cache.keys().next().value;
        if (oldest) this.cache.delete(oldest);
      }
      this.cache.set(url, { expires: Date.now() + this.cacheTtlMs, body });
    }
    return body;
  }

  private async fetchWithRetry(url: string): Promise<string> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this.fetchFn(url, {
          headers: {
            "User-Agent": this.userAgent,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "ja,en;q=0.8",
          },
          signal: AbortSignal.timeout(this.timeoutMs),
          redirect: "follow",
        });
        if (res.status >= 500 && attempt === 0) {
          lastError = new KakuyomuError(`Kakuyomu server error (HTTP ${res.status}) for ${url}`, res.status);
          await sleep(500);
          continue;
        }
        const body = await res.text();
        if (res.status === 404) {
          const err = new KakuyomuError(`Not found (HTTP 404): ${url}`, 404);
          (err as KakuyomuError & { body?: string }).body = body;
          throw err;
        }
        if (!res.ok) {
          throw new KakuyomuError(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`, res.status);
        }
        return body;
      } catch (err) {
        lastError = err;
        if (err instanceof KakuyomuError && err.status === 404) throw err;
        if (attempt === 0) {
          await sleep(500);
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new KakuyomuError(`Request failed: ${url}`);
  }
}
