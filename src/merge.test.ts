import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FLAG_NO_LOCATION,
  FLAG_POSSIBLE_FALSE_POSITIVE,
  FLAG_UNMATCHED,
  haversineMetres,
  merge,
  namesSimilar,
  needsReview,
} from "./merge.ts";
import type { Marina } from "./types.ts";

const m = (over: Partial<Marina>): Marina => ({
  name: "",
  postcode: "",
  address: "",
  lat: null,
  lon: null,
  source: "osm",
  source_id: "1",
  ...over,
});

test("haversineMetres matches known distances", () => {
  assert.equal(haversineMetres(51, 0, 51, 0), 0);
  // One degree of latitude is about 111.2 km.
  assert.ok(Math.abs(haversineMetres(50, 0, 51, 0) - 111_195) < 10);
  // London to Paris is about 344 km.
  const d = haversineMetres(51.5074, -0.1278, 48.8566, 2.3522);
  assert.ok(Math.abs(d - 343_500) < 1500, String(d));
});

test("namesSimilar ignores suffixes and generic words", () => {
  assert.equal(namesSimilar("Port Solent", "PORT SOLENT MARINA LIMITED"), true);
  assert.equal(namesSimilar("Hamble Point Marina", "Hamble Point Marina Ltd"), true);
  assert.equal(namesSimilar("Port Hamble", "Hamble Point"), false);
  assert.equal(namesSimilar("Marina", "Marina"), false);
  assert.equal(namesSimilar("", "Port Solent"), false);
});

test("merge joins nearby similar names from different sources", () => {
  const rows = merge([
    m({ name: "Port Solent", lat: 50.8406, lon: -1.1017, source: "osm", source_id: "way/1" }),
    m({
      name: "PORT SOLENT MARINA LIMITED",
      lat: 50.8410,
      lon: -1.1000,
      postcode: "PO6 4TJ",
      address: "South Lockside, Portsmouth",
      source: "companies-house",
      source_id: "01234567",
    }),
    m({ name: "Port Solent Marina", source: "rya", source_id: "row-1", postcode: "PO6 4TJ" }),
  ]);
  assert.equal(rows.length, 1);
  const [r] = rows;
  assert.equal(r!.confidence, "confirmed");
  assert.deepEqual(r!.sources, ["osm", "companies-house", "rya"]);
  assert.equal(r!.name, "Port Solent Marina", "trade name preferred");
  assert.deepEqual([r!.lat, r!.lon], [50.8406, -1.1017], "OSM location preferred");
  assert.equal(r!.address, "South Lockside, Portsmouth");
  assert.deepEqual(r!.flags, []);
  assert.equal(needsReview(r!), false);
});

test("merge keeps far-apart or differently named records separate", () => {
  const rows = merge([
    m({ name: "Port Solent", lat: 50.84, lon: -1.1, source_id: "a" }),
    m({ name: "Port Solent", lat: 50.85, lon: -1.1, source: "companies-house", source_id: "b" }),
    m({ name: "Gosport Marina", lat: 50.8401, lon: -1.1, source: "rya", source_id: "c" }),
  ]);
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.equal(r.confidence, "unverified");
    assert.ok(r.flags.includes(FLAG_UNMATCHED));
    assert.ok(needsReview(r));
  }
});

test("two records from the same source stay unverified", () => {
  const rows = merge([
    m({ name: "Bray Marina", lat: 51.5, lon: -0.7, source_id: "node/1" }),
    m({ name: "Bray Marina", lat: 51.5005, lon: -0.7, source_id: "way/2" }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.confidence, "unverified");
  assert.ok(!rows[0]!.flags.includes(FLAG_UNMATCHED));
});

test("SIC-only Companies House names without 'marina' are possible false positives", () => {
  const rows = merge([
    m({ name: "FUN PARK LTD", postcode: "AB1 2CD", source: "companies-house", source_id: "1", sic_only: true }),
    m({ name: "QUAY MARINA LTD", source: "companies-house", source_id: "2", sic_only: true }),
    m({ name: "RIVER BOATS LTD", source: "companies-house", source_id: "3", sic_only: false }),
  ]);
  const byId = Object.fromEntries(rows.map((r) => [r.source_ids[0], r]));
  assert.ok(byId["companies-house:1"]!.flags.includes(FLAG_POSSIBLE_FALSE_POSITIVE));
  assert.ok(!byId["companies-house:2"]!.flags.includes(FLAG_POSSIBLE_FALSE_POSITIVE));
  assert.ok(!byId["companies-house:3"]!.flags.includes(FLAG_POSSIBLE_FALSE_POSITIVE));
  assert.ok(byId["companies-house:1"]!.flags.includes(FLAG_NO_LOCATION));
});

test("merge handles 5000 records quickly", () => {
  const recs: Marina[] = [];
  for (let i = 0; i < 5000; i++) {
    recs.push(m({ name: `Marina ${i}`, lat: 50 + (i % 100) * 0.001, lon: -1 + Math.floor(i / 100) * 0.001, source_id: String(i) }));
  }
  const start = performance.now();
  const rows = merge(recs);
  assert.ok(performance.now() - start < 2000);
  assert.equal(rows.length, 5000);
});
