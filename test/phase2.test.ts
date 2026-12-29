// Unit tests for phase 2: reading reference lists, judging matches, relations, counts and profiles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { toBibtex } from "../server/services/export.js";
import { facetParam, noticeCounts, readFacet, yearBreakdown } from "../server/services/facets.js";
import { ancestorsOf, readCoverage } from "../server/services/profiles.js";
import { bestFit, fitOf, journalAgrees, problemsWith, sameFamily } from "../server/services/reference-check.js";
import {
  bibtexFamilies, fromTex, pageRangeIn, parseBibtex, readCitation, readReferences, splitReferences, stripNumbering,
} from "../server/services/reference-input.js";
import { inverseRelation, ownRelations, RelationSet, relationsNaming } from "../server/services/related.js";
import { doiConfirmed } from "../server/tools/checks.js";
import { work } from "./helpers/harness.js";

const LECUN = work(1, {
  DOI: "10.1038/nature14539",
  title: ["Deep learning"],
  author: [{ given: "Yann", family: "LeCun" }, { given: "Yoshua", family: "Bengio" }, { given: "Geoffrey", family: "Hinton" }],
  "container-title": ["Nature"],
  "short-container-title": ["Nature"],
  volume: "521",
  issue: "7553",
  page: "436-444",
  published: { "date-parts": [[2015, 5, 27]] },
  "published-print": { "date-parts": [[2015, 5, 28]] },
  "published-online": { "date-parts": [[2015, 5, 27]] },
  issued: { "date-parts": [[2015, 5, 27]] },
});

const NUMPY = work(2, {
  DOI: "10.1038/s41586-020-2649-2",
  title: ["Array programming with NumPy"],
  author: [{ given: "Charles R.", family: "Harris" }, { given: "K. Jarrod", family: "Millman" }, { given: "Stéfan J.", family: "van der Walt" }],
  "container-title": ["Nature"],
  "short-container-title": ["Nature"],
  volume: "585",
  issue: "7825",
  page: "357-362",
  published: { "date-parts": [[2020, 9, 16]] },
  "published-online": { "date-parts": [[2020, 9, 16]] },
  "published-print": { "date-parts": [[2020, 9, 17]] },
  issued: { "date-parts": [[2020, 9, 16]] },
});

// ============================================
// Reading references
// ============================================

test("LaTeX in BibTeX values becomes plain text", () => {
  assert.equal(fromTex("Garc{\\'i}a M{\\'a}rquez"), "García Márquez");
  assert.equal(fromTex('{\\"O}sterreich and \\v{S}koda'), "Österreich and Škoda");
  assert.equal(fromTex("Stra{\\ss}e, {\\O}resund, \\c{c}a"), "Straße, Øresund, ça");
  assert.equal(fromTex("{CRISPR}--{Cas9} \\& \\emph{in vivo}"), "CRISPR–Cas9 & in vivo");
});

test("BibTeX entries are read whatever their quoting; @string and comments are skipped", () => {
  const entries = parseBibtex(`@string{nat = "Nature"}
% a comment
@Article{lecun2015,
  author = {LeCun, Yann and Bengio, Yoshua},
  title = "Deep {Learning}",
  journal = nat # " Reviews",
  year = 2015,
  pages = {436--444}
}
@book{knuth, title={The {\\TeX}book}, author={Donald E. Knuth}}`);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].type, "article");
  assert.equal(entries[0].key, "lecun2015");
  assert.equal(entries[0].fields.title, "Deep {Learning}");
  assert.equal(entries[0].fields.year, "2015");
  assert.equal(entries[1].key, "knuth");
  assert.deepEqual(bibtexFamilies("LeCun, Yann and Bengio, Y. and others"), ["LeCun", "Bengio"]);
  assert.deepEqual(bibtexFamilies("Ludwig van Beethoven and Garc{\\'i}a M{\\'a}rquez, Gabriel"), ["van Beethoven", "García Márquez"]);
});

test("a BibTeX file gives one reference per entry, with its key and fields", () => {
  const [r] = splitReferences("@article{k1, author={Harris, Charles R. and Millman, K. Jarrod}, title={Array programming with {NumPy}}, journal={Nature}, volume={585}, pages={357--362}, year={2019}, doi={https://doi.org/10.1038/s41586-020-2649-2}}");
  assert.equal(r.format, "bibtex");
  assert.equal(r.key, "k1");
  assert.deepEqual(r.cited, {
    title: "Array programming with NumPy", authors: ["Harris", "Millman"], year: 2019, journal: "Nature", volume: "585", issue: null, pages: "357-362", doi: "10.1038/s41586-020-2649-2",
  });
  assert.match(r.query, /Harris, Millman 2019 Array programming with NumPy Nature 585 357-362/);
});

test("an RIS file gives one reference per record", () => {
  const refs = splitReferences(`TY  - JOUR
AU  - LeCun, Yann
AU  - Bengio, Yoshua
TI  - Deep learning
JO  - Nature
PY  - 2015///
VL  - 521
SP  - 436
EP  - 444
DO  - 10.1038/nature14539
ER  -
TY  - BOOK
AU  - Knuth, Donald
TI  - The TeXbook
PY  - 1984
ER  - `);
  assert.equal(refs.length, 2);
  assert.equal(refs[0].format, "ris");
  assert.deepEqual(refs[0].cited, { title: "Deep learning", authors: ["LeCun", "Bengio"], year: 2015, journal: "Nature", volume: "521", issue: null, pages: "436-444", doi: "10.1038/nature14539" });
  assert.equal(refs[1].cited.title, "The TeXbook");
});

test("a pasted list splits at blank lines when it has them, else at lines; numbering goes", () => {
  assert.equal(splitReferences("[1] A first reference about things.\n[2] A second reference about others.").length, 2);
  const two = splitReferences("1. A first reference\nthat runs over two lines.\n\n2. A second reference.");
  assert.equal(two.length, 2);
  assert.equal(two[0].text, "A first reference that runs over two lines.");
  assert.equal(stripNumbering("(12) Smith J."), "Smith J.");
  assert.equal(stripNumbering("12) Smith J."), "Smith J.");
  // Several BibTeX entries in one list entry are several references
  assert.equal(readReferences(["@article{a, title={One}}\n@article{b, title={Two}}", "Plain citation of a work."]).length, 3);
});

test("a free-text citation yields its DOI, year, first surname, title guess and page range", () => {
  const bare = readCitation("https://doi.org/10.1038/nature14539.");
  assert.equal(bare.format, "doi");
  assert.equal(bare.cited.doi, "10.1038/nature14539");
  const r = readCitation("3. LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521(7553):436-44. doi:10.1038/nature14539");
  assert.equal(r.format, "text");
  assert.equal(r.hasText, true);
  assert.equal(r.cited.doi, "10.1038/nature14539");
  assert.equal(r.cited.year, 2015);
  assert.deepEqual(r.cited.authors, ["LeCun"]);
  assert.equal(r.cited.title, "Deep learning");
  assert.equal(r.cited.pages, "436-44");
  assert.doesNotMatch(r.query, /10\.1038/);
  // A span of years is not a page range, nor is part of a DOI
  assert.equal(pageRangeIn("Annual review 2019-2020, doi 10.1000/a-1-2"), null);
  assert.equal(pageRangeIn("Lancet 1998; 351: 637–41"), "637-41");
});

// ============================================
// Judging matches
// ============================================

test("a match needs most of the title and an author or the year; a short title needs both", () => {
  const vancouver = readCitation("LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521:436-44.");
  assert.equal(fitOf(LECUN, vancouver).accepted, true);
  // "Deep learning" is in this citation, but neither its authors nor its year are
  const other = readCitation("He K, Zhang X, Ren S, Sun J. Deep residual learning for image recognition. CVPR 2016.");
  assert.equal(fitOf(LECUN, other).accepted, false);
  const numpyWrongYear = readCitation("Harris CR, Millman KJ, van der Walt SJ. Array programming with NumPy. Nature. 2019;585:357-62.");
  assert.equal(fitOf(NUMPY, numpyWrongYear).accepted, true, "the author agrees, so a wrong year does not stop the match");
  const unrelated = readCitation("Smith J. Purple elephants in quantum gardens. J Imag Res. 2019;12:1-9.");
  const best = bestFit([LECUN, NUMPY], unrelated);
  assert.equal(best?.fit.accepted, false);
});

test("a DOI is confirmed by its work's title, but a short title must come with an author or the year", () => {
  const resnet = readCitation("He K, Zhang X, Ren S, Sun J. Deep residual learning for image recognition. CVPR 2016. doi:10.1038/nature14539");
  assert.equal(doiConfirmed(LECUN, resnet), false);
  const right = readCitation("LeCun Y. Deep learning. Nature 2016. doi:10.1038/nature14539");
  assert.equal(doiConfirmed(LECUN, right), true, "the author agrees, so the wrong year is an error to report, not a different work");
});

test("errors are named field by field", () => {
  const [bib] = splitReferences("@article{x, author={Bengio, Yoshua and LeCun, Yann}, title={Deep Learning}, journal={Science}, volume={520}, number={7553}, pages={1--9}, year={2016}, doi={10.1038/nature99999}}");
  const problems = problemsWith(LECUN, bib, null);
  const by = Object.fromEntries(problems.map(p => [p.field, p]));
  assert.deepEqual(Object.keys(by).sort(), ["author", "doi", "journal", "pages", "volume", "year"]);
  assert.match(by.doi.note, /10\.1038\/nature99999 is not registered\. This work's DOI is 10\.1038\/nature14539/);
  assert.match(by.author.note, /The first author is LeCun; the reference puts Bengio, author 2 in Crossref's record, first/);
  assert.equal(by.year.crossref, "2015");
  assert.equal(by.journal.note, "The journal is Nature, not Science.");
  // The same reference, put right, has none
  const [ok] = splitReferences("@article{x, author={LeCun, Yann}, title={Deep learning}, journal={Nature}, volume={521}, number={7553}, pages={436--444}, year={2015}, doi={10.1038/NATURE14539}}");
  assert.deepEqual(problemsWith(LECUN, ok), []);
  // A free-text citation is checked only where it is safe to
  const text = readCitation("Hinton G. Deep learning. Nature. 2016;521:436-44.");
  assert.deepEqual(problemsWith(LECUN, text).map(p => p.field), ["author", "year"]);
});

test("a reference that gives no title has no title error, and the fields it does give are still checked", () => {
  for (const bare of ["10.1038/nature14539", "https://doi.org/10.1038/nature14539", "doi:10.1038/NATURE14539"]) {
    assert.deepEqual(problemsWith(LECUN, readCitation(bare)), [], bare);
  }
  const [bib] = splitReferences("@article{x, author={LeCun, Yann}, journal={Science}, year={2015}, doi={10.1038/nature14539}}");
  assert.deepEqual(problemsWith(LECUN, bib).map(p => p.field), ["journal"]);
  const [ris] = splitReferences("TY  - JOUR\nAU  - LeCun, Yann\nPY  - 2016\nDO  - 10.1038/nature14539\nER  - ");
  assert.deepEqual(problemsWith(LECUN, ris).map(p => p.field), ["year"]);
  // A title that is given and wrong is still an error
  const [wrong] = splitReferences("@article{x, author={LeCun, Yann}, title={Shallow learning}, year={2015}, doi={10.1038/nature14539}}");
  assert.deepEqual(problemsWith(LECUN, wrong).map(p => p.field), ["title"]);
});

test("journal names agree with their abbreviations; family names with their particles and accents", () => {
  assert.equal(journalAgrees("Proc. Natl. Acad. Sci. U.S.A.", ["Proceedings of the National Academy of Sciences of the United States of America"]), true);
  assert.equal(journalAgrees("J Am Chem Soc", ["Journal of the American Chemical Society"]), true);
  assert.equal(journalAgrees("Nat. Med.", ["Nature Medicine"]), true);
  assert.equal(journalAgrees("Science", ["Nature"]), false);
  assert.equal(journalAgrees("Nature", ["Nature Medicine"]), true, "a cited name may stop short; too lenient to call an error");
  assert.equal(sameFamily("van der Walt", "Walt"), true);
  assert.equal(sameFamily("García Márquez", "Garcia Marquez"), true);
  assert.equal(sameFamily("Márquez", "García Márquez"), true);
  assert.equal(sameFamily("Smith", "Smyth"), false);
});

// ============================================
// Relations
// ============================================

test("relations are turned round, merged by identifier, and notices about a work kept apart from the work itself", () => {
  assert.equal(inverseRelation("is-preprint-of"), "has-preprint");
  assert.equal(inverseRelation("has-review"), "is-review-of");
  assert.equal(inverseRelation("is-identical-to"), "is-identical-to");
  assert.equal(inverseRelation("made-up"), null);
  const set = new RelationSet();
  ownRelations({
    DOI: "10.1/A",
    relation: { "has-preprint": [{ "id-type": "doi", id: "10.1/PRE", "asserted-by": "subject" }, { "id-type": "doi", id: "10.1/pre", "asserted-by": "object" }] },
    "updated-by": [{ DOI: "10.1/A", type: "retraction", source: "publisher" }, { DOI: "10.1/notice", type: "correction", source: "publisher" }],
  }, set);
  const preprint = {
    DOI: "10.1/pre.v2",
    relation: { "is-preprint-of": [{ "id-type": "doi", id: "10.1/a", "asserted-by": "subject" }], "is-supplemented-by": [{ "id-type": "doi", id: "10.1/other" }] },
  };
  assert.equal(relationsNaming(preprint, "10.1/A", set), 1);
  const groups = set.toGroups();
  assert.deepEqual(groups.map(g => g.type), ["updated-by", "has-preprint"]);
  assert.deepEqual(groups[0].items.map(i => i.id), ["10.1/notice"], "the work is not its own notice");
  assert.deepEqual(groups[1].items.map(i => [i.id, i.asserted_by]), [["10.1/PRE", ["subject", "object"]], ["10.1/pre.v2", ["object"]]]);
});

// ============================================
// Counts and profiles
// ============================================

test("facets: years in order, misspelt notice types and http and https licences merged", () => {
  assert.equal(facetParam(["year", "publisher", "notice"], 10), "published:*,publisher-name:10,update-type:*");
  const years = readFacet("year", { values: { 2021: 5, 2019: 3, 2020: 4 } }, 10);
  assert.deepEqual(years.values.map(v => v.value), ["2019", "2020", "2021"]);
  const notices = readFacet("notice", { values: { retraction: 10, retration: 1, err: 2, erratum: 3 } }, 10);
  assert.deepEqual(notices.values.map(v => [v.label, v.count]), [["Retraction", 11], ["Erratum", 5]]);
  const licences = readFacet("licence", { values: { "https://creativecommons.org/licenses/by/4.0/": 7, "http://creativecommons.org/licenses/by/4.0/": 3, "https://example.org/tdm": 4 } }, 3);
  assert.deepEqual(licences.values.map(v => [v.label, v.count]), [["CC BY 4.0", 10], ["https://example.org/tdm", 4]]);
  assert.equal(readFacet("publisher", { values: { A: 1, B: 2 } }, 2).limited, true);
  const n = noticeCounts(notices);
  assert.deepEqual([n.retracted, n.corrected, n.concern], [11, 5, 0]);
});

test("profiles: a funder's place in its hierarchy, coverage shares, and years in order", () => {
  const tree = { 1: { 2: { 3: {}, 4: {} }, 5: { more: true } } };
  assert.deepEqual(ancestorsOf(tree, "3"), ["1", "2"]);
  assert.deepEqual(ancestorsOf(tree, "1"), []);
  assert.equal(ancestorsOf(tree, "9"), null);
  const cov = readCoverage({ "abstracts-current": 0.25, "references-backfile": 0.5, "licenses-current": 1, "ror-ids-current": "x" }, "current");
  assert.equal(cov.abstracts, 0.25);
  assert.equal(cov.licences, 1);
  assert.equal(cov.references, null);
  assert.equal(cov.ror_ids, null);
  assert.deepEqual(yearBreakdown([[2021, 5], [1999, 1], ["x", 2]]).map(v => v.value), ["1999", "2021"]);
});

test("BibTeX keeps a key it is given, and new keys avoid it", () => {
  const out = toBibtex([LECUN, LECUN], false, [], ["mykey", null]);
  const keys = [...out.matchAll(/^@\w+\{([^,]+),/gm)].map(m => m[1]);
  assert.deepEqual(keys, ["mykey", "LeCun2015Deep"]);
  const clash = toBibtex([LECUN], false, ["LeCun2015Deep"], [null]);
  assert.match(clash, /^@article\{LeCun2015Deepa,/);
});
