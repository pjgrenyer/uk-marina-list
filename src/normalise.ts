/**
 * Normalise a UK postcode: uppercase, strip spaces, then put a single space
 * before the final three characters (the inward code). Returns "" for
 * empty input. Input that is too short to split is returned uppercased and
 * without spaces.
 */
export function normalisePostcode(raw: string | null | undefined): string {
  if (!raw) return "";
  const compact = raw.toUpperCase().replace(/\s+/g, "");
  if (compact.length < 5) return compact;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

/** Company-type suffixes dropped from names when matching. */
const SUFFIXES = new Set([
  "ltd",
  "limited",
  "plc",
  "llp",
  "lp",
  "co",
  "company",
  "cic",
  "uk",
]);

/**
 * Normalise a name for matching only (never for output): lowercase, turn
 * "&" into "and", strip punctuation, collapse whitespace, and drop trailing
 * company-type suffixes such as "ltd", "limited", "plc", "llp".
 */
export function normaliseName(raw: string | null | undefined): string {
  if (!raw) return "";
  const words = raw
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0);
  while (words.length > 1 && SUFFIXES.has(words[words.length - 1]!)) {
    words.pop();
  }
  return words.join(" ");
}
