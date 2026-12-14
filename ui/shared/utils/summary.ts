// The one-line label a folded view shows: what was asked for, the headline
// result, and anything the reader should not miss while the view is shut.
//
// Every function here is pure, so the labels can be tested without a browser.

import type {
  CheckReferencesOutput, CheckRetractionsOutput, CitingWorksOutput, CountWorksOutput, DoiLookupOutput, ExportOutput, FormatCitationsOutput, FunderProfileOutput,
  FunderSearchOutput, JournalProfileOutput, JournalSearchOutput, NoticeCounts, OffsetPage, PublisherProfileOutput, ReferencesOutput,
  RelatedWorksOutput, SearchOutput, WorkOutput,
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

/** Retractions and concerns counted, as alerts */
function levelAlerts(retracted: number, concern: number, what = ""): SummaryAlert[] {
  return [
    ...(retracted > 0 ? [{ tone: "bad", text: `${num(retracted)}${what} retracted` } as SummaryAlert] : []),
    ...(concern > 0 ? [{ tone: "warn", text: `${num(concern)} under concern` } as SummaryAlert] : []),
  ];
}

const noticeFact = (n: NoticeCounts, verb: string): string | null =>
  n.retracted > 0 ? `${num(n.retracted)} retraction${n.retracted === 1 ? "" : "s"} ${verb}` : null;

function checkReferences(d: CheckReferencesOutput): ViewSummary {
  const c = d.counts;
  return {
    title: `Reference check: ${count(d.references.length, "reference")}`,
    facts: present([`${num(c.found)} found`, c.unverifiable > 0 ? `${num(c.unverifiable)} cannot verify` : null]),
    alerts: [
      ...(c.not_found > 0 ? [{ tone: "bad", text: `${num(c.not_found)} not found` } as SummaryAlert] : []),
      ...(c.found_with_errors > 0 ? [{ tone: "warn", text: `${num(c.found_with_errors)} with errors` } as SummaryAlert] : []),
      ...levelAlerts(d.flagged.retracted, d.flagged.concern),
    ],
  };
}

function checkRetractions(d: CheckRetractionsOutput): ViewSummary {
  const c = d.counts;
  return {
    title: `Retraction check: ${count(d.checked, "DOI")}`,
    facts: present([
      c.retracted + c.concern === 0 && d.works.length > 0 ? "none retracted" : null,
      c.corrected > 0 ? `${num(c.corrected)} corrected` : null,
      `${num(c.none)} with no notice`,
    ]),
    alerts: [...levelAlerts(c.retracted, c.concern), ...missing(d.not_found).map((a) => ({ ...a, text: `${num(d.not_found.length)} not in Crossref` }))],
  };
}

function related(d: RelatedWorksOutput): ViewSummary {
  const groups = d.groups.filter((g) => g.type !== "updated-by" && g.type !== "update-to");
  const notices = d.groups.find((g) => g.type === "updated-by");
  return {
    title: `Related to: ${quote(shorten(d.work.title, 60))}`,
    facts: d.groups.length > 0 ? present([count(d.total, "related item"), groups[0] ? groups.slice(0, 2).map((g) => g.label.toLowerCase()).join(", ") : null]) : [],
    alerts: [
      ...(d.groups.length === 0 ? [{ tone: "warn", text: "Nothing related recorded" } as SummaryAlert] : []),
      ...(d.work.status && STATUS_ALERT[d.work.status] ? [STATUS_ALERT[d.work.status]] : []),
      ...(notices && !d.work.status ? [{ tone: "warn", text: `${num(notices.items.length)} notice${notices.items.length === 1 ? "" : "s"}` } as SummaryAlert] : []),
    ],
  };
}

function citing(d: CitingWorksOutput): ViewSummary {
  const n = d.notice;
  const what = n?.level === "retracted" ? "retraction" : "concern";
  return {
    title: `Citing: ${quote(shorten(d.work.title, 60))}`,
    facts: d.total > 0 ? present([count(d.total, "citing work"), n ? `${num(n.after)} after the ${what}` : null, d.period !== "all" ? `showing ${d.period === "unclear" ? "those too close to tell" : `those ${d.period}`}` : null]) : [],
    alerts: [
      ...(d.total === 0 ? [{ tone: "warn", text: "None listed" } as SummaryAlert] : []),
      ...(d.work.status && STATUS_ALERT[d.work.status] ? [STATUS_ALERT[d.work.status]] : []),
    ],
  };
}

function counts(d: CountWorksOutput): ViewSummary {
  const scope = [d.query, ...d.filters].filter(Boolean).join(" · ");
  return {
    title: `Counts: ${scope ? shorten(scope) : "all of Crossref"}`,
    facts: present([count(d.total, "work"), `by ${d.groups.map((g) => g.dimension).join(", ")}`]),
    alerts: d.total === 0 ? [NOTHING] : [],
  };
}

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
  crossref_check_references: on<CheckReferencesOutput>(checkReferences),
  crossref_check_retractions: on<CheckRetractionsOutput>(checkRetractions),
  crossref_related_works: on<RelatedWorksOutput>(related),
  crossref_count_works: on<CountWorksOutput>(counts),
  crossref_citing_works: on<CitingWorksOutput>(citing),
  crossref_get_funder: on<FunderProfileOutput>((d) => ({
    title: `Funder: ${shorten(d.funder.name, 60)}`,
    facts: present([d.award ? `award ${d.award}: ${count(d.total, "work")}` : count(d.work_count, "work"), d.funder.location]),
    alerts: d.funder.replaced_by.length > 0 ? [{ tone: "warn", text: "Replaced" }] : [],
  })),
  crossref_get_publisher: on<PublisherProfileOutput>((d) => ({
    title: `Publisher: ${shorten(d.name, 60)}`,
    facts: present([count(d.dois_total, "DOI"), `member ${d.id}`, noticeFact(d.notices, "deposited")]),
    alerts: [],
  })),
  crossref_get_journal: on<JournalProfileOutput>((d) => ({
    title: `Journal: ${shorten(d.journal.title, 60)}`,
    facts: present([d.journal.publisher ? shorten(d.journal.publisher, 40) : null, count(d.journal.dois_total, "DOI"), noticeFact(d.notices, "published")]),
    alerts: [],
  })),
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
