// Searching Crossref's works: one request shape behind crossref_search,
// crossref_title_search, crossref_author_search and crossref_journal_works.
import { MAX_OFFSET, WORK_FIELDS } from "../constants.js";
import type { SearchOutput, SortKey } from "../output-types.js";
import { crossrefGet } from "./client.js";
import { remember } from "./store.js";
import { listWork, num, typeLabel, worksText, type CrossrefItem } from "./works.js";

export interface WorkQuery {
  query?: string;
  title?: string;
  author?: string;
  container_title?: string;
  bibliographic?: string;
  affiliation?: string;
  year_from?: number;
  year_to?: number;
  work_type?: string;
  has_abstract?: boolean;
  has_references?: boolean;
  has_orcid?: boolean;
  has_licence?: boolean;
  /** Funder Registry ID */
  funder?: string;
  award_number?: string;
  issn?: string;
  /** Crossref filters as its API takes them: "from-pub-date:2020,type:journal-article" */
  filter?: string;
  sort?: SortKey;
  count: number;
  offset?: number;
}

/** Crossref's sort and order for each of ours. Relevance on a list with no words to match is left to Crossref. */
const SORT_PARAMS: Record<SortKey, { sort: string; order: "asc" | "desc" }> = {
  relevance: { sort: "score", order: "desc" },
  published: { sort: "published", order: "desc" },
  oldest: { sort: "published", order: "asc" },
  "is-referenced-by-count": { sort: "is-referenced-by-count", order: "desc" },
  "references-count": { sort: "references-count", order: "desc" },
};

export const SORT_WORDS: Record<SortKey, string> = {
  relevance: "most relevant first",
  published: "newest first",
  oldest: "oldest first",
  "is-referenced-by-count": "most cited first",
  "references-count": "most references first",
};

const QUERY_FIELDS: [keyof WorkQuery, string, string][] = [
  ["query", "query", ""],
  ["bibliographic", "query.bibliographic", "citation"],
  ["title", "query.title", "title"],
  ["author", "query.author", "author"],
  ["container_title", "query.container-title", "in"],
  ["affiliation", "query.affiliation", "affiliation"],
];

/** The request's parameters, and what they say for people. */
export function searchParams(q: WorkQuery): { params: Record<string, string | number>; query: string; filters: string[] } {
  const params: Record<string, string | number> = {};
  const said: string[] = [];
  for (const [key, name, label] of QUERY_FIELDS) {
    const value = (q[key] as string | undefined)?.trim();
    if (!value) continue;
    params[name] = value;
    said.push(label ? `${label}: “${value}”` : `“${value}”`);
  }
  const filter: string[] = [];
  const filters: string[] = [];
  if (q.year_from != null) {
    filter.push(`from-pub-date:${q.year_from}`);
    filters.push(q.year_to != null ? `${q.year_from}–${q.year_to}` : `from ${q.year_from}`);
  }
  if (q.year_to != null) {
    filter.push(`until-pub-date:${q.year_to}`);
    if (q.year_from == null) filters.push(`to ${q.year_to}`);
  }
  if (q.work_type) {
    filter.push(`type:${q.work_type}`);
    filters.push(typeLabel(q.work_type).toLowerCase());
  }
  if (q.has_abstract) {
    filter.push("has-abstract:true");
    filters.push("with an abstract");
  }
  if (q.has_references) {
    filter.push("has-references:true");
    filters.push("with references");
  }
  if (q.has_orcid) {
    filter.push("has-orcid:true");
    filters.push("with an ORCID iD");
  }
  if (q.has_licence) {
    filter.push("has-license:true");
    filters.push("with a licence");
  }
  if (q.funder) {
    filter.push(`funder:${q.funder}`);
    filters.push(`funder ${q.funder}`);
  }
  if (q.award_number) {
    filter.push(`award.number:${q.award_number}`);
    filters.push(`award ${q.award_number}`);
  }
  if (q.issn) {
    filter.push(`issn:${q.issn}`);
    filters.push(`ISSN ${q.issn}`);
  }
  const raw = q.filter?.trim();
  if (raw) {
    filter.push(raw);
    filters.push(raw);
  }
  if (filter.length > 0) params.filter = filter.join(",");
  const sort = q.sort ?? "relevance";
  // Relevance with nothing to match is no order at all: Crossref's default stands
  if (sort !== "relevance" || said.length > 0) {
    params.sort = SORT_PARAMS[sort].sort;
    params.order = SORT_PARAMS[sort].order;
  }
  return { params, query: said.join(" · "), filters };
}

/** Crossref pages by offset only to 10,000: the rows asked for are cut to fit, and an offset past it is refused. */
export function pageWindow(count: number, offset: number): { rows: number; offset: number } | null {
  if (offset >= MAX_OFFSET) return null;
  return { rows: Math.max(1, Math.min(count, MAX_OFFSET - offset)), offset };
}

export class OffsetTooFarError extends Error {
  constructor() {
    super(`Crossref lists can be paged only to result ${num(MAX_OFFSET)}. Narrow the search (a year range, a type or a filter) to reach works past that.`);
    this.name = "OffsetTooFarError";
  }
}

export interface SearchResult {
  output: SearchOutput;
  text: string;
}

/**
 * Runs a search and writes the reply. `label` heads the list ("Search",
 * "Works in Nature"); `intro` is a line for the model before the list.
 */
export async function runSearch(q: WorkQuery, label: string, intro?: string): Promise<SearchResult> {
  const window = pageWindow(q.count, q.offset ?? 0);
  if (!window) throw new OffsetTooFarError();
  const { params, query, filters } = searchParams(q);
  const message = await crossrefGet<{ "total-results"?: number; items?: CrossrefItem[] }>("/works", {
    ...params,
    rows: window.rows,
    offset: window.offset || undefined,
    select: WORK_FIELDS,
  });
  const items = message.items ?? [];
  remember(items);
  const works = items.map(listWork);
  const total = Number(message["total-results"]) || 0;
  const end = window.offset + works.length;
  const reach = Math.min(total, MAX_OFFSET);
  const output: SearchOutput = {
    label,
    query,
    filters,
    sort: q.sort ?? "relevance",
    page: { total, offset: window.offset, count: works.length, rows: window.rows, next: works.length > 0 && end < reach ? end : null },
    works,
    capped: total > MAX_OFFSET,
  };
  return { output, text: searchText(output, intro) };
}

export function searchText(o: SearchOutput, intro?: string): string {
  const head: string[] = [];
  if (intro) head.push(intro);
  const asked = [o.query, ...o.filters].filter(Boolean).join(" · ");
  if (o.works.length === 0) {
    head.push(`No works found${asked ? ` for ${asked}` : ""}${o.page.offset > 0 ? ` from result ${num(o.page.offset + 1)}` : ""}.`);
    return head.join("\n");
  }
  const from = o.page.offset + 1;
  head.push(`${o.label}${asked ? ` — ${asked}` : ""}: ${num(o.page.total)} works; showing ${num(from)}–${num(o.page.offset + o.works.length)}, ${SORT_WORDS[o.sort]}.`);
  if (o.page.next != null) head.push(`More: call again with offset ${o.page.next}.`);
  else if (o.capped) head.push(`Crossref pages only to result ${num(MAX_OFFSET)}; narrow the search to see works past that.`);
  const flagged = o.works.filter(w => w.status === "retracted" || w.status === "concern").length;
  if (flagged > 0) head.push(`${flagged === 1 ? "One work on this page is" : `${flagged} works on this page are`} retracted or under an expression of concern; see each entry.`);
  return `${head.join("\n")}\n\n${worksText(o.works, from, "The view shows every work on this page.")}`;
}
