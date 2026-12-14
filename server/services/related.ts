// A work's relations: preprints and published versions, versions, reviews,
// comments and replies, supplements, translations, parts, and the notices
// that correct or retract it.
//
// Crossref records a relation on the work whose publisher asserted it, and
// copies some to the other side (marked asserted-by "object"). Not all: a
// preprint server may say a preprint became an article without the article's
// record saying so. So the records that name this work in their own
// relations are asked for too, with Crossref's relation.object filter. That
// filter matches the DOI exactly as the other record wrote it, case and all,
// so the DOI is asked for as Crossref holds it, in lower case and in upper case.
import { RELATED_GROUP_MAX, RELATED_MAX_RECORDS, WORK_FIELDS } from "../constants.js";
import type { RelatedGroup, RelatedItem, RelatedWorksOutput } from "../output-types.js";
import { crossrefGet } from "./client.js";
import { doiKey, doiUrl, normalizeDoi } from "./dois.js";
import { keep, worksByDoi } from "./store.js";
import { listWork, relationLabel, toWork, type CrossrefItem } from "./works.js";

/** Each relation type and the one that says the same from the other side */
const PAIRS: [string, string][] = [
  ["has-preprint", "is-preprint-of"],
  ["has-version", "is-version-of"],
  ["has-review", "is-review-of"],
  ["has-comment", "is-comment-on"],
  ["has-reply", "is-reply-to"],
  ["is-supplemented-by", "is-supplement-to"],
  ["has-translation", "is-translation-of"],
  ["has-part", "is-part-of"],
  ["has-component", "is-component-of"],
  ["has-manuscript", "is-manuscript-of"],
  ["has-derivation", "is-derived-from"],
  ["references", "is-referenced-by"],
  ["cites", "is-cited-by"],
  ["is-basis-for", "is-based-on"],
  ["is-data-basis-for", "based-on-data"],
  ["replaces", "is-replaced-by"],
  ["continues", "is-continued-by"],
  ["finances", "is-financed-by"],
  ["has-related-material", "is-related-material"],
  ["is-identical-to", "is-identical-to"],
  ["is-same-as", "is-same-as"],
];

const INVERSE = new Map<string, string>(PAIRS.flatMap(([a, b]) => [[a, b], [b, a]]));

/** The relation type as seen from the other work, or null when there is no such pair. */
export function inverseRelation(type: string): string | null {
  return INVERSE.get(type) ?? null;
}

/** Notices first, as they say whether the work still stands; then versions, as they decide whether two records are one work */
const ORDER = [
  "updated-by", "update-to", "is-preprint-of", "has-preprint", "has-version", "is-version-of", "is-identical-to", "is-same-as",
  "has-review", "is-review-of", "has-comment", "is-comment-on", "has-reply", "is-reply-to",
];

const NOTICE_LABELS: Record<string, string> = {
  "updated-by": "Notices about this work",
  "update-to": "This notice is about",
};

function groupLabel(type: string): string {
  if (NOTICE_LABELS[type]) return NOTICE_LABELS[type];
  // A relation another record states that has no name from this side
  if (type.startsWith(NAMED_IN)) return `Records that name this work (${relationLabel(type.slice(NAMED_IN.length)).toLowerCase()})`;
  return relationLabel(type);
}

const NAMED_IN = "named-in:";

function idUrl(id: string, idType: string): string | null {
  const t = idType.toLowerCase();
  if (t === "doi") return doiUrl(normalizeDoi(id) ?? id);
  if (/^https?:\/\//i.test(id)) return id;
  if (t === "arxiv") return `https://arxiv.org/abs/${id.replace(/^arxiv:/i, "")}`;
  if (t === "pmid") return `https://pubmed.ncbi.nlm.nih.gov/${id}`;
  if (t === "pmcid") return `https://www.ncbi.nlm.nih.gov/pmc/articles/${id}`;
  return null;
}

/** Collects related items by type, merging repeats and who asserted them. */
export class RelationSet {
  private groups = new Map<string, Map<string, RelatedItem>>();

  add(type: string, id: string, idType: string, assertedBy: string | null): boolean {
    const t = idType.toLowerCase();
    const clean = t === "doi" ? normalizeDoi(id) ?? id : id;
    const key = `${t}|${t === "doi" ? doiKey(clean) : clean.toLowerCase()}`;
    let group = this.groups.get(type);
    if (!group) {
      group = new Map();
      this.groups.set(type, group);
    }
    const had = group.get(key);
    if (had) {
      if (assertedBy && !had.asserted_by.includes(assertedBy)) had.asserted_by.push(assertedBy);
      return false;
    }
    group.set(key, { id: clean, id_type: t, url: idUrl(clean, t), asserted_by: assertedBy ? [assertedBy] : [], work: null });
    return true;
  }

  /** Every item whose identifier is a DOI. */
  doiItems(): RelatedItem[] {
    return [...this.groups.values()].flatMap(g => [...g.values()]).filter(i => i.id_type === "doi");
  }

  toGroups(): RelatedGroup[] {
    const rank = (t: string) => (ORDER.includes(t) ? ORDER.indexOf(t) : ORDER.length);
    return [...this.groups.entries()]
      .filter(([, items]) => items.size > 0)
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([type, items]) => {
        const all = [...items.values()];
        for (const i of all) i.asserted_by.sort().reverse(); // "subject" before "object"
        return { type, label: groupLabel(type), items: all.slice(0, RELATED_GROUP_MAX), more: Math.max(0, all.length - RELATED_GROUP_MAX) };
      });
  }
}

/** The relations and notices in a work's own record. */
export function ownRelations(item: CrossrefItem, set: RelationSet): void {
  const relation = item.relation && typeof item.relation === "object" ? (item.relation as Record<string, unknown>) : {};
  for (const [type, entries] of Object.entries(relation)) {
    if (!Array.isArray(entries)) continue;
    for (const e of entries as CrossrefItem[]) {
      if (typeof e?.id !== "string" || !e.id.trim()) continue;
      set.add(type, e.id.trim(), String(e["id-type"] ?? "other"), typeof e["asserted-by"] === "string" ? e["asserted-by"] : null);
    }
  }
  const self = doiKey(String(item.DOI ?? ""));
  for (const [field, type] of [["updated-by", "updated-by"], ["update-to", "update-to"]] as const) {
    if (!Array.isArray(item[field])) continue;
    for (const u of item[field] as CrossrefItem[]) {
      // A publisher that retracts in place lists the article as its own notice
      if (typeof u?.DOI === "string" && doiKey(u.DOI) !== self) set.add(type, u.DOI, "doi", typeof u.source === "string" ? u.source : null);
    }
  }
}

/** The ways another record names this DOI in its own relations, turned round to this work's side. */
export function relationsNaming(other: CrossrefItem, doi: string, set: RelationSet): number {
  const relation = other.relation && typeof other.relation === "object" ? (other.relation as Record<string, unknown>) : {};
  const target = doiKey(doi);
  let added = 0;
  for (const [type, entries] of Object.entries(relation)) {
    if (!Array.isArray(entries)) continue;
    const names = (entries as CrossrefItem[]).some(e => typeof e?.id === "string" && doiKey(normalizeDoi(e.id) ?? e.id) === target);
    if (!names) continue;
    const ours = inverseRelation(type) ?? `${NAMED_IN}${type}`;
    if (set.add(ours, String(other.DOI), "doi", "object")) added++;
  }
  return added;
}

/** Records naming the DOI in their relations, at most this many for each form of the DOI */
const OTHER_SIDE_ROWS = 100;

export async function relatedWorks(item: CrossrefItem): Promise<RelatedWorksOutput> {
  const doi = String(item.DOI);
  const set = new RelationSet();
  ownRelations(item, set);
  const others = new Map<string, CrossrefItem>();
  for (const form of [...new Set([doi, doi.toLowerCase(), doi.toUpperCase()])]) {
    const message = await crossrefGet<{ items?: CrossrefItem[] }>("/works", { filter: `relation.object:${form}`, rows: OTHER_SIDE_ROWS, select: WORK_FIELDS });
    for (const other of message.items ?? []) {
      if (typeof other.DOI === "string" && doiKey(other.DOI) !== doiKey(doi)) others.set(doiKey(other.DOI), other);
    }
  }
  keep([...others.values()]);
  let fromOtherSide = 0;
  for (const other of others.values()) fromOtherSide += relationsNaming(other, doi, set);

  // Titles and status for the related DOIs, from memory where possible
  const items = set.doiItems();
  const wanted = [...new Set(items.map(i => i.id))].slice(0, RELATED_MAX_RECORDS);
  const records = new Map<string, CrossrefItem>([...others.entries()]);
  const missing = wanted.filter(d => !records.has(doiKey(d)));
  if (missing.length > 0) {
    const { items: found } = await worksByDoi(missing);
    for (const f of found) records.set(doiKey(String(f.DOI)), f);
  }
  for (const i of items) {
    const record = records.get(doiKey(i.id));
    if (record) i.work = listWork(record);
  }
  const groups = set.toGroups();
  return {
    work: toWork(item),
    groups,
    total: groups.reduce((n, g) => n + g.items.length + g.more, 0),
    found_from_other_side: fromOtherSide,
  };
}
