// Phase 3's pieces on their own: reading OpenCitations' list, placing
// citations around a retraction, and the setting that turns it all off.
import { test } from "node:test";
import assert from "node:assert/strict";
import { citingByYear, noticeOf, sortCitations, splitAround } from "../server/services/citing.js";
import { citationsUrl, citingSettings, parseCitations, periodOf, yearOn, type Citation } from "../server/services/opencitations.js";
import { toWork } from "../server/services/works.js";
import { summarize } from "../ui/shared/utils/summary.js";
import { citationRows, retraction, work } from "./helpers/harness.js";

const cite = (date: string, doi: string | null = "10.1/x"): Citation => ({ doi, ids: [], date, journal_self: false, author_self: false });

test("OpenCitations' rows are read: the DOI in lower case, other identifiers kept, OMIDs dropped, odd dates left out", () => {
  const rows = citationRows("10.1/cited", [["10.5555/ABC", "2021-04-02", true], ["pmid:123", "2019"]]);
  (rows[1] as Record<string, unknown>).creation = "sometime";
  const out = parseCitations([...rows, { oci: "no citing field" }, null]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { doi: "10.5555/abc", ids: ["openalex:W0"], date: "2021-04-02", journal_self: false, author_self: true });
  assert.deepEqual(out[1], { doi: null, ids: ["pmid:123", "openalex:W1"], date: "", journal_self: false, author_self: false });
  assert.throws(() => parseCitations({ error: "x" }));
});

test("a DOI's address keeps its slashes and brackets, in lower case", () => {
  assert.equal(citationsUrl("10.1016/S0140-6736(97)11096-0"), "https://api.opencitations.net/index/v2/citations/doi:10.1016/s0140-6736(97)11096-0");
  assert.equal(citationsUrl("10.1/a#b?c"), "https://api.opencitations.net/index/v2/citations/doi:10.1/a%23b%3Fc");
});

test("a citation is placed against a notice only as far as both dates are known", () => {
  assert.equal(periodOf("2009-12-31", "2010-02-06"), "before");
  assert.equal(periodOf("2010-03", "2010-02-06"), "after");
  assert.equal(periodOf("2010-02", "2010-02-06"), "unclear");
  assert.equal(periodOf("2010", "2010-02-06"), "unclear");
  assert.equal(periodOf("2011", "2010-02-06"), "after");
  assert.equal(periodOf("2010-02-06", "2010-02-06"), "unclear");
  assert.equal(periodOf("", "2010-02-06"), null);
  assert.equal(yearOn("2010-02-06"), "2011-02-06");
});

test("citations are split around a notice, with those a year or more after counted apart", () => {
  const notice = { level: "retracted" as const, label: "Retraction", date: "2010-02-06", doi: "10.1/notice" };
  const split = splitAround([cite("2009-05-01"), cite("2010"), cite("2010-03"), cite("2011-02-06"), cite("2012-06-01"), cite("")], notice);
  assert.deepEqual(
    { before: split.before, after: split.after, unclear: split.unclear, undated: split.undated, a_year_on: split.a_year_on },
    { before: 1, after: 3, unclear: 1, undated: 1, a_year_on: 1 },
  );
});

test("the notice to split around: the first retraction, else the first expression of concern, else none", () => {
  const concern = { DOI: "10.1/eoc", type: "expression_of_concern", label: "Expression of concern", source: "publisher", updated: { "date-parts": [[2008, 1, 1]] } };
  const both = toWork(work(1, { "updated-by": [concern, retraction("10.1/r2", "publisher", [2012, 1, 1]), retraction("10.1/r1", "retraction-watch", [2010, 2, 6])] }));
  assert.deepEqual(noticeOf(both), { level: "retracted", label: "Retraction", date: "2010-02-06", doi: "10.1/r1" });
  assert.equal(noticeOf(toWork(work(2, { "updated-by": [concern] })))?.level, "concern");
  assert.equal(noticeOf(toWork(work(3))), null);
});

test("years run from the first to the last, gaps counted as none; undated left out", () => {
  assert.deepEqual(citingByYear([cite("2018-01"), cite("2020"), cite("2020-05-05"), cite("")]).map(v => [v.value, v.count]), [["2018", 1], ["2019", 0], ["2020", 2]]);
  assert.deepEqual(citingByYear([cite("")]), []);
});

test("newest or oldest first, undated last either way", () => {
  const list = [cite("2015"), cite(""), cite("2021-01-01"), cite("2015-06")];
  assert.deepEqual(sortCitations(list, "newest").map(c => c.date), ["2021-01-01", "2015-06", "2015", ""]);
  assert.deepEqual(sortCitations(list, "oldest").map(c => c.date), ["2015", "2015-06", "2021-01-01", ""]);
});

test("CITING_WORKS turns citing works off; anything but on or off is said and ignored", () => {
  assert.deepEqual(citingSettings({}), { enabled: true, warning: null });
  assert.deepEqual(citingSettings({ CITING_WORKS: " OFF " }), { enabled: false, warning: null });
  const odd = citingSettings({ CITING_WORKS: "no" });
  assert.equal(odd.enabled, true);
  assert.match(odd.warning ?? "", /CITING_WORKS is "no"/);
});

test("the folded label names the work, the count after a retraction, and the retraction", () => {
  const w = toWork(work(1, { "updated-by": [retraction("10.1/r", "publisher", [2010, 2, 6])] }));
  const s = summarize("crossref_citing_works", {
    work: w, total: 2356, notice: { level: "retracted", after: 1012 }, period: "after",
  });
  assert.match(s.title, /^Citing: “Example work 1”/);
  assert.deepEqual(s.facts, ["2,356 citing works", "1,012 after the retraction", "showing those after"]);
  assert.equal(s.alerts[0]?.tone, "bad");
});
