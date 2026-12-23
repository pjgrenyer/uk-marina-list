import { cached } from "./cache.ts";
import { fetchJson } from "./http.ts";
import { normalisePostcode } from "./normalise.ts";
import type { Marina } from "./types.ts";

export const SOURCE = "osm";
/** Resolved per call, since .env is loaded after the modules are imported. */
export const overpassUrl = (): string =>
  process.env.OVERPASS_URL ?? "https://overpass-api.de/api/interpreter";

/**
 * Every leisure=marina node, way and relation inside the UK national
 * boundary. `out center` gives ways and relations a centre point.
 */
export const QUERY = `[out:json][timeout:300];
area["ISO3166-1"="GB"][admin_level=2]->.uk;
(
  node["leisure"="marina"](area.uk);
  way["leisure"="marina"](area.uk);
  relation["leisure"="marina"](area.uk);
);
out center tags;`;

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements?: OsmElement[];
}

export function formatOsmAddress(tags: Record<string, string>): string {
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  return [tags["addr:housename"], street, tags["addr:city"] ?? tags["addr:place"]]
    .filter((p): p is string => !!p)
    .join(", ");
}

export function elementToMarina(el: OsmElement): Marina {
  const tags = el.tags ?? {};
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  return {
    name: tags.name ?? tags.operator ?? "",
    postcode: normalisePostcode(tags["addr:postcode"]),
    address: formatOsmAddress(tags),
    lat,
    lon,
    source: SOURCE,
    source_id: `${el.type}/${el.id}`,
  };
}

export async function fetchOsm(): Promise<Marina[]> {
  const body = new URLSearchParams({ data: QUERY }).toString();
  const res = await cached(SOURCE, { method: "POST", url: overpassUrl(), body }, () =>
    fetchJson<OverpassResponse>(overpassUrl(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "marina-list-pipeline/0.1",
      },
      body,
    }),
  );
  return (res.elements ?? []).map(elementToMarina);
}
