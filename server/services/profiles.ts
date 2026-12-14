// Profiles of a funder, a publisher (a Crossref member) and a journal: what
// Crossref records about each, how much it has registered by year, and how
// complete its records are.
import { NAME_SEARCH_POOL, WORK_FIELDS } from "../constants.js";
import type {
  CountValue, CoverageOutput, FunderProfileOutput, JournalProfileOutput, PublisherProfileOutput,
} from "../output-types.js";
import { CrossrefError, crossrefGet } from "./client.js";
import { normalizeDoi } from "./dois.js";
import { countWorks, facetParam, noticeCounts, readFacet, yearBreakdown } from "./facets.js";
import { funderId, nameRank, normalizeIssn, searchFunders, searchJournals, toFunder, toJournal } from "./registry.js";
import { remember } from "./store.js";
import { all, plainText } from "./text.js";
import { listWork, typeLabel, type CrossrefItem } from "./works.js";

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

async function single(path: string): Promise<CrossrefItem | null> {
  try {
    return await crossrefGet<CrossrefItem>(path, {}, "single");
  } catch (e) {
    if (e instanceof CrossrefError && e.status === 404) return null;
    throw e;
  }
}

const COVERAGE_KEYS: [keyof CoverageOutput, string][] = [
  ["references", "references"],
  ["abstracts", "abstracts"],
  ["orcids", "orcids"],
  ["affiliations", "affiliations"],
  ["ror_ids", "ror-ids"],
  ["funders", "funders"],
  ["award_numbers", "award-numbers"],
  ["licences", "licenses"],
  ["update_policies", "update-policies"],
  ["resource_links", "resource-links"],
];

/** Shares from a member's or journal's `coverage`: "abstracts-current", "abstracts-backfile"… */
export function readCoverage(coverage: unknown, period: "current" | "backfile"): CoverageOutput {
  const c = coverage && typeof coverage === "object" ? (coverage as Record<string, unknown>) : {};
  const out = {} as CoverageOutput;
  for (const [ours, theirs] of COVERAGE_KEYS) {
    const v = c[`${theirs}-${period}`];
    out[ours] = typeof v === "number" && Number.isFinite(v) ? v : null;
  }
  return out;
}

// ============================================
// Funders
// ============================================

type Tree = { [id: string]: Tree | boolean };

/** The ancestors of `id` in a funder hierarchy, from the top. Null when it is not in the tree. */
export function ancestorsOf(tree: Tree, id: string, trail: string[] = []): string[] | null {
  for (const [key, sub] of Object.entries(tree)) {
    if (key === "more") continue;
    if (key === id) return trail;
    if (sub && typeof sub === "object") {
      const found = ancestorsOf(sub, id, [...trail, key]);
      if (found) return found;
    }
  }
  return null;
}

/** The node for `id` in a funder hierarchy. */
function nodeOf(tree: Tree, id: string): Tree | null {
  for (const [key, sub] of Object.entries(tree)) {
    if (key === "more" || !sub || typeof sub !== "object") continue;
    if (key === id) return sub;
    const found = nodeOf(sub, id);
    if (found) return found;
  }
  return null;
}

/** Latest works listed with a funder's counts */
const LATEST_WORKS = 10;

export async function funderProfile(input: string, award: string | null): Promise<FunderProfileOutput> {
  let id = funderId(input);
  let others: { id: string; name: string }[] = [];
  if (!id) {
    const { funders } = await searchFunders(input, 6, "names");
    if (funders.length === 0) throw new NotFoundError(`No funder in the Funder Registry matches “${input}”.`);
    id = funders[0].id;
    others = funders.slice(1).map(f => ({ id: f.id, name: f.name }));
  }
  const record = await single(`/funders/${id}`);
  if (!record) throw new NotFoundError(`The Funder Registry has no funder ${id}. Find the funder with crossref_funder_search.`);
  const names = (record["hierarchy-names"] ?? {}) as Record<string, string>;
  const tree = (record.hierarchy ?? {}) as Tree;
  const name = (i: string): string => names[i] ?? (i === id ? plainText(record.name) : `Funder ${i}`);
  const node = nodeOf(tree, id);
  const children = node ? Object.keys(node).filter(k => k !== "more").map(k => ({ id: k, name: name(k) })) : [];
  const filter = [`funder:${id}`, award ? `award.number:${award}` : null].filter(Boolean).join(",");
  const message = await crossrefGet<{ "total-results"?: number; items?: CrossrefItem[]; facets?: Record<string, { values?: Record<string, number> }> }>("/works", {
    filter,
    rows: LATEST_WORKS,
    sort: "published",
    order: "desc",
    select: WORK_FIELDS,
    facet: facetParam(["year", "type", "journal"], 10),
  });
  const items = message.items ?? [];
  remember(items);
  const facets = message.facets ?? {};
  return {
    funder: toFunder(record),
    uri: plainText(record.uri) || `https://doi.org/10.13039/${id}`,
    work_count: Number(record["work-count"]) || 0,
    with_descendants: record["descendant-work-count"] != null ? Number(record["descendant-work-count"]) || 0 : null,
    parents: (ancestorsOf(tree, id) ?? []).map(p => ({ id: p, name: name(p) })),
    children,
    descendant_count: Array.isArray(record.descendants) ? record.descendants.length : 0,
    award,
    total: Number(message["total-results"]) || 0,
    by_year: readFacet("year", facets.published, 10).values,
    by_type: readFacet("type", facets["type-name"], 10).values,
    journals: readFacet("journal", facets["container-title"], 10).values,
    latest: items.map(listWork),
    others,
  };
}

// ============================================
// Publishers (Crossref members)
// ============================================

/** A member's ID from its address, https://id.crossref.org/member/78. */
function memberIdOf(value: unknown): string | null {
  const m = String(value ?? "").match(/member\/(\d+)/);
  return m ? m[1] : null;
}

export async function publisherProfile(input: string): Promise<PublisherProfileOutput> {
  const text = input.trim();
  let id: string | null = null;
  let foundBy: PublisherProfileOutput["found_by"] = "name";
  let others: PublisherProfileOutput["others"] = [];
  const doi = normalizeDoi(text);
  const prefix = /^10\.\d{4,9}$/.test(text) ? text : doi ? doi.split("/")[0] : null;
  if (/^\d{1,7}$/.test(text)) {
    id = text;
    foundBy = "id";
  } else if (prefix) {
    const p = await single(`/prefixes/${prefix}`);
    if (!p) throw new NotFoundError(`${prefix} is not a Crossref DOI prefix. DOIs that start with it are registered with another agency; crossref_doi_lookup says which.`);
    id = memberIdOf(p.member);
    foundBy = doi ? "doi" : "prefix";
  } else {
    const message = await crossrefGet<{ items?: CrossrefItem[] }>("/members", { query: text, rows: NAME_SEARCH_POOL });
    const members = (message.items ?? []).map(m => ({
      id: String(m.id),
      name: plainText(m["primary-name"]) || `Member ${m.id}`,
      names: all(m.names),
      dois: Number(m.counts?.["total-dois"]) || 0,
    }));
    if (members.length === 0) throw new NotFoundError(`No Crossref member matches “${text}”.`);
    members.sort((a, b) => nameRank(text, [a.name]) - nameRank(text, [b.name]) || nameRank(text, a.names) - nameRank(text, b.names) || b.dois - a.dois);
    id = members[0].id;
    others = members.slice(1, 6).map(m => ({ id: m.id, name: m.name, dois: m.dois }));
  }
  if (!id) throw new NotFoundError(`Crossref did not say which member holds ${text}.`);
  const m = await single(`/members/${id}`);
  if (!m) throw new NotFoundError(`Crossref has no member ${id}.`);
  const notices = await countWorks({ filter: `member:${id}` }, ["notice"], 50);
  const primary = plainText(m["primary-name"]) || `Member ${id}`;
  const countsAll = (m["counts-type"]?.all ?? {}) as Record<string, number>;
  return {
    id,
    name: primary,
    location: plainText(m.location) || null,
    names: all(m.names).filter(n => n !== primary),
    prefixes: Array.isArray(m.prefix)
      ? (m.prefix as CrossrefItem[]).map(p => ({ value: plainText(p.value), name: plainText(p.name) || null })).filter(p => p.value)
      : all(m.prefixes).map(value => ({ value, name: null })),
    dois_total: Number(m.counts?.["total-dois"]) || 0,
    dois_current: Number(m.counts?.["current-dois"]) || 0,
    dois_backfile: Number(m.counts?.["backfile-dois"]) || 0,
    by_year: yearBreakdown(m.breakdowns?.["dois-by-issued-year"]),
    by_type: Object.entries(countsAll)
      .map(([type, count]): CountValue => ({ value: type, label: typeLabel(type), count: Number(count) || 0 }))
      .filter(v => v.count > 0)
      .sort((a, b) => b.count - a.count),
    coverage: { current: readCoverage(m.coverage, "current"), backfile: readCoverage(m.coverage, "backfile") },
    notices: noticeCounts(notices.groups[0]),
    found_by: foundBy,
    others,
  };
}

// ============================================
// Journals
// ============================================

export async function journalProfile(input: string): Promise<JournalProfileOutput> {
  let issn = normalizeIssn(input);
  let foundBy: JournalProfileOutput["found_by"] = "issn";
  let others: JournalProfileOutput["others"] = [];
  if (!issn) {
    const { journals } = await searchJournals(input, 6, "names");
    const withIssn = journals.filter(j => j.issns.length > 0);
    if (withIssn.length === 0) throw new NotFoundError(`No journal in Crossref matches “${input}”.`);
    issn = withIssn[0].issns[0].value;
    foundBy = "name";
    others = withIssn.slice(1).map(j => ({ title: j.title, issn: j.issns[0]?.value ?? null, dois: j.dois_total }));
  }
  const record = await single(`/journals/${issn}`);
  if (!record) throw new NotFoundError(`Crossref has no journal with the ISSN ${issn}.`);
  const notices = await countWorks({ filter: `issn:${issn}` }, ["notice"], 50);
  return {
    journal: toJournal(record),
    dois_backfile: Number(record.counts?.["backfile-dois"]) || 0,
    by_year: yearBreakdown(record.breakdowns?.["dois-by-issued-year"]),
    coverage: { current: readCoverage(record.coverage, "current"), backfile: readCoverage(record.coverage, "backfile") },
    notices: noticeCounts(notices.groups[0]),
    found_by: foundBy,
    others,
  };
}
