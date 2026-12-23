import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cached, cacheRoot } from "./cache.ts";
import { fetchJson } from "./http.ts";
import { normalisePostcode } from "./normalise.ts";
import type { Marina } from "./types.ts";

export const SOURCE = "postcodes-io";
/** Resolved per call, since .env is loaded after the modules are imported. */
export const bulkUrl = (): string =>
  process.env.POSTCODES_IO_URL ?? "https://api.postcodes.io/postcodes";
const BATCH = 100;

interface BulkResponse {
  status: number;
  result: { query: string; result: { latitude: number | null; longitude: number | null } | null }[];
}

type Point = { lat: number; lon: number } | null;

/**
 * Read the cached bulk responses fetched from `url` into postcode -> point
 * (null = not found). Responses from other endpoints are ignored.
 */
async function loadCachedLookups(url: string): Promise<Map<string, Point>> {
  const dir = join(cacheRoot(), SOURCE);
  const map = new Map<string, Point>();
  let files: string[];
  try {
    files = await readdir(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return map;
    throw err;
  }
  for (const f of files.filter((f) => f.endsWith(".json"))) {
    const entry = JSON.parse(await readFile(join(dir, f), "utf8")) as {
      request?: { url?: string };
      response: BulkResponse;
    };
    if (entry.request?.url !== url) continue;
    addResults(map, entry.response);
  }
  return map;
}

function addResults(map: Map<string, Point>, res: BulkResponse): void {
  for (const r of res.result ?? []) {
    const lat = r.result?.latitude;
    const lon = r.result?.longitude;
    map.set(
      normalisePostcode(r.query),
      typeof lat === "number" && typeof lon === "number" ? { lat, lon } : null,
    );
  }
}

/**
 * Look up postcodes with postcodes.io bulk lookup, 100 per request. Every
 * raw response is cached; postcodes already present in any cached response
 * (found or not) from the configured endpoint are not requested again.
 */
export async function lookupPostcodes(postcodes: string[]): Promise<Map<string, Point>> {
  const url = bulkUrl();
  const known = await loadCachedLookups(url);
  const wanted = [...new Set(postcodes.map(normalisePostcode).filter(Boolean))].sort();
  const missing = wanted.filter((p) => !known.has(p));
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH);
    const body = JSON.stringify({ postcodes: batch });
    const res = await cached(SOURCE, { method: "POST", url, body }, () =>
      fetchJson<BulkResponse>(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
    );
    addResults(known, res);
    // Postcodes the service did not echo back count as not found.
    for (const p of batch) if (!known.has(p)) known.set(p, null);
  }
  return known;
}

/** Fill lat/lon from the postcode for records that have a postcode but no coordinates. */
export async function geocode(records: Marina[]): Promise<Marina[]> {
  const need = records.filter((r) => (r.lat === null || r.lon === null) && r.postcode);
  if (need.length === 0) return records;
  const points = await lookupPostcodes(need.map((r) => r.postcode));
  let filled = 0;
  const out = records.map((r) => {
    if (r.lat !== null && r.lon !== null) return r;
    const p = points.get(normalisePostcode(r.postcode));
    if (!p) return r;
    filled++;
    return { ...r, lat: p.lat, lon: p.lon };
  });
  console.log(`geocode: ${filled} of ${need.length} records located by postcode`);
  return out;
}
