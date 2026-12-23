import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bulkUrl, geocode } from "./geocode.ts";
import type { Marina } from "./types.ts";

const rec = (postcode: string, lat: number | null = null): Marina => ({
  name: "x",
  postcode,
  address: "",
  lat,
  lon: lat,
  source: "companies-house",
  source_id: postcode,
});

test("geocode batches lookups, fills coordinates and reuses the cache", async () => {
  const dir = await mkdtemp(join(tmpdir(), "marina-geo-"));
  process.env.CACHE_DIR = dir;
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    calls++;
    const { postcodes } = JSON.parse(String(init.body)) as { postcodes: string[] };
    const result = postcodes.map((q) => ({
      query: q,
      result: q === "ZZ1 1ZZ" ? null : { latitude: 50, longitude: -1 },
    }));
    return new Response(JSON.stringify({ status: 200, result }), { status: 200 });
  }) as typeof fetch;
  try {
    const input = [rec("SO31 4NA"), rec("ZZ1 1ZZ"), rec("AB1 2CD", 55), rec("")];
    const out = await geocode(input);
    assert.equal(calls, 1);
    assert.deepEqual([out[0]!.lat, out[0]!.lon], [50, -1]);
    assert.equal(out[1]!.lat, null);
    assert.equal(out[2]!.lat, 55);
    await geocode(input);
    assert.equal(calls, 1, "second run is served from cache");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.CACHE_DIR;
    await rm(dir, { recursive: true, force: true });
  }
});

test("bulkUrl reads POSTCODES_IO_URL at call time", () => {
  const saved = process.env.POSTCODES_IO_URL;
  try {
    process.env.POSTCODES_IO_URL = "http://localhost:1234/pc";
    assert.equal(bulkUrl(), "http://localhost:1234/pc");
    delete process.env.POSTCODES_IO_URL;
    assert.equal(bulkUrl(), "https://api.postcodes.io/postcodes");
  } finally {
    if (saved === undefined) delete process.env.POSTCODES_IO_URL;
    else process.env.POSTCODES_IO_URL = saved;
  }
});

test("cached lookups are scoped to the configured endpoint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "marina-geo-"));
  process.env.CACHE_DIR = dir;
  const savedUrl = process.env.POSTCODES_IO_URL;
  const realFetch = globalThis.fetch;
  const urls: string[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    urls.push(url);
    const { postcodes } = JSON.parse(String(init.body)) as { postcodes: string[] };
    const result = postcodes.map((q) => ({ query: q, result: { latitude: 50, longitude: -1 } }));
    return new Response(JSON.stringify({ status: 200, result }), { status: 200 });
  }) as typeof fetch;
  try {
    const input = [rec("SO31 4NA")];
    process.env.POSTCODES_IO_URL = "http://localhost:1111/pc";
    await geocode(input);
    await geocode(input);
    assert.deepEqual(urls, ["http://localhost:1111/pc"], "same endpoint hits the cache");
    process.env.POSTCODES_IO_URL = "http://localhost:2222/pc";
    await geocode(input);
    assert.deepEqual(urls, ["http://localhost:1111/pc", "http://localhost:2222/pc"]);
    await geocode(input);
    assert.equal(urls.length, 2, "second endpoint is cached too");
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.CACHE_DIR;
    if (savedUrl === undefined) delete process.env.POSTCODES_IO_URL;
    else process.env.POSTCODES_IO_URL = savedUrl;
    await rm(dir, { recursive: true, force: true });
  }
});
