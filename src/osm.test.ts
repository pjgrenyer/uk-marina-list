import { test } from "node:test";
import assert from "node:assert/strict";
import { elementToMarina, overpassUrl } from "./osm.ts";

test("elementToMarina uses node coordinates", () => {
  const m = elementToMarina({
    type: "node",
    id: 1,
    lat: 50.8,
    lon: -1.3,
    tags: { name: "Port Hamble", "addr:postcode": "so314qd", "addr:street": "Satchell Lane" },
  });
  assert.equal(m.name, "Port Hamble");
  assert.equal(m.postcode, "SO31 4QD");
  assert.equal(m.address, "Satchell Lane");
  assert.deepEqual([m.lat, m.lon], [50.8, -1.3]);
  assert.equal(m.source_id, "node/1");
});

test("elementToMarina uses the centre for ways and tolerates no tags", () => {
  const m = elementToMarina({ type: "way", id: 9, center: { lat: 51, lon: 0 } });
  assert.equal(m.name, "");
  assert.deepEqual([m.lat, m.lon], [51, 0]);
  assert.equal(m.source_id, "way/9");
});

test("overpassUrl reads OVERPASS_URL at call time", () => {
  const saved = process.env.OVERPASS_URL;
  try {
    process.env.OVERPASS_URL = "http://localhost:1234/api";
    assert.equal(overpassUrl(), "http://localhost:1234/api");
    delete process.env.OVERPASS_URL;
    assert.equal(overpassUrl(), "https://overpass-api.de/api/interpreter");
  } finally {
    if (saved === undefined) delete process.env.OVERPASS_URL;
    else process.env.OVERPASS_URL = saved;
  }
});
