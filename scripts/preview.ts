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
// "doi-lookup-elsewhere" a DataCite DOI and "get-funder-award" one award.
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
  CheckReferencesOutput, CheckRetractionsOutput, CitingItem, CitingWorksOutput, CountValue, CountWorksOutput, CoverageOutput, FunderProfileOutput, JournalProfileOutput, NoticeCounts,
  PublisherProfileOutput, RelatedWorksOutput,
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

// ---------- Made-up data for the checks and profiles ----------
const ENTRY = (key: string, w: WorkOutput): string => [
  `@article{${key},`, `  title = {${w.title}},`, `  author = {${w.authors.map(a => `${a.family}, ${a.given}`).join(" and ")}},`, `  year = {${w.year}},`,
  `  journal = {${w.container}},`, `  doi = {${w.doi}},`, "}",
].join("\n");
const cited = (over: Partial<CheckReferencesOutput["references"][number]["cited"]>) => ({
  title: null, authors: [], year: null, journal: null, volume: null, issue: null, pages: null, doi: null, ...over,
});
const checked: CheckReferencesOutput = {
  references: [
    {
      index: 1, text: `Example A, Sample B. ${TITLES[0]}. Journal of Preview Data. 2025;12(4):101-118.`, format: "text", key: null,
      cited: cited({ title: TITLES[0], authors: ["Example", "Sample"], year: 2025, journal: "Journal of Preview Data", volume: "12", issue: "4", pages: "101-118" }),
      verdict: "found", found_by: "search", problems: [], notes: [], work: works[0], agency: null, bibtex: ENTRY("Example2025Invented", works[0]),
    },
    {
      index: 2, text: `@article{sample2023, title = {${TITLES[1]}}, author = {Example, Ada}, year = {2023}, journal = {Preview Preprints}, doi = {10.1234/preview.1}}`, format: "bibtex", key: "sample2023",
      cited: cited({ title: TITLES[1], authors: ["Example"], year: 2023, journal: "Preview Preprints", doi: "10.1234/preview.1" }),
      verdict: "found_with_errors", found_by: "doi",
      problems: [
        { field: "year", cited: "2023", crossref: "2024", note: "The year is 2023; Crossref has 2024." },
        { field: "journal", cited: "Preview Preprints", crossref: "Proceedings of the Made-up Results Conference", note: "The journal is Preview Preprints; Crossref has Proceedings of the Made-up Results Conference." },
      ],
      notes: [], work: works[1], agency: null, bibtex: ENTRY("sample2023", works[1]),
    },
    {
      index: 3, text: "Mockup D, Placeholder C. Purple examples in invented gardens: a trial that never happened. J Imag Res. 2019;12:1-9.", format: "text", key: null,
      cited: cited({ title: "Purple examples in invented gardens: a trial that never happened", authors: ["Mockup", "Placeholder"], year: 2019, journal: "J Imag Res", volume: "12", pages: "1-9" }),
      verdict: "not_found", found_by: null, problems: [],
      notes: ["No Crossref record matches it. That does not prove it is invented: some journals, books and reports never register DOIs with Crossref."],
      work: null, agency: null, bibtex: null,
    },
    {
      index: 4, text: "Example A (2022) A dataset of invented records. Example Data Repository. doi:10.5555/dataset.7", format: "text", key: null,
      cited: cited({ title: "A dataset of invented records", authors: ["Example"], year: 2022, doi: "10.5555/dataset.7" }),
      verdict: "unverifiable", found_by: null, problems: [],
      notes: ["Its DOI is registered with DataCite, not Crossref, so Crossref cannot check it."],
      work: null, agency: "DataCite", bibtex: null,
    },
  ],
  counts: { found: 1, found_with_errors: 1, not_found: 1, unverifiable: 1 },
  flagged: { retracted: 1, concern: 0, corrected: 0, updated: 0 },
  bibtex: [ENTRY("Example2025Invented", works[0]), ENTRY("sample2023", works[1])].join("\n\n"),
};

const retractions: CheckRetractionsOutput = {
  checked: 7,
  works: [works[1], works[4], works[3], works[0], works[2]],
  not_found: ["10.1234/missing.9"],
  invalid: ["not a doi"],
  counts: { retracted: 1, concern: 1, corrected: 1, updated: 0, none: 2 },
};

const related: RelatedWorksOutput = {
  work: works[0],
  groups: [
    { type: "updated-by", label: "Notices about this work", more: 0, items: [{ id: "10.1234/notice.3", id_type: "doi", url: "https://doi.org/10.1234/notice.3", asserted_by: ["subject", "object"], work: work(9, { title: `Correction: ${TITLES[0]}`, type: "journal-article", type_label: "Journal article", update_to: [CORRECTION], abstract: null }) }] },
    { type: "has-preprint", label: "Preprint of this work", more: 0, items: [{ id: "10.1234/preprint.0", id_type: "doi", url: "https://doi.org/10.1234/preprint.0", asserted_by: ["object"], work: work(2, { doi: "10.1234/preprint.0", title: TITLES[0] }) }] },
    { type: "has-review", label: "Peer reviews", more: 0, items: [
      { id: "10.1234/review.0", id_type: "doi", url: "https://doi.org/10.1234/review.0", asserted_by: ["subject"], work: work(6, { doi: "10.1234/review.0", title: `Review of “${TITLES[0]}”`, type: "peer-review", type_label: "Peer review", abstract: null }) },
      { id: "10.5555/review.1", id_type: "doi", url: "https://doi.org/10.5555/review.1", asserted_by: ["subject"], work: null },
    ] },
    { type: "is-supplemented-by", label: "Supplementary material", more: 0, items: [{ id: "https://example.org/data/7", id_type: "uri", url: "https://example.org/data/7", asserted_by: ["subject"], work: null }] },
  ],
  total: 5,
  found_from_other_side: 1,
};

const yearly = (from: number, to: number, start: number, growth: number): CountValue[] =>
  Array.from({ length: to - from + 1 }, (_, i) => {
    const count = Math.round(start * growth ** i * (1 + 0.08 * Math.sin(i)));
    return { value: String(from + i), label: String(from + i), count };
  });
const values = (pairs: [string, number][]): CountValue[] => pairs.map(([label, count]) => ({ value: label, label, count }));
// Notice types as Crossref names them, with their labels
const notices = (pairs: [string, number][]): CountValue[] => pairs.map(([label, count]) => ({ value: label.toLowerCase().replace(/ /g, "_"), label, count }));
const TYPES = values([["Journal article", 412_880], ["Book chapter", 61_204], ["Conference paper", 40_115], ["Preprint", 18_730], ["Dataset", 2_906]]);

const counts: CountWorksOutput = {
  query: "preview data",
  filters: ["from 2000"],
  total: 545_835,
  search: { query: "preview data", year_from: 2000 },
  groups: [
    { dimension: "year", label: "By year", values: yearly(2000, 2025, 2_500, 1.14), limited: false },
    { dimension: "type", label: "By type", values: TYPES, limited: false },
    { dimension: "publisher", label: "By publisher", values: values([["Example Press", 88_410], ["Placeholder Publishing", 61_377], ["Sample Society", 30_002], ["Mockup Media", 12_455]]), limited: true },
    { dimension: "notice", label: "By notice", values: notices([["Correction", 1_204], ["Retraction", 188], ["Expression of concern", 41]]), limited: false },
  ],
};

const coverage = (base: number): CoverageOutput => ({
  references: Math.min(1, base + 0.3), abstracts: base, orcids: base + 0.2, affiliations: base + 0.1, ror_ids: base / 3, funders: base / 2,
  award_numbers: base / 3, licences: 1, update_policies: base + 0.25, resource_links: Math.min(1, base + 0.35),
});
const noticeCounts: NoticeCounts = {
  retracted: 212, concern: 37, corrected: 4_118, updated: 96,
  by_type: notices([["Correction", 3_902], ["Erratum", 216], ["Retraction", 212], ["Addendum", 61], ["Expression of concern", 37], ["Withdrawal", 35]]),
};

const funderProfile: FunderProfileOutput = {
  funder: funders.funders[0],
  uri: "https://doi.org/10.13039/100000001",
  work_count: 182_340,
  with_descendants: 611_905,
  parents: [],
  children: [
    { id: "100000002", name: "Example Directorate for Placeholder Sciences" },
    { id: "100000003", name: "Example Office of Invented Programs" },
    { id: "100000004", name: "Example Division of Sample Studies" },
  ],
  descendant_count: 48,
  award: null,
  total: 182_340,
  by_year: yearly(1990, 2025, 600, 1.12),
  by_type: values([["Journal article", 151_204], ["Book chapter", 14_880], ["Conference paper", 11_230], ["Preprint", 5_026]]),
  journals: values([["Journal of Preview Data", 3_022], ["Preview Data Letters", 1_870], ["Proceedings of the Made-up Results Conference", 960]]),
  latest: works.slice(0, 3),
  others: [{ id: "501100000001", name: "Example Research Council" }],
};

const publisherProfile: PublisherProfileOutput = {
  id: "1234",
  name: "Example Press",
  location: "Example City, United States",
  names: ["Example Society Publications", "Placeholder Books"],
  prefixes: [{ value: "10.1234", name: "Example Press" }, { value: "10.5678", name: "Example Society Publications" }],
  dois_total: 1_204_331,
  dois_current: 182_004,
  dois_backfile: 1_022_327,
  by_year: yearly(1950, 2025, 520, 1.07),
  by_type: TYPES,
  coverage: { current: coverage(0.62), backfile: coverage(0.21) },
  notices: noticeCounts,
  found_by: "prefix",
  others: [],
};

const journalProfile: JournalProfileOutput = {
  journal: journals.journals[0],
  dois_backfile: 45_098,
  by_year: yearly(1869, 2025, 70, 1.02),
  coverage: { current: coverage(0.55), backfile: coverage(0.08) },
  notices: { ...noticeCounts, retracted: 14, concern: 2, corrected: 822, updated: 9, by_type: notices([["Correction", 790], ["Erratum", 32], ["Retraction", 14], ["Expression of concern", 2]]) },
  found_by: "name",
  others: [{ title: "Preview Data Letters", issn: "1234-9999", dois: 6_540 }, { title: "Journal of Preview Data", issn: "1111-2222", dois: 912 }],
};

// ---------- Made-up data for citing works ----------
const RETRACTED_2019 = notice("retraction", "Retraction", "retracted", 7, ["publisher", "retraction-watch"], "2019-06-14");
const citedWork = work(7, { title: "A made-up trial whose retraction the preview shows", year: 2012, date: "2012-04-02", updates: [RETRACTED_2019], status: "retracted", cited_by: 1_204 });
const citingItem = (w: WorkOutput | null, date: string, period: CitingItem["period"], over: Partial<CitingItem> = {}): CitingItem => ({
  doi: w?.doi ?? null, ids: [], date, period, journal_self: false, author_self: false, work: w, ...over,
});
const citingWorks: CitingWorksOutput = {
  work: citedWork,
  total: 1_311,
  with_doi: 1_270,
  crossref_count: 1_204,
  self_journal: 22,
  self_author: 9,
  by_year: [42, 88, 120, 131, 140, 152, 149, 96, 71, 64, 70, 58, 66, 41].map((count, i) => ({ value: String(2012 + i), label: String(2012 + i), count })),
  undated: 19,
  notice: { level: "retracted", label: "Retraction", date: "2019-06-14", doi: "10.1234/notice.7", before: 822, after: 452, unclear: 18, undated: 19, a_year_on: 388 },
  period: "all",
  sort: "newest",
  page: { total: 1_311, offset: 0, count: 6, rows: 25, next: 25 },
  citing: [
    citingItem(work(0, { year: 2025 }), "2025-03-02", "after"),
    citingItem(null, "2024", "after", { ids: ["pmid:38000001", "openalex:W1"] }),
    citingItem(works[1], "2023-11-20", "after", { author_self: true }),
    citingItem(null, "2021-07-01", "after", { doi: "10.5555/dataset.7", ids: ["openalex:W2"] }),
    citingItem(work(2, { year: 2019 }), "2019", "unclear"),
    citingItem(work(3, { year: 2018 }), "2018-02-11", "before"),
  ],
};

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
  "check-references": { view: "check-references", data: checked },
  "check-retractions": { view: "check-retractions", data: retractions },
  "related-works": { view: "related-works", data: related },
  "count-works": { view: "count-works", data: counts },
  "get-funder": { view: "get-funder", data: funderProfile },
  "get-funder-award": { view: "get-funder", data: { ...funderProfile, award: "EX-2023-0042", total: 14, by_year: yearly(2023, 2025, 3, 1.6), by_type: TYPES.slice(0, 1).map(t => ({ ...t, count: 14 })), journals: journals.journals.slice(0, 1).map(j => ({ value: j.title, label: j.title, count: 6 })), others: [] } satisfies FunderProfileOutput },
  "get-publisher": { view: "get-publisher", data: publisherProfile },
  "get-journal": { view: "get-journal", data: journalProfile },
  "citing-works": { view: "citing-works", data: citingWorks },
  "citing-works-none": { view: "citing-works", data: { ...citingWorks, work: work(5), total: 0, with_doi: 0, crossref_count: 3, self_author: 0, self_journal: 0, by_year: [], undated: 0, notice: null, page: { total: 0, offset: 0, count: 0, rows: 25, next: null }, citing: [] } satisfies CitingWorksOutput },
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
  "related-works": { doi: "10.1234/preview.0" },
  "count-works": { query: "preview data", year_from: 2000, by: ["year", "type", "publisher", "notice"] },
  "get-funder": { funder: "Example Research Foundation" },
  "get-publisher": { publisher: "10.1234" },
  "get-journal": { journal: "preview data" },
  "citing-works": { doi: "10.1234/preview.7" },
};

// What the views get when they call a tool themselves
const REPLIES: Record<string, object> = {
  crossref_doi_lookup: lookup,
  crossref_references: references,
  crossref_journal_works: { ...search, label: "Works in Preview Data", query: "", filters: ["ISSN 1234-5678"], sort: "published", page: { total: 48_210, offset: 0, count: 5, rows: 10, next: 10 } } satisfies SearchOutput,
  crossref_search: { ...search, label: "Search", query: "", filters: ["funder 100000001"], sort: "published", page: { total: 2_310, offset: 0, count: 5, rows: 10, next: 10 } } satisfies SearchOutput,
  crossref_citing_works: { ...citingWorks, work: works[0], notice: null, page: { ...citingWorks.page, rows: 10 }, citing: citingWorks.citing.map(c => ({ ...c, period: null })) } satisfies CitingWorksOutput,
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
