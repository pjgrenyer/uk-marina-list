import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Root of the raw response cache. Override with CACHE_DIR. */
export function cacheRoot(): string {
  return process.env.CACHE_DIR ?? "cache";
}

/**
 * Build the cache file path for a request. The key is a SHA-256 of the
 * request descriptor (method, URL, body), so the same request always maps to
 * the same file: cache/<source>/<hash>.json.
 */
export function cachePath(source: string, descriptor: unknown): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(descriptor))
    .digest("hex")
    .slice(0, 32);
  return join(cacheRoot(), source, `${hash}.json`);
}

interface CacheEntry<T> {
  request: unknown;
  fetched_at: string;
  response: T;
}

/**
 * Return the cached raw response for this request if present; otherwise call
 * `fetcher`, store its result and return it. A cache hit makes no request.
 */
export async function cached<T>(
  source: string,
  descriptor: unknown,
  fetcher: () => Promise<T>,
): Promise<T> {
  const path = cachePath(source, descriptor);
  try {
    const entry = JSON.parse(await readFile(path, "utf8")) as CacheEntry<T>;
    return entry.response;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const response = await fetcher();
  const entry: CacheEntry<T> = {
    request: descriptor,
    fetched_at: new Date().toISOString(),
    response,
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(entry, null, 2));
  return response;
}
