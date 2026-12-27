// The works this process has shown, kept so they can be exported.
//
// Two things are remembered, in memory only, and gone when the server stops:
// - the most recent list of works, which the export tools use when no DOIs
//   are given ("export those results");
// - a bounded set of works by DOI, so a view can export works ticked on
//   several pages without asking Crossref for them again.
// Nothing is written to disk. Module-level state like this is shared by
// everyone using one server process over HTTP, so it holds public records only.
import { DOI_BATCH, SEEN_MAX_WORKS, WORK_FIELDS } from "../constants.js";
import { CrossrefError, crossrefGet, doiPath } from "./client.js";
import { doiKey } from "./dois.js";
import type { CrossrefItem } from "./works.js";

let lastResults: CrossrefItem[] = [];
const seen = new Map<string, CrossrefItem>();

/** Keeps works, newest last, dropping the oldest past the limit. */
export function keep(items: CrossrefItem[]): void {
  for (const item of items) {
    const doi = typeof item?.DOI === "string" ? item.DOI : "";
    if (!doi) continue;
    const key = doiKey(doi);
    seen.delete(key); // re-inserting moves it to the newest end
    seen.set(key, item);
  }
  for (const key of seen.keys()) {
    if (seen.size <= SEEN_MAX_WORKS) break;
    seen.delete(key);
  }
}

/** Records a list as the most recent one. An empty list leaves the last one in place. */
export function remember(items: CrossrefItem[]): void {
  if (items.length === 0) return;
  lastResults = items;
  keep(items);
}

/** Forgets the most recent list, when the call that would have replaced it failed. Works kept by DOI stay. */
export function forgetList(): void {
  lastResults = [];
}

export function lastWorks(): CrossrefItem[] {
  return lastResults;
}

export function keptWork(doi: string): CrossrefItem | undefined {
  return seen.get(doiKey(doi));
}

/** How many works are held. For the tests. */
export function keptCount(): number {
  return seen.size;
}

/** Forgets everything. For the tests. */
export function clearStore(): void {
  lastResults = [];
  seen.clear();
}

/** One work by its DOI, from Crossref, or null when Crossref has no record of it. */
export async function fetchWork(doi: string): Promise<CrossrefItem | null> {
  try {
    const item = await crossrefGet<CrossrefItem>(`/works/${doiPath(doi)}`, {}, "single");
    keep([item]);
    return item;
  } catch (e) {
    if (e instanceof CrossrefError && e.status === 404) return null;
    throw e;
  }
}

/**
 * Works by DOI, many per request: Crossref's doi filter takes a list joined by
 * commas, and returns the ones it holds. A DOI with a comma of its own cannot
 * go in that list, so it is asked for on its own.
 */
async function fetchMany(dois: string[]): Promise<Map<string, CrossrefItem>> {
  const found = new Map<string, CrossrefItem>();
  const listable = dois.filter(d => !d.includes(","));
  for (let i = 0; i < listable.length; i += DOI_BATCH) {
    const batch = listable.slice(i, i + DOI_BATCH);
    const message = await crossrefGet<{ items?: CrossrefItem[] }>("/works", {
      filter: batch.map(d => `doi:${d}`).join(","),
      rows: batch.length,
      select: WORK_FIELDS,
    });
    const items = message.items ?? [];
    keep(items);
    for (const item of items) if (typeof item.DOI === "string") found.set(doiKey(item.DOI), item);
  }
  for (const doi of dois.filter(d => d.includes(","))) {
    const item = await fetchWork(doi);
    if (item) found.set(doiKey(doi), item);
  }
  return found;
}

/** The works with these DOIs, in the order given, from memory where possible. Repeats are asked for once. */
export async function worksByDoi(dois: string[]): Promise<{ items: CrossrefItem[]; notFound: string[] }> {
  const wanted: string[] = [];
  const keys = new Set<string>();
  for (const d of dois) {
    const key = doiKey(d);
    if (keys.has(key)) continue;
    keys.add(key);
    wanted.push(d);
  }
  const missing = wanted.filter(d => !seen.has(doiKey(d)));
  const fetched = missing.length > 0 ? await fetchMany(missing) : new Map<string, CrossrefItem>();
  const items: CrossrefItem[] = [];
  const notFound: string[] = [];
  for (const d of wanted) {
    const item = seen.get(doiKey(d)) ?? fetched.get(doiKey(d));
    if (item) items.push(item);
    else notFound.push(d);
  }
  return { items, notFound };
}
