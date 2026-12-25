/** A single marina record as produced by one source. */
export interface Marina {
  /** Name as given by the source (kept for output). */
  name: string;
  /** Postcode as given or normalised; empty string when unknown. */
  postcode: string;
  /** Free-text address; empty string when unknown. */
  address: string;
  lat: number | null;
  lon: number | null;
  /** Source label, e.g. "companies-house", "osm", "british-marine". */
  source: string;
  /** Identifier within that source (company number, OSM id, ...). */
  source_id: string;
  /**
   * Companies House only: true when the record came from the SIC code
   * search and not from the name search. Used for the false-positive flag.
   */
  sic_only?: boolean;
}

export type Confidence = "confirmed" | "unverified";

/** A merged row: one or more source records judged to be the same marina. */
export interface MergedMarina {
  name: string;
  postcode: string;
  address: string;
  lat: number | null;
  lon: number | null;
  /** Distinct source labels, in first-seen order. */
  sources: string[];
  /** "source:source_id" for each contributing record. */
  source_ids: string[];
  confidence: Confidence;
  flags: string[];
  /** The contributing records, for traceability. */
  members: Marina[];
}
