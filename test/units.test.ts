// The pure parts of the server: reading DOIs, text, dates, notices, licences
// and works, writing RIS and BibTeX, building searches, ranking names, and
// reading Crossref's rate limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { failureDetail, kindOfPool, readLimit, retryWait, throttle } from "../server/services/client.js";
import { styleId, suggestStyles, tidyRuns } from "../server/services/citations.js";
import { dateString, publicationDate } from "../server/services/dates.js";
import { doiUrl, normalizeDoi, withoutTrailingPunctuation } from "../server/services/dois.js";
import { asciiWord, baseKey, bibtexKeys, dedupe, bibtexVerbatim, protectCase, texEscape, toBibtex, toRis, warningNote } from "../server/services/export.js";
import { licenceLabel, openLicence, readLicences } from "../server/services/licences.js";
import { funderId, nameKey, nameRank, normalizeIssn } from "../server/services/registry.js";
import { pageWindow, searchParams } from "../server/services/search.js";
import { abstractText, citationRuns, cut, plainText, runsText } from "../server/services/text.js";
import { readUpdates, worstLevel } from "../server/services/updates.js";
import { boundedList, doiOf, relationsOf, toWork, toWorkDetail, typeLabel } from "../server/services/works.js";
import { referenceText } from "../server/tools/references.js";
import { YearSchema } from "../server/tools/schemas.js";
import { retraction, work } from "./helpers/harness.js";

// ---------- DOIs ----------

test("a DOI is read from the forms people paste", () => {
  for (const given of ["10.1038/nature14539", " https://doi.org/10.1038/nature14539 ", "http://dx.doi.org/10.1038/nature14539", "doi:10.1038/nature14539", "DOI: 10.1038/nature14539", "https://doi.org/10.1038%2Fnature14539"]) {
    assert.equal(normalizeDoi(given), "10.1038/nature14539", given);
  }
  for (const not of ["", "nature14539", "10.12/short", "https://example.org/10.1038/nature14539"]) assert.equal(normalizeDoi(not), null, not);
});

test("punctuation from the end of a sentence comes off, but brackets that belong to the DOI stay", () => {
  assert.equal(withoutTrailingPunctuation("10.1038/nature14539."), "10.1038/nature14539");
  assert.equal(withoutTrailingPunctuation("10.1038/nature14539)."), "10.1038/nature14539");
  assert.equal(withoutTrailingPunctuation("10.1002/(SICI)1097-0258(19980815)17:15<1661::AID-SIM968>3.0.CO;2-2"), null);
  assert.equal(withoutTrailingPunctuation("10.1016/S0140-6736(20)30183-5"), null, "a balanced bracket is part of the DOI");
  assert.equal(withoutTrailingPunctuation("10.1038/nature14539"), null, "nothing to take off");
  assert.equal(withoutTrailingPunctuation("10.1234/."), null, "nothing would be left");
});

test("a DOI's link encodes what would break an address, and keeps the slash", () => {
  assert.equal(doiUrl("10.1038/nature14539"), "https://doi.org/10.1038/nature14539");
  assert.equal(doiUrl("10.1002/(SICI)1097<1661::AID>3.0.CO;2-2"), "https://doi.org/10.1002/(SICI)1097%3C1661::AID%3E3.0.CO;2-2");
  assert.equal(doiUrl("10.1234/a#b?c d"), "https://doi.org/10.1234/a%23b%3Fc%20d");
});

// ---------- Text ----------

test("markup and entities come out of titles; abstracts keep their paragraphs and lose the heading", () => {
  assert.equal(plainText("The <i>E. coli</i> genome &amp; its <sub>2</sub> parts"), "The E. coli genome & its 2 parts");
  assert.equal(abstractText("<jats:title>Abstract</jats:title><jats:p>First.</jats:p><jats:p>Second &#x2013; more.</jats:p>"), "First.\n\nSecond – more.");
  // Encoded twice, as some publishers deposit them
  assert.equal(abstractText("&lt;p&gt;First, p&amp;gt;0.05.&lt;/p&gt;&lt;p&gt;Second.&lt;/p&gt;"), "First, p>0.05.\n\nSecond.");
  assert.equal(plainText("&lt;i&gt;E. coli&lt;/i&gt; &amp;amp; p &lt; 0.05 or a&lt;b and c&gt;d"), "E. coli & p < 0.05 or a<b and c>d");
  assert.deepEqual(cut("one two three four", 9), { text: "one two…", cut: true });
  assert.deepEqual(cut("short", 9), { text: "short", cut: false });
});

test("a formatted citation keeps its italics and nothing else of the markup", () => {
  const runs = citationRuns('LeCun, Y. (2015). Deep learning. <i>Nature</i>, <i>521</i>(7553), 436&#8211;444. <script>x</script><a href="x">link</a>');
  assert.equal(runsText(runs), "LeCun, Y. (2015). Deep learning. Nature, 521(7553), 436–444. xlink");
  assert.deepEqual(runs.filter(r => r.italic).map(r => r.text), ["Nature", "521"]);
});

test("an empty editor in a citation is tidied away; other text is left as it is", () => {
  const tidy = tidyRuns([{ text: "“Deep Learning.” " }, { text: "Nature", italic: true }, { text: ", edited by , vol. 521" }]);
  assert.equal(runsText(tidy), "“Deep Learning.” Nature, vol. 521");
  assert.equal(runsText(tidyRuns([{ text: "Ed. by J. Smith, vol. 2" }])), "Ed. by J. Smith, vol. 2");
});

// ---------- Dates ----------

test("dates are as precise as Crossref knows them", () => {
  assert.equal(dateString([[2015, 5, 28]]), "2015-05-28");
  assert.equal(dateString([[2015, 5]]), "2015-05");
  assert.equal(dateString([[2015, null, 3]]), "2015");
  assert.equal(dateString([[null]]), null);
  assert.equal(publicationDate({ issued: { "date-parts": [[2019]] }, "published-online": { "date-parts": [[2018, 12, 1]] } }), "2018-12-01");
  assert.equal(publicationDate({ created: { "date-parts": [[2020, 1, 1]] } }), null, "registration is not publication");
});

// ---------- Retractions and corrections ----------

test("a notice recorded by the publisher and by Retraction Watch is one notice with both sources", () => {
  const updates = readUpdates([
    retraction("10.1/notice", "retraction-watch", [2021, 2, 1]),
    retraction("10.1/NOTICE", "publisher", [2021, 1, 15]),
    { DOI: "10.1/fix", type: "correction", source: "publisher", updated: { "date-parts": [[2019, 3, 1]] } },
    { DOI: "10.1/eoc", type: "Expression_of_Concern", source: "publisher", updated: { "date-parts": [[2020, 3, 1]] } },
    { DOI: "10.1/old", type: "retration", source: "publisher" },
  ]);
  assert.equal(updates.length, 4);
  assert.deepEqual(updates[0], { type: "retraction", label: "Retraction", level: "retracted", doi: "10.1/old", date: null, sources: ["publisher"] });
  assert.deepEqual(updates[1].sources, ["publisher", "retraction-watch"]);
  assert.equal(updates[1].date, "2021-01-15", "the earlier date is kept");
  assert.deepEqual(updates.map(u => u.level), ["retracted", "retracted", "concern", "corrected"]);
  assert.equal(worstLevel(updates), "retracted");
  assert.equal(worstLevel([]), null);
});

test("a work retracted in place does not list itself as a second work it is a notice about", () => {
  const w = toWork(work(1, {
    "updated-by": [retraction("10.1234/example.1")],
    "update-to": [{ DOI: "10.1234/EXAMPLE.1", type: "retraction", source: "publisher" }, { DOI: "10.9/other", type: "correction", source: "publisher" }],
  }));
  assert.equal(w.status, "retracted");
  assert.deepEqual(w.update_to.map(u => u.doi), ["10.9/other"]);
});

// ---------- Licences ----------

test("an open licence counts only for the published version and once any embargo has ended", () => {
  assert.equal(licenceLabel("https://creativecommons.org/licenses/by-nc-nd/4.0/"), "CC BY-NC-ND 4.0");
  assert.equal(licenceLabel("http://creativecommons.org/publicdomain/zero/1.0/"), "CC0");
  assert.equal(licenceLabel("https://www.elsevier.com/tdm/userlicense/1.0/"), null);
  const lic = (version: string, start: [number, number, number]) => ({ URL: "https://creativecommons.org/licenses/by/4.0/", "content-version": version, start: { "date-parts": [start] } });
  assert.equal(openLicence(readLicences([lic("vor", [2020, 1, 1])]), "2026-12-13"), "CC BY 4.0");
  assert.equal(openLicence(readLicences([lic("am", [2020, 1, 1])]), "2026-12-13"), null, "the accepted manuscript only");
  assert.equal(openLicence(readLicences([lic("vor", [2027, 6, 1])]), "2026-12-13"), null, "embargoed");
});

// ---------- Works ----------

test("a work's record is read into what the views show", () => {
  const w = toWorkDetail(work(3, {
    subtitle: ["A <i>subtitle</i>"],
    page: undefined,
    "article-number": "e123",
    "issn-type": [{ value: "9999-9999", type: "electronic" }, { value: "1234-5678", type: "print" }],
    relation: { "has-preprint": [{ id: "10.1101/2020.01.01.1", "id-type": "doi", "asserted-by": "subject" }, { id: "10.1101/2020.01.01.1", "id-type": "doi", "asserted-by": "object" }], "is-supplemented-by": [{ id: "https://data.example.org/x", "id-type": "uri" }] },
    funder: [{ name: "Example Foundation", DOI: "10.13039/100000001", award: ["ABC-1", "ABC-1"] }],
  }));
  assert.equal(w.subtitle, "A subtitle");
  assert.equal(w.pages, "e123", "an article number stands in for pages");
  assert.deepEqual(w.issn, ["1234-5678", "9999-9999"], "print first");
  assert.equal(w.abstract, "An abstract about topic 3.");
  assert.equal(w.authors[0].orcid, "https://orcid.org/0000-0002-1825-0097");
  assert.equal(w.open_licence, "CC BY 4.0");
  assert.equal(w.relation_count, 3);
  assert.deepEqual(w.relations.map(g => [g.type, g.items.length]), [["has-preprint", 1], ["is-supplemented-by", 1]]);
  assert.deepEqual(w.funders, [{ name: "Example Foundation", id: "10.13039/100000001", awards: ["ABC-1"] }]);
  assert.equal(typeLabel("posted-content", "preprint"), "Preprint");
  assert.equal(typeLabel("proceedings-article"), "Conference paper");
  assert.equal(relationsOf({}).length, 0);
});

test("a long list is written in full, then in one line each, then counted", () => {
  const items = Array.from({ length: 30 }, (_, i) => i);
  const text = boundedList(items, { full: (n, i) => `${i}. ${"x".repeat(3000)} ${n}`, brief: (_n, i) => `${i}. brief`, more: "Ask for more." });
  assert.match(text, /^This list is too long to give whole: 1–13 in full, 14–30 in one line each\. Ask for more\./);
  assert.ok(text.includes("14. brief"));
  assert.equal(boundedList([1, 2], { full: (n) => `#${n}`, brief: () => "", more: "" }), "#1\n\n#2");
});

test("a reference without its own text is put together from its parts", () => {
  assert.equal(referenceText({ unstructured: "Smith J. (2001) A paper. J Ex 1:2." }), "Smith J. (2001) A paper. J Ex 1:2.");
  assert.equal(
    referenceText({ author: "Berger Rentsch", year: "2011", "article-title": "A bioassay.", "journal-title": "PLoS ONE", volume: "6", issue: "10", "first-page": "e25858" }),
    "Berger Rentsch (2011). A bioassay. PLoS ONE 6(10), e25858.",
  );
  assert.equal(referenceText({ DOI: "10.1/x" }), "DOI 10.1/x");
});

// ---------- RIS and BibTeX ----------

test("RIS carries the record, and a retraction travels with it as a note", () => {
  const ris = toRis([work(1, { "updated-by": [retraction("10.1/notice", "retraction-watch")] }), work(2, { type: "book-chapter", "container-title": ["A Handbook"] })]);
  const [first, second] = ris.split("\n\n");
  assert.match(first, /^TY {2}- JOUR\nTI {2}- Example work 1\nAU {2}- Example1, Ada\nAU {2}- Sample, Ben\n/);
  for (const line of ["PY  - 2021", "DA  - 2021/01/15/", "JO  - Journal of Examples", "VL  - 12", "IS  - 3", "SP  - 10", "EP  - 20", "SN  - 1234-5678", "DO  - 10.1234/example.1", "AB  - An abstract about topic 1.", "ER  - "]) {
    assert.ok(first.includes(line), line);
  }
  assert.match(first, /N1 {2}- RETRACTED per Crossref: Retraction, 2023-05-01 \(notice 10\.1\/notice; recorded by Retraction Watch\)/);
  assert.match(second, /^TY {2}- CHAP/);
  assert.ok(second.includes("T2  - A Handbook"));
  assert.ok(!toRis([work(1)], false).includes("AB  -"), "abstracts can be left out");
  assert.equal(warningNote(toWorkDetail(work(1))), null);
});

test("BibTeX keys are readable, plain ASCII, and never clash", () => {
  const w = (family: string, year: number, title: string) => ({ authors: [{ name: family, family, given: null, orcid: null, affiliations: [] }], year, title, doi: "x" });
  assert.equal(baseKey(w("Gödel", 1939, "Consistency-Proof for the Continuum")), "Godel1939Consistency");
  assert.equal(baseKey(w("LeCun", 2015, "The deep learning")), "LeCun2015Deep", "a leading article is skipped");
  assert.equal(baseKey({ authors: [], year: null, title: "On things", doi: "x" }), "AnonndThings");
  assert.equal(asciiWord("Łukasiewicz-Øster"), "LukasiewiczOster");
  assert.deepEqual(
    bibtexKeys([w("Smith", 2020, "Alpha"), w("Smith", 2020, "Alpha"), w("Smith", 2020, "Alpha")], ["smith2020alpha"]),
    ["Smith2020Alphaa", "Smith2020Alphab", "Smith2020Alphac"],
    "a key already in use counts, whatever its case",
  );
});

test("BibTeX values escape LaTeX, write accents as commands and brace acronyms", () => {
  assert.equal(texEscape("Gödel & Müller: 50% of $x_1$ #2 {a}"), "G{\\\"o}del \\& M{\\\"u}ller: 50\\% of \\$x\\_1\\$ \\#2 \\{a\\}");
  assert.equal(texEscape("Ångström, façade, naïve, Dvořák, ı"), "{\\r{A}}ngstr{\\\"o}m, fa{\\c{c}}ade, na{\\\"\\i}ve, Dvo{\\v{r}}{\\'a}k, {\\i}");
  assert.equal(texEscape("Straße – 1990s"), "Stra{\\ss}e -- 1990s");
  assert.equal(protectCase("DNA repair in mRNA of SARS-CoV-2 and iPhone users"), "{DNA} repair in {mRNA} of {SARS-CoV-2} and {iPhone} users");
  assert.equal(protectCase("Deep Learning"), "Deep Learning", "ordinary capitals are left to the style");

  const bib = toBibtex([work(1, { author: [{ given: "Kurt", family: "Gödel" }], page: "1-9", "updated-by": [retraction("10.1/n")] }), work(1)], false, ["Godel2021Example"]);
  assert.ok(bib.startsWith("@article{Godel2021Examplea,\n  title = {Example work 1},\n"), "the key clashes with one in use, so gets a letter");
  assert.ok(bib.includes("author = {G{\\\"o}del, Kurt}"));
  assert.ok(bib.includes("pages = {1--9}"));
  assert.ok(bib.includes("note = {RETRACTED per Crossref: Retraction, 2023-05-01 (notice 10.1/n; recorded by the publisher)}"));
  assert.ok(!bib.includes("abstract ="));
  assert.ok(bib.includes("@article{Example12021Example,"));
});

test("names go into exports family name first, suffixes in each format's own place, groups whole", () => {
  const people = [
    { family: "van Gogh", given: "Vincent" }, { family: "Jack", given: "Clifford, R.", suffix: "Jr." }, { name: "Health and Safety Group" },
    { name: "R&D Lab" }, { family: "Ada B. Example" }, { family: "Pooja" }, { given: "Nidhi" }, { family: "HOPE Consortium" }, { sequence: "additional" },
  ];
  const item = work(1, { author: people });
  assert.deepEqual([...toRis([item]).matchAll(/^AU {2}- (.*)$/gm)].map(m => m[1]), [
    "van Gogh, Vincent", "Jack, Clifford R., Jr.", "Health and Safety Group", "R&D Lab", "Ada B. Example", "Pooja", "Nidhi", "HOPE Consortium",
  ]);
  // A person's whole name in the family field is left for BibTeX to split.
  // Unbraced, "Health and Safety Group" is two authors, and a consortium's last word is its surname
  assert.ok(toBibtex([item]).includes(
    "  author = {van Gogh, Vincent and Jack, Jr., Clifford R. and {Health and Safety Group} and {R\\&D Lab} and Ada B. Example and Pooja and Nidhi and {HOPE Consortium}},\n",
  ));
  assert.ok(!toBibtex([work(1, { author: [{ sequence: "first" }] })]).includes("author ="), "an author with no name is left out");
});

test("editors are tagged so a reference manager reads them as editors, not series editors", () => {
  const editor = [{ family: "Jones", given: "Al" }];
  const edited = work(1, { type: "edited-book", author: [], editor });
  assert.match(toRis([edited]), /^TY {2}- EDBOOK\n.*\nAU {2}- Jones, Al\n/, "an edited book's AU is its editor");
  assert.match(toRis([work(1, { type: "book", editor })]), /^A3 {2}- Jones, Al$/m);
  assert.match(toRis([work(1, { type: "book-chapter", editor })]), /^A2 {2}- Jones, Al$/m);
  for (const type of ["edited-book", "book-chapter", "proceedings-article"]) assert.ok(toBibtex([work(1, { type, editor })]).includes("  editor = {Jones, Al},"), type);
});

test("repeats are removed whatever the DOI's case, keeping the first", () => {
  const { items, removed } = dedupe([work(1), work(2), work(1, { DOI: "10.1234/EXAMPLE.1" }), {}]);
  assert.deepEqual(items.map(i => i.DOI), ["10.1234/example.1", "10.1234/example.2"]);
  assert.equal(removed, 2);
});

// ---------- Searches ----------

test("a search's arguments become Crossref's parameters, and say what they are", () => {
  const { params, query, filters } = searchParams({
    query: "open access", author: "Piwowar", year_from: 2018, year_to: 2020, work_type: "journal-article", has_abstract: true, funder: "100000001", filter: "has-full-text:true", count: 20, sort: "is-referenced-by-count",
  });
  assert.deepEqual(params, {
    query: "open access",
    "query.author": "Piwowar",
    filter: "from-pub-date:2018,until-pub-date:2020,type:journal-article,has-abstract:true,funder:100000001,has-full-text:true",
    sort: "is-referenced-by-count",
    order: "desc",
  });
  assert.equal(query, "“open access” · author: “Piwowar”");
  assert.deepEqual(filters, ["2018–2020", "journal article", "with an abstract", "funder 100000001", "has-full-text:true"]);
  assert.equal(searchParams({ filter: "is-update:true", count: 5 }).params.sort, undefined, "relevance with no words leaves the order to Crossref");
  assert.deepEqual(searchParams({ title: "x", sort: "oldest", count: 5 }).params, { "query.title": "x", sort: "published", order: "asc" });
});

test("pages stop where Crossref's offsets do", () => {
  assert.deepEqual(pageWindow(20, 0), { rows: 20, offset: 0 });
  assert.deepEqual(pageWindow(20, 9990), { rows: 10, offset: 9990 });
  assert.equal(pageWindow(20, 10_000), null);
});

// ---------- Journals and funders ----------

test("exact names rank first, then names that start with the words", () => {
  assert.equal(nameKey("The Journal of Physiology & Medicine"), "journal of physiology and medicine");
  assert.equal(nameRank("nature", ["Nature"]), 0);
  assert.equal(nameRank("nature", ["Nature Communications"]), 1);
  assert.equal(nameRank("nature", ["NatureJobs"]), 2);
  assert.equal(nameRank("national science foundation", ["Swiss National Science Foundation"]), 2);
  assert.equal(normalizeIssn("0028083x"), "0028-083X");
  assert.equal(normalizeIssn("nature"), null);
  for (const id of ["100000001", "10.13039/100000001", "https://doi.org/10.13039/100000001"]) assert.equal(funderId(id), "100000001");
  assert.equal(funderId("NSF"), null);
});

// ---------- Citation styles ----------

test("short style names are understood, and an unknown one gets suggestions", () => {
  assert.equal(styleId("MLA"), "modern-language-association");
  assert.equal(styleId(" Vancouver "), "elsevier-vancouver");
  assert.equal(styleId("chicago-author-date"), "chicago-author-date");
  const known = ["apa", "oxford-guide-to-style-notes", "umea-university-oxford", "oxford-journals-scimed-numeric", "nature"];
  assert.deepEqual(suggestStyles("oxford", known), ["oxford-guide-to-style-notes", "oxford-journals-scimed-numeric", "umea-university-oxford"]);
  assert.deepEqual(suggestStyles("x", known), []);
});

// ---------- Rate limits ----------

test("Crossref's stated limits become gaps between requests", () => {
  assert.equal(readLimit("5", "1s"), 200);
  assert.equal(readLimit("50", "1s"), 20);
  assert.equal(readLimit("3", "1000ms"), 1000 / 3);
  assert.equal(readLimit(null, "1s"), null);
  assert.equal(readLimit("0", "1s"), null);
  assert.equal(kindOfPool("public-array"), "list");
  assert.equal(kindOfPool("polite-single"), "single");
  assert.equal(kindOfPool("plus"), null);
});

test("a validation failure says what Crossref said", () => {
  const body = JSON.stringify({ status: "failed", "message-type": "validation-failure", message: [{ type: "integer-not-valid", value: 9999, message: "Offset specified as 9999 but must be at most 9980." }] });
  assert.equal(failureDetail(body, "Bad Request"), "Offset specified as 9999 but must be at most 9980.");
  assert.equal(failureDetail("", "Bad Request"), "Bad Request");
  assert.equal(failureDetail("Resource not found.", ""), "Resource not found.");
});

test("retries wait as long as asked, or longer each time, within a ceiling", () => {
  const was = { ...throttle };
  try {
    Object.assign(throttle, { scale: 1, backoffMs: 1000, maxWaitMs: 20_000 });
    assert.equal(retryWait(0, "3"), 3000);
    assert.equal(retryWait(0, null), 1000);
    assert.equal(retryWait(2, null), 4000);
    assert.equal(retryWait(9, null), 20_000);
    Object.assign(throttle, { scale: 0 });
    assert.equal(retryWait(2, "30"), 0);
  } finally {
    Object.assign(throttle, was);
  }
});

test("years are taken as numbers or, as the Python server took them, as strings", () => {
  assert.equal(YearSchema.parse(2020), 2020);
  assert.equal(YearSchema.parse("2020"), 2020);
  assert.equal(YearSchema.safeParse("twenty").success, false);
  assert.equal(YearSchema.safeParse("").success, false);
  assert.equal(YearSchema.safeParse(999).success, false);
});

/** BibTeX's own count: every brace, whatever stands before it. True when none closes early and none is left open. */
function bracesBalance(text: string): boolean {
  let depth = 0;
  for (const c of text) {
    if (c === "{") depth++;
    else if (c === "}" && --depth < 0) return false;
  }
  return depth === 0;
}

test("a brace without its partner cannot break the BibTeX file", () => {
  assert.equal(texEscape("evidence {Ministry, 2004) shows"), "evidence \\textbraceleft{}Ministry, 2004) shows");
  assert.equal(texEscape("a } b { c"), "a \\textbraceright{} b \\textbraceleft{} c");
  assert.equal(texEscape("{a {b} c"), "\\textbraceleft{}a \\{b\\} c");
  assert.equal(texEscape("paired {x} stay"), "paired \\{x\\} stay");
  const bib = toBibtex([work(1, { title: ["Best-evidence {Ministry of Education, 2004) suggests"], abstract: "An abstract with a stray } brace.", "container-title": ["Journal {X"] }), work(2)]);
  assert.ok(bracesBalance(bib), "every brace in the file has its partner");
  assert.ok(bib.includes("title = {Best-evidence \\textbraceleft{}Ministry of Education, 2004) suggests},"));
});

test("a DOI or an address is written as it stands, except a brace without its partner", () => {
  // LaTeX packages read these fields as they are, so "_", "%", "#" and "&" must not gain a backslash
  assert.equal(bibtexVerbatim("10.1007/978-3-030-12345-6_7"), "10.1007/978-3-030-12345-6_7");
  assert.equal(bibtexVerbatim("https://example.org/a_b?x=1&y=50%25#top"), "https://example.org/a_b?x=1&y=50%25#top");
  assert.equal(bibtexVerbatim("10.1000/a{b}c"), "10.1000/a{b}c");
  // BibTeX counts the braces all the same; one with no partner is written the way a web address writes it
  assert.equal(bibtexVerbatim("10.1000/a{b"), "10.1000/a%7Bb");
  assert.equal(bibtexVerbatim("10.1000/a}b{c"), "10.1000/a%7Db%7Bc");
  const bib = toBibtex([work(1, { DOI: "10.1000/a{b_c" }), work(2)]);
  assert.ok(bracesBalance(bib), "every brace in the file has its partner");
  assert.ok(bib.includes("  doi = {10.1000/a%7Bb_c},"));
  assert.ok(bib.includes("  url = {https://doi.org/10.1000/a%7Bb_c},"));
});

test("a DOI that contains angle brackets is kept whole", () => {
  // An older Wiley DOI: what stands between < and > is part of the identifier, not markup
  const sici = "10.1002/(SICI)1097-4571(199009)41:6<391::AID-ASI1>3.0.CO;2-9";
  assert.equal(doiOf({ DOI: sici }), sici);
  assert.equal(doiOf({ DOI: `  ${sici}\n` }), sici);
  assert.equal(doiOf({}), "");
  assert.equal(doiOf({ DOI: 12 }), "");
  const listed = toWork(work(1, { DOI: sici, title: ["Indexing by <i>latent</i> semantic analysis"] }));
  assert.equal(listed.doi, sici);
  // The link writes the brackets the way a web address does; the title still loses its markup
  assert.equal(listed.url, "https://doi.org/10.1002/(SICI)1097-4571(199009)41:6%3C391::AID-ASI1%3E3.0.CO;2-9");
  assert.equal(listed.title, "Indexing by latent semantic analysis");
  assert.equal(toWorkDetail(work(1, { DOI: sici })).doi, sici);
  const bib = toBibtex([work(1, { DOI: sici }), work(2)]);
  assert.ok(bib.includes(`  doi = {${sici}},`));
  assert.ok(toRis([work(1, { DOI: sici })]).includes(`DO  - ${sici}`));
});
