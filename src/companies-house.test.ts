import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchCompaniesHouse, isUkAddress, MissingApiKeyError, toMarinas } from "./companies-house.ts";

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
  const sicOnly = { company_name: "FUN PARK LTD", company_number: "2", registered_office_address: office };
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

test('isUkAddress falls back to the postcode when country is "Not specified"', () => {
  assert.equal(isUkAddress({ country: "Not specified", postal_code: "PO6 4TJ" }), true);
  assert.equal(isUkAddress({ country: "Not specified", postal_code: "75001" }), false);
  assert.equal(isUkAddress({ country: "Not specified" }), false);
});
