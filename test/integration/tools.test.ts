// Every tool through a real MCP client, with Crossref and doi.org replaced by canned replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DoiLookupOutput, ExportOutput, FormatCitationsOutput, FunderSearchOutput, JournalSearchOutput, ReferencesOutput, SearchOutput } from "../../server/output-types.js";
import { SERVER_VERSION } from "../../server/constants.js";
import { UI_FILES } from "../../server/resources/ui-resources.js";
import { SKILL_URI } from "../../server/resources/skill.js";
import { spacingFor, throttle } from "../../server/services/client.js";
import { SUMMARIZED_TOOLS, summarize } from "../../ui/shared/utils/summary.js";
import { agencies, agencyOf, api, doiOrg, list, retraction, single, startHarness, textOf, work, type Route } from "../helpers/harness.js";

const TOOLS = [
  "crossref_search", "crossref_title_search", "crossref_author_search", "crossref_journal_works", "crossref_doi_lookup", "crossref_references",
  "crossref_journal_search", "crossref_funder_search", "crossref_format_citations", "crossref_export_ris", "crossref_export_bibtex",
  "crossref_check_references", "crossref_check_retractions", "crossref_related_works", "crossref_count_works",
  "crossref_get_funder", "crossref_get_publisher", "crossref_get_journal", "crossref_citing_works",
];

async function run(routes: Route[], body: (h: Awaited<ReturnType<typeof startHarness>>) => Promise<void>): Promise<void> {
  const h = await startHarness(routes);
  try {
    await body(h);
    assert.deepEqual(h.unmatched.map(c => c.url.toString()), [], "every request had a canned reply");
  } finally {
    await h.close();
  }
}

test("the nineteen tools are listed, read-only, described, each with its own view; the guide is a resource", async () => {
  await run([], async ({ client }) => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), [...TOOLS].sort());
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true, t.name);
      assert.ok((t.description ?? "").length > 80, `${t.name} is described`);
      const uri = (t._meta as { ui?: { resourceUri?: string } })?.ui?.resourceUri;
      assert.equal(uri, `ui://crossref/${t.name.replace(/^crossref_/, "").replace(/_/g, "-")}.html`, t.name);
      assert.ok(UI_FILES.includes(uri!.slice("ui://crossref/".length, -".html".length)), `${t.name}'s view is served`);
      assert.ok(SUMMARIZED_TOOLS.includes(t.name), `${t.name} has a fold label`);
    }
    const { resources } = await client.listResources();
    assert.ok(resources.some(r => r.uri === SKILL_URI));
    const guide = await client.readResource({ uri: SKILL_URI });
    assert.match((guide.contents[0] as { text: string }).text, /^---\nname: crossref-guide/);
  });
});

test("the server introduces itself: every tool is named in its instructions", async () => {
  await run([], async ({ client }) => {
    const instructions = client.getInstructions() ?? "";
    const { tools } = await client.listTools();
    for (const t of tools) {
      // A whole name, so that crossref_search does not pass for another tool that starts the same way
      assert.match(instructions, new RegExp(`\\b${t.name}\\b(?!_)`), `${t.name} is in the instructions`);
    }
    assert.ok(instructions.includes(SKILL_URI), "the instructions point at the fuller guide");
    // Short, because every conversation carries it
    assert.ok(instructions.length < 2000, `${instructions.length} characters`);
  });
});

test("a search sends its fields and filters, keeps a lean field list, and pages by offset", async () => {
  await run([
    {
      name: "search",
      match: api("/works", { "query.bibliographic": "LeCun 2015 Deep learning", filter: "from-pub-date:2015,type:journal-article", rows: "2", offset: "4", select: /^DOI,title,/ }),
      reply: list([work(1), work(2, { "updated-by": [retraction("10.1/n")] })], 1234),
    },
  ], async ({ client }) => {
    const result = await client.callTool({ name: "crossref_search", arguments: { bibliographic: "LeCun 2015 Deep learning", year_from: 2015, work_type: "journal-article", count: 2, offset: 4 } });
    const data = result.structuredContent as unknown as SearchOutput;
    assert.deepEqual(data.page, { total: 1234, offset: 4, count: 2, rows: 2, next: 6 });
    assert.equal(data.works[1].status, "retracted");
    const text = textOf(result);
    assert.match(text, /1,234 works; showing 5–6/);
    assert.match(text, /More: call again with offset 6/);
    assert.match(text, /One work on this page is retracted/);
    assert.match(text, /### 6\. Example work 2\n\*\*RETRACTED\*\*/);
    assert.deepEqual(summarize("crossref_search", data, {}).alerts, [{ tone: "bad", text: "1 retracted" }]);
  });
});

test("a search with nothing to look for, a bad funder or a bad ISSN is refused without asking Crossref", async () => {
  await run([], async ({ client, calls }) => {
    for (const [args, said] of [
      [{}, /Give some words/],
      [{ query: "x", funder: "NSF" }, /crossref_funder_search/],
      [{ query: "x", issn: "nature" }, /not an ISSN/],
    ] as const) {
      const r = await client.callTool({ name: "crossref_search", arguments: args });
      assert.equal(r.isError, true);
      assert.match(textOf(r), said);
    }
    assert.equal(calls.length, 0);
  });
});

test("the title, author and journal searches send their own fields; a journal's works are named for the journal", async () => {
  await run([
    { name: "title", match: api("/works", { "query.title": "deep learning", sort: "score" }), reply: list([work(1)]) },
    { name: "author", match: api("/works", { "query.author": "Yann LeCun", query: "vision" }), reply: list([work(2)]) },
    { name: "journal", match: api("/works", { filter: "issn:0028-0836", sort: "published", order: "desc" }), reply: list([work(3, { "container-title": ["Nature"] })], 448_000) },
  ], async ({ client }) => {
    await client.callTool({ name: "crossref_title_search", arguments: { title: "deep learning" } });
    await client.callTool({ name: "crossref_author_search", arguments: { author: "Yann LeCun", query: "vision" } });
    const j = await client.callTool({ name: "crossref_journal_works", arguments: { issn: "00280836" } });
    assert.equal((j.structuredContent as unknown as SearchOutput).label, "Works in Nature");
    assert.match(textOf(j), /^Works in Nature — ISSN 0028-0836: 448,000 works/);
  });
});

test("a page near Crossref's offset limit is cut to fit, and one past it is refused", async () => {
  await run([], async ({ client, calls }) => {
    const r = await client.callTool({ name: "crossref_search", arguments: { query: "x", offset: 10_000 } });
    assert.equal(r.isError, true);
    assert.equal(calls.length, 0);
  });
  await run([{ name: "last", match: api("/works", { offset: "9990", rows: "10" }), reply: list([], 50_000) }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_search", arguments: { query: "x", offset: 9_990, count: 20 } });
    assert.equal((r.structuredContent as unknown as SearchOutput).page.rows, 10, "rows cut to fit");
  });
});

test("a DOI lookup forgives pasted punctuation and says so", async () => {
  await run([
    { name: "with stop", match: api("/works/10.1234/example.7."), status: 404, reply: "Resource not found." },
    { name: "without", match: api("/works/10.1234/example.7"), reply: single(work(7)) },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_doi_lookup", arguments: { doi: "https://doi.org/10.1234/example.7." } });
    const data = r.structuredContent as unknown as DoiLookupOutput;
    assert.equal(data.kind, "work");
    assert.equal(data.asked, "10.1234/example.7.");
    assert.match(data.notices[0], /punctuation at its end/);
    assert.match(textOf(r), /# Example work 7/);
    assert.match(textOf(r), /Abstract:\nAn abstract about topic 7\./);
  });
});

test("a retired alias is followed to the record Crossref keeps", async () => {
  await run([{ name: "alias", match: api("/works/10.1016/old.1"), reply: single(work(8, { DOI: "10.5555/prime.8" })) }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_doi_lookup", arguments: { doi: "10.1016/old.1" } });
    assert.match(textOf(r), /^10\.1016\/old\.1 is a retired alias: Crossref keeps this record under 10\.5555\/prime\.8\. Cite 10\.5555\/prime\.8\./);
  });
});

test("a DataCite DOI is named as such, with what DataCite records", async () => {
  const csl = { type: "dataset", title: "Data from: a study", author: [{ given: "Ann", family: "Data" }], issued: { "date-parts": [[2011, 2, 1]] }, publisher: "Dryad", URL: "https://datadryad.org/x" };
  await run([
    { name: "not crossref", match: api("/works/10.5061/dryad.1"), status: 404, reply: "Resource not found." },
    { name: "agency", match: agencyOf(), reply: agencies({ "10.5061/dryad.1": "DataCite" }) },
    { name: "csl", match: doiOrg("10.5061/dryad.1", /citationstyles\.csl\+json/), reply: csl, headers: { "content-type": "application/vnd.citationstyles.csl+json" } },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_doi_lookup", arguments: { doi: "10.5061/dryad.1" } });
    const data = r.structuredContent as unknown as DoiLookupOutput;
    assert.equal(data.kind, "elsewhere");
    if (data.kind !== "elsewhere") return;
    assert.equal(data.agency, "DataCite");
    assert.deepEqual(data.record, { title: "Data from: a study", authors: ["Ann Data"], year: 2011, container: null, publisher: "Dryad", type: "dataset", url: "https://datadryad.org/x" });
    assert.match(textOf(r), /registered with DataCite, not Crossref/);
    assert.deepEqual(summarize("crossref_doi_lookup", data).alerts, [{ tone: "warn", text: "Not in Crossref" }]);
  });
});

test("the contact address goes to Crossref's API only, not to doi.org", async () => {
  const before = process.env.CROSSREF_MAILTO;
  process.env.CROSSREF_MAILTO = "someone@example.org";
  try {
    await run([
      { name: "not crossref", match: api("/works/10.5061/dryad.1"), status: 404, reply: "Resource not found." },
      { name: "agency", match: agencyOf(), reply: agencies({ "10.5061/dryad.1": "DataCite" }) },
      { name: "csl", match: doiOrg("10.5061/dryad.1", /citationstyles\.csl\+json/), reply: { type: "dataset", title: "T" }, headers: { "content-type": "application/vnd.citationstyles.csl+json" } },
    ], async ({ client, calls }) => {
      await client.callTool({ name: "crossref_doi_lookup", arguments: { doi: "10.5061/dryad.1" } });
      const crossref = calls.filter(c => c.url.hostname === "api.crossref.org");
      const others = calls.filter(c => c.url.hostname !== "api.crossref.org");
      assert.ok(crossref.length >= 1 && others.length >= 2);
      for (const c of crossref) assert.match(c.headers["User-Agent"], /mailto:someone@example\.org/);
      for (const c of others) {
        assert.doesNotMatch(c.headers["User-Agent"], /someone@example\.org/, c.url.href);
        assert.doesNotMatch(c.url.href, /someone/, c.url.href);
      }
    });
  } finally {
    if (before === undefined) delete process.env.CROSSREF_MAILTO;
    else process.env.CROSSREF_MAILTO = before;
  }
});

test("a DOI no agency registered is an error that suggests a typing mistake", async () => {
  await run([
    { name: "none", match: api("/works/10.9999/nope"), status: 404, reply: "Resource not found." },
    { name: "agency", match: agencyOf(), reply: agencies({}) },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_doi_lookup", arguments: { doi: "10.9999/nope" } });
    assert.equal(r.isError, true);
    assert.match(textOf(r), /No agency has registered the DOI 10\.9999\/nope/);
  });
});

test("a reference list is checked in one batch, and problems are counted and marked", async () => {
  const refs = [
    { key: "r1", DOI: "10.1234/example.1", "doi-asserted-by": "publisher", unstructured: "Example1 A. Example work 1. J Ex. 2021." },
    { key: "r2", DOI: "10.1234/example.2", "doi-asserted-by": "crossref", author: "Example2", year: "2022", "article-title": "Example work 2" },
    { key: "r3", DOI: "10.5061/dryad.1", unstructured: "A dataset." },
    { key: "r4", unstructured: "A book with no DOI." },
  ];
  await run([
    { name: "citing", match: api("/works/10.1234/example.9"), reply: single(work(9, { reference: refs })) },
    {
      name: "batch",
      match: api("/works", { filter: "doi:10.1234/example.1,doi:10.1234/example.2,doi:10.5061/dryad.1", rows: "3" }),
      reply: list([work(1, { "updated-by": [retraction("10.1/n", "retraction-watch")] }), work(2, { "updated-by": [{ DOI: "10.1/c", type: "correction", source: "publisher" }] })]),
    },
  ], async ({ client, calls }) => {
    const r = await client.callTool({ name: "crossref_references", arguments: { doi: "10.1234/example.9" } });
    const data = r.structuredContent as unknown as ReferencesOutput;
    assert.equal(calls.length, 2, "the record, then one batch for every cited DOI");
    assert.equal(data.references.length, 4);
    assert.equal(data.with_doi, 3);
    assert.equal(data.not_in_crossref, 1);
    assert.deepEqual(data.flagged, { retracted: 1, concern: 0, corrected: 1, updated: 0 });
    assert.equal(data.references[0].work?.status, "retracted");
    const text = textOf(r);
    assert.match(text, /\*\*Cited works with problems: 1 retracted\.\*\*/);
    assert.match(text, /1\. Example1 A\. Example work 1\. J Ex\. 2021\.\n {3}DOI: 10\.1234\/example\.1\n {3}RETRACTED: Retraction, 2023-05-01/);
    assert.match(text, /2\. Example2 \(2022\)\. Example work 2\.\n {3}DOI: 10\.1234\/example\.2 \(matched by Crossref\)/);
    assert.deepEqual(summarize("crossref_references", data).alerts, [{ tone: "bad", text: "1 cited work retracted" }]);

    // The cited works are now the latest list: exporting with no DOIs exports them, from memory
    const e = await client.callTool({ name: "crossref_export_ris", arguments: {} });
    assert.equal((e.structuredContent as unknown as ExportOutput).records, 2);
    assert.equal((e.structuredContent as unknown as ExportOutput).flagged, 1);
    assert.equal(calls.length, 2);
  });
});

test("a work whose publisher kept its reference list closed says so", async () => {
  await run([{ name: "closed", match: api("/works/10.1234/example.5"), reply: single(work(5, { "references-count": 40 })) }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_references", arguments: { doi: "10.1234/example.5" } });
    assert.match(textOf(r), /Crossref counts 40 references, but the publisher has not made the list open/);
  });
});

test("journals are ranked by name, then size, unless Crossref's order is asked for", async () => {
  const journal = (title: string, total: number, issn: string) => ({ title, publisher: "Springer", "issn-type": [{ value: issn, type: "print" }], counts: { "total-dois": total, "current-dois": 10 }, coverage: { "abstracts-current": 0.25 }, subjects: [] });
  const items = [journal("NatureJobs", 0, "0001-0001"), journal("Nature Reviews Cancer", 5000, "0002-0002"), journal("Nature", 448_000, "0028-0836"), journal("Nature Communications", 92_000, "2041-1723")];
  await run([{ name: "journals", match: api("/journals", { query: "nature" }), reply: { status: "ok", message: { "total-results": 290, items } } }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_journal_search", arguments: { query: "nature", count: 3 } });
    const data = r.structuredContent as unknown as JournalSearchOutput;
    assert.deepEqual(data.journals.map(j => j.title), ["Nature", "Nature Communications", "Nature Reviews Cancer"]);
    assert.equal(data.journals[0].coverage.abstracts, 0.25);
    const own = await client.callTool({ name: "crossref_journal_search", arguments: { query: "nature", count: 2, order: "crossref" } });
    assert.deepEqual((own.structuredContent as unknown as JournalSearchOutput).journals.map(j => j.title), ["NatureJobs", "Nature Reviews Cancer"]);
  });
});

test("funders whose name matches come first, then those whose other name does", async () => {
  const funder = (id: string, name: string, alt: string[] = [], replacedBy: string[] = []) => ({ id, name, location: "Somewhere", "alt-names": alt, replaces: [], "replaced-by": replacedBy });
  const items = [
    funder("501100001711", "Schweizerischer Nationalfonds", ["Swiss National Science Foundation"]),
    funder("501100008982", "National Science Foundation of Sri Lanka", ["National Science Foundation"]),
    funder("100000001", "National Science Foundation", ["NSF"]),
  ];
  await run([{ name: "funders", match: api("/funders", { query: "national science foundation" }), reply: { status: "ok", message: { "total-results": 110, items } } }], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_funder_search", arguments: { query: "national science foundation" } });
    const data = r.structuredContent as unknown as FunderSearchOutput;
    assert.deepEqual(data.funders.map(f => f.id), ["100000001", "501100008982", "501100001711"]);
    assert.match(textOf(r), /1\. National Science Foundation \(Somewhere\) — ID 100000001/);
  });
});

test("exports take the DOIs named, report repeats and what was not found, and BibTeX avoids keys in use", async () => {
  await run([
    {
      name: "batch",
      match: api("/works", { filter: /^doi:10\.1234\/example\.1,doi:10\.1234\/example\.2,doi:10\.9999\/gone$/ }),
      reply: list([work(1), work(2, { "updated-by": [{ DOI: "10.1/e", type: "expression_of_concern", source: "publisher" }] })]),
    },
  ], async ({ client }) => {
    const r = await client.callTool({
      name: "crossref_export_bibtex",
      arguments: { dois: ["10.1234/example.1", "https://doi.org/10.1234/EXAMPLE.1", "10.1234/example.2", "10.9999/gone", "not a doi"], taken_keys: ["Example12021Example"], include_abstracts: false },
    });
    const data = r.structuredContent as unknown as ExportOutput;
    assert.equal(data.records, 2);
    assert.equal(data.duplicates_removed, 1);
    assert.deepEqual(data.not_found, ["not a doi", "10.9999/gone"]);
    assert.equal(data.flagged, 1);
    assert.match(data.filename, /^crossref-export-\d{4}-\d{2}-\d{2}\.bib$/);
    assert.ok(data.content.startsWith("@article{Example12021Examplea,"));
    assert.ok(data.content.includes("note = {EXPRESSION OF CONCERN per Crossref"));
    const text = textOf(r);
    assert.match(text, /1 repeated record removed/);
    assert.match(text, /Not DOIs, so not in the file: not a doi/);
    assert.match(text, /Not in Crossref, so not in the file: 10\.9999\/gone/);
  });
});

test("an export with nothing to export says how to get something", async () => {
  await run([], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_export_ris", arguments: {} });
    assert.match(textOf(r), /Nothing to export\. Run a search first/);
  });
});

test("a call that fails leaves nothing to export, not the results before it", async () => {
  const failing: [string, Record<string, unknown>][] = [
    ["crossref_search", { query: "refused" }],
    ["crossref_title_search", { title: "refused" }],
    ["crossref_author_search", { author: "refused" }],
    ["crossref_journal_works", { issn: "0028-0836" }],
    ["crossref_doi_lookup", { doi: "10.1234/refused" }],
    ["crossref_references", { doi: "10.1234/refused" }],
    ["crossref_citing_works", { doi: "10.1234/refused" }],
    ["crossref_check_retractions", { dois: ["10.1234/refused"] }],
    ["crossref_get_funder", { funder: "100000001" }],
  ];
  await run([
    { name: "found", match: api("/works", { query: "found" }), reply: list([work(1)]) },
    { name: "refused", match: call => call.url.hostname === "api.crossref.org" && !call.url.search.includes("query=found"), status: 400, reply: { status: "failed", message: [{ message: "Refused" }] } },
  ], async ({ client }) => {
    for (const [name, args] of failing) {
      await client.callTool({ name: "crossref_search", arguments: { query: "found" } });
      assert.match(textOf(await client.callTool({ name: "crossref_export_ris", arguments: {} })), /RIS export: 1 record/);
      assert.equal((await client.callTool({ name, arguments: args })).isError, true, name);
      assert.match(textOf(await client.callTool({ name: "crossref_export_ris", arguments: {} })), /Nothing to export/, name);
    }
    // The work shown before can still be exported by name, without asking again
    assert.match(textOf(await client.callTool({ name: "crossref_export_ris", arguments: { dois: ["10.1234/example.1"] } })), /RIS export: 1 record/);
  });
});

test("citations are formatted by doi.org in the style asked for; a DOI it cannot do is reported on its own", async () => {
  await run([
    { name: "apa", match: doiOrg("10.1234/example.1", /style=modern-language-association; locale=en-GB/), reply: "Example1, Ada. “Example Work 1.” <i>Journal of Examples</i>, vol. 12, 2021.", headers: { "content-type": "text/x-bibliography" } },
    { name: "none", match: doiOrg("10.9999/gone"), status: 404, reply: "<html>not found</html>", headers: { "content-type": "text/html" } },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_format_citations", arguments: { dois: ["10.1234/example.1", "10.9999/gone", "nonsense"], style: "MLA", locale: "en-GB" } });
    const data = r.structuredContent as unknown as FormatCitationsOutput;
    assert.equal(data.style, "modern-language-association");
    assert.equal(data.citations[0].text, "Example1, Ada. “Example Work 1.” Journal of Examples, vol. 12, 2021.");
    assert.deepEqual(data.citations[0].runs.filter(x => x.italic).map(x => x.text), ["Journal of Examples"]);
    assert.equal(data.citations[1].error, "No such DOI is registered.");
    assert.equal(data.citations[2].error, "Not a DOI.");
    assert.match(textOf(r), /^1 of 3 citations in modern-language-association \(en-GB\):/);
  });
});

test("an unknown style is refused with names that contain its words", async () => {
  await run([
    { name: "refused", match: doiOrg("10.1234/example.1"), status: 406, reply: JSON.stringify({ code: "style-not-found", message: "Style not found" }) },
    { name: "styles", match: call => call.url.hostname === "citation.doi.org", reply: ["apa", "oxford-guide-to-style-notes", "oxford-journals-scimed-numeric", "nature"] },
  ], async ({ client }) => {
    const r = await client.callTool({ name: "crossref_format_citations", arguments: { dois: ["10.1234/example.1"], style: "oxford" } });
    assert.equal(r.isError, true);
    const data = r.structuredContent as unknown as FormatCitationsOutput;
    assert.deepEqual(data.suggestions, ["oxford-guide-to-style-notes", "oxford-journals-scimed-numeric"]);
    assert.match(textOf(r), /no citation style called "oxford"\. Styles whose names contain those words: oxford-guide-to-style-notes/);
  });
});

test("requests carry the contact address, are spaced by the limit Crossref states, and are retried when refused for speed", async () => {
  const before = process.env.CROSSREF_MAILTO;
  process.env.CROSSREF_MAILTO = "someone@example.org";
  try {
    await run([
      {
        name: "busy then fine",
        match: api("/works", { mailto: "someone@example.org" }),
        status: [429, 200],
        reply: list([work(1)]),
        headers: { "x-rate-limit-limit": "3", "x-rate-limit-interval": "1s", "x-api-pool": "polite-array" },
      },
    ], async ({ client, calls }) => {
      const r = await client.callTool({ name: "crossref_search", arguments: { query: "x" } });
      assert.notEqual(r.isError, true);
      assert.equal(calls.length, 2, "one refusal, one retry");
      assert.equal(calls[0].headers["User-Agent"], `crossref-mcp-app/${SERVER_VERSION} (https://github.com/SMABoundless/crossref-mcp-app; mailto:someone@example.org)`);
      // The gap learned is what Crossref said, three a second, with a tenth more for safety
      const scale = throttle.scale;
      throttle.scale = 1;
      try {
        assert.ok(Math.abs(spacingFor("list") - (1000 / 3) * 1.1) < 0.01);
      } finally {
        throttle.scale = scale;
      }
    });
  } finally {
    if (before === undefined) delete process.env.CROSSREF_MAILTO;
    else process.env.CROSSREF_MAILTO = before;
  }
});

test("a refusal that outlasts the retries says what to do", async () => {
  const before = process.env.CROSSREF_MAILTO;
  delete process.env.CROSSREF_MAILTO;
  try {
    await run([{ name: "always busy", match: api("/works"), status: 429, reply: "Too many requests" }], async ({ client, calls }) => {
      const r = await client.callTool({ name: "crossref_search", arguments: { query: "x" } });
      assert.equal(r.isError, true);
      assert.match(textOf(r), /refusing requests for going too fast.*CROSSREF_MAILTO/s);
      assert.equal(calls.length, 4, "the first try and three retries");
    });
  } finally {
    if (before !== undefined) process.env.CROSSREF_MAILTO = before;
  }
});
