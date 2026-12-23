import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadTrade, parseTradeCsv, sourceLabel } from "./trade.ts";

test("sourceLabel derives the label from the file name", () => {
  assert.equal(sourceLabel("input/trade/british-marine.csv"), "british-marine");
  assert.equal(sourceLabel("RYA Marinas.CSV"), "rya-marinas");
});

test("parseTradeCsv maps columns by header and skips nameless rows", () => {
  const csv = "Postcode,Name,lat,lon,extra\nso314na,Hamble Marina,50.86,-1.31,x\n,,,,\n";
  const [m, ...rest] = parseTradeCsv(csv, "rya");
  assert.equal(rest.length, 0);
  assert.equal(m!.name, "Hamble Marina");
  assert.equal(m!.postcode, "SO31 4NA");
  assert.equal(m!.lat, 50.86);
  assert.equal(m!.address, "");
  assert.equal(m!.source, "rya");
  assert.equal(m!.source_id, "row-1");
});

test("parseTradeCsv rejects a file without a name column", () => {
  assert.throws(() => parseTradeCsv("title\nx\n", "bad"), /name/);
});

test("loadTrade returns nothing for a missing or empty folder", async () => {
  assert.deepEqual(await loadTrade(join(tmpdir(), "does-not-exist-marinas")), []);
  const dir = await mkdtemp(join(tmpdir(), "marina-trade-"));
  try {
    assert.deepEqual(await loadTrade(dir), []);
    await writeFile(join(dir, "green-blue.csv"), "name,source_id\nA Marina,gb-1\n");
    const out = await loadTrade(dir);
    assert.equal(out[0]!.source, "green-blue");
    assert.equal(out[0]!.source_id, "gb-1");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
