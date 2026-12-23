# uk-marina-list
Compile a comprehensive list of UK marinas from Companies House, OpenStreetMap and trade bodies

The pipeline pulls marinas (businesses providing moorings on UK rivers, canals and coasts) from several sources, merges records that describe the same place, and marks each row with how far it can be trusted. Rows that need a human look also go into a separate review file.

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
| **Companies House** | `companies-house` | Advanced search, active companies only, run twice: by SIC code 93290 and by `company_name_includes=marina`. Only UK registered offices are kept. |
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

## Caching and rerunning

Every raw API response is stored as JSON under `cache/<source>/<hash>.json`, where the hash is of the request (method, URL and body). Before making a request the pipeline checks for that file, so a rerun with a warm cache makes no HTTP requests at all. The Companies House key is never part of the cached request.

For postcodes.io, all cached bulk responses are read into one index first, so a postcode that has been looked up once (found or not) is never requested again, even when new postcodes shift the batches.

To refresh a source, delete its folder (for example `rm -rf cache/osm`) and rerun. `cache/` and `output/` are git-ignored.
