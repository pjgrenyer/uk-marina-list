import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cached, cachePath } from "./cache.ts";
import { retryAfterMs } from "./http.ts";

test("cached calls the fetcher once and serves the stored response after", async () => {
  const dir = await mkdtemp(join(tmpdir(), "marina-cache-"));
  process.env.CACHE_DIR = dir;
  try {
    let calls = 0;
    const fetcher = async () => {
      calls++;
      return { value: 42 };
    };
    const req = { url: "https://example.test/a", page: 1 };
    assert.deepEqual(await cached("test", req, fetcher), { value: 42 });
    assert.deepEqual(await cached("test", req, fetcher), { value: 42 });
    assert.equal(calls, 1);
    await cached("test", { ...req, page: 2 }, fetcher);
    assert.equal(calls, 2);
    assert.ok(cachePath("test", req).startsWith(join(dir, "test")));
  } finally {
    delete process.env.CACHE_DIR;
    await rm(dir, { recursive: true, force: true });
  }
});

test("retryAfterMs parses seconds and rejects junk", () => {
  assert.equal(retryAfterMs("5"), 5000);
  assert.equal(retryAfterMs(null), null);
  assert.equal(retryAfterMs("soon"), null);
});
