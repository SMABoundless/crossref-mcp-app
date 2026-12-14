// The works that cite a DOI, from the OpenCitations Index (api.opencitations.net).
//
// Crossref counts the works that cite a work but does not say which they are.
// OpenCitations lists them, from the references deposited with Crossref,
// DataCite, PubMed, JaLC and OpenAIRE, under the CC0 waiver. Each citation
// gives the citing work's identifiers and its publication date, which is
// enough to count citations by year and to place each one before or after a
// retraction without asking Crossref about every citing work.
//
// The service answers a whole list in one reply, however long. Its server
// sometimes closes the connection partway through (seen in December 2026 on
// about half the tries at an 850 KB list), so a reply is read whole and parsed
// before it is used, and a broken one is asked for again. Lists are kept for
// an hour, so paging does not fetch a long list again.
//
// Only the app's name goes with the request: the Crossref contact address is
// for Crossref alone. An OpenCitations access token, when set, goes in the
// Authorization header as the service asks.
import {
  CITING_CACHE_MS, CITING_CACHE_SIZE, OPENCITATIONS_TIMEOUT_MS, OPENCITATIONS_TRIES, OPENCITATIONS_URL,
} from "../constants.js";
import { throttle, userAgent } from "./client.js";
import { doiKey } from "./dois.js";

/** One work citing the DOI asked about. */
export interface Citation {
  /** The citing work's DOI, in lower case as OpenCitations gives it */
  doi: string | null;
  /** Its other identifiers, e.g. "pmid:12345", "openalex:W123" */
  ids: string[];
  /** Its publication date: YYYY-MM-DD, YYYY-MM, YYYY, or "" when unknown */
  date: string;
  /** Whether the two works share a journal, or an author */
  journal_self: boolean;
  author_self: boolean;
}

export interface CitingSettings {
  enabled: boolean;
  /** Said in the startup log when the setting could not be used */
  warning: string | null;
}

/** CITING_WORKS=off turns off the citing-works tool and every request to OpenCitations. */
export function citingSettings(env: Record<string, string | undefined> = process.env): CitingSettings {
  const raw = env.CITING_WORKS?.trim().toLowerCase();
  if (!raw || raw === "on") return { enabled: true, warning: null };
  if (raw === "off") return { enabled: false, warning: null };
  return { enabled: true, warning: `CITING_WORKS is "${env.CITING_WORKS}", which is not "on" or "off". Citing works stay on.` };
}

export function openCitationsToken(): string | undefined {
  return process.env.OPENCITATIONS_TOKEN?.trim() || undefined;
}

/** Reads OpenCitations' list. Throws when the reply is not the list it sends. */
export function parseCitations(raw: unknown): Citation[] {
  if (!Array.isArray(raw)) throw new Error("not a list");
  const out: Citation[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    if (typeof r.citing !== "string") continue;
    let doi: string | null = null;
    const ids: string[] = [];
    for (const id of r.citing.split(/\s+/)) {
      if (!id) continue;
      if (id.startsWith("doi:")) doi ??= id.slice(4).toLowerCase();
      else if (!id.startsWith("omid:")) ids.push(id);
    }
    const date = typeof r.creation === "string" && /^\d{4}(-\d{2}){0,2}$/.test(r.creation) ? r.creation : "";
    out.push({ doi, ids, date, journal_self: r.journal_sc === "yes", author_self: r.author_sc === "yes" });
  }
  return out;
}

/** The address for a DOI's citations. Slashes and brackets stay as they are; OpenCitations reads them so. */
export function citationsUrl(doi: string): string {
  return `${OPENCITATIONS_URL}/citations/doi:${encodeURI(doi.toLowerCase()).replace(/[#?]/g, encodeURIComponent)}`;
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** OpenCitations is asked one list at a time, apart from Crossref's queue. */
let queue: Promise<unknown> = Promise.resolve();
const cache = new Map<string, { at: number; citations: Citation[] }>();

export function clearCitations(): void {
  cache.clear();
}

async function fetchCitations(doi: string): Promise<Citation[]> {
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": userAgent(false) };
  const token = openCitationsToken();
  if (token) headers.Authorization = token;
  let problem = "";
  for (let attempt = 0; attempt < OPENCITATIONS_TRIES; attempt++) {
    if (attempt > 0 && throttle.scale > 0) await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000));
    let resp: Response;
    let body: string;
    try {
      resp = await fetch(citationsUrl(doi), { headers, signal: AbortSignal.timeout(OPENCITATIONS_TIMEOUT_MS) });
      body = await resp.text();
    } catch (e) {
      if (e instanceof Error && e.name === "TimeoutError") {
        problem = `no reply within ${OPENCITATIONS_TIMEOUT_MS / 1000} seconds`;
        break;
      }
      problem = "the connection was closed partway";
      continue;
    }
    if (RETRY_STATUS.has(resp.status)) {
      problem = `HTTP ${resp.status}`;
      continue;
    }
    if (resp.status === 404) return [];
    if (!resp.ok) throw new Error(`OpenCitations could not use this request (HTTP ${resp.status}).`);
    try {
      return parseCitations(JSON.parse(body));
    } catch {
      // A list cut short, or not the list it sends
      problem = "the list came back cut short";
    }
  }
  throw new Error(`OpenCitations did not give the list of citing works (${problem}, after ${OPENCITATIONS_TRIES} tries). Try again in a minute.`);
}

/** The works citing a DOI, newest list fetched at most once an hour. */
export async function citationsOf(doi: string): Promise<Citation[]> {
  const key = doiKey(doi);
  const kept = cache.get(key);
  if (kept && Date.now() - kept.at < CITING_CACHE_MS) {
    // Most recently used last, so the oldest is dropped first
    cache.delete(key);
    cache.set(key, kept);
    return kept.citations;
  }
  const turn = queue.then(() => fetchCitations(doi));
  queue = turn.catch(() => undefined);
  const citations = await turn;
  cache.set(key, { at: Date.now(), citations });
  while (cache.size > CITING_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return citations;
}

export type Period = "before" | "after" | "unclear";

/**
 * Where a date falls against a notice's date, compared as far as both are
 * known: a citing work dated only 2010 cannot be placed against a retraction
 * of February 2010.
 */
export function periodOf(date: string, notice: string): Period | null {
  if (!date) return null;
  const n = Math.min(date.length, notice.length);
  const a = date.slice(0, n);
  const b = notice.slice(0, n);
  return a < b ? "before" : a > b ? "after" : "unclear";
}

/** A date one year on: 2010-02-06 gives 2011-02-06. */
export function yearOn(date: string): string {
  return `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
}
