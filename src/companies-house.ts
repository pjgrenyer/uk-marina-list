import { cached } from "./cache.ts";
import { fetchJson } from "./http.ts";
import { normalisePostcode } from "./normalise.ts";
import type { Marina } from "./types.ts";

const BASE = "https://api.company-information.service.gov.uk";
const PAGE_SIZE = 1000;
/** SIC 93290: Other amusement and recreation activities (where marinas sit). */
export const MARINA_SIC = "93290";
export const SOURCE = "companies-house";

interface ChAddress {
  address_line_1?: string;
  address_line_2?: string;
  locality?: string;
  region?: string;
  postal_code?: string;
  country?: string;
}

export interface ChCompany {
  company_name: string;
  company_number: string;
  company_status?: string;
  sic_codes?: string[];
  registered_office_address?: ChAddress;
}

interface ChSearchResponse {
  hits?: number;
  items?: ChCompany[];
}

export type ChQuery = { sic_codes: string } | { company_name_includes: string };

export class MissingApiKeyError extends Error {
  constructor() {
    super(
      "COMPANIES_HOUSE_API_KEY is not set. Copy .env.example to .env and add a key " +
        "from https://developer.company-information.service.gov.uk/ to fetch Companies House data.",
    );
  }
}

const UK_COUNTRIES = new Set([
  "united kingdom",
  "uk",
  "england",
  "wales",
  "scotland",
  "northern ireland",
  "great britain",
  "gb",
]);
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/;

/**
 * Keep companies with a UK registered office: the country, if given, must
 * be a UK nation; if it is missing or "Not specified", the postcode must look like a UK one.
 */
export function isUkAddress(addr: ChAddress | undefined): boolean {
  if (!addr) return false;
  const country = addr.country?.trim().toLowerCase();
  if (country && country !== "not specified") return UK_COUNTRIES.has(country);
  return UK_POSTCODE.test(normalisePostcode(addr.postal_code));
}

export function formatAddress(addr: ChAddress | undefined): string {
  if (!addr) return "";
  return [addr.address_line_1, addr.address_line_2, addr.locality, addr.region, addr.country]
    .map((p) => p?.trim())
    .filter((p): p is string => !!p)
    .join(", ");
}

/** Fetch every page of one advanced search, using the cache for each page. */
export async function searchAll(query: ChQuery, apiKey: string): Promise<ChCompany[]> {
  const auth = "Basic " + Buffer.from(`${apiKey}:`).toString("base64");
  const results: ChCompany[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const params = new URLSearchParams({
      ...query,
      company_status: "active",
      size: String(PAGE_SIZE),
      start_index: String(start),
    });
    const url = `${BASE}/advanced-search/companies?${params}`;
    // The key is not part of the cache descriptor, so it never reaches disk.
    const page = await cached(SOURCE, { method: "GET", url }, () =>
      fetchJson<ChSearchResponse>(url, { headers: { Authorization: auth } }).catch((err) => {
        // Advanced search answers 404 when a page has no results.
        if (err?.status === 404) return { hits: 0, items: [] } as ChSearchResponse;
        throw err;
      }),
    );
    const items = page.items ?? [];
    results.push(...items);
    const hits = page.hits ?? 0;
    if (items.length === 0 || start + items.length >= hits) break;
  }
  return results;
}

/**
 * Combine the SIC-code search and the name search into Marina records.
 * Records found only by SIC code are marked sic_only, which feeds the
 * "possible false positive" flag later.
 */
export function toMarinas(bySic: ChCompany[], byName: ChCompany[]): Marina[] {
  const nameNumbers = new Set(byName.map((c) => c.company_number));
  const seen = new Map<string, Marina>();
  for (const [list, fromSic] of [
    [byName, false],
    [bySic, true],
  ] as const) {
    for (const c of list) {
      if (seen.has(c.company_number)) continue;
      if (c.company_status && c.company_status !== "active") continue;
      if (!isUkAddress(c.registered_office_address)) continue;
      seen.set(c.company_number, {
        name: c.company_name,
        postcode: normalisePostcode(c.registered_office_address?.postal_code),
        address: formatAddress(c.registered_office_address),
        lat: null,
        lon: null,
        source: SOURCE,
        source_id: c.company_number,
        sic_only: fromSic && !nameNumbers.has(c.company_number),
      });
    }
  }
  return [...seen.values()];
}

export async function fetchCompaniesHouse(
  apiKey = process.env.COMPANIES_HOUSE_API_KEY,
): Promise<Marina[]> {
  if (!apiKey) throw new MissingApiKeyError();
  const bySic = await searchAll({ sic_codes: MARINA_SIC }, apiKey);
  const byName = await searchAll({ company_name_includes: "marina" }, apiKey);
  return toMarinas(bySic, byName);
}
