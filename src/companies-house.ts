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

export interface ChSearchResponse {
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

/**
 * Advanced search stops paging at this many results: a request at offset
 * 10000 returns HTTP 500. Larger result sets must be split into date windows.
 */
export const MAX_RESULTS = 10000;
const EARLIEST_INCORPORATION = new Date("1800-01-01T00:00:00Z");
const DAY_MS = 86_400_000;

/** An inclusive range of incorporation dates, in UTC. */
export interface DateWindow {
  from: Date;
  to: Date;
}

/** Fetches one page of an advanced search for one date window. */
export type PageFetcher = (query: ChQuery, win: DateWindow, start: number) => Promise<ChSearchResponse>;

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Real page fetcher: cached per page, key kept out of the cache descriptor. */
export function makePageFetcher(apiKey: string): PageFetcher {
  const auth = "Basic " + Buffer.from(`${apiKey}:`).toString("base64");
  return (query, win, start) => {
    const params = new URLSearchParams({
      ...query,
      company_status: "active",
      incorporated_from: isoDay(win.from),
      incorporated_to: isoDay(win.to),
      size: String(PAGE_SIZE),
      start_index: String(start),
    });
    const url = `${BASE}/advanced-search/companies?${params}`;
    return cached(SOURCE, { method: "GET", url }, () =>
      fetchJson<ChSearchResponse>(url, { headers: { Authorization: auth } }).catch((err) => {
        // Advanced search answers 404 when a page has no results.
        if (err?.status === 404) return { hits: 0, items: [] } as ChSearchResponse;
        throw err;
      }),
    );
  };
}

/**
 * Fetch every active company matching one query, splitting the incorporation
 * date range in half wherever a window holds more than MAX_RESULTS.
 */
export async function searchAll(
  query: ChQuery,
  apiKey: string,
  fetchPage: PageFetcher = makePageFetcher(apiKey),
  today = new Date(),
): Promise<ChCompany[]> {
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return searchWindow(query, { from: EARLIEST_INCORPORATION, to: todayUtc }, fetchPage);
}

export async function searchWindow(
  query: ChQuery,
  win: DateWindow,
  fetchPage: PageFetcher,
): Promise<ChCompany[]> {
  const first = await fetchPage(query, win, 0);
  const hits = first.hits ?? 0;
  if (hits > MAX_RESULTS) {
    const span = (win.to.getTime() - win.from.getTime()) / DAY_MS;
    if (span < 1) {
      throw new Error(
        `Companies House returned ${hits} results for ${JSON.stringify(query)} on ${isoDay(win.from)}, ` +
          `more than the API pages through, and the window cannot be split further`,
      );
    }
    // Two non-overlapping halves: [from, mid] and [mid + 1 day, to].
    const mid = new Date(win.from.getTime() + Math.floor(span / 2) * DAY_MS);
    const restart = new Date(mid.getTime() + DAY_MS);
    return [
      ...(await searchWindow(query, { from: win.from, to: mid }, fetchPage)),
      ...(await searchWindow(query, { from: restart, to: win.to }, fetchPage)),
    ];
  }
  return collectPages(query, win, first, fetchPage);
}

async function collectPages(
  query: ChQuery,
  win: DateWindow,
  first: ChSearchResponse,
  fetchPage: PageFetcher,
): Promise<ChCompany[]> {
  const results: ChCompany[] = [];
  let page = first;
  for (let start = 0; ; start += PAGE_SIZE) {
    if (start > 0) page = await fetchPage(query, win, start);
    const items = page.items ?? [];
    results.push(...items);
    const hits = page.hits ?? 0;
    if (items.length === 0 || start + items.length >= hits) break;
  }
  return results;
}

/**
 * Names that suggest a marina or mooring business. SIC 93290 covers many
 * unrelated amusement businesses, so a SIC-only match is kept only if its
 * name also looks like a marina.
 */
const MARINA_NAME = /marina|harbou?r|yacht|boat|mooring|pontoon|wharf|quay|waterside|boatyard|\bdocks?\b|basin/i;

/**
 * Combine the SIC-code search and the name search into Marina records.
 * Records found only by SIC code are kept only when their name looks like a
 * marina, and are marked sic_only, which feeds the "possible false positive" flag.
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
      const sicOnly = fromSic && !nameNumbers.has(c.company_number);
      if (sicOnly && !MARINA_NAME.test(c.company_name)) continue;
      seen.set(c.company_number, {
        name: c.company_name,
        postcode: normalisePostcode(c.registered_office_address?.postal_code),
        address: formatAddress(c.registered_office_address),
        lat: null,
        lon: null,
        source: SOURCE,
        source_id: c.company_number,
        sic_only: sicOnly,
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
