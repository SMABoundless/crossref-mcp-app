// Against the real Crossref and doi.org: run with `npm run test:live`, not in CI.
// These check that the services still answer the way the app expects. They
// assert stable facts (a famous paper's DOI, Nature's ISSN), not counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../../server/create-server.js";
import type {
  CheckReferencesOutput, CheckRetractionsOutput, CitingWorksOutput, CountWorksOutput, DoiLookupOutput, FormatCitationsOutput, FunderProfileOutput, FunderSearchOutput,
  JournalProfileOutput, JournalSearchOutput, PublisherProfileOutput, ReferencesOutput, RelatedWorksOutput, SearchOutput,
} from "../../server/output-types.js";

async function connect(): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  const client = new Client({ name: "live-test", version: "1.0.0" });
  await client.connect(b);
  return client;
}

const client = await connect();
const call = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const r = await client.callTool({ name, arguments: args });
  assert.notEqual(r.isError, true, JSON.stringify(r.content));
  return r.structuredContent as T;
};

test("a whole citation finds its work", async () => {
  const d = await call<SearchOutput>("crossref_search", { bibliographic: "LeCun Bengio Hinton 2015 Deep learning Nature 521 436", count: 3 });
  assert.equal(d.works[0].doi.toLowerCase(), "10.1038/nature14539");
});

test("a retired alias leads to the record Crossref keeps", async () => {
  const d = await call<DoiLookupOutput>("crossref_doi_lookup", { doi: "10.1016/j.rpd.2017.11.006" });
  assert.equal(d.kind, "work");
  if (d.kind === "work") assert.equal(d.work.doi, "10.22201/iiec.20078951e.2017.191.58747");
});

test("a DataCite DOI is named as DataCite's", async () => {
  const d = await call<DoiLookupOutput>("crossref_doi_lookup", { doi: "10.5061/dryad.8515" });
  assert.equal(d.kind, "elsewhere");
  if (d.kind === "elsewhere") assert.equal(d.agency, "DataCite");
});

test("a reference list is read and checked", async () => {
  const d = await call<ReferencesOutput>("crossref_references", { doi: "10.1016/j.cell.2020.02.052" });
  assert.ok(d.references.length > 40);
  assert.equal(d.checked, true);
});

test("Nature comes first for nature, and the US NSF for its name", async () => {
  const j = await call<JournalSearchOutput>("crossref_journal_search", { query: "nature", count: 3 });
  assert.equal(j.journals[0].title, "Nature");
  const f = await call<FunderSearchOutput>("crossref_funder_search", { query: "national science foundation", count: 3 });
  assert.equal(f.funders[0].id, "100000001");
});

test("doi.org formats a citation, and refuses a style it does not know", async () => {
  const d = await call<FormatCitationsOutput>("crossref_format_citations", { dois: ["10.1038/nature14539"], style: "apa" });
  assert.match(d.citations[0].text ?? "", /LeCun, Y\., Bengio, Y\., & Hinton, G\. \(2015\)/);
  const r = await client.callTool({ name: "crossref_format_citations", arguments: { dois: ["10.1038/nature14539"], style: "oxford" } });
  assert.equal(r.isError, true);
  assert.ok((r.structuredContent as unknown as FormatCitationsOutput).suggestions.length > 0);
});

test.after(() => client.close());

test("a reference list: a right one found, a retracted one flagged, a DOI belonging to another work caught, an invented one not found", async () => {
  const d = await call<CheckReferencesOutput>("crossref_check_references", {
    text: [
      "LeCun Y, Bengio Y, Hinton G. Deep learning. Nature. 2015;521(7553):436-44.",
      "Wakefield AJ, Murch SH, Anthony A, et al. Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children. Lancet. 1998;351(9103):637-41.",
      "He K, Zhang X, Ren S, Sun J. Deep residual learning for image recognition. CVPR 2016, pp. 770-778. doi:10.1038/nature14539",
      "Smith J, Okafor A. Purple elephants in quantum gardens: a randomized trial. J Imag Res. 2019;12:1-9.",
    ].join("\n"),
  });
  assert.deepEqual(d.references.map(r => r.verdict), ["found", "found", "found_with_errors", "not_found"]);
  assert.equal(d.references[1].work?.status, "retracted");
  assert.equal(d.references[2].work?.doi.toLowerCase(), "10.1109/cvpr.2016.90");
  assert.deepEqual(d.references[2].problems.map(p => p.field), ["doi"]);
});

test("retractions are found for a batch of DOIs; a DataCite DOI is not in Crossref", async () => {
  const d = await call<CheckRetractionsOutput>("crossref_check_retractions", { dois: ["10.1016/S0140-6736(97)11096-0", "10.1038/nature14539", "10.5061/dryad.8515"] });
  assert.equal(d.counts.retracted, 1);
  assert.deepEqual(d.not_found, ["10.5061/dryad.8515"]);
});

test("a published article's preprint is found from the preprint's side too", async () => {
  const d = await call<RelatedWorksOutput>("crossref_related_works", { doi: "10.1364/OE.572415" });
  const pre = d.groups.find(g => g.type === "has-preprint");
  assert.ok(pre && pre.items.some(i => i.id.toLowerCase() === "10.1364/opticaopen.29459153.v1"));
});

test("counts, a funder, a publisher and a journal", async () => {
  const c = await call<CountWorksOutput>("crossref_count_works", { query: "crispr", year_from: 2020, by: ["year", "notice"] });
  assert.ok(c.total > 10_000);
  assert.ok(c.groups[0].values.some(v => v.value === "2021"));
  const f = await call<FunderProfileOutput>("crossref_get_funder", { funder: "100000076" });
  assert.equal(f.parents[0]?.id, "100000001");
  assert.ok(f.with_descendants! >= f.work_count);
  const p = await call<PublisherProfileOutput>("crossref_get_publisher", { publisher: "10.1371" });
  assert.equal(p.id, "340");
  assert.ok(p.notices.retracted > 100);
  const j = await call<JournalProfileOutput>("crossref_get_journal", { journal: "0028-0836" });
  assert.equal(j.journal.title, "Nature");
  assert.ok(j.by_year.length > 100);
});

test("a retracted paper's citing works come from OpenCitations, split around its retraction", async () => {
  const d = await call<CitingWorksOutput>("crossref_citing_works", { doi: "10.1016/S0140-6736(97)11096-0", period: "after", rows: 10 });
  assert.ok(d.total > 1500, `${d.total} citing works`);
  assert.equal(d.notice?.level, "retracted");
  assert.ok(d.notice!.date.startsWith("2010"));
  assert.ok(d.notice!.after > 500 && d.notice!.before > 300);
  assert.equal(d.citing.length, 10);
  assert.ok(d.citing.every(c => c.period === "after"));
  assert.ok(d.citing.filter(c => c.work).length >= 5, "most of the page has Crossref records");
});
