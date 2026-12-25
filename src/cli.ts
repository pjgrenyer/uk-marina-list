import { fetchCompaniesHouse, MissingApiKeyError } from "./companies-house.ts";
import { loadEnv } from "./env.ts";
import { geocode } from "./geocode.ts";
import { merge } from "./merge.ts";
import { fetchOsm } from "./osm.ts";
import { writeOutputs } from "./output.ts";
import { readStage, writeStage } from "./stages.ts";
import { loadTrade } from "./trade.ts";
import type { Marina } from "./types.ts";

const SOURCE_STAGES = ["companies-house", "osm", "trade"] as const;

async function save(name: string, records: Marina[]): Promise<void> {
  const path = await writeStage(name, records);
  console.log(`${name}: ${records.length} records -> ${path}`);
}

const stages: Record<string, () => Promise<void>> = {
  "fetch:companies-house": async () => save("companies-house", await fetchCompaniesHouse()),
  "fetch:osm": async () => save("osm", await fetchOsm()),
  "fetch:trade": async () => save("trade", await loadTrade()),

  /** Combine the fetched sources and fill missing coordinates from postcodes. */
  geocode: async () => {
    const all: Marina[] = [];
    for (const name of SOURCE_STAGES) {
      const records = await readStage(name);
      if (records === null) console.warn(`geocode: no ${name} stage output, skipping that source`);
      else all.push(...records);
    }
    await save("geocoded", await geocode(all));
  },

  /** Merge, flag and write the output CSVs. */
  build: async () => {
    const records = await readStage("geocoded");
    if (records === null) throw new Error("build: run the geocode stage first");
    const rows = merge(records);
    const res = await writeOutputs(rows);
    const confirmed = rows.filter((r) => r.confidence === "confirmed").length;
    console.log(`build: ${records.length} records -> ${rows.length} marinas (${confirmed} confirmed)`);
    console.log(`build: wrote ${res.all} and ${res.review} (${res.reviewCount} rows to review)`);
  },

  /**
   * Every stage in order. A missing Companies House key is reported and
   * that source is left out, so the other sources still produce output.
   */
  pipeline: async () => {
    try {
      await stages["fetch:companies-house"]!();
    } catch (err) {
      if (!(err instanceof MissingApiKeyError)) throw err;
      console.error(`fetch:companies-house skipped: ${err.message}`);
      await save("companies-house", []);
    }
    for (const s of ["fetch:osm", "fetch:trade", "geocode", "build"]) await stages[s]!();
  },
};

async function main(): Promise<void> {
  loadEnv();
  const name = process.argv[2] ?? "";
  const stage = stages[name];
  if (!stage) {
    console.error(`usage: tsx src/cli.ts <${Object.keys(stages).join("|")}>`);
    process.exit(2);
  }
  await stage();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
