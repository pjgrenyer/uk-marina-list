# uk-marina-list
Compile a comprehensive list of UK marinas from Companies House, OpenStreetMap and trade bodies

The pipeline pulls marinas (businesses providing moorings on UK rivers, canals and coasts) from several sources, merges records that describe the same place, and marks each row with how far it can be trusted. Rows that need a human look also go into a separate review file.

The output is a best-effort list, not an authoritative register. Read [Scope and limitations](#scope-and-limitations) before relying on it.

## How the list is generated

`npm run pipeline` runs these stages in order. Each one reads the raw cache where it can, so a rerun is quick.

1. **Companies House.** Two advanced searches of active companies: SIC code 93290, and names containing "marina". Each search is split by incorporation date where the API's result limit would be exceeded. Results are kept only if the registered office is in the UK. Records found only by the SIC search are kept only if their name looks like a marina or mooring business.
2. **OpenStreetMap.** One Overpass query for `leisure=marina` inside the GB boundary.
3. **Trade bodies.** Any CSVs saved in `input/trade/`. Nothing is scraped.
4. **Geocode.** Companies House records have no coordinates, so each is located by its postcode using postcodes.io. Records that already have coordinates keep them.
5. **Build.** Records that describe the same marina are merged, every row gets a `confidence` value and any `flags`, and the results are written to `output/marinas.csv` (everything) and `output/review.csv` (rows that need a look).

Each stage's output is written to `output/stages/<name>.json`, so you can rerun from any stage.

**Last full run (2026-12-25):** Companies House 1,020 records, OpenStreetMap 1,008, trade bodies 0 (no CSVs saved yet). 1,009 of the Companies House records were located by postcode. The build produced 1,877 marinas, of which 60 are `confirmed`, and 1,826 rows went to the review file. Most rows come from a single source, so most need checking.

## Setup

You need Node 18 or later.

```sh
npm install
cp .env.example .env   # then add your Companies House key
```

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `COMPANIES_HOUSE_API_KEY` | For the Companies House stage | REST API key. Register an application at <https://developer.company-information.service.gov.uk/> and create a REST key. It is sent as HTTP basic auth (key as username, empty password). |
| `CACHE_DIR` | No | Raw response cache, default `cache/`. |
| `OUTPUT_DIR` | No | Output folder, default `output/`. |
| `TRADE_DIR` | No | Trade-body CSV folder, default `input/trade/`. |
| `OVERPASS_URL` | No | Overpass endpoint, default `https://overpass-api.de/api/interpreter`. |
| `POSTCODES_IO_URL` | No | postcodes.io bulk endpoint, default `https://api.postcodes.io/postcodes`. |

Variables are read from `.env` in the project root if it exists; anything already set in the environment wins. `.env` is git-ignored, so the key never goes into the repository.

## Sources

| Source | Label | How |
| --- | --- | --- |
| **Companies House** | `companies-house` | Advanced search, active companies only, run twice: by SIC code 93290 and by `company_name_includes=marina`. Only UK registered offices are kept. The search returns at most 10,000 results per query, so the incorporation date range (from 1800 to today) is split in half wherever a window holds more. A SIC-only match is kept only if its name contains a marina-like word (marina, harbour, yacht, boat, mooring, pontoon, wharf, quay, waterside, boatyard, dock, basin). |
| **OpenStreetMap** | `osm` | One Overpass query for every `leisure=marina` node, way and relation inside the GB boundary, with `out center` so polygons get a point. |
| **Trade and membership bodies** | from file name | Hand-saved CSVs in `input/trade/` (British Marine Find A Member, RYA, The Green Blue, Canal & River Trust, or anything else). These sites are not scraped. |

### Trade-body CSV format

Save one CSV per body in `input/trade/`. The file name becomes the source label: `input/trade/british-marine.csv` gives `british-marine`, `RYA Marinas.csv` gives `rya-marinas`. The folder can be empty; the stage then contributes nothing.

Each file needs a header row. Columns can be in any order, names are case-insensitive, and anything else is ignored.

| Column | Required | Notes |
| --- | --- | --- |
| `name` | Yes | Rows with an empty name are skipped. |
| `address` | No | Free text. |
| `postcode` | No | Normalised on load; used to geocode rows without coordinates. |
| `lat`, `lon` | No | Decimal degrees (WGS84). |
| `source_id` | No | The body's own identifier. Defaults to `row-N`, the data row number. |

```csv
name,address,postcode,lat,lon,source_id
Port Solent Marina,"South Lockside, Portsmouth",PO6 4TJ,50.8425,-1.0995,
```

CSVs in `input/trade/` are git-ignored, so saved member lists stay local.

## Running

The whole pipeline, start to finish:

```sh
npm run pipeline
```

Without a Companies House key the pipeline reports that the stage was skipped and carries on with the other sources. Each stage can also be run on its own; it writes its result to `output/stages/<name>.json` for the next stage to pick up.

| Command | Does |
| --- | --- |
| `npm run fetch:companies-house` | Fetch both Companies House searches → `output/stages/companies-house.json`. Fails if the key is missing. |
| `npm run fetch:osm` | Fetch OSM marinas → `output/stages/osm.json`. |
| `npm run fetch:trade` | Load `input/trade/*.csv` → `output/stages/trade.json`. |
| `npm run geocode` | Combine the three source files and fill missing coordinates from postcodes via postcodes.io → `output/stages/geocoded.json`. A source whose stage hasn't been run is skipped with a warning. |
| `npm run build` | Match, merge and flag the geocoded records, then write `output/marinas.csv` and `output/review.csv`. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Unit tests (Node's built-in test runner). |

## How records are matched

Names are normalised for matching only: lowercased, punctuation stripped, whitespace collapsed and trailing company suffixes (`ltd`, `limited`, `plc`, `llp` and a few more) dropped. Output keeps the original name. Postcodes are uppercased with a single space before the last three characters.

Two records are the same marina when their names are similar **and** they are within 300 m of each other (haversine) or share a postcode. Names are similar when, ignoring generic words such as "marina", one name's words are all in the other's, or the two overlap by at least half. Matches are transitive. Records are bucketed into a coarse lat/lon grid, so only neighbours are compared.

When members disagree, the merged row takes its name from a trade body, then OSM, then Companies House; its coordinates from OSM, then a trade body, then Companies House; and its address and postcode from a trade body, then Companies House, then OSM. Bear in mind that a Companies House postcode is the registered office, which may be an accountant miles from the water, so those records often won't match on location.

## Output

`output/marinas.csv` has every merged row. `output/review.csv` has the rows that need checking: every `unverified` row (which includes every unmatched one) and every `possible false positive`. Both have a header row and RFC 4180 quoting.

| Column | Contents |
| --- | --- |
| `name`, `address`, `postcode`, `lat`, `lon` | Chosen as described above. Empty when no source had a value. |
| `sources` | Distinct source labels, semicolon-separated. |
| `source_ids` | `source:id` for every contributing record, semicolon-separated (Companies House number, OSM `type/id`, trade `source_id`). |
| `source_count` | Number of distinct sources. |
| `confidence` | `confirmed` or `unverified`. |
| `flags` | Zero or more of the flags below, semicolon-separated. |

The rules live in `flagsFor()` in `src/merge.ts`:

| Value | Column | Rule |
| --- | --- | --- |
| `confirmed` | `confidence` | Two or more **distinct** sources contributed to the row. |
| `unverified` | `confidence` | Only one source contributed (two OSM objects for the same marina still count as one source). |
| `possible false positive` | `flags` | A contributing Companies House record came only from the SIC 93290 search and its name does not contain "marina". SIC 93290 covers all sorts of recreation businesses. This can sit alongside either confidence value. |
| `unmatched` | `flags` | The row is a single record that matched nothing. |
| `no location` | `flags` | No source gave coordinates and the postcode didn't geocode. |

## Scope and limitations

**What the list is.** A machine-built list of businesses that operate marinas or moorings, drawn from public registers, community mapping and any trade-body lists you add. It is meant as a starting point for research and outreach, not as a complete or verified register.

**Geographic scope.**
- OpenStreetMap is limited to the GB boundary (England, Scotland and Wales). Northern Ireland marinas only appear if Companies House lists them.
- Companies House includes any UK registered office, so it can include Northern Ireland companies. Its UK filter also accepts a missing country when the postcode is UK-shaped.
- Anything outside the UK is excluded from Companies House results.

**Companies House.**
- Only companies that are registered there. Councils, harbour authorities, Canal & River Trust, community trusts, sole traders and partnerships are missing unless they show up in OpenStreetMap or a trade list.
- A company's registered office is often an accountant's or a head office, not the marina. Location matching against other sources will miss many of these records, and the postcode used for geocoding is the registered office, not the water.
- Coverage depends on the company's SIC codes, which the company declares itself. A marina registered under another code and without "marina" in its name is missed.
- SIC 93290 covers all sorts of amusement and recreation businesses. The name filter for SIC-only matches removes many of them, but it also removes marinas whose names have none of the marina-like words (for example, a plain surname or place name). I haven't measured how many marinas that drops.
- The search is split by incorporation date. Companies without an incorporation date may not be returned. I haven't checked how many there are.
- Only active companies are included, so recently dissolved marinas are excluded.

**OpenStreetMap.**
- Coverage is community-maintained and uneven. Some marinas are missing, some are out of date, and many have no operator or name.
- The same marina can appear as several objects, for example a basin and its pontoons. Deduplication merges objects that are close and similarly named, but it can also miss duplicates or merge different sites.

**Trade and membership bodies.** Only the lists you save in `input/trade/` are used, and none were saved for the last run. Membership lists cover only members. Nothing is scraped, and each body's terms still apply to whatever you save.

**Matching and flags.** Matching is heuristic. Name similarity and the 300 m radius can merge two distinct marinas on one site, and can miss the same marina when its names differ a lot across sources. The `confirmed` flag only means two sources agree. It doesn't mean the details are current.

**Geocoding.** Postcode-level coordinates are approximate. A postcode can cover a large area and a marina can sit several hundred metres from its postcode point. Records with no postcode stay without a location.

**Freshness.** The list is a snapshot. Marinas open, close and change operators, and the raw caches are not refreshed automatically. Rerun the affected stages to update it.

**Licensing.** OpenStreetMap data is © OpenStreetMap contributors and is licensed under the Open Database Licence (ODbL), so anything you publish that is derived from it needs OSM attribution and must follow the ODbL share-alike terms. Companies House data is published under the Open Government Licence. Check the terms of any trade-body list before you share it.

**Not checked.** The live Companies House and postcodes.io calls ran successfully on the last run, but the pipeline has not been checked against an independent list of UK marinas, so the completeness and accuracy of the output are unmeasured.

## Caching and rerunning

Every raw API response is stored as JSON under `cache/<source>/<hash>.json`, where the hash is of the request (method, URL and body). Before making a request the pipeline checks for that file, so a rerun with a warm cache makes no HTTP requests at all. The Companies House key is never part of the cached request.

For postcodes.io, all cached bulk responses are read into one index first, so a postcode that has been looked up once (found or not) is never requested again, even when new postcodes shift the batches.

To refresh a source, delete its folder (for example `rm -rf cache/osm`) and rerun. `cache/` and `output/` are git-ignored.
