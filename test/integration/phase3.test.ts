// Phase 3's tool through a real MCP client, with Crossref and OpenCitations replaced by canned replies.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { CitingWorksOutput } from "../../server/output-types.js";
import { api, citationRows, list, openCitations, retraction, single, startHarness, textOf, work, type Call, type Route } from "../helpers/harness.js";

async function run(routes: Route[], body: (h: Awaited<ReturnType<typeof startHarness>>) => Promise<void>): Promise<void> {
  const h = await startHarness(routes);
  try {
    await body(h);
    assert.deepEqual(h.unmatched.map(c => c.url.toString()), [], "every request had a canned reply");
  } finally {
    await h.close();
  }
}

const CITED = "10.1016/s0140-6736(97)11096-0";
const WAKEFIELD = work(1, {
  DOI: CITED,
  title: ["RETRACTED: Ileal-lymphoid-nodular hyperplasia"],
  "is-referenced-by-count": 4000,
  "updated-by": [retraction("10.1016/s0140-6736(10)60175-4", "retraction-watch", [2010, 2, 6])],
});
const ROWS = citationRows(CITED, [
  ["10.1/before", "2009-05-01"],
  ["10.1/close", "2010"],
  ["10.1/soon", "2010-03"],
  ["10.1/later", "2012-06-01", true],
  ["pmid:123", "2015"],
  ["10.5061/dryad.9", "2016-01-01"],
]);
const CITING = [
  work(2, { DOI: "10.1/before" }),
  work(3, { DOI: "10.1/close" }),
  work(4, { DOI: "10.1/soon" }),
  work(5, { DOI: "10.1/later", "updated-by": [retraction("10.1/later-notice", "publisher", [2014, 1, 1])] }),
];
const byDoi = (call: Call) => list(CITING.filter(w => (call.url.searchParams.get("filter") ?? "").includes(String(w.DOI))));
const call = async (client: Awaited<ReturnType<typeof startHarness>>["client"], args: Record<string, unknown>) => {
  const r = await client.callTool({ name: "crossref_citing_works", arguments: args });
  assert.ok(!r.isError, textOf(r));
  return { data: r.structuredContent as unknown as CitingWorksOutput, text: textOf(r) };
};

test("a retracted work's citing works: split around the retraction, a list cut short asked for again, and the list kept for the next page", async () => {
  let asked = 0;
  const before = process.env.CROSSREF_MAILTO;
  process.env.CROSSREF_MAILTO = "someone@example.org";
  try {
    await run([
      { name: "cited", match: api(`/works/${CITED}`), reply: single(WAKEFIELD) },
      { name: "by DOI", match: api("/works", { filter: /^doi:/ }), reply: byDoi },
      // The first reply is cut short, as OpenCitations' server sometimes does
      { name: "citations", match: openCitations(CITED), reply: () => (++asked === 1 ? JSON.stringify(ROWS).slice(0, 200) : ROWS) },
    ], async ({ client, calls }) => {
      const { data, text } = await call(client, { doi: "https://doi.org/10.1016/S0140-6736(97)11096-0" });
      assert.equal(asked, 2, "asked again after a list cut short");
      assert.equal(data.total, 6);
      assert.equal(data.with_doi, 5);
      assert.equal(data.crossref_count, 4000);
      assert.equal(data.self_author, 1);
      const n = data.notice!;
      assert.deepEqual([n.level, n.date, n.before, n.after, n.unclear, n.a_year_on], ["retracted", "2010-02-06", 1, 4, 1, 3]);
      assert.deepEqual(data.citing.map(c => c.date), ["2016-01-01", "2015", "2012-06-01", "2010-03", "2010", "2009-05-01"]);
      assert.deepEqual(data.citing.map(c => c.period), ["after", "after", "after", "after", "unclear", "before"]);
      // Crossref's records fill in the citing works it holds, with their own status
      assert.equal(data.citing[0].work, null);
      assert.equal(data.citing[0].doi, "10.5061/dryad.9");
      assert.deepEqual(data.citing[1].ids, ["pmid:123", "openalex:W4"]);
      assert.equal(data.citing[2].work?.status, "retracted");
      assert.equal(data.by_year.length, 2016 - 2009 + 1);
      assert.match(text, /OpenCitations lists 6 citing works \(5 with a DOI\); Crossref counts 4,000/);
      assert.match(text, /after it: 4, of which 3 a year or more after/);
      assert.match(text, /1 on this page is itself retracted/);
      // Only the app's name goes to OpenCitations
      for (const c of calls.filter(c => c.url.hostname === "api.opencitations.net")) {
        assert.doesNotMatch(c.headers["User-Agent"] ?? "", /someone@example\.org/);
        assert.doesNotMatch(c.url.href, /someone/);
      }

      const after = await call(client, { doi: CITED, period: "after", sort: "oldest", rows: 2 });
      assert.equal(asked, 2, "the list is kept, not fetched again");
      assert.deepEqual(after.data.citing.map(c => c.date), ["2010-03", "2012-06-01"]);
      assert.deepEqual(after.data.page, { total: 4, offset: 0, count: 2, rows: 2, next: 2 });
      assert.match(after.text, /published after the notice, oldest first \(1–2 of 4\)/);
    });
  } finally {
    if (before === undefined) delete process.env.CROSSREF_MAILTO;
    else process.env.CROSSREF_MAILTO = before;
  }
});

test("a work nobody cites in OpenCitations, and OpenCitations failing every time", async () => {
  await run([
    { name: "cited", match: api("/works/10.1234/example.7"), reply: single(work(7)) },
    { name: "none", match: openCitations("10.1234/example.7"), reply: [] },
    { name: "cited 8", match: api("/works/10.1234/example.8"), reply: single(work(8)) },
    { name: "broken", match: openCitations("10.1234/example.8"), reply: "[{\"oci\": \"06" },
  ], async ({ client, calls }) => {
    const { data, text } = await call(client, { doi: "10.1234/example.7" });
    assert.equal(data.total, 0);
    assert.equal(data.notice, null);
    assert.match(text, /OpenCitations lists no works citing this one\. Crossref counts 70/);
    const r = await client.callTool({ name: "crossref_citing_works", arguments: { doi: "10.1234/example.8" } });
    assert.equal(r.isError, true);
    assert.match(textOf(r), /OpenCitations did not give the list of citing works \(the list came back cut short, after 4 tries\)/);
    assert.equal(calls.filter(c => c.url.pathname.includes("example.8") && c.url.hostname === "api.opencitations.net").length, 4);
  });
});

test("CITING_WORKS=off: the tool is absent, OpenCitations is never asked, and views do not offer the list", async () => {
  const before = process.env.CITING_WORKS;
  process.env.CITING_WORKS = "off";
  try {
    await run([], async ({ client, calls }) => {
      const { tools } = await client.listTools();
      assert.ok(!tools.some(t => t.name === "crossref_citing_works"));
      const page = await client.readResource({ uri: "ui://crossref/search.html" });
      const html = String((page.contents[0] as { text?: string }).text);
      assert.match(html, /data-citing-works="off"/);
      assert.equal(calls.length, 0);
    });
  } finally {
    if (before === undefined) delete process.env.CITING_WORKS;
    else process.env.CITING_WORKS = before;
  }
});
