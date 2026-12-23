import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseCsv } from "./csv.ts";
import { merge } from "./merge.ts";
import { COLUMNS, writeOutputs } from "./output.ts";
import type { Marina } from "./types.ts";

const base = { postcode: "", address: "", lat: null, lon: null } as const;

test("writeOutputs writes all rows and the review subset with quoted fields", async () => {
  const records: Marina[] = [
    { ...base, name: "Port Solent", lat: 50.8406, lon: -1.1017, source: "osm", source_id: "way/1" },
    {
      ...base,
      name: 'PORT SOLENT MARINA "PSM" LIMITED',
      address: "South Lockside, Portsmouth",
      lat: 50.841,
      lon: -1.1,
      source: "companies-house",
      source_id: "01234567",
    },
    { ...base, name: "FUN PARK LTD", source: "companies-house", source_id: "2", sic_only: true },
  ];
  const dir = await mkdtemp(join(tmpdir(), "marina-out-"));
  try {
    const res = await writeOutputs(merge(records), dir);
    const all = parseCsv(await readFile(res.all, "utf8"));
    const review = parseCsv(await readFile(res.review, "utf8"));
    assert.deepEqual(all[0], [...COLUMNS]);
    assert.equal(all.length, 3);
    assert.equal(review.length, 2);
    const col = (name: string) => COLUMNS.indexOf(name as (typeof COLUMNS)[number]);
    const confirmed = all.find((r) => r[col("confidence")] === "confirmed")!;
    assert.equal(confirmed[col("sources")], "osm;companies-house");
    assert.equal(confirmed[col("source_ids")], "osm:way/1;companies-house:01234567");
    assert.equal(confirmed[col("address")], "South Lockside, Portsmouth");
    assert.equal(review[1]![col("name")], "FUN PARK LTD");
    assert.equal(review[1]![col("flags")], "possible false positive;unmatched;no location");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
