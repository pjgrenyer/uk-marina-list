export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly url: string,
    public readonly body: string,
  ) {
    super(`HTTP ${status} from ${url}: ${body.slice(0, 200)}`);
  }
}

export interface RequestOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  /** Total attempts including the first. Default 5. */
  attempts?: number;
  /** Base delay for exponential backoff, in ms. Default 1000. */
  baseDelayMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Parse a Retry-After header (seconds or HTTP date) into milliseconds. */
export function retryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  if (Number.isNaN(date)) return null;
  return Math.max(0, date - Date.now());
}

function isRetryable(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Fetch a URL and parse JSON, retrying on 429 and 5xx responses and on
 * network errors with exponential backoff. A Retry-After header on a 429 or
 * 503 is honoured. Other 4xx responses throw an HttpError straight away.
 */
export async function fetchJson<T>(url: string, opts: RequestOptions = {}): Promise<T> {
  const attempts = opts.attempts ?? 5;
  const base = opts.baseDelayMs ?? 1000;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: { Accept: "application/json", ...opts.headers },
        body: opts.body,
      });
    } catch (err) {
      lastError = err;
      if (attempt < attempts) await sleep(base * 2 ** (attempt - 1));
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    const body = await res.text();
    lastError = new HttpError(res.status, url, body);
    if (!isRetryable(res.status) || attempt === attempts) throw lastError;
    const wait = retryAfterMs(res.headers.get("retry-after")) ?? base * 2 ** (attempt - 1);
    console.warn(`HTTP ${res.status} from ${url}; retrying in ${Math.round(wait / 1000)}s`);
    await sleep(wait);
  }
  throw lastError;
}
