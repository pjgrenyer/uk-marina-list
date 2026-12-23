import { readdir, readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { parseCsv } from "./csv.ts";
import { normalisePostcode } from "./normalise.ts";
import type { Marina } from "./types.ts";

/** Folder of manually saved trade-body CSVs. Override with TRADE_DIR. */
export function tradeDir(): string {
  return process.env.TRADE_DIR ?? join("input", "trade");
}

/** input/trade/british-marine.csv -> "british-marine". */
export function sourceLabel(file: string): string {
  return basename(file, extname(file))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseCoord(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse one trade-body CSV. The header row names the columns (any order,
 * case-insensitive): name (required), address, postcode, lat, lon,
 * source_id. Other columns are ignored. Rows without a name are skipped.
 */
export function parseTradeCsv(text: string, source: string): Marina[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const col = new Map(header.map((h, i) => [h.trim().toLowerCase(), i]));
  if (!col.has("name")) throw new Error(`${source}: CSV has no "name" column`);
  const get = (row: string[], key: string) => {
    const i = col.get(key);
    return i === undefined ? undefined : row[i]?.trim();
  };
  const out: Marina[] = [];
  rows.forEach((row, idx) => {
    const name = get(row, "name");
    if (!name) return;
    out.push({
      name,
      address: get(row, "address") ?? "",
      postcode: normalisePostcode(get(row, "postcode")),
      lat: parseCoord(get(row, "lat")),
      lon: parseCoord(get(row, "lon")),
      source,
      // Fall back to the data row number (1 = first row after the header).
      source_id: get(row, "source_id") || `row-${idx + 1}`,
    });
  });
  return out;
}

/** Load every *.csv in the trade folder. An empty or missing folder gives []. */
export async function loadTrade(dir = tradeDir()): Promise<Marina[]> {
  let files: string[];
  try {
    files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith(".csv")).sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const out: Marina[] = [];
  for (const f of files) {
    const records = parseTradeCsv(await readFile(join(dir, f), "utf8"), sourceLabel(f));
    console.log(`trade: ${f} -> ${records.length} records as "${sourceLabel(f)}"`);
    out.push(...records);
  }
  return out;
}
