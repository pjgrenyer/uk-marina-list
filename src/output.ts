import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { formatCsv } from "./csv.ts";
import { needsReview } from "./merge.ts";
import type { MergedMarina } from "./types.ts";

export const COLUMNS = [
  "name",
  "address",
  "postcode",
  "lat",
  "lon",
  "sources",
  "source_ids",
  "source_count",
  "confidence",
  "flags",
] as const;

export function toRow(m: MergedMarina): unknown[] {
  return [
    m.name,
    m.address,
    m.postcode,
    m.lat ?? "",
    m.lon ?? "",
    m.sources.join(";"),
    m.source_ids.join(";"),
    m.sources.length,
    m.confidence,
    m.flags.join(";"),
  ];
}

export function toCsv(rows: MergedMarina[]): string {
  return formatCsv([...COLUMNS], rows.map(toRow));
}

/** Write output/marinas.csv (every row) and output/review.csv (rows needing review). */
export async function writeOutputs(
  rows: MergedMarina[],
  dir = process.env.OUTPUT_DIR ?? "output",
): Promise<{ all: string; review: string; reviewCount: number }> {
  await mkdir(dir, { recursive: true });
  const review = rows.filter(needsReview);
  const allPath = join(dir, "marinas.csv");
  const reviewPath = join(dir, "review.csv");
  await writeFile(allPath, toCsv(rows));
  await writeFile(reviewPath, toCsv(review));
  return { all: allPath, review: reviewPath, reviewCount: review.length };
}
