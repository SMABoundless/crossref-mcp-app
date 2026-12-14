// Journals and funders: finding them by name, and reading their records.
//
// Crossref's own order for these searches is poor. "nature" puts Nature
// ninth, after NatureJobs and other small titles; "national science
// foundation" puts the US NSF twelfth. So a pool of NAME_SEARCH_POOL results
// is fetched and re-ordered: exact names first, then names that start with the
// words asked for, then the rest; journals within each group by how many DOIs
// they have. order: "crossref" keeps Crossref's own order.
import { NAME_SEARCH_POOL } from "../constants.js";
import type { FunderRecordOutput, JournalOutput } from "../output-types.js";
import { crossrefGet } from "./client.js";
import { all, plainText } from "./text.js";
import type { CrossrefItem } from "./works.js";

/** Lower case, accents and punctuation gone, "&" read as "and", "the" dropped from the front. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

/** 0 for an exact name, 1 for a name that starts with the words asked for, 2 for others. */
export function nameRank(query: string, names: string[]): number {
  const q = nameKey(query);
  if (!q) return 2;
  const keys = names.map(nameKey);
  if (keys.some(k => k === q)) return 0;
  if (keys.some(k => k.startsWith(`${q} `))) return 1;
  return 2;
}

const ratio = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export function toJournal(item: CrossrefItem): JournalOutput {
  const coverage = (item.coverage ?? {}) as Record<string, unknown>;
  const typed = Array.isArray(item["issn-type"]) ? (item["issn-type"] as CrossrefItem[]) : [];
  const issns = typed.length > 0
    ? typed.map(t => ({ value: plainText(t?.value), type: plainText(t?.type) || null })).filter(t => t.value)
    : all(item.ISSN).map(value => ({ value, type: null }));
  return {
    title: plainText(item.title) || "Untitled journal",
    publisher: plainText(item.publisher) || null,
    issns,
    dois_total: Number(item.counts?.["total-dois"]) || 0,
    dois_current: Number(item.counts?.["current-dois"]) || 0,
    coverage: {
      abstracts: ratio(coverage["abstracts-current"]),
      references: ratio(coverage["references-current"]),
      orcids: ratio(coverage["orcids-current"]),
      licences: ratio(coverage["licenses-current"]),
      funders: ratio(coverage["funders-current"]),
    },
    subjects: Array.isArray(item.subjects) ? all((item.subjects as CrossrefItem[]).map(s => s?.name)) : [],
  };
}

export function toFunder(item: CrossrefItem): FunderRecordOutput {
  const id = plainText(item.id);
  return {
    id,
    doi: `10.13039/${id}`,
    name: plainText(item.name) || `Funder ${id}`,
    location: plainText(item.location) || null,
    alt_names: all(item["alt-names"]),
    replaces: all(item.replaces),
    replaced_by: all(item["replaced-by"]),
  };
}

interface ListMessage {
  "total-results"?: number;
  items?: CrossrefItem[];
}

export async function searchJournals(query: string, count: number, order: "names" | "crossref"): Promise<{ total: number; journals: JournalOutput[] }> {
  const rows = order === "names" ? Math.max(count, NAME_SEARCH_POOL) : count;
  const message = await crossrefGet<ListMessage>("/journals", { query, rows });
  const journals = (message.items ?? []).map(toJournal);
  if (order === "names") {
    // A stable sort, so equal journals keep Crossref's order
    journals.sort((a, b) => nameRank(query, [a.title]) - nameRank(query, [b.title]) || b.dois_total - a.dois_total);
  }
  return { total: Number(message["total-results"]) || journals.length, journals: journals.slice(0, count) };
}

export async function searchFunders(query: string, count: number, order: "names" | "crossref"): Promise<{ total: number; funders: FunderRecordOutput[] }> {
  const rows = order === "names" ? Math.max(count, NAME_SEARCH_POOL) : count;
  const message = await crossrefGet<ListMessage>("/funders", { query, rows });
  const funders = (message.items ?? []).map(toFunder);
  if (order === "names") {
    // The registry's own name ranks ahead of an alternative name; funders that were replaced go last within their group
    const rank = (f: FunderRecordOutput) => {
      const r = nameRank(query, [f.name]);
      return (r === 2 ? Math.min(nameRank(query, f.alt_names) + 0.5, 2) : r) + (f.replaced_by.length > 0 ? 0.25 : 0);
    };
    funders.sort((a, b) => rank(a) - rank(b));
  }
  return { total: Number(message["total-results"]) || funders.length, funders: funders.slice(0, count) };
}

/** An ISSN as Crossref takes it: 1234-567X. Null when it is not one. */
export function normalizeIssn(value: string): string | null {
  const m = value.trim().toUpperCase().match(/^(\d{4})-?(\d{3}[\dX])$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** A journal by ISSN, or null when Crossref has none with it. */
export async function journalByIssn(issn: string): Promise<JournalOutput | null> {
  try {
    return toJournal(await crossrefGet<CrossrefItem>(`/journals/${issn}`, {}, "single"));
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** A funder ID from what people paste: 100000001, 10.13039/100000001 or its doi.org address. Null when it is not one. */
export function funderId(value: string): string | null {
  const m = value.trim().match(/^(?:(?:https?:\/\/)?(?:dx\.)?doi\.org\/)?(?:10\.13039\/)?(\d{6,12})$/i);
  return m ? m[1] : null;
}
