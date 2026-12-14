// Builds a page of the works citing a work: OpenCitations' list, split around
// the work's retraction or expression of concern when it has one, with the
// Crossref records of the page's works, so each shows its own status.
import type { CitingItem, CitingNotice, CitingPeriod, CitingWorksOutput, CountValue, WorkOutput } from "../output-types.js";
import { doiKey } from "./dois.js";
import { citationsOf, periodOf, yearOn, type Citation } from "./opencitations.js";
import { remember, worksByDoi } from "./store.js";
import { toWork, type CrossrefItem } from "./works.js";

export interface CitingArgs {
  period: "all" | CitingPeriod;
  sort: "newest" | "oldest";
  rows: number;
  offset: number;
}

/** The notice to split citations around: the first retraction, or else the first expression of concern. */
export function noticeOf(work: WorkOutput): { level: "retracted" | "concern"; label: string; date: string; doi: string | null } | null {
  for (const level of ["retracted", "concern"] as const) {
    const dated = work.updates.filter(u => u.level === level && u.date).sort((a, b) => a.date!.localeCompare(b.date!));
    if (dated.length > 0) return { level, label: dated[0].label, date: dated[0].date!, doi: dated[0].doi };
  }
  return null;
}

/** Counts by year, every year from the first to the last, so a chart shows gaps as gaps. */
export function citingByYear(citations: Citation[]): CountValue[] {
  const counts = new Map<number, number>();
  for (const c of citations) {
    if (!c.date) continue;
    const y = Number(c.date.slice(0, 4));
    counts.set(y, (counts.get(y) ?? 0) + 1);
  }
  if (counts.size === 0) return [];
  const years = [...counts.keys()];
  const out: CountValue[] = [];
  for (let y = Math.min(...years); y <= Math.max(...years); y++) out.push({ value: String(y), label: String(y), count: counts.get(y) ?? 0 });
  return out;
}

export function splitAround(citations: Citation[], notice: { level: "retracted" | "concern"; label: string; date: string; doi: string | null }): CitingNotice {
  const split: CitingNotice = { ...notice, before: 0, after: 0, unclear: 0, undated: 0, a_year_on: 0 };
  const later = yearOn(notice.date);
  for (const c of citations) {
    const p = periodOf(c.date, notice.date);
    if (p === null) split.undated++;
    else split[p]++;
    if (periodOf(c.date, later) === "after") split.a_year_on++;
  }
  return split;
}

/** Newest first, or oldest first; undated last either way. */
export function sortCitations(citations: Citation[], sort: "newest" | "oldest"): Citation[] {
  return [...citations].sort((a, b) => {
    if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : 0;
    return sort === "newest" ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
  });
}

export async function citingWorks(cited: CrossrefItem, args: CitingArgs): Promise<CitingWorksOutput> {
  const work = toWork(cited);
  const citations = await citationsOf(work.doi);
  const found = noticeOf(work);
  const notice = found ? splitAround(citations, found) : null;
  const periodFor = (c: Citation): CitingPeriod | null => (notice ? periodOf(c.date, notice.date) : null);
  const chosen = notice && args.period !== "all" ? citations.filter(c => periodFor(c) === args.period) : citations;
  const sorted = sortCitations(chosen, args.sort);
  const page = sorted.slice(args.offset, args.offset + args.rows);
  const dois = page.map(c => c.doi).filter((d): d is string => d !== null);
  const { items } = dois.length > 0 ? await worksByDoi(dois) : { items: [] };
  // The page's works become "the last results", for exporting them by name
  remember(items);
  const records = new Map(items.map(i => [doiKey(String(i.DOI)), i]));
  const citing: CitingItem[] = page.map(c => {
    const item = c.doi ? records.get(doiKey(c.doi)) : undefined;
    return {
      doi: c.doi,
      ids: c.ids,
      date: c.date || null,
      period: periodFor(c),
      journal_self: c.journal_self,
      author_self: c.author_self,
      work: item ? toWork(item) : null,
    };
  });
  const next = args.offset + page.length < sorted.length ? args.offset + page.length : null;
  return {
    work,
    total: citations.length,
    with_doi: citations.filter(c => c.doi).length,
    crossref_count: work.cited_by,
    self_journal: citations.filter(c => c.journal_self).length,
    self_author: citations.filter(c => c.author_self).length,
    by_year: citingByYear(citations),
    undated: citations.filter(c => !c.date).length,
    notice,
    period: notice ? args.period : "all",
    sort: args.sort,
    page: { total: sorted.length, offset: args.offset, count: page.length, rows: args.rows, next },
    citing,
  };
}
