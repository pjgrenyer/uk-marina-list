import { test } from "node:test";
import assert from "node:assert/strict";
import { normaliseName, normalisePostcode } from "./normalise.ts";

test("normalisePostcode uppercases and puts one space before the inward code", () => {
  assert.equal(normalisePostcode("so31 4na"), "SO31 4NA");
  assert.equal(normalisePostcode("SO314NA"), "SO31 4NA");
  assert.equal(normalisePostcode("  so3 1 4na "), "SO31 4NA");
  assert.equal(normalisePostcode("w1a1aa"), "W1A 1AA");
  assert.equal(normalisePostcode("M1 1AE"), "M1 1AE");
});

test("normalisePostcode handles empty and short input", () => {
  assert.equal(normalisePostcode(""), "");
  assert.equal(normalisePostcode(undefined), "");
  assert.equal(normalisePostcode("ab"), "AB");
});

test("normaliseName lowercases, strips punctuation and collapses whitespace", () => {
  assert.equal(normaliseName("  Port   Solent, Marina! "), "port solent marina");
  assert.equal(normaliseName("St. Katharine's Dock"), "st katharine s dock");
  assert.equal(normaliseName("Bray & Co Marina"), "bray and co marina");
});

test("normaliseName drops trailing company suffixes", () => {
  assert.equal(normaliseName("Hamble Point Marina Ltd"), "hamble point marina");
  assert.equal(normaliseName("HAMBLE POINT MARINA LIMITED"), "hamble point marina");
  assert.equal(normaliseName("Foo Marinas (UK) Ltd."), "foo marinas");
  assert.equal(normaliseName("Bar Marina PLC"), "bar marina");
  assert.equal(normaliseName("Baz Marina LLP"), "baz marina");
});

test("normaliseName keeps a name that is only a suffix", () => {
  assert.equal(normaliseName("Limited"), "limited");
  assert.equal(normaliseName(""), "");
});
