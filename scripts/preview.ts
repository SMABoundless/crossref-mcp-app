// Makes a page per view that shows the built view with made-up data, for
// looking at the views in a browser without a host or a network connection.
//
//   npm run build && npm run preview
//   open dist/preview/search.html     (add #dark for the dark theme,
//                                      #open for views that start open,
//                                      or #dark-open for both)
//   open dist/preview/all.html        (every view stacked, as in a chat)
//
// Every view has a page of its own name; "search-empty" is a search that
// found nothing, "doi-lookup-retracted" a retracted work and
// "doi-lookup-elsewhere" a DataCite DOI.
//
// Each page embeds the built view in a frame and plays the host's part of the
// MCP Apps handshake: it answers the view's hello, then hands it a tool result.
// Buttons that call the server get made-up replies where there are some, and
// a refusal otherwise. This checks layout and colour only; the sandbox,
// links, clipboard and downloads have to be tested in a real host.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { COMMON_STYLES } from "../server/constants.js";
import type {
  DoiLookupOutput, ExportOutput, FormatCitationsOutput, FunderSearchOutput, JournalOutput, JournalSearchOutput, ReferenceOutput, ReferencesOutput,
  SearchOutput, UpdateOutput, WorkDetailOutput, WorkOutput,
} from "../server/output-types.js";

const UI = "dist/ui";
const OUT = "dist/preview";

// ---------- Made-up data ----------

const TITLES = [
  "An invented study of sample titles in preview data",
  "Placeholder findings on the layout of result cards: a made-up review",
  "Example record with a longer title that wraps onto a second line to show how the card copes with it",
  "Made-up methods for telling one citation from another",
];

const PEOPLE = [
  { name: "Ada Example", family: "Example", given: "Ada", orcid: "https://orcid.org/0000-0002-1825-0097", affiliations: ["University of Examples"] },
  { name: "Ben Sample", family: "Sample", given: "Ben", orcid: null, affiliations: ["Institute of Placeholders"] },
  { name: "Chen Placeholder", family: "Placeholder", given: "Chen", orcid: null, affiliations: [] },
  { name: "Dee Mockup", family: "Mockup", given: "Dee", orcid: "https://orcid.org/0000-0001-5109-3700", affiliations: ["University of Examples"] },
];

const notice = (type: string, label: string, level: UpdateOutput["level"], n: number, sources: string[], date = "2024-03-11"): UpdateOutput => ({
  type, label, level, doi: `10.1234/notice.${n}`, date, sources,
});
const RETRACTION = notice("retraction", "Retraction", "retracted", 1, ["publisher", "retraction-watch"]);
const CONCERN = notice("expression_of_concern", "Expression of concern", "concern", 2, ["publisher"], "2023-09-02");
const CORRECTION = notice("correction", "Correction", "corrected", 3, ["publisher"], "2022-06-20");

const work = (n: number, over: Partial<WorkOutput> = {}): WorkOutput => {
  const doi = `10.1234/preview.${n}`;
  return {
    doi,
    url: `https://doi.org/${doi}`,
    title: TITLES[n % TITLES.length],
    subtitle: null,
    authors: PEOPLE.slice(0, (n % 4) + 1),
    author_count: [1, 2, 3, 14][n % 4],
    year: 2025 - (n % 6),
    date: `${2025 - (n % 6)}-0${(n % 9) + 1}-15`,
    container: ["Journal of Preview Data", "Proceedings of the Made-up Results Conference", "Preview Preprints"][n % 3],
    volume: n % 3 === 0 ? "12" : null,
    issue: n % 3 === 0 ? "4" : null,
    pages: n % 3 === 0 ? "101-118" : null,
    type: ["journal-article", "proceedings-article", "posted-content"][n % 3],
    type_label: ["Journal article", "Conference paper", "Preprint"][n % 3],
    publisher: "Example Press",
    issn: n % 3 === 0 ? ["1234-5678"] : [],
    isbn: [],
    cited_by: [1284, 96, 7, 0][n % 4],
    references_count: [42, 18, 0, 63][n % 4],
    abstract: n % 4 === 1 ? null : "This abstract is placeholder text. It stands in for the summary a real work would carry, and is long enough to show how the expandable abstract lays out its lines when opened. Nothing in it is a finding.",
    abstract_truncated: n % 4 === 2,
    updates: [],
    status: null,
    update_to: [],
    open_licence: n % 2 === 0 ? "CC BY 4.0" : null,
    full_text: { url: `https://libkey.io/${doi}`, via: "LibKey" },
    relation_count: n % 3 === 2 ? 1 : 0,
    ...over,
  };
};

const works: WorkOutput[] = [
  work(0),
  work(1, { updates: [RETRACTION], status: "retracted" }),
  work(2),
  work(3, { updates: [CORRECTION], status: "corrected" }),
  work(4, { updates: [CONCERN], status: "concern" }),
];

const search: SearchOutput = {
  label: "Search",
  query: "“preview data layout”",
  filters: ["from 2020", "journal article"],
  sort: "relevance",
  page: { total: 1284, offset: 0, count: works.length, rows: 20, next: 20 },
  works,
  capped: false,
};

const detail = (over: Partial<WorkDetailOutput> = {}): WorkDetailOutput => ({
  ...work(0),
  authors: PEOPLE,
  author_count: 4,
  editors: [],
  subjects: ["Information Science", "Library and Information Sciences"],
  licences: [
    { url: "https://creativecommons.org/licenses/by/4.0/", label: "CC BY 4.0", open: true, version: "vor", start: "2025-01-15" },
    { url: "https://www.example.org/tdm-licence", label: null, open: false, version: "tdm", start: "2025-01-15" },
  ],
  funders: [{ name: "Example Research Foundation", id: "10.13039/100000001", awards: ["EX-2023-0042", "EX-2024-0007"] }],
  relations: [
    { type: "has-preprint", label: "Preprint of this work", items: [{ id: "10.1234/preprint.0", id_type: "doi", url: "https://doi.org/10.1234/preprint.0", asserted_by: "subject" }] },
    { type: "has-review", label: "Peer reviews", items: [{ id: "10.1234/review.0", id_type: "doi", url: "https://doi.org/10.1234/review.0", asserted_by: "object" }] },
  ],
  links: [],
  member: "1234",
  clinical_trials: [],
  alternative_ids: ["PREVIEW-0"],
  event: null,
  dates: { print: "2025-02-01", online: "2025-01-15", issued: "2025-01-15", created: "2024-12-20", approved: null },
  ...over,
});

const lookup: DoiLookupOutput = { kind: "work", asked: "10.1234/preview.0", work: detail(), notices: [] };
const lookupRetracted: DoiLookupOutput = {
  kind: "work",
  asked: "10.1234/old.1",
  work: detail({ ...work(1), title: TITLES[1], updates: [RETRACTION, CORRECTION], status: "retracted", authors: PEOPLE.slice(0, 2), author_count: 2 }),
  notices: ["10.1234/old.1 is a retired alias: Crossref keeps this record under 10.1234/preview.1. Cite 10.1234/preview.1."],
};
const lookupElsewhere: DoiLookupOutput = {
  kind: "elsewhere",
  asked: "10.5555/dataset.7",
  doi: "10.5555/dataset.7",
  agency: "DataCite",
  record: { title: "Data from: an invented study of sample titles", authors: ["Ada Example", "Ben Sample"], year: 2024, container: null, publisher: "Example Data Repository", type: "dataset", url: "https://data.example.org/7" },
  notices: [],
};

const ref = (index: number, text: string, doi: string | null, w: WorkOutput | null, by: string | null = "publisher"): ReferenceOutput => ({
  index, text, doi, doi_asserted_by: doi ? by : null, year: w?.year != null ? String(w.year) : null, work: w,
});
const references: ReferencesOutput = {
  work: { doi: "10.1234/preview.0", title: TITLES[0], year: 2025, container: "Journal of Preview Data", authors: "Example, Ada; Sample, Ben; Placeholder, Chen" },
  references: [
    ref(1, "Example A, Sample B (2019) Placeholder findings on the layout of result cards. Journal of Preview Data 8:44-59", "10.1234/preview.5", work(5)),
    ref(2, "Mockup D (2021) Made-up methods for telling one citation from another. Preview Preprints", "10.1234/preview.1", works[1], "crossref"),
    ref(3, "Placeholder C. A handbook of examples. Example Press; 2018.", null, null),
    ref(4, "Sample B, Example A (2020) An invented study of sample titles. Proceedings of the Made-up Results Conference, 12-20", "10.1234/preview.4", works[4]),
    ref(5, "Example A (2022) A dataset of invented records. Example Data Repository", "10.5555/dataset.7", null),
    ref(6, "Mockup D, Sample B (2017) Example record with a longer title. Journal of Preview Data 3(2):1-9", "10.1234/preview.3", works[3]),
  ],
  with_doi: 5,
  checked: true,
  not_in_crossref: 1,
  flagged: { retracted: 1, concern: 1, corrected: 1, updated: 0 },
};

const journal = (title: string, total: number, current: number, issn: string, cov: number[]): JournalOutput => ({
  title,
  publisher: "Example Press",
  issns: [{ value: issn, type: "print" }, { value: issn.replace(/^1/, "2"), type: "electronic" }],
  dois_total: total,
  dois_current: current,
  coverage: { abstracts: cov[0], references: cov[1], orcids: cov[2], licences: cov[3], funders: cov[4] },
  subjects: ["Information Science"],
});
const journals: JournalSearchOutput = {
  query: "preview data",
  total: 14,
  order: "names",
  journals: [
    journal("Preview Data", 48_210, 3_112, "1234-5678", [0.62, 0.95, 0.81, 1, 0.44]),
    journal("Preview Data Letters", 6_540, 1_002, "1234-9999", [0.12, 0.64, 0.39, 1, 0]),
    journal("Journal of Preview Data", 912, 0, "1111-2222", [0, 0, 0, 0, 0]),
  ],
};

const funders: FunderSearchOutput = {
  query: "example research foundation",
  total: 6,
  order: "names",
  funders: [
    { id: "100000001", doi: "10.13039/100000001", name: "Example Research Foundation", location: "United States", alt_names: ["ERF", "Example Foundation", "The Example Research Foundation"], replaces: [], replaced_by: [] },
    { id: "501100000001", doi: "10.13039/501100000001", name: "Example Research Council", location: "United Kingdom", alt_names: ["ERC (UK)"], replaces: [], replaced_by: ["501100000002"] },
  ],
};

const citations: FormatCitationsOutput = {
  style: "apa",
  locale: "en-US",
  styles: COMMON_STYLES,
  suggestions: [],
  citations: [
    {
      doi: "10.1234/preview.0",
      text: "Example, A., Sample, B., Placeholder, C., & Mockup, D. (2025). An invented study of sample titles in preview data. Journal of Preview Data, 12(4), 101–118. https://doi.org/10.1234/preview.0",
      runs: [
        { text: "Example, A., Sample, B., Placeholder, C., & Mockup, D. (2025). An invented study of sample titles in preview data. " },
        { text: "Journal of Preview Data", italic: true },
        { text: ", " },
        { text: "12", italic: true },
        { text: "(4), 101–118. https://doi.org/10.1234/preview.0" },
      ],
      error: null,
    },
    {
      doi: "10.5555/dataset.7",
      text: "Example, A., & Sample, B. (2024). Data from: an invented study of sample titles [Data set]. Example Data Repository. https://doi.org/10.5555/dataset.7",
      runs: [
        { text: "Example, A., & Sample, B. (2024). " },
        { text: "Data from: an invented study of sample titles", italic: true },
        { text: " [Data set]. Example Data Repository. https://doi.org/10.5555/dataset.7" },
      ],
      error: null,
    },
    { doi: "10.9999/none", text: null, runs: [], error: "No such DOI is registered." },
  ],
};

const RIS = [
  "TY  - JOUR", `TI  - ${TITLES[0]}`, "AU  - Example, Ada", "AU  - Sample, Ben", "PY  - 2025", "JO  - Journal of Preview Data", "VL  - 12", "IS  - 4", "SP  - 101", "EP  - 118",
  "DO  - 10.1234/preview.0", "ER  - ", "", "TY  - CONF", `TI  - ${TITLES[1]}`, "AU  - Example, Ada", "PY  - 2024", "T2  - Proceedings of the Made-up Results Conference",
  "DO  - 10.1234/preview.1", "N1  - RETRACTED per Crossref: Retraction, 2024-03-11 (notice 10.1234/notice.1; recorded by the publisher and Retraction Watch)", "ER  - ",
].join("\n");
const BIB = [
  "@article{Example2025Invented,", "  title = {An Invented Study of Sample Titles in Preview Data},", "  author = {Example, Ada and Sample, Ben},", "  year = {2025},",
  "  journal = {Journal of Preview Data},", "  volume = {12},", "  number = {4},", "  pages = {101--118},", "  doi = {10.1234/preview.0},", "}", "",
  "@inproceedings{Example2024Placeholder,", "  title = {Placeholder Findings on the Layout of Result Cards},", "  author = {Example, Ada},", "  year = {2024},",
  "  booktitle = {Proceedings of the Made-up Results Conference},", "  doi = {10.1234/preview.1},", "  note = {RETRACTED per Crossref: Retraction, 2024-03-11},", "}",
].join("\n");
const exported = (format: "ris" | "bibtex"): ExportOutput => ({
  format,
  filename: `crossref-export-2026-12-13.${format === "ris" ? "ris" : "bib"}`,
  mime_type: format === "ris" ? "application/x-research-info-systems" : "application/x-bibtex",
  content: format === "ris" ? RIS : BIB,
  records: 2,
  abstracts: true,
  duplicates_removed: 1,
  not_found: ["10.9999/none"],
  flagged: 1,
  exported_at: "2026-12-13T15:00:00.000Z",
});

const PAGES: Record<string, { view: string; data: object }> = {
  search: { view: "search", data: search },
  "search-empty": { view: "search", data: { ...search, query: "“a search that finds nothing”", filters: [], page: { total: 0, offset: 0, count: 0, rows: 20, next: null }, works: [] } satisfies SearchOutput },
  "title-search": { view: "title-search", data: { ...search, label: "Title search", query: "title: “invented study”", filters: [], works: works.slice(0, 2), page: { total: 2, offset: 0, count: 2, rows: 10, next: null } } satisfies SearchOutput },
  "author-search": { view: "author-search", data: { ...search, label: "Works by Ada Example", query: "author: “Ada Example”", filters: [], sort: "published", page: { total: 87, offset: 0, count: 5, rows: 25, next: 25 } } satisfies SearchOutput },
  "journal-works": { view: "journal-works", data: { ...search, label: "Works in Journal of Preview Data", query: "", filters: ["ISSN 1234-5678"], sort: "published", page: { total: 48_210, offset: 0, count: 5, rows: 25, next: 25 } } satisfies SearchOutput },
  "doi-lookup": { view: "doi-lookup", data: lookup },
  "doi-lookup-retracted": { view: "doi-lookup", data: lookupRetracted },
  "doi-lookup-elsewhere": { view: "doi-lookup", data: lookupElsewhere },
  references: { view: "references", data: references },
  "journal-search": { view: "journal-search", data: journals },
  "funder-search": { view: "funder-search", data: funders },
  "format-citations": { view: "format-citations", data: citations },
  "format-citations-unknown": { view: "format-citations", data: { ...citations, style: "oxford", citations: [], suggestions: ["oxford-guide-to-style-notes", "oxford-journals-scimed-numeric", "umea-university-oxford"] } satisfies FormatCitationsOutput },
  "export-ris": { view: "export-ris", data: exported("ris") },
  "export-bibtex": { view: "export-bibtex", data: exported("bibtex") },
};

// A view can also be shown with data saved from a real call:
//   npm run preview -- --with cluster-papers=/path/to/structured-content.json
// which adds the page <view>-given.html
const given = process.argv.indexOf("--with");
if (given >= 0 && process.argv[given + 1]) {
  const [view, ...file] = process.argv[given + 1].split("=");
  PAGES[`${view}-given`] = { view, data: JSON.parse(readFileSync(file.join("="), "utf8")) as object };
}

if (!existsSync(UI)) {
  console.error(`${UI}/ not found. Run "npm run build" first.`);
  process.exit(1);
}

// A view added later without preview data should not go unnoticed
const built = readdirSync(UI).filter(f => f.endsWith(".html")).map(f => basename(f, ".html"));
const shown = new Set(Object.values(PAGES).map(p => p.view));
const missing = built.filter(view => !shown.has(view));
if (missing.length > 0) {
  console.error(`No preview data for: ${missing.join(", ")}. Add them to PAGES in scripts/preview.ts.`);
  process.exit(1);
}

// What the tool was asked, for the views whose folded label quotes it
const ARGS: Record<string, Record<string, unknown>> = {
  search: { query: "preview data layout", year_from: 2020 },
  "doi-lookup": { doi: "10.1234/preview.0" },
  references: { doi: "10.1234/preview.0" },
};

// What the views get when they call a tool themselves
const REPLIES: Record<string, object> = {
  crossref_doi_lookup: lookup,
  crossref_references: references,
  crossref_journal_works: { ...search, label: "Works in Preview Data", query: "", filters: ["ISSN 1234-5678"], sort: "published", page: { total: 48_210, offset: 0, count: 5, rows: 10, next: 10 } } satisfies SearchOutput,
  crossref_search: { ...search, label: "Search", query: "", filters: ["funder 100000001"], sort: "published", page: { total: 2_310, offset: 0, count: 5, rows: 10, next: 10 } } satisfies SearchOutput,
  crossref_format_citations: { ...citations, citations: citations.citations.slice(0, 1) } satisfies FormatCitationsOutput,
};

const json = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

// Plays the host for every frame on the page. The page's address can end in
// #dark, #open or #dark-open: dark theme, and views that start open.
// #open-press0 also presses the first count that opens a list.
// #open-group2 shows the second group of the grouped view.
// #open-act0 presses the first card's "Full record" button.
const HOST_SCRIPT = `
  const flags = location.hash.slice(1).split("-");
  const stacked = document.body.classList.contains("stacked");
  for (const page of PAGES) {
    const frame = document.createElement("iframe");
    frame.title = page.name;
    // A frame takes its light or dark preference from the colour scheme of the element that embeds it
    frame.style.colorScheme = flags.includes("dark") ? "dark" : "light";
    frame.srcdoc = flags.includes("open") ? page.html.replace("<html", '<html data-views-start="open"') : page.html;
    document.body.appendChild(frame);
    const send = (message) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
    window.addEventListener("message", (event) => {
      const m = event.data;
      if (event.source !== frame.contentWindow || !m || m.jsonrpc !== "2.0") return;
      if (m.method === "ui/initialize") {
        send({ id: m.id, result: {
          protocolVersion: m.params.protocolVersion,
          hostInfo: { name: "preview", version: "1.0.0" },
          hostCapabilities: { serverTools: {}, openLinks: {} },
          hostContext: {},
        } });
      } else if (m.method === "ui/notifications/initialized") {
        send({ method: "ui/notifications/tool-input", params: { arguments: page.args } });
        send({ method: "ui/notifications/tool-result", params: { content: [{ type: "text", text: "preview" }], structuredContent: page.data } });
        // A still picture taken part-way through a transition shows neither state, so stills get none
        if (flags.some((f) => /^(press|group|act)\\d+$/.test(f))) frame.contentDocument.head.insertAdjacentHTML("beforeend", "<style>* { transition: none !important; }</style>");
        // #press0, #press1…: press the view's nth count that opens a list, for a picture of the list open
        const press = flags.find((f) => /^press\\d+$/.test(f));
        if (press) setTimeout(() => frame.contentDocument.querySelectorAll(".badge-button")[Number(press.slice(5))]?.click(), 400);
        // #act0, #act1…: press the view's nth card button that opens something under the card, such as a dataset's files
        const act = flags.find((f) => /^act\\d+$/.test(f));
        if (act) setTimeout(() => frame.contentDocument.querySelectorAll(".metric-row button.link-button[aria-expanded]")[Number(act.slice(3))]?.click(), 400);
        // #hover: put the pointer on a dot of the grouped view's map, for a picture of its label
        if (flags.includes("hover")) setTimeout(() => {
          const dots = frame.contentDocument.querySelectorAll(".map-dot");
          const dot = dots[Math.floor(dots.length / 3)];
          if (!dot) return;
          const box = dot.getBoundingClientRect();
          dot.ownerSVGElement.dispatchEvent(new frame.contentWindow.PointerEvent("pointermove", { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, bubbles: true }));
        }, 700);
        // #group1, #group2…: show that group in the grouped view
        const pick = flags.find((f) => /^group\\d+$/.test(f));
        if (pick) setTimeout(() => frame.contentDocument.querySelectorAll('[aria-label="Group shown"] button')[Number(pick.slice(5))]?.click(), 400);
      } else if (m.method === "ui/notifications/size-changed") {
        // As a host does: the frame is as tall as the view says it is
        if (m.params && m.params.height) frame.dataset.height = String(Math.ceil(m.params.height));
        if (stacked && m.params && m.params.height) frame.style.height = m.params.height + "px";
      } else if (m.method === "tools/call" && REPLIES[m.params.name]) {
        // What a view fetches for itself: the same made-up data, so the lists it opens in place can be looked at
        send({ id: m.id, result: { content: [{ type: "text", text: "preview" }], structuredContent: REPLIES[m.params.name] } });
      } else if (m.id !== undefined && m.method) {
        send({ id: m.id, result: { isError: true, content: [{ type: "text", text: "This is a preview: there is no server to ask." }] } });
      }
    });
  }
`;

function writePage(file: string, title: string, names: string[], stacked: boolean): void {
  const pages = names.map((name) => {
    const { view, data } = PAGES[name];
    return { name, html: readFileSync(join(UI, `${view}.html`), "utf8"), data, args: ARGS[name] ?? {} };
  });
  const pageHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Preview: ${title}</title>
<style>
  html, body { margin: 0; height: 100%; background: #888; }
  iframe { display: block; width: 100%; height: 100%; border: 0; }
  body.stacked { height: auto; max-width: 760px; margin: 0 auto; padding: 12px; background: #e9e6df; }
  body.stacked iframe { height: 60px; margin-bottom: 10px; border-radius: 8px; }
</style>
</head>
<body${stacked ? ' class="stacked"' : ""}>
<script>
  const PAGES = ${json(pages)};
  const REPLIES = ${json(REPLIES)};
${HOST_SCRIPT}
</script>
</body>
</html>
`;
  writeFileSync(join(OUT, file), pageHtml);
}

mkdirSync(OUT, { recursive: true });
for (const name of Object.keys(PAGES)) writePage(`${name}.html`, name, [name], false);
// Every view in one column, each frame as tall as its view asks, the way a
// conversation stacks them. This is the page for checking the folded labels.
writePage("all.html", "all views", Object.keys(PAGES), true);
console.log(`${Object.keys(PAGES).length} preview pages and all.html in ${OUT}/`);
