import { normaliseName } from "./normalise.ts";
import type { Confidence, Marina, MergedMarina } from "./types.ts";

/** Records further apart than this are never merged on location. */
export const MATCH_DISTANCE_M = 300;

export const FLAG_POSSIBLE_FALSE_POSITIVE = "possible false positive";
export const FLAG_UNMATCHED = "unmatched";
export const FLAG_NO_LOCATION = "no location";

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres. */
export function haversineMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Words too generic to tell two marinas apart. */
const GENERIC = new Set(["the", "and", "of", "at", "on", "marina", "marinas", "mooring", "moorings"]);

function coreTokens(name: string): Set<string> {
  return new Set(
    normaliseName(name)
      .split(" ")
      .filter((w) => w && !GENERIC.has(w)),
  );
}

/**
 * Two names are similar when, after normalisation and dropping generic
 * words like "marina", one name's words are all contained in the other's,
 * or the two word sets overlap by at least half (Jaccard >= 0.5). Names
 * with no distinctive words never match.
 */
export function namesSimilar(a: string, b: string): boolean {
  const ta = coreTokens(a);
  const tb = coreTokens(b);
  if (ta.size === 0 || tb.size === 0) return false;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  if (shared === Math.min(ta.size, tb.size)) return true;
  return shared / (ta.size + tb.size - shared) >= 0.5;
}

class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]!]!;
      i = this.parent[i]!;
    }
    return i;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[Math.max(ra, rb)] = Math.min(ra, rb);
  }
}

/**
 * Grid cells of 0.01 degrees: about 1.1 km north-south and at least 0.6 km
 * east-west across the UK, so any pair within 300 m is in the same or an
 * adjacent cell.
 */
const CELL_DEG = 0.01;
const cellKey = (x: number, y: number) => `${x}:${y}`;

/**
 * Group records that are the same marina. Two records are linked when
 * their names are similar and either they are within MATCH_DISTANCE_M of
 * each other or they share a postcode. Links are transitive.
 */
export function cluster(records: Marina[]): Marina[][] {
  const uf = new UnionFind(records.length);
  const grid = new Map<string, number[]>();
  const byPostcode = new Map<string, number[]>();
  records.forEach((r, i) => {
    if (r.lat !== null && r.lon !== null) {
      const key = cellKey(Math.floor(r.lat / CELL_DEG), Math.floor(r.lon / CELL_DEG));
      (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
    }
    if (r.postcode) (byPostcode.get(r.postcode) ?? byPostcode.set(r.postcode, []).get(r.postcode)!).push(i);
  });

  records.forEach((r, i) => {
    if (r.lat === null || r.lon === null) return;
    const cx = Math.floor(r.lat / CELL_DEG);
    const cy = Math.floor(r.lon / CELL_DEG);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
          if (j <= i) continue;
          const o = records[j]!;
          if (
            haversineMetres(r.lat, r.lon, o.lat!, o.lon!) <= MATCH_DISTANCE_M &&
            namesSimilar(r.name, o.name)
          ) {
            uf.union(i, j);
          }
        }
      }
    }
  });
  for (const idxs of byPostcode.values()) {
    for (let a = 0; a < idxs.length; a++) {
      for (let b = a + 1; b < idxs.length; b++) {
        if (namesSimilar(records[idxs[a]!]!.name, records[idxs[b]!]!.name)) uf.union(idxs[a]!, idxs[b]!);
      }
    }
  }

  const groups = new Map<number, Marina[]>();
  records.forEach((r, i) => {
    const root = uf.find(i);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(r);
  });
  return [...groups.values()];
}

/**
 * Per-field source preference when members disagree. Trade bodies and OSM
 * describe the marina itself; Companies House gives the registered office,
 * which may be an accountant's address, so it comes last for location.
 */
const rank = (prefs: string[]) => (source: string) => {
  const i = prefs.indexOf(source);
  return i === -1 ? prefs.indexOf("*") : i;
};
const NAME_PREF = rank(["*", "osm", "companies-house"]);
const LOCATION_PREF = rank(["osm", "*", "companies-house"]);
const ADDRESS_PREF = rank(["*", "companies-house", "osm"]);

function pick<T>(members: Marina[], pref: (s: string) => number, get: (m: Marina) => T | null | ""): T | null {
  const sorted = [...members].sort((a, b) => pref(a.source) - pref(b.source));
  for (const m of sorted) {
    const v = get(m);
    if (v !== null && v !== "") return v;
  }
  return null;
}

/**
 * Flag rules, applied to every merged row:
 * - confidence is "confirmed" when two or more distinct sources contributed,
 *   otherwise "unverified".
 * - "possible false positive": a contributing Companies House record was
 *   found only by the SIC 93290 search and its name does not contain
 *   "marina".
 * - "unmatched": the row is a single source record that matched nothing.
 * - "no location": the row has no coordinates.
 */
export function flagsFor(members: Marina[], hasLocation: boolean): { confidence: Confidence; flags: string[] } {
  const distinct = new Set(members.map((m) => m.source));
  const confidence: Confidence = distinct.size >= 2 ? "confirmed" : "unverified";
  const flags: string[] = [];
  if (members.some((m) => m.source === "companies-house" && m.sic_only && !/marina/i.test(m.name))) {
    flags.push(FLAG_POSSIBLE_FALSE_POSITIVE);
  }
  if (members.length === 1) flags.push(FLAG_UNMATCHED);
  if (!hasLocation) flags.push(FLAG_NO_LOCATION);
  return { confidence, flags };
}

export function mergeGroup(members: Marina[]): MergedMarina {
  const loc = pick(members, LOCATION_PREF, (m) =>
    m.lat !== null && m.lon !== null ? { lat: m.lat, lon: m.lon } : null,
  );
  const { confidence, flags } = flagsFor(members, loc !== null);
  return {
    name: pick(members, NAME_PREF, (m) => m.name) ?? "",
    postcode: pick(members, ADDRESS_PREF, (m) => m.postcode) ?? "",
    address: pick(members, ADDRESS_PREF, (m) => m.address) ?? "",
    lat: loc?.lat ?? null,
    lon: loc?.lon ?? null,
    sources: [...new Set(members.map((m) => m.source))],
    source_ids: members.map((m) => `${m.source}:${m.source_id}`),
    confidence,
    flags,
    members,
  };
}

/** Cluster, merge and flag. Rows are sorted by name for stable output. */
export function merge(records: Marina[]): MergedMarina[] {
  return cluster(records)
    .map(mergeGroup)
    .sort((a, b) => a.name.localeCompare(b.name) || a.source_ids[0]!.localeCompare(b.source_ids[0]!));
}

/** Rows that need a human look: unverified ones and possible false positives. */
export function needsReview(row: MergedMarina): boolean {
  return row.confidence === "unverified" || row.flags.includes(FLAG_POSSIBLE_FALSE_POSITIVE);
}
