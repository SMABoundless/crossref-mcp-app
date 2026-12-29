// Phase 2's tools through a real MCP client, with Crossref and doi.org replaced by canned replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import type {
  CheckReferencesOutput, CheckRetractionsOutput, CountWorksOutput, FunderProfileOutput, JournalProfileOutput, PublisherProfileOutput, RelatedWorksOutput,
} from "../../server/output-types.js";
import { summarize } from "../../ui/shared/utils/summary.js";
import { agencies, agencyOf, api, list, retraction, single, startHarness, textOf, work, type Call, type Route } from "../helpers/harness.js";

async function run(routes: Route[], body: (h: Awaited<ReturnType<typeof startHarness>>) => Promise<void>): Promise<void> {
  const h = await startHarness(routes);
  try {
    await body(h);
    assert.deepEqual(h.unmatched.map(c => c.url.toString()), [], "every request had a canned reply");
  } finally {
    await h.close();
  }
}

const LECUN = work(1, {
  DOI: "10.1038/nature14539",
  title: ["Deep learning"],
  author: [{ given: "Yann", family: "LeCun" }, { given: "Yoshua", family: "Bengio" }, { given: "Geoffrey", family: "Hinton" }],
  "container-title": ["Nature"],
  volume: "521",
  issue: "7553",
  page: "436-444",
  published: { "date-parts": [[2015, 5, 27]] },
  issued: { "date-parts": [[2015, 5, 27]] },
});

const WAKEFIELD = work(2, {
  DOI: "10.1016/s0140-6736(97)11096-0",
  title: ["RETRACTED: Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children"],
  author: [{ given: "AJ", family: "Wakefield" }, { given: "SH", family: "Murch" }],
  "container-title": ["The Lancet"],
  volume: "351",
  page: "637-641",
  published: { "date-parts": [[1998, 2]] },
  issued: { "date-parts": [[1998, 2]] },
  "updated-by": [retraction("10.1016/s0140-6736(10)60175-4", "retraction-watch", [2010, 2, 6])],
});

const UNRELATED = work(3, { title: ["Quantum photonics: feature introduction"], author: [{ given: "A", family: "Other" }] });

/** Replies to a citation search: the records whose words the citation contains, as Crossref's ranking would put them first. */
function citationSearch(call: Call): unknown {
  const q = (call.url.searchParams.get("query.bibliographic") ?? "").toLowerCase();
  if (q.includes("deep learning") && q.includes("lecun")) return list([LECUN, UNRELATED]);
  if (q.includes("ileal")) return list([WAKEFIELD]);
  return list([UNRELATED]);
}

test("a reference list is checked: found, found with errors, not found and unverifiable, with retractions flagged and BibTeX keys kept", async () => {
  await run([
    { name: "by DOI", match: api("/works", { filter: /^doi:/ }), reply: (call: Call) => list([LECUN].filter(w => (call.url.searchParams.get("filter") ?? "").includes(String(w.DOI)))) },
    { name: "agencies", match: agencyOf(), reply: agencies({ "10.5061/dryad.8515": "DataCite" }) },
    { name: "search", match: api("/works", { "query.bibliographic": /./ }), reply: citationSearch },
  ], async ({ client, calls }) => {
    const r = await client.callTool({
      name: "crossref_check_references",
      arguments: {
        text: [
          "1. LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521:436-44.",
          "2. Wakefield AJ, Murch SH. Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children. Lancet. 1998;351:637-41.",
          "3. Smith J. Purple elephants in quantum gardens: a trial. J Imag Res. 2019;12:1-9.",
          "4. 10.5061/dryad.8515",
          "5. 10.9999/not.real",
          "6. LeCun Y. Deep learning. Nature. 2016. doi:10.1038/nature14539",
        ].join("\n"),
        references: ["@article{mine, author={LeCun, Yann}, title={Deep learning}, journal={Science}, year={2015}}"],
      },
    });
    assert.notEqual(r.isError, true, textOf(r));
    const d = r.structuredContent as unknown as CheckReferencesOutput;
    // The BibTeX entry given in references comes first, then the pasted list
    assert.deepEqual(d.references.map(c => c.verdict), ["found_with_errors", "found", "found", "not_found", "unverifiable", "not_found", "found_with_errors"]);
    assert.deepEqual(d.counts, { found: 2, found_with_errors: 2, not_found: 2, unverifiable: 1 });
    assert.equal(d.flagged.retracted, 1);
    const [bib, , wake, fake, dryad, unregistered, wrongYear] = d.references;
    assert.deepEqual(bib.problems.map(p => p.field), ["journal"]);
    assert.match(bib.bibtex ?? "", /^@article\{mine,/);
    assert.equal(wake.work?.status, "retracted");
    assert.equal(fake.work, null, "an unrelated record is not offered as the nearest");
    assert.equal(dryad.agency, "DataCite");
    assert.match(unregistered.problems[0].note, /No agency has registered the DOI 10\.9999\/not\.real/);
    assert.equal(wrongYear.found_by, "doi");
    assert.deepEqual(wrongYear.problems.map(p => p.field), ["year"]);
    // New keys clash neither with each other nor with "mine"
    const keys = [...d.bibtex.matchAll(/^@\w+\{([^,]+),/gm)].map(m => m[1]);
    assert.equal(new Set(keys.map(k => k.toLowerCase())).size, keys.length);
    assert.ok(keys.includes("mine"));
    // One batch for the DOIs, one agency question, and a search for each citation the DOIs did not settle
    assert.equal(calls.filter(c => c.url.searchParams.has("query.bibliographic")).length, 4);
    const text = textOf(r);
    assert.match(text, /Checked 7 references against Crossref: 2 found, 2 found with errors, 2 not found, 1 could not be verified\./);
    assert.match(text, /\*\*Cited works with problems: 1 retracted\.\*\*/);
    assert.match(text, /- The journal is Nature, not Science\./);
    assert.deepEqual(summarize("crossref_check_references", d).alerts.map(a => a.text), ["2 not found", "2 with errors", "1 retracted"]);
  });
});

test("a bare DOI that Crossref has is found, with no errors", async () => {
  await run([
    { name: "by DOI", match: api("/works", { filter: /^doi:/ }), reply: list([LECUN, WAKEFIELD]) },
  ], async ({ client }) => {
    const r = await client.callTool({
      name: "crossref_check_references",
      arguments: { references: ["10.1038/nature14539", "https://doi.org/10.1016/S0140-6736(97)11096-0"] },
    });
    const d = r.structuredContent as unknown as CheckReferencesOutput;
    assert.deepEqual(d.references.map(c => [c.format, c.verdict, c.found_by, c.problems]), [["doi", "found", "doi", []], ["doi", "found", "doi", []]]);
    assert.equal(d.flagged.retracted, 1, "a retraction is still flagged");
    assert.doesNotMatch(textOf(r), /title differs/);
  });
});

test("check_references refuses nothing to check, and more than 50", async () => {
  await run([], async ({ client }) => {
    const none = await client.callTool({ name: "crossref_check_references", arguments: { text: "   " } });
    assert.equal(none.isError, true);
    const many = await client.callTool({ name: "crossref_check_references", arguments: { text: Array.from({ length: 51 }, (_, i) => `Reference number ${i} about things`).join("\n") } });
    assert.equal(many.isError, true);
    assert.match(textOf(many), /51 references; one call checks up to 50/);
  });
});

test("DOIs picked out of text are checked for retractions in one batch; the missing ones are named with their agency", async () => {
  await run([
    { name: "batch", match: api("/works", { filter: /^doi:/ }), reply: list([WAKEFIELD, LECUN]) },
    { name: "agencies", match: agencyOf(), reply: agencies({ "10.5061/dryad.8515": "DataCite" }) },
  ], async ({ client, calls }) => {
    const r = await client.callTool({
      name: "crossref_check_retractions",
      arguments: { text: "See 10.1016/S0140-6736(97)11096-0 and 10.1038/nature14539, 10.1038/NATURE14539 again, 10.5061/dryad.8515 and 10.9999/not.real.", dois: ["not a doi"] },
    });
    const d = r.structuredContent as unknown as CheckRetractionsOutput;
    assert.equal(d.checked, 4, "the repeat in capitals is one DOI");
    assert.deepEqual(d.counts, { retracted: 1, concern: 0, corrected: 0, updated: 0, none: 1 });
    assert.deepEqual(d.not_found, ["10.5061/dryad.8515", "10.9999/not.real"]);
    assert.deepEqual(d.invalid, ["not a doi"]);
    assert.equal(calls.filter(c => c.url.hostname === "api.crossref.org").length, 1);
    const text = textOf(r);
    assert.match(text, /\*\*1 retracted\*\*, 1 with no notice recorded/);
    assert.match(text, /registered with another agency: 10\.5061\/dryad\.8515 \(DataCite\)/);
    assert.match(text, /not registered anywhere \(mistyped\?\): 10\.9999\/not\.real/);
    assert.deepEqual(summarize("crossref_check_retractions", d).alerts.map(a => a.text), ["1 retracted", "2 not in Crossref"]);
  });
});

test("related works come from the work's record and from the records that name it, with notices first", async () => {
  const article = work(10, {
    DOI: "10.1364/OE.572415",
    relation: { "has-preprint": [{ "id-type": "doi", id: "10.1364/opticaopen.1", "asserted-by": "subject" }] },
    "updated-by": [{ DOI: "10.1364/correction.1", type: "correction", source: "publisher", updated: { "date-parts": [[2026, 1, 2]] } }],
  });
  const preprint1 = work(11, { DOI: "10.1364/opticaopen.1", type: "posted-content", subtype: "preprint", relation: { "is-preprint-of": [{ "id-type": "doi", id: "10.1364/OE.572415", "asserted-by": "subject" }] } });
  const preprint2 = work(12, { DOI: "10.1364/opticaopen.1.v1", type: "posted-content", subtype: "preprint", relation: { "is-preprint-of": [{ "id-type": "doi", id: "10.1364/OE.572415", "asserted-by": "subject" }] } });
  const correction = work(13, { DOI: "10.1364/correction.1", title: ["Correction"] });
  await run([
    { name: "work", match: api("/works/10.1364/OE.572415"), reply: single(article) },
    // Crossref's filter matches the DOI exactly as the other record wrote it
    { name: "other side", match: call => api("/works", { filter: /^relation\.object:/ })(call), reply: (call: Call) => (call.url.searchParams.get("filter") === "relation.object:10.1364/OE.572415" ? list([preprint1, preprint2]) : list([])) },
    { name: "records", match: api("/works", { filter: /^doi:/ }), reply: list([correction]) },
  ], async ({ client, calls }) => {
    const r = await client.callTool({ name: "crossref_related_works", arguments: { doi: "https://doi.org/10.1364/OE.572415" } });
    const d = r.structuredContent as unknown as RelatedWorksOutput;
    assert.deepEqual(d.groups.map(g => g.type), ["updated-by", "has-preprint"]);
    const pre = d.groups[1].items;
    assert.deepEqual(pre.map(i => [i.id, i.asserted_by]), [["10.1364/opticaopen.1", ["subject", "object"]], ["10.1364/opticaopen.1.v1", ["object"]]]);
    assert.equal(pre[1].work?.type_label, "Preprint");
    assert.equal(d.groups[0].items[0].work?.title, "Correction");
    assert.equal(d.found_from_other_side, 1);
    // The DOI as held, in lower case and in upper case
    assert.deepEqual(calls.filter(c => (c.url.searchParams.get("filter") ?? "").startsWith("relation.object:")).map(c => c.url.searchParams.get("filter")), [
      "relation.object:10.1364/OE.572415", "relation.object:10.1364/oe.572415",
    ]);
    assert.match(textOf(r), /## Preprint of this work \(2\)/);
    assert.match(textOf(r), /\[the other record says so\]/);
  });
});

test("works are counted by facet in one request, with all of Crossref allowed", async () => {
  await run([
    {
      name: "facets",
      match: api("/works", { rows: "0", facet: "published:*,type-name:*,license:5" }),
      reply: {
        status: "ok",
        message: {
          "total-results": 1234,
          items: [],
          facets: {
            published: { "value-count": 2, values: { 2021: 700, 2020: 534 } },
            "type-name": { "value-count": 1, values: { "Journal Article": 1234 } },
            license: { "value-count": 2, values: { "https://creativecommons.org/licenses/by/4.0/": 600, "http://creativecommons.org/licenses/by/4.0/": 100 } },
          },
        },
      },
    },
    { name: "everything", match: api("/works", { rows: "0", facet: "published:*", query: null, filter: null }), reply: { status: "ok", message: { "total-results": 180_000_000, items: [], facets: { published: { values: { 2026: 1 } } } } } },
  ], async ({ client, calls }) => {
    const r = await client.callTool({ name: "crossref_count_works", arguments: { query: "crispr", year_from: "2020", by: ["year", "type", "licence"], limit: 5 } });
    assert.notEqual(r.isError, true, textOf(r));
    const d = r.structuredContent as unknown as CountWorksOutput;
    assert.equal(d.total, 1234);
    assert.deepEqual(d.groups[0].values.map(v => v.value), ["2020", "2021"]);
    assert.deepEqual(d.groups[2].values.map(v => [v.label, v.count]), [["CC BY 4.0", 700]]);
    assert.deepEqual(d.search, { query: "crispr", year_from: 2020 });
    const url = calls[0].url;
    assert.equal(url.searchParams.get("query"), "crispr");
    assert.equal(url.searchParams.get("filter"), "from-pub-date:2020");
    assert.equal(url.searchParams.get("sort"), null);
    assert.match(textOf(r), /^1,234 works — “crispr” · from 2020\./);
    assert.match(textOf(r), /CC BY 4\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\): 700 \(56\.7%\)/);
    // With no words and no filters, the whole of Crossref is counted rather than refused
    const all = await client.callTool({ name: "crossref_count_works", arguments: { by: ["year"] } });
    assert.notEqual(all.isError, true, textOf(all));
    assert.match(textOf(all), /^180,000,000 works — all of Crossref\./);
    assert.equal(calls[1].url.searchParams.get("query"), null);
    assert.equal(calls[1].url.searchParams.get("filter"), null);
  });
});

test("a funder found by name: its place in the registry, its works with the sub-organisations, and an award's works", async () => {
  await run([
    { name: "search", match: api("/funders", { query: "biological sciences" }), reply: { status: "ok", message: { "total-results": 2, items: [{ id: "100000999", name: "Other Biological Sciences Fund", "alt-names": [] }, { id: "100000076", name: "Biological Sciences", "alt-names": [] }] } } },
    {
      name: "funder",
      match: api("/funders/100000076"),
      reply: single({
        id: "100000076", name: "Directorate for Biological Sciences", location: "United States", "alt-names": ["BIO"], uri: "https://doi.org/10.13039/100000076",
        "work-count": 3313, "descendant-work-count": 13438, descendants: ["100000152", "100000153"], "replaced-by": [], replaces: [],
        "hierarchy-names": { 100000001: "National Science Foundation", 100000076: "Directorate for Biological Sciences", 100000152: "Division of Molecular and Cellular Biosciences" },
        hierarchy: { 100000001: { 100000076: { 100000152: {}, 100000153: {} }, 100000081: { more: true } } },
      }),
    },
    {
      name: "works",
      match: api("/works", { filter: "funder:100000076,award.number:1546092" }),
      reply: { status: "ok", message: { "total-results": 1, items: [work(1)], facets: { published: { values: { 2021: 1 } }, "type-name": { values: { "Journal Article": 1 } }, "container-title": { values: { "Journal of Examples": 1 } } } } },
    },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_get_funder", arguments: { funder: "biological sciences", award: "1546092" } });
    assert.notEqual(r.isError, true, textOf(r));
    const d = r.structuredContent as unknown as FunderProfileOutput;
    assert.equal(d.funder.id, "100000076", "the exact name ranks first");
    assert.deepEqual(d.parents, [{ id: "100000001", name: "National Science Foundation" }]);
    assert.deepEqual(d.children.map(c => c.name), ["Division of Molecular and Cellular Biosciences", "Funder 100000153"]);
    assert.equal(d.total, 1);
    assert.equal(d.latest.length, 1);
    const text = textOf(r);
    assert.match(text, /Works naming it: 3,313; naming it or one of its sub-organisations: 13,438\./);
    assert.match(text, /Award 1546092: 1 work\./);
    assert.match(text, /Part of: National Science Foundation \(100000001\)/);
  });
});

test("a publisher found from a DOI's prefix, with coverage and the notices it deposited", async () => {
  await run([
    { name: "prefix", match: api("/prefixes/10.1371"), reply: single({ member: "https://id.crossref.org/member/340", name: "PLoS", prefix: "https://id.crossref.org/prefix/10.1371" }) },
    {
      name: "member",
      match: api("/members/340"),
      reply: single({
        id: 340, "primary-name": "Public Library of Science (PLoS)", location: "San Francisco", names: ["Public Library of Science (PLoS)", "Public Library of Science"],
        prefix: [{ value: "10.1371", name: "PLoS" }], counts: { "total-dois": 421474, "current-dois": 70328, "backfile-dois": 351146 },
        breakdowns: { "dois-by-issued-year": [[2026, 22165], [2015, 33557]] },
        coverage: { "abstracts-current": 0.92, "abstracts-backfile": 0.18, "references-current": 1 },
        "counts-type": { all: { "journal-article": 421474, component: 4663661 } },
      }),
    },
    { name: "notices", match: api("/works", { filter: "member:340", rows: "0", facet: "update-type:*" }), reply: { status: "ok", message: { "total-results": 0, items: [], facets: { "update-type": { values: { correction: 16013, retraction: 1561, retration: 2, expression_of_concern: 633 } } } } } },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_get_publisher", arguments: { publisher: "10.1371/journal.pone.0000001" } });
    assert.notEqual(r.isError, true, textOf(r));
    const d = r.structuredContent as unknown as PublisherProfileOutput;
    assert.equal(d.found_by, "doi");
    assert.deepEqual(d.names, ["Public Library of Science"]);
    assert.deepEqual(d.by_year.map(v => v.value), ["2015", "2026"]);
    assert.equal(d.coverage.current.abstracts, 0.92);
    assert.equal(d.coverage.backfile.abstracts, 0.18);
    assert.deepEqual([d.notices.retracted, d.notices.concern, d.notices.corrected], [1563, 633, 16013]);
    assert.match(textOf(r), /Recent records \(this year and the two before\) with: references 100%, abstracts 92%/);
  });
});

test("a publisher prefix that is not Crossref's is refused with a pointer to the DOI lookup", async () => {
  await run([{ name: "prefix", match: api("/prefixes/10.5061"), status: 404, reply: "Resource not found." }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_get_publisher", arguments: { publisher: "10.5061" } });
    assert.equal(r.isError, true);
    assert.match(textOf(r), /10\.5061 is not a Crossref DOI prefix/);
  });
});

test("a journal found by name, with its coverage and notices", async () => {
  const nature = { title: "Nature", publisher: "Springer", ISSN: ["0028-0836"], "issn-type": [{ value: "0028-0836", type: "print" }], counts: { "total-dois": 448423, "current-dois": 13311, "backfile-dois": 435112 }, coverage: { "abstracts-current": 0.12 }, breakdowns: { "dois-by-issued-year": [[2026, 4374]] }, subjects: [] };
  await run([
    { name: "search", match: api("/journals", { query: "nature" }), reply: { status: "ok", message: { "total-results": 2, items: [{ ...nature, title: "NatureJobs", ISSN: ["1111-1111"], "issn-type": [{ value: "1111-1111", type: "print" }], counts: { "total-dois": 10 } }, nature] } } },
    { name: "journal", match: api("/journals/0028-0836"), reply: single(nature) },
    { name: "notices", match: api("/works", { filter: "issn:0028-0836", facet: "update-type:*" }), reply: { status: "ok", message: { "total-results": 0, items: [], facets: { "update-type": { values: { retraction: 123 } } } } } },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_get_journal", arguments: { journal: "nature" } });
    assert.notEqual(r.isError, true, textOf(r));
    const d = r.structuredContent as unknown as JournalProfileOutput;
    assert.equal(d.journal.title, "Nature");
    assert.equal(d.found_by, "name");
    assert.deepEqual(d.others.map(o => o.title), ["NatureJobs"]);
    assert.equal(d.notices.retracted, 123);
    assert.match(textOf(r), /Notices published: 123 retraction\./);
  });
});
