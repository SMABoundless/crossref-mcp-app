// Counting works: Crossref's facets. One request with rows=0 counts the works
// a search finds along several dimensions at once (year, type, publisher,
// journal, funder, licence…), however many works there are.
import type { CountDimension, CountGroup, CountValue, NoticeCounts, UpdateLevel } from "../output-types.js";
import { crossrefGet } from "./client.js";
import { licenceLabel } from "./licences.js";
import { levelOf, updateLabel, updateType } from "./updates.js";
import { relationLabel } from "./works.js";

interface Facet {
  /** Crossref's facet name */
  name: string;
  label: string;
  /** Every value, rather than the largest few */
  all: boolean;
  /** For people, when a value is a code or an address */
  valueLabel?: (value: string) => string;
}

export const FACETS: Record<CountDimension, Facet> = {
  year: { name: "published", label: "Year", all: true },
  type: { name: "type-name", label: "Type", all: true },
  publisher: { name: "publisher-name", label: "Publisher", all: false },
  journal: { name: "container-title", label: "Journal, book or proceedings", all: false },
  funder: { name: "funder-name", label: "Funder", all: false },
  licence: { name: "license", label: "Licence", all: false, valueLabel: v => licenceLabel(v) ?? v },
  affiliation: { name: "affiliation", label: "Affiliation", all: false },
  subject: { name: "category-name", label: "Subject (journal's)", all: false },
  ror: { name: "ror-id", label: "Institution (ROR)", all: false },
  orcid: { name: "orcid", label: "Author (ORCID iD)", all: false },
  notice: { name: "update-type", label: "Notice type", all: true, valueLabel: v => updateLabel(updateType(v)) },
  relation: { name: "relation-type", label: "Relation", all: true, valueLabel: relationLabel },
};

export const DIMENSIONS = Object.keys(FACETS) as CountDimension[];

/** The facet parameter for these dimensions, e.g. "published:*,publisher-name:20". */
export function facetParam(dimensions: CountDimension[], limit: number): string {
  return dimensions.map(d => `${FACETS[d].name}:${FACETS[d].all ? "*" : limit}`).join(",");
}

interface FacetReply {
  "value-count"?: number;
  values?: Record<string, number>;
}

/** One dimension's counts from Crossref's reply: years in order, the rest largest first. */
export function readFacet(dimension: CountDimension, reply: FacetReply | undefined, limit: number): CountGroup {
  const facet = FACETS[dimension];
  const values: CountValue[] = Object.entries(reply?.values ?? {})
    .map(([value, count]) => ({ value, label: facet.valueLabel ? facet.valueLabel(value) : value, count: Number(count) || 0 }));
  if (dimension === "year") values.sort((a, b) => Number(a.value) - Number(b.value));
  else values.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  // A notice type Crossref spells two ways ("retraction", "retration") is one type; a licence at an http and an https address is one licence
  const merged = dimension === "notice" ? mergeBy(values, v => updateType(v.value)) : dimension === "licence" ? mergeBy(values, v => (v.label !== v.value ? v.label : v.value)) : values;
  return { dimension, label: facet.label, values: merged, limited: !facet.all && merged.length >= limit };
}

function mergeBy(values: CountValue[], keyOf: (v: CountValue) => string): CountValue[] {
  const by = new Map<string, CountValue>();
  for (const v of values) {
    const key = keyOf(v);
    const had = by.get(key);
    if (had) had.count += v.count;
    else by.set(key, { ...v, value: key === v.label ? v.value : key });
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

/** Counts of works matching the parameters along each dimension. `path` is /works or another works list such as /funders/{id}/works. */
export async function countWorks(params: Record<string, string | number | undefined>, dimensions: CountDimension[], limit: number, path = "/works"): Promise<{ total: number; groups: CountGroup[] }> {
  const message = await crossrefGet<{ "total-results"?: number; facets?: Record<string, FacetReply> }>(path, {
    ...params,
    rows: 0,
    facet: dimensions.length > 0 ? facetParam(dimensions, limit) : undefined,
  });
  const facets = message.facets ?? {};
  return {
    total: Number(message["total-results"]) || 0,
    groups: dimensions.map(d => readFacet(d, facets[FACETS[d].name], limit)),
  };
}

/** Notice counts from an update-type count: how many at each level, and by type. */
export function noticeCounts(group: CountGroup | undefined): NoticeCounts {
  const out: NoticeCounts = { retracted: 0, concern: 0, corrected: 0, updated: 0, by_type: group?.values ?? [] };
  for (const v of group?.values ?? []) out[levelOf(v.value) as UpdateLevel] += v.count;
  return out;
}

/** Years given as [[2026, 1469108], …] (a member's or journal's breakdown), in order. */
export function yearBreakdown(value: unknown): CountValue[] {
  if (!Array.isArray(value)) return [];
  return (value as unknown[])
    .filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2 && Number.isFinite(Number(p[0])))
    .map(([y, n]) => ({ value: String(y), label: String(y), count: Number(n) || 0 }))
    .sort((a, b) => Number(a.value) - Number(b.value));
}
