import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCsv, formatCsvField, parseCsv } from "./csv.ts";

test("formatCsvField quotes only when needed and doubles quotes", () => {
  assert.equal(formatCsvField("plain"), "plain");
  assert.equal(formatCsvField("a,b"), '"a,b"');
  assert.equal(formatCsvField('say "hi"'), '"say ""hi"""');
  assert.equal(formatCsvField("two\nlines"), '"two\nlines"');
  assert.equal(formatCsvField(null), "");
  assert.equal(formatCsvField(50.5), "50.5");
});

test("formatCsv writes a header and CRLF line endings", () => {
  assert.equal(formatCsv(["a", "b"], [[1, "x,y"]]), 'a,b\r\n1,"x,y"\r\n');
});

test("parseCsv round-trips formatCsv output", () => {
  const rows = [
    ["name", "address"],
    ['The "Quay"', "1 High St, Town"],
    ["multi", "line\none"],
    ["", ""],
  ];
  assert.deepEqual(parseCsv(formatCsv(rows[0]!, rows.slice(1))), rows);
});

test("parseCsv handles LF endings, BOM and a missing final newline", () => {
  assert.deepEqual(parseCsv("\ufeffa,b\n1,2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});
