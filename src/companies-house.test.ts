import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fetchCompaniesHouse,
  isUkAddress,
  MAX_RESULTS,
  MissingApiKeyError,
  searchAll,
  searchWindow,
  toMarinas,
  type ChCompany,
  type DateWindow,
  type PageFetcher,
} from "./companies-house.ts";

const DAY_MS = 86_400_000;
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

test("fetchCompaniesHouse fails clearly without a key", async () => {
  await assert.rejects(fetchCompaniesHouse(""), MissingApiKeyError);
});

test("isUkAddress accepts UK nations and UK-looking postcodes", () => {
  assert.equal(isUkAddress({ country: "England" }), true);
  assert.equal(isUkAddress({ country: "Spain" }), false);
  assert.equal(isUkAddress({ postal_code: "so31 4na" }), true);
  assert.equal(isUkAddress({ postal_code: "75001" }), false);
  assert.equal(isUkAddress(undefined), false);
});

test("toMarinas merges both searches and marks SIC-only records", () => {
  const office = { address_line_1: "1 Quay", locality: "Hamble", postal_code: "so314na", country: "England" };
  const marina = { company_name: "HAMBLE MARINA LTD", company_number: "1", registered_office_address: office };
  const sicOnly = { company_name: "HAMBLE MOORINGS LTD", company_number: "2", registered_office_address: office };
  const abroad = {
    company_name: "MARINA SA",
    company_number: "3",
    registered_office_address: { country: "France" },
  };
  const out = toMarinas([marina, sicOnly], [marina, abroad]);
  assert.equal(out.length, 2);
  const byId = Object.fromEntries(out.map((m) => [m.source_id, m]));
  assert.equal(byId["1"]!.sic_only, false);
  assert.equal(byId["2"]!.sic_only, true);
  assert.equal(byId["1"]!.postcode, "SO31 4NA");
  assert.equal(byId["1"]!.address, "1 Quay, Hamble, England");
});

test("toMarinas drops SIC-only records whose name does not look like a marina", () => {
  const office = { postal_code: "SO31 4NA", country: "England" };
  const funPark = { company_name: "FUN PARK LTD", company_number: "2", registered_office_address: office };
  const pier = { company_name: "SEAVIEW PIER CO LTD", company_number: "4", registered_office_address: office };
  const out = toMarinas([funPark, pier], []);
  assert.deepEqual(out, []);
});

test("searchAll covers the whole date range without overlap when a window exceeds MAX_RESULTS", async () => {
  const leaves: DateWindow[] = [];
  const fetchPage: PageFetcher = async (_query, win, start) => {
    const span = (win.to.getTime() - win.from.getTime()) / DAY_MS;
    if (span > 30) return { hits: MAX_RESULTS + 5, items: [] };
    leaves.push(win);
    const item: ChCompany = { company_name: "X", company_number: `${win.from.getTime()}` };
    return start === 0 ? { hits: 1, items: [item] } : { hits: 1, items: [] };
  };
  const today = day("2026-06-30");
  const items = await searchAll({ sic_codes: "93290" }, "k", fetchPage, today);

  leaves.sort((a, b) => a.from.getTime() - b.from.getTime());
  assert.equal(leaves[0]!.from.toISOString().slice(0, 10), "1800-01-01");
  assert.equal(leaves.at(-1)!.to.getTime(), today.getTime());
  for (let i = 1; i < leaves.length; i++) {
    assert.equal(leaves[i]!.from.getTime(), leaves[i - 1]!.to.getTime() + DAY_MS);
  }
  assert.equal(items.length, leaves.length);
});

test("searchWindow fails clearly when a single day holds more than MAX_RESULTS", async () => {
  const fetchPage: PageFetcher = async () => ({ hits: MAX_RESULTS + 1, items: [] });
  await assert.rejects(
    searchWindow({ sic_codes: "93290" }, { from: day("2020-01-01"), to: day("2020-01-01") }, fetchPage),
    /cannot be split further/,
  );
});

test('isUkAddress falls back to the postcode when country is "Not specified"', () => {
  assert.equal(isUkAddress({ country: "Not specified", postal_code: "PO6 4TJ" }), true);
  assert.equal(isUkAddress({ country: "Not specified", postal_code: "75001" }), false);
  assert.equal(isUkAddress({ country: "Not specified" }), false);
});
