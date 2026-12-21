import type { SortKey } from "./output-types.js";

export const SERVER_NAME = "crossref-mcp-app";
export const SERVER_VERSION = "0.8.0";

/** Crossref's REST API. No key is needed. */
export const API_URL = "https://api.crossref.org";

/** Where a DOI resolves, and where its citation is formatted (content negotiation) */
export const DOI_ORG = "https://doi.org";

/** The list of citation styles doi.org can format with */
export const STYLES_URL = "https://citation.doi.org/styles/";

/** How long one request may take */
export const REQUEST_TIMEOUT_MS = 30_000;

// Crossref's limits, used until its replies say otherwise. It gives them in the
// x-rate-limit-limit and x-rate-limit-interval headers of every reply. Lists
// (searches and filters) have a lower limit than single records. Requests that
// carry an email address (CROSSREF_MAILTO) are served from the "polite" pool,
// which allows more. Figures from Crossref's documentation, December 2026.
export const LIMITS = {
  public: { list: 1, single: 5 },
  polite: { list: 3, single: 10 },
} as const;

export const DEFAULT_ROWS = 20;
/** Most works one page of a list holds. Crossref allows 1,000; a view of more than 100 cards is no use. */
export const MAX_ROWS = 100;
/** Crossref pages by offset only up to here; further needs its cursor */
export const MAX_OFFSET = 10_000;

/** Most DOIs asked for in one filter request (doi:a,doi:b,…) */
export const DOI_BATCH = 50;

/** Most works one export holds when they are named by DOI. The views' selection limit is the same number. */
export const EXPORT_MAX_WORKS = 200;
/** Works are kept in memory so they can be exported without asking again: this many at most. */
export const SEEN_MAX_WORKS = 2000;
/** A file with more records than this is left out of the text reply unless asked for */
export const INLINE_FILE_MAX_RECORDS = 100;

/** Most DOIs one call to crossref_format_citations formats */
export const MAX_CITATIONS = 25;

/** Most references one call to crossref_check_references checks: each without a DOI is one search */
export const CHECK_MAX_REFERENCES = 50;
/** Most DOIs one call to crossref_check_retractions checks: 50 to a request */
export const RETRACTION_CHECK_MAX = 500;
/** Related items whose records are fetched to show their titles; the rest are listed by identifier */
export const RELATED_MAX_RECORDS = 200;
/** Items listed in one relation group; a dataset can have thousands of parts */
export const RELATED_GROUP_MAX = 300;
/** Values a count gives for each dimension unless asked otherwise, and at most */
export const COUNT_DEFAULT_VALUES = 20;
export const COUNT_MAX_VALUES = 100;

/** Journals and funders fetched to rank, when fewer are asked for: Crossref's own order puts small namesakes first */
export const NAME_SEARCH_POOL = 100;

/** Characters of a list reply written out in full, then in one line each; the view always gets every entry */
export const FULL_ENTRIES_CHARS = 40_000;
export const BRIEF_ENTRIES_CHARS = 12_000;
/** An abstract in a list reply is cut to this many characters; one work on its own carries all of it */
export const LIST_ABSTRACT_CHARS = 600;

/**
 * The fields asked for in a list of works. Crossref sends everything,
 * reference lists included, unless told otherwise, so lists name what they
 * need. `updated-by` is among them, so every result carries its retractions
 * and corrections at no extra cost.
 */
export const WORK_FIELDS = [
  "DOI", "title", "subtitle", "original-title", "author", "editor", "container-title", "short-container-title",
  "published", "published-print", "published-online", "issued", "created", "approved", "type", "volume", "issue",
  "page", "article-number", "is-referenced-by-count", "references-count", "abstract", "ISSN", "issn-type", "ISBN",
  "publisher", "license", "link", "updated-by", "update-to", "relation", "funder", "subject", "member", "prefix",
  "URL", "event", "group-title", "alternative-id", "clinical-trial-number",
].join(",");

/** Crossref's work types, as its filter takes them */
export const WORK_TYPES = [
  "journal-article", "book-chapter", "book", "monograph", "edited-book", "reference-book", "book-part", "book-section",
  "book-series", "book-set", "book-track", "reference-entry", "proceedings-article", "proceedings", "proceedings-series",
  "posted-content", "dissertation", "report", "report-component", "report-series", "dataset", "database", "component",
  "standard", "peer-review", "grant", "journal", "journal-issue", "journal-volume", "other",
] as const;

/** Sorts a list can take */
export const SORTS = ["relevance", "published", "oldest", "is-referenced-by-count", "references-count"] as const satisfies readonly SortKey[];

/** Citation styles offered in the view's picker. Any of the 2,700 or so CSL styles can be named. */
export const COMMON_STYLES: { id: string; label: string }[] = [
  { id: "apa", label: "APA (7th)" },
  { id: "chicago-author-date", label: "Chicago author-date" },
  { id: "chicago-notes-bibliography", label: "Chicago notes and bibliography" },
  { id: "modern-language-association", label: "MLA" },
  { id: "harvard-cite-them-right", label: "Harvard (Cite Them Right)" },
  { id: "elsevier-vancouver", label: "Vancouver" },
  { id: "american-medical-association", label: "AMA" },
  { id: "ieee", label: "IEEE" },
  { id: "nature", label: "Nature" },
  { id: "science", label: "Science" },
  { id: "the-lancet", label: "The Lancet" },
  { id: "bmj", label: "BMJ" },
  { id: "american-chemical-society", label: "ACS" },
  { id: "american-sociological-association", label: "ASA" },
  { id: "american-political-science-association", label: "APSA" },
];

// ---------- Phase 3: citing works, from OpenCitations ----------
export const OPENCITATIONS_URL = "https://api.opencitations.net/index/v2";
/** A long list (70,000 citations is 26 MB) takes a few seconds; allow for a slow day */
export const OPENCITATIONS_TIMEOUT_MS = 120_000;
/** Its server sometimes closes a reply partway through, so a broken one is asked for again */
export const OPENCITATIONS_TRIES = 4;
/** Citation lists kept in memory, so paging does not fetch a list again */
export const CITING_CACHE_SIZE = 8;
export const CITING_CACHE_MS = 60 * 60 * 1000;
export const CITING_DEFAULT_ROWS = 25;
export const CITING_MAX_ROWS = 100;
