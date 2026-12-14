// Against the real Crossref and doi.org: run with `npm run test:live`, not in CI.
// These check that the services still answer the way the app expects. They
// assert stable facts (a famous paper's DOI, Nature's ISSN), not counts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../../server/create-server.js";
import type { DoiLookupOutput, FormatCitationsOutput, FunderSearchOutput, JournalSearchOutput, ReferencesOutput, SearchOutput } from "../../server/output-types.js";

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
