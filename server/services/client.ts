// Every request the app makes, to Crossref and to doi.org, goes through here.
//
// Crossref limits how fast it may be asked, and since 2025 it blocks clients
// that keep going too fast. Its replies say what the limit is
// (x-rate-limit-limit and x-rate-limit-interval) and which pool served them
// (x-api-pool: public-array, polite-single…). So requests go one at a time,
// spaced by the limit the last reply stated for that kind of request: lists
// (searches and filters) are allowed fewer a second than single records.
// Until a reply has said, the limits in constants.ts are used.
import { API_URL, LIMITS, REQUEST_TIMEOUT_MS, SERVER_NAME, SERVER_VERSION } from "../constants.js";

export type RequestKind = "list" | "single";

/** A reply from Crossref or doi.org with a status outside 200-299. */
export class CrossrefError extends Error {
  constructor(
    public readonly status: number,
    /** What the service said, when it said anything useful */
    public readonly detail: string,
  ) {
    super(`Crossref API error (${status}): ${detail}`);
    this.name = "CrossrefError";
  }
}

/** The email address that puts requests in Crossref's polite pool. */
export function mailto(): string | undefined {
  const value = process.env.CROSSREF_MAILTO?.trim();
  return value && /^[^\s@]+@[^\s@]+$/.test(value) ? value : undefined;
}

/** A Metadata Plus token, for Crossref's paid service. Optional. */
export function plusToken(): string | undefined {
  return process.env.CROSSREF_PLUS_TOKEN?.trim() || undefined;
}

/** Crossref asks clients to name themselves and give a contact address. */
/** The contact address goes only to Crossref's API, the service it was set for; doi.org and the agencies it hands over to get the app's name alone. */
export function userAgent(withContact = true): string {
  const contact = withContact ? mailto() : undefined;
  return `${SERVER_NAME}/${SERVER_VERSION} (https://github.com/SMABoundless/crossref-mcp-app${contact ? `; mailto:${contact}` : ""})`;
}

/**
 * Pacing and retries. `scale` multiplies every gap between requests; the
 * tests set it and the back-off to 0.
 */
export const throttle = { scale: 1, retries: 3, backoffMs: 1000, maxWaitMs: 20_000 };

/** Gaps between requests, in milliseconds, by kind: learned from Crossref's replies. */
const spacing: Record<RequestKind, number | null> = { list: null, single: null };

function defaultSpacing(kind: RequestKind): number {
  const limits = mailto() || plusToken() ? LIMITS.polite : LIMITS.public;
  return 1000 / limits[kind];
}

/** The gap to leave before a request of this kind. */
export function spacingFor(kind: RequestKind): number {
  return (spacing[kind] ?? defaultSpacing(kind)) * throttle.scale;
}

/** Forgets what replies said about the limits. For the tests. */
export function resetLimits(): void {
  spacing.list = null;
  spacing.single = null;
}

/**
 * Reads a reply's limit: "5" a "1s" interval is one request every 200 ms.
 * Returns null when the headers are missing or make no sense.
 */
export function readLimit(limit: string | null, interval: string | null): number | null {
  const n = Number(limit);
  const m = interval?.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m)?$/);
  if (!Number.isFinite(n) || n <= 0 || !m) return null;
  const unit = m[2] === "ms" ? 1 : m[2] === "m" ? 60_000 : 1000;
  const ms = Number(m[1]) * unit;
  return ms > 0 ? ms / n : null;
}

/** Which kind of request a reply's pool name is for: "polite-array" is a list, "public-single" a single record. */
export function kindOfPool(pool: string | null): RequestKind | null {
  if (!pool) return null;
  if (/array|list/i.test(pool)) return "list";
  if (/single/i.test(pool)) return "single";
  return null;
}

function learn(headers: Headers, asked: RequestKind): void {
  const gap = readLimit(headers.get("x-rate-limit-limit"), headers.get("x-rate-limit-interval"));
  if (gap == null) return;
  // A little slower than the limit, so clocks that differ do not tip us over it
  spacing[kindOfPool(headers.get("x-api-pool")) ?? asked] = gap * 1.1;
}

const sleep = (ms: number): Promise<void> => (ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve());

// One request at a time: two tools called together queue behind each other
let queue: Promise<void> = Promise.resolve();
let lastSent = 0;

function takeTurn(kind: RequestKind): Promise<void> {
  const turn = queue.then(async () => {
    await sleep(lastSent + spacingFor(kind) - Date.now());
    lastSent = Date.now();
  });
  queue = turn.catch(() => undefined);
  return turn;
}

const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);

/** How long to wait before trying again: what the server asks for, or a doubling wait. */
export function retryWait(attempt: number, retryAfter: string | null): number {
  // The tests turn all waiting off
  if (throttle.scale === 0) return 0;
  const asked = Number(retryAfter);
  const wait = retryAfter && Number.isFinite(asked) && asked >= 0 ? asked * 1000 : throttle.backoffMs * 2 ** attempt;
  return Math.min(wait, throttle.maxWaitMs);
}

/** What a failed reply said: Crossref's validation messages, or the start of the body. */
export function failureDetail(body: string, statusText: string): string {
  try {
    const data = JSON.parse(body) as { message?: unknown };
    const message = data.message;
    if (Array.isArray(message)) {
      const said = message.map(m => (m && typeof m === "object" ? (m as { message?: unknown }).message : m)).filter((m): m is string => typeof m === "string");
      if (said.length > 0) return said.join(" ");
    }
    if (typeof message === "string" && message) return message;
  } catch {
    // Not JSON
  }
  const text = body.trim();
  if (!text) return statusText || "no reason given";
  return text.length > 300 ? `${text.slice(0, 300)}…` : text;
}

/** The connection failed before a whole reply arrived; the message is ready to show. */
export class ConnectionError extends Error {}

/**
 * Explains a failed connection. Node's own message is only "fetch failed" or,
 * once a reply has begun, "terminated"; the cause may hold a code such as
 * ENOTFOUND. A timeout is passed on as it is, since errorMessage explains it.
 */
function explain(e: unknown, service: string, replyBegun: boolean): unknown {
  if (e instanceof Error && e.name === "TimeoutError") return e;
  if (replyBegun) return new ConnectionError(`The connection to ${service} closed before the whole reply arrived. Try again shortly.`, { cause: e });
  const code = e instanceof Error ? (e.cause as { code?: unknown } | undefined)?.code : undefined;
  return new ConnectionError(`Could not reach ${service}${typeof code === "string" ? ` (${code})` : ""}. Check the network connection and try again.`, { cause: e });
}

export interface Fetched {
  status: number;
  body: string;
  /** Where the reply came from, after any redirects */
  url: string;
  contentType: string;
}

/**
 * Sends one GET through the queue, retrying when the service is busy.
 * Statuses in `accept` are returned instead of thrown (e.g. 404, 406).
 */
export async function send(url: URL, kind: RequestKind, headers: Record<string, string> = {}, accept: number[] = []): Promise<Fetched> {
  const toCrossref = url.hostname === new URL(API_URL).hostname;
  // Citations also come from doi.org and the styles from another site
  const service = toCrossref ? "Crossref" : url.hostname;
  const all: Record<string, string> = { "User-Agent": userAgent(toCrossref), ...headers };
  const token = plusToken();
  if (token && toCrossref) all["Crossref-Plus-API-Token"] = `Bearer ${token}`;
  for (let attempt = 0; ; attempt++) {
    await takeTurn(kind);
    const resp = await fetch(url, { headers: all, redirect: "follow", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
      .catch((e: unknown) => { throw explain(e, service, false); });
    learn(resp.headers, kind);
    if (RETRY_STATUS.has(resp.status) && attempt < throttle.retries) {
      await resp.body?.cancel();
      await sleep(retryWait(attempt, resp.headers.get("retry-after")));
      continue;
    }
    const body = await resp.text().catch((e: unknown) => { throw explain(e, service, true); });
    if (!resp.ok && !accept.includes(resp.status)) throw new CrossrefError(resp.status, failureDetail(body, resp.statusText));
    return { status: resp.status, body, url: resp.url || url.toString(), contentType: resp.headers.get("content-type") ?? "" };
  }
}

type ParamValue = string | number | boolean | undefined | null;

/**
 * Asks Crossref's REST API and returns the reply's `message`. `kind` is
 * "list" for a search or filter, "single" for one record.
 */
export async function crossrefGet<T>(path: string, params: Record<string, ParamValue> = {}, kind: RequestKind = "list"): Promise<T> {
  const url = new URL(`${API_URL}${path}`);
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(name, String(value));
  }
  const contact = mailto();
  if (contact) url.searchParams.set("mailto", contact);
  const { body, status } = await send(url, kind, { Accept: "application/json" });
  let data: { status?: string; message?: unknown } | null = null;
  try {
    data = JSON.parse(body);
  } catch {
    // handled below
  }
  if (!data || typeof data !== "object" || !("message" in data)) throw new CrossrefError(status, "The reply was not the JSON Crossref sends.");
  return data.message as T;
}

/** A DOI as it goes in a path: every character that could end the path or start a query is encoded. */
export function doiPath(doi: string): string {
  return encodeURIComponent(doi);
}

/** What to tell the user when a request failed. `what` names the thing asked for, e.g. "DOI 10.1/x". */
export function errorMessage(e: unknown, what?: string): string {
  if (e instanceof CrossrefError) {
    if (e.status === 404) return `Crossref has no record of ${what ?? "that"}.`;
    if (e.status === 429) {
      return mailto()
        ? "Crossref is refusing requests for going too fast, even after waiting. Try again in a minute."
        : "Crossref is refusing requests for going too fast. Try again in a minute. Setting CROSSREF_MAILTO to an email address moves requests to Crossref's polite pool, which allows more.";
    }
    if (e.status === 400) return `Crossref could not use this request: ${e.detail}`;
    if (e.status >= 500) return `Crossref is not answering at the moment (HTTP ${e.status}). Try again shortly.`;
    return `Crossref API error (HTTP ${e.status}): ${e.detail}`;
  }
  if (e instanceof ConnectionError) return e.message;
  if (e instanceof Error && e.name === "TimeoutError") {
    return `Crossref did not answer within ${REQUEST_TIMEOUT_MS / 1000} seconds. Try again shortly.`;
  }
  return `Error: ${e instanceof Error ? e.message : String(e)}`;
}
