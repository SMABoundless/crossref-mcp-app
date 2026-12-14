// The one-line label a folded view shows: what was asked for, the headline
// result, and anything the reader should not miss while the view is shut.
//
// Every function here is pure, so the labels can be tested without a browser.

import type {
  DoiLookupOutput, ExportOutput, FormatCitationsOutput, FunderSearchOutput, JournalSearchOutput, OffsetPage, ReferencesOutput, SearchOutput, WorkOutput,
} from "../../../server/output-types";

export interface SummaryAlert {
  /** bad: something is wrong. warn: worth a look. */
  tone: "bad" | "warn";
  text: string;
}

export interface ViewSummary {
  /** What was asked for, e.g. Search: “open access” */
  title: string;
  /** Headline results, most important first */
  facts: string[];
  /** Shown as badges, so they stand out in a folded view */
  alerts: SummaryAlert[];
}

type Args = Record<string, unknown>;

const num = (n: number): string => Math.round(n).toLocaleString("en-US");
const count = (n: number, one: string, many: string = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;
const quote = (value: string): string => `“${value}”`;
const shorten = (value: string, max = 70): string => (value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value);
const present = (items: (string | null | undefined | false)[]): string[] => items.filter((s): s is string => Boolean(s));

const NOTHING: SummaryAlert = { tone: "warn", text: "Nothing found" };

/** "showing 11–20", or nothing when the whole set is on the page. */
export function shownRange(p: OffsetPage): string | null {
  if (p.count === 0 || (p.offset === 0 && p.next === null)) return null;
  return `showing ${num(p.offset + 1)}–${num(p.offset + p.count)}`;
}

function pageSummary(title: string, p: OffsetPage, one: string, many?: string): ViewSummary {
  if (p.count === 0 && p.offset === 0) return { title, facts: [], alerts: [NOTHING] };
  return { title, facts: present([count(p.total, one, many), shownRange(p)]), alerts: [] };
}

/** Retractions and concerns among the works shown, as alerts: they must be seen even with the view shut. */
function flagged(works: Pick<WorkOutput, "status">[]): SummaryAlert[] {
  const retracted = works.filter((w) => w.status === "retracted").length;
  const concern = works.filter((w) => w.status === "concern").length;
  return [
    ...(retracted > 0 ? [{ tone: "bad", text: `${num(retracted)} retracted` } as SummaryAlert] : []),
    ...(concern > 0 ? [{ tone: "warn", text: `${num(concern)} under concern` } as SummaryAlert] : []),
  ];
}

function search(d: SearchOutput): ViewSummary {
  // "Works by …" and "Works in …" already say what was asked; a search says its words
  const title = d.label.startsWith("Works") || !d.query ? d.label : `Search: ${shorten(d.query)}`;
  const base = pageSummary(title, d.page, "work");
  return { ...base, alerts: [...base.alerts, ...flagged(d.works)] };
}

const missing = (notFound: string[]): SummaryAlert[] => (notFound.length > 0 ? [{ tone: "warn", text: `${num(notFound.length)} not found` }] : []);

const on = <T>(fn: (data: T, args: Args) => ViewSummary) => fn as (data: unknown, args: Args) => ViewSummary;

const STATUS_ALERT: Record<string, SummaryAlert> = {
  retracted: { tone: "bad", text: "Retracted" },
  concern: { tone: "warn", text: "Expression of concern" },
};

function lookup(d: DoiLookupOutput): ViewSummary {
  if (d.kind === "elsewhere") {
    return {
      title: d.record?.title ? shorten(d.record.title) : d.doi,
      facts: present([`registered with ${d.agency}`, d.record?.year != null ? String(d.record.year) : null]),
      alerts: [{ tone: "warn", text: "Not in Crossref" }],
    };
  }
  const w = d.work;
  const first = w.authors[0]?.name;
  return {
    title: shorten(w.title),
    facts: present([
      first ? (w.author_count > 1 ? `${first} et al.` : first) : null,
      w.year != null ? String(w.year) : null,
      w.container ? shorten(w.container, 40) : null,
      `cited by ${num(w.cited_by)}`,
    ]),
    alerts: w.status && STATUS_ALERT[w.status] ? [STATUS_ALERT[w.status]] : [],
  };
}

const exportSummary = on<ExportOutput>((d) => ({
  title: `${d.format === "ris" ? "RIS" : "BibTeX"} export`,
  facts: d.records > 0 ? present([count(d.records, "record"), d.duplicates_removed > 0 ? `${num(d.duplicates_removed)} repeats removed` : null]) : [],
  alerts: [
    ...(d.records === 0 ? [{ tone: "warn", text: "Nothing to export" } as SummaryAlert] : []),
    ...(d.flagged > 0 ? [{ tone: "bad", text: `${num(d.flagged)} retracted or under concern` } as SummaryAlert] : []),
    ...missing(d.not_found),
  ],
}));

const SUMMARIES: Record<string, (data: unknown, args: Args) => ViewSummary> = {
  crossref_search: on<SearchOutput>(search),
  crossref_title_search: on<SearchOutput>(search),
  crossref_author_search: on<SearchOutput>(search),
  crossref_journal_works: on<SearchOutput>(search),
  crossref_doi_lookup: on<DoiLookupOutput>(lookup),
  crossref_references: on<ReferencesOutput>((d) => ({
    title: `References of: ${quote(shorten(d.work.title, 60))}`,
    facts: present([
      count(d.references.length, "reference"),
      d.references.length > 0 ? `${num(d.with_doi)} with a DOI` : null,
      d.checked ? "checked for retractions" : null,
    ]),
    alerts: [
      ...(d.references.length === 0 ? [{ tone: "warn", text: "No reference list" } as SummaryAlert] : []),
      ...(d.flagged.retracted > 0 ? [{ tone: "bad", text: `${num(d.flagged.retracted)} cited work${d.flagged.retracted === 1 ? "" : "s"} retracted` } as SummaryAlert] : []),
      ...(d.flagged.concern > 0 ? [{ tone: "warn", text: `${num(d.flagged.concern)} under concern` } as SummaryAlert] : []),
    ],
  })),
  crossref_journal_search: on<JournalSearchOutput>((d) => ({
    title: `Journals: ${quote(shorten(d.query))}`,
    facts: d.journals.length > 0 ? present([count(d.total, "journal"), d.journals[0] ? `first: ${shorten(d.journals[0].title, 40)}` : null]) : [],
    alerts: d.journals.length === 0 ? [NOTHING] : [],
  })),
  crossref_funder_search: on<FunderSearchOutput>((d) => ({
    title: `Funders: ${quote(shorten(d.query))}`,
    facts: d.funders.length > 0 ? present([count(d.total, "funder"), d.funders[0] ? `first: ${shorten(d.funders[0].name, 40)}` : null]) : [],
    alerts: d.funders.length === 0 ? [NOTHING] : [],
  })),
  crossref_format_citations: on<FormatCitationsOutput>((d) => {
    const done = d.citations.filter((c) => c.text).length;
    const label = d.styles.find((s) => s.id === d.style)?.label ?? d.style;
    return {
      title: `Citations: ${label}`,
      facts: d.citations.length > 0 ? present([`${num(done)} of ${num(d.citations.length)} formatted`, d.locale !== "en-US" ? d.locale : null]) : [],
      alerts: [
        ...(d.citations.length === 0 ? [{ tone: "warn", text: "Unknown style" } as SummaryAlert] : []),
        ...(done < d.citations.length ? [{ tone: "warn", text: `${num(d.citations.length - done)} not formatted` } as SummaryAlert] : []),
      ],
    };
  }),
  crossref_export_ris: exportSummary,
  crossref_export_bibtex: exportSummary,
};

/** The label for a tool's result. A tool with no entry gets a plain one, so a new view is never left blank. */
export function summarize(toolName: string, data: unknown, args: Args = {}): ViewSummary {
  const fn = SUMMARIES[toolName];
  if (!fn) return { title: "Result", facts: [], alerts: [] };
  try {
    return fn(data, args);
  } catch {
    // Data in a shape the summary does not expect must not take the view down
    return { title: "Result", facts: [], alerts: [] };
  }
}

/** Every tool with a label of its own; the tests check that none is missing. */
export const SUMMARIZED_TOOLS = Object.keys(SUMMARIES);
