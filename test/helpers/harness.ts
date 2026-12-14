// A real MCP client connected to the real server in memory, with the network replaced.
//
// Every request the server makes goes through `globalThis.fetch`, so swapping
// that for a table of canned replies exercises the whole path a host uses:
// tool lookup, input validation, the handler, formatting and the result shape.
// Nothing here touches the network.
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../../server/create-server.js";
import { resetStyles } from "../../server/services/citations.js";
import { resetLimits, throttle } from "../../server/services/client.js";
import { clearStore } from "../../server/services/store.js";
import { clearCitations } from "../../server/services/opencitations.js";

export interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
}

export interface Route {
  /** Describes the route in failure messages */
  name: string;
  match: (call: Call) => boolean;
  /** The reply: JSON, a string sent as it is, or a function of the request */
  reply: unknown | ((call: Call) => unknown);
  /** A status, or one per time the route is used (the last repeats) */
  status?: number | number[];
  /** Headers of the reply, or a function of the request */
  headers?: Record<string, string> | ((call: Call) => Record<string, string>);
}

export interface Harness {
  client: Client;
  /** Every request the server made, in order */
  calls: Call[];
  /** Requests no route matched. A test should end with none. */
  unmatched: Call[];
  close: () => Promise<void>;
}

/** Starts a server and client, with `fetch` answering from `routes` (first match wins). */
export async function startHarness(routes: Route[]): Promise<Harness> {
  const calls: Call[] = [];
  const unmatched: Call[] = [];
  const used = new Map<Route, number>();
  const realFetch = globalThis.fetch;
  const realThrottle = { ...throttle };
  // No waiting between requests or before a retry
  Object.assign(throttle, { scale: 0 });
  resetLimits();
  clearStore();
  clearCitations();
  resetStyles();

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url);
    const call: Call = { method: init?.method ?? "GET", url, headers: (init?.headers ?? {}) as Record<string, string> };
    calls.push(call);
    const route = routes.find(r => r.match(call));
    if (!route) {
      unmatched.push(call);
      return new Response(JSON.stringify({ error: "no canned reply for this request" }), { status: 599 });
    }
    const n = used.get(route) ?? 0;
    used.set(route, n + 1);
    const status = Array.isArray(route.status) ? route.status[Math.min(n, route.status.length - 1)] : route.status ?? 200;
    const payload = typeof route.reply === "function" ? (route.reply as (c: Call) => unknown)(call) : route.reply;
    const response = new Response(typeof payload === "string" ? payload : JSON.stringify(payload), {
      status,
      headers: { "content-type": "application/json", ...(typeof route.headers === "function" ? route.headers(call) : route.headers) },
    });
    // fetch's Response.url is read-only and empty for a made Response: give it the address asked for
    Object.defineProperty(response, "url", { value: url.toString() });
    return response;
  }) as typeof fetch;

  const server = createServer();
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

  return {
    client,
    calls,
    unmatched,
    close: async () => {
      await client.close();
      await server.close();
      globalThis.fetch = realFetch;
      Object.assign(throttle, realThrottle);
      resetLimits();
    },
  };
}

/** The text of a tool result. */
export function textOf(result: { content?: unknown }): string {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content.filter(c => c.type === "text").map(c => c.text ?? "").join("\n");
}

type Params = Record<string, string | RegExp | null>;

const paramsMatch = (url: URL, params: Params): boolean =>
  Object.entries(params).every(([key, want]) => {
    const have = url.searchParams.get(key);
    if (want === null) return have === null;
    return have != null && (typeof want === "string" ? have === want : want.test(have));
  });

/**
 * Matches a GET to Crossref's API. The path is compared decoded, so
 * "/works/10.1038/nature14539" matches the request for that DOI. A parameter
 * given as null must be absent.
 */
export function api(path: string, params: Params = {}): Route["match"] {
  return call =>
    call.method === "GET" && call.url.hostname === "api.crossref.org" && decodeURIComponent(call.url.pathname).toLowerCase() === path.toLowerCase() && paramsMatch(call.url, params);
}

/** Matches a request to doi.org for one DOI whose Accept header passes `accept`. */
export function doiOrg(doi: string, accept: RegExp = /./): Route["match"] {
  return call => call.url.hostname === "doi.org" && decodeURIComponent(call.url.pathname) === `/${doi}` && accept.test(call.headers.Accept ?? "");
}

/** Matches doi.org's question of which agency registered some DOIs. */
export function agencyOf(): Route["match"] {
  return call => call.url.hostname === "doi.org" && call.url.pathname.startsWith("/ra/");
}

/** Replies to doi.org/ra/… from a table of DOI → agency; a DOI not in it "does not exist". */
export function agencies(table: Record<string, string>): (call: Call) => unknown {
  return call =>
    decodeURIComponent(call.url.pathname.slice("/ra/".length))
      .split(",")
      .map(doi => (table[doi] ? { DOI: doi, RA: table[doi] } : { DOI: doi, status: "DOI does not exist" }));
}

/** A single record, as Crossref wraps it. */
export const single = (message: unknown) => ({ status: "ok", "message-type": "work", "message-version": "1.0.0", message });

/** A list, as Crossref wraps it. */
export const list = (items: unknown[], total = items.length) => ({
  status: "ok",
  "message-type": "work-list",
  "message-version": "1.0.0",
  message: { "total-results": total, items, "items-per-page": items.length, query: { "start-index": 0 } },
});

/** A work as Crossref returns it. */
export function work(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const year = 2020 + (n % 5);
  return {
    DOI: `10.1234/example.${n}`,
    URL: `https://doi.org/10.1234/example.${n}`,
    type: "journal-article",
    title: [`Example work ${n}`],
    author: [
      { given: "Ada", family: `Example${n}`, sequence: "first", ORCID: "https://orcid.org/0000-0002-1825-0097", affiliation: [{ name: "University of Examples" }] },
      { given: "Ben", family: "Sample", sequence: "additional", affiliation: [] },
    ],
    "container-title": ["Journal of Examples"],
    publisher: "Example Press",
    volume: "12",
    issue: "3",
    page: "10-20",
    ISSN: ["1234-5678"],
    "issn-type": [{ value: "1234-5678", type: "print" }],
    published: { "date-parts": [[year, 1, 15]] },
    issued: { "date-parts": [[year, 1, 15]] },
    created: { "date-parts": [[year - 1, 12, 1]] },
    abstract: `<jats:p>An abstract about topic ${n}.</jats:p>`,
    "is-referenced-by-count": n * 10,
    "references-count": 30,
    license: [{ URL: "https://creativecommons.org/licenses/by/4.0/", "content-version": "vor", start: { "date-parts": [[year, 1, 15]] } }],
    member: "1234",
    ...overrides,
  };
}

/** A retraction recorded against a work, as `updated-by` carries it. */
export function retraction(notice: string, source = "publisher", date: [number, number, number] = [2023, 5, 1]) {
  return { DOI: notice, type: "retraction", label: "Retraction", source, updated: { "date-parts": [date] } };
}

/** Matches OpenCitations' list of the works citing one DOI. */
export function openCitations(doi: string): Route["match"] {
  return call => call.url.hostname === "api.opencitations.net" && decodeURIComponent(call.url.pathname) === `/index/v2/citations/doi:${doi.toLowerCase()}`;
}

/** OpenCitations' reply: one row per citing work, given as [DOI or other id, publication date, shares an author]. */
export function citationRows(cited: string, rows: [string, string, boolean?][]): unknown[] {
  return rows.map(([id, creation, self], i) => ({
    oci: `0601${i}-0602`,
    citing: `omid:br/0601${i} ${id.startsWith("10.") ? `doi:${id.toLowerCase()}` : id} openalex:W${i}`,
    cited: `omid:br/0602 doi:${cited.toLowerCase()}`,
    creation,
    timespan: "P1Y",
    journal_sc: "no",
    author_sc: self ? "yes" : "no",
  }));
}
