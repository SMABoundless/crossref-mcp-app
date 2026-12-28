// Reading Crossref's work records: the structured record the views show, and
// the text the model reads. Everything here is pure.
import { BRIEF_ENTRIES_CHARS, FULL_ENTRIES_CHARS, LIST_ABSTRACT_CHARS } from "../constants.js";
import type {
  AuthorOutput, FunderOutput, RelationGroup, RelationItem, UpdateOutput, WorkDetailOutput, WorkLinkOutput, WorkOutput,
} from "../output-types.js";
import { fieldDate, publicationDate, yearOf } from "./dates.js";
import { doiUrl } from "./dois.js";
import { fullTextLink } from "./full-text.js";
import { openLicence, readLicences } from "./licences.js";
import { abstractText, all, cut, first, plainText } from "./text.js";
import { LEVEL_WORDS, readUpdates, updateLine, worstLevel } from "./updates.js";

/** A work as Crossref's JSON gives it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CrossrefItem = Record<string, any>;

const TYPE_LABELS: Record<string, string> = {
  "journal-article": "Journal article",
  "book-chapter": "Book chapter",
  "book-part": "Part of a book",
  "book-section": "Book section",
  "book-track": "Book track",
  "book-set": "Book set",
  "book-series": "Book series",
  "edited-book": "Edited book",
  "reference-book": "Reference book",
  "reference-entry": "Reference entry",
  "proceedings-article": "Conference paper",
  "proceedings": "Proceedings",
  "proceedings-series": "Proceedings series",
  "posted-content": "Posted content",
  "dissertation": "Dissertation",
  "report": "Report",
  "report-component": "Part of a report",
  "report-series": "Report series",
  "dataset": "Dataset",
  "database": "Database",
  "component": "Component",
  "standard": "Standard",
  "peer-review": "Peer review",
  "grant": "Grant",
  "journal": "Journal",
  "journal-issue": "Journal issue",
  "journal-volume": "Journal volume",
  "monograph": "Book",
  "book": "Book",
  "other": "Other",
};

/** "Journal article" for journal-article; a posted-content record with a preprint subtype is a "Preprint". */
export function typeLabel(type: string, subtype?: unknown): string {
  if (type === "posted-content" && typeof subtype === "string" && subtype.toLowerCase() === "preprint") return "Preprint";
  if (TYPE_LABELS[type]) return TYPE_LABELS[type];
  const words = type.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const text = (value: unknown): string | null => {
  const t = plainText(value);
  return t || null;
};

/** An ORCID iD as an https address. */
export function orcidUrl(value: unknown): string | null {
  const m = String(value ?? "").match(/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i);
  return m ? `https://orcid.org/${m[1].toUpperCase()}` : null;
}

/** The people (or organisations) in a work's author or editor list, in order. */
export function people(value: unknown): AuthorOutput[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a): a is CrossrefItem => Boolean(a) && typeof a === "object")
    .map(a => {
      const given = text(a.given);
      const family = text(a.family);
      const name = [given, family].filter(Boolean).join(" ") || text(a.name) || "Unnamed";
      const affiliations = Array.isArray(a.affiliation) ? all(a.affiliation.map((x: CrossrefItem) => x?.name)) : [];
      return { name, family, given, orcid: orcidUrl(a.ORCID), affiliations };
    });
}

/** "LeCun, Yann" or an organisation's name: the form exports and the model's text use. */
export function surnameFirst(a: AuthorOutput): string {
  if (a.family && a.given) return `${a.family}, ${a.given}`;
  return a.family ?? a.name;
}

/** Pages, or the article number when there are none. */
export function pagesOf(item: CrossrefItem): string | null {
  const page = text(item.page);
  if (page) return page.replace(/\s*[-–—]\s*/, "-");
  return text(item["article-number"]);
}

/** ISSNs, print first, without repeats. */
export function issnsOf(item: CrossrefItem): string[] {
  const typed = Array.isArray(item["issn-type"]) ? (item["issn-type"] as CrossrefItem[]) : [];
  const order = (t: unknown) => (t === "print" ? 0 : t === "electronic" ? 1 : 2);
  const fromTyped = [...typed].sort((a, b) => order(a?.type) - order(b?.type)).map(t => text(t?.value)).filter((v): v is string => Boolean(v));
  return [...new Set([...fromTyped, ...all(item.ISSN)])];
}

/** Authors kept on each work in a list; the count says how many there are */
export const LIST_AUTHORS = 25;

/**
 * A work's DOI as Crossref gives it. A DOI is an identifier, not text, so it
 * is not read through plainText: that took "<391::AID-ASI1>" out of an older
 * Wiley DOI such as 10.1002/(SICI)1097-4571(199009)41:6<391::AID-ASI1>3.0.CO;2-9
 * as if it were markup, and what was left did not resolve.
 */
export function doiOf(item: CrossrefItem): string {
  return typeof item.DOI === "string" ? item.DOI.trim() : "";
}

/**
 * One work as a list shows it. `abstractMax` cuts the abstract (lists) or
 * leaves it whole (null).
 */
export function toWork(item: CrossrefItem, abstractMax: number | null = null): WorkOutput {
  const doi = doiOf(item);
  const authors = people(item.author);
  const date = publicationDate(item);
  const updates = readUpdates(item["updated-by"]);
  const licences = readLicences(item.license);
  const abstract = abstractText(item.abstract);
  const shortened = abstractMax != null && abstract ? cut(abstract, abstractMax) : { text: abstract, cut: false };
  const title = first(item.title) || first(item["original-title"]) || (item.type === "grant" ? "Grant (no title deposited)" : "Untitled");
  const container = first(item["container-title"]) || null;
  const volume = text(item.volume);
  const issue = text(item.issue);
  const pages = pagesOf(item);
  const issn = issnsOf(item);
  const isbn = all(item.ISBN);
  const type = text(item.type) ?? "other";
  const relationCount = item.relation && typeof item.relation === "object"
    ? Object.values(item.relation as Record<string, unknown>).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0)
    : 0;
  return {
    doi,
    url: doiUrl(doi),
    title,
    subtitle: first(item.subtitle) || null,
    authors: authors.slice(0, LIST_AUTHORS),
    author_count: authors.length,
    year: yearOf(date),
    date,
    container,
    volume,
    issue,
    pages,
    type,
    type_label: typeLabel(type, item.subtype),
    publisher: text(item.publisher),
    issn,
    isbn,
    cited_by: Number(item["is-referenced-by-count"]) || 0,
    references_count: Number(item["references-count"]) || 0,
    abstract: shortened.text || null,
    abstract_truncated: shortened.cut,
    updates,
    status: worstLevel(updates),
    // A publisher that retracts in place (Elsevier does) makes the article its own notice: that is not a second work
    update_to: readUpdates(item["update-to"]).filter(u => !u.doi || u.doi.toLowerCase() !== doi.toLowerCase()),
    open_licence: openLicence(licences),
    full_text: fullTextLink({
      doi,
      title,
      journal: container,
      year: yearOf(date),
      author: authors[0]?.name,
      authorFamily: authors[0]?.family,
      volume,
      issue,
      firstPage: pages?.split("-")[0] ?? null,
      type,
      issn: issn[0],
      isbn: isbn[0],
    }),
    relation_count: relationCount,
  };
}

const RELATION_LABELS: Record<string, string> = {
  "has-preprint": "Preprint of this work",
  "is-preprint-of": "Published version",
  "has-version": "Other versions",
  "is-version-of": "Version of",
  "has-review": "Peer reviews",
  "is-review-of": "Review of",
  "has-comment": "Comments",
  "is-comment-on": "Comment on",
  "has-reply": "Replies",
  "is-reply-to": "Reply to",
  "is-supplemented-by": "Supplementary material",
  "is-supplement-to": "Supplement to",
  "has-translation": "Translations",
  "is-translation-of": "Translation of",
  "is-identical-to": "Identical to",
  "is-same-as": "Same as",
  "is-part-of": "Part of",
  "has-part": "Parts",
  "has-manuscript": "Manuscript",
  "is-manuscript-of": "Manuscript of",
  "is-derived-from": "Derived from",
  "has-derivation": "Derivations",
  "is-related-material": "Related material",
  "has-related-material": "Related material",
  "references": "Data and software it cites",
  "is-referenced-by": "Cited as data by",
  "cites": "Cites",
  "is-cited-by": "Cited by",
  "is-based-on": "Based on",
  "is-basis-for": "Basis for",
  "is-data-basis-for": "Data basis for",
  "based-on-data": "Based on data",
  "replaces": "Replaces",
  "is-replaced-by": "Replaced by",
  "continues": "Continues",
  "is-continued-by": "Continued by",
  "is-financed-by": "Financed by",
  "finances": "Finances",
};

/** The order the groups are shown in: versions first, as they decide whether two records are one work */
const RELATION_ORDER = ["is-preprint-of", "has-preprint", "has-version", "is-version-of", "is-identical-to", "is-same-as", "has-review", "is-review-of"];

export function relationLabel(type: string): string {
  if (RELATION_LABELS[type]) return RELATION_LABELS[type];
  const words = type.replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function relationUrl(id: string, idType: string): string | null {
  const t = idType.toLowerCase();
  if (t === "doi") return doiUrl(id.replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""));
  if (/^https?:\/\//i.test(id)) return id;
  if (t === "arxiv") return `https://arxiv.org/abs/${id.replace(/^arxiv:/i, "")}`;
  if (t === "pmid") return `https://pubmed.ncbi.nlm.nih.gov/${id}`;
  if (t === "pmcid") return `https://www.ncbi.nlm.nih.gov/pmc/articles/${id}`;
  return null;
}

/** A work's relations, grouped by type. Notices (corrections, retractions) are left out: they are its updates. */
export function relationsOf(item: CrossrefItem): RelationGroup[] {
  const relation = item.relation;
  if (!relation || typeof relation !== "object") return [];
  const groups: RelationGroup[] = [];
  for (const [type, entries] of Object.entries(relation as Record<string, unknown>)) {
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const items: RelationItem[] = [];
    const seen = new Set<string>();
    for (const e of entries as CrossrefItem[]) {
      const id = text(e?.id);
      if (!id) continue;
      const idType = text(e["id-type"]) ?? "other";
      const key = `${idType}|${id.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ id, id_type: idType, url: relationUrl(id, idType), asserted_by: text(e["asserted-by"]) });
    }
    if (items.length > 0) groups.push({ type, label: relationLabel(type), items });
  }
  const rank = (t: string) => (RELATION_ORDER.includes(t) ? RELATION_ORDER.indexOf(t) : RELATION_ORDER.length);
  return groups.sort((a, b) => rank(a.type) - rank(b.type) || a.type.localeCompare(b.type));
}

export function fundersOf(item: CrossrefItem): FunderOutput[] {
  if (!Array.isArray(item.funder)) return [];
  return (item.funder as CrossrefItem[]).map(f => {
    let id: string | null = text(f?.DOI) ? `10.13039/${String(f.DOI).replace(/^.*10\.13039\//, "")}` : null;
    if (!id && Array.isArray(f?.id)) {
      const ror = (f.id as CrossrefItem[]).find(x => String(x?.["id-type"] ?? "").toUpperCase() === "ROR");
      if (ror) id = text(ror.id);
    }
    return { name: text(f?.name) ?? (id ? `Funder ${id}` : "Unnamed funder"), id, awards: all(f?.award) };
  });
}

function linksOf(item: CrossrefItem): WorkLinkOutput[] {
  if (!Array.isArray(item.link)) return [];
  return (item.link as CrossrefItem[])
    .filter(l => typeof l?.URL === "string")
    .map(l => ({ url: l.URL, content_type: text(l["content-type"]), version: text(l["content-version"]), application: text(l["intended-application"]) }));
}

/** One work with everything Crossref holds about it. */
export function toWorkDetail(item: CrossrefItem): WorkDetailOutput {
  const authors = people(item.author);
  return {
    ...toWork(item),
    authors,
    editors: people(item.editor).map(e => e.name),
    subjects: all(item.subject),
    licences: readLicences(item.license),
    funders: fundersOf(item),
    relations: relationsOf(item),
    links: linksOf(item),
    member: text(item.member),
    clinical_trials: Array.isArray(item["clinical-trial-number"])
      ? all((item["clinical-trial-number"] as CrossrefItem[]).map(c => c?.["clinical-trial-number"]))
      : [],
    alternative_ids: all(item["alternative-id"]),
    event: text(item.event?.name),
    dates: {
      print: fieldDate(item, "published-print"),
      online: fieldDate(item, "published-online"),
      issued: fieldDate(item, "issued"),
      created: fieldDate(item, "created"),
      approved: fieldDate(item, "approved"),
    },
  };
}

// ============================================
// Text for the model
// ============================================

export const num = (n: number): string => n.toLocaleString("en-US");

/** "Nature, 521(7553), 436-444" */
export function sourceLine(w: Pick<WorkOutput, "container" | "volume" | "issue" | "pages">): string {
  const parts: string[] = [];
  if (w.container) parts.push(w.container);
  if (w.volume) parts.push(w.issue ? `${w.volume}(${w.issue})` : w.volume);
  else if (w.issue) parts.push(`(${w.issue})`);
  if (w.pages) parts.push(w.pages);
  return parts.join(", ");
}

/** "LeCun, Yann; Bengio, Yoshua; et al." */
export function authorsLine(w: Pick<WorkOutput, "authors" | "author_count">, max = 10): string {
  if (w.author_count === 0) return "No author listed";
  const names = w.authors.slice(0, max).map(surnameFirst);
  return w.author_count > names.length ? `${names.join("; ")}; et al. (${num(w.author_count)} authors)` : names.join("; ");
}

/** The lines about retractions and corrections, or none. */
export function statusLines(updates: UpdateOutput[], updateTo: UpdateOutput[]): string[] {
  const lines: string[] = [];
  const worst = worstLevel(updates);
  if (worst === "retracted" || worst === "concern") lines.push(`**${LEVEL_WORDS[worst]}**`);
  for (const u of updates) lines.push(`Update: ${updateLine(u, "notice")}`);
  for (const u of updateTo) lines.push(`This is a notice: ${updateLine(u, "about")}`);
  return lines;
}

/** The lines the model reads for one work in a list. */
export function workEntry(w: WorkOutput, index: number): string {
  const lines = [`### ${index}. ${w.title}${w.subtitle ? `: ${w.subtitle}` : ""}`];
  lines.push(...statusLines(w.updates, w.update_to));
  lines.push(`Authors: ${authorsLine(w)}`);
  const facts = [w.year != null ? String(w.year) : null, sourceLine(w) || null, w.type_label].filter(Boolean);
  lines.push(facts.join(" · "));
  lines.push(`DOI: ${w.doi}`);
  const counts = [`Cited by: ${num(w.cited_by)}`, w.references_count > 0 ? `References: ${num(w.references_count)}` : null, w.open_licence ? `Licence: ${w.open_licence}` : null].filter(Boolean);
  lines.push(counts.join(" · "));
  if (w.full_text) lines.push(`Full text via the reader's library (${w.full_text.via}): ${w.full_text.url}`);
  if (w.abstract) lines.push(`Abstract: ${w.abstract}`);
  return lines.join("\n");
}

/** One work in a line, for the part of a long list not written out in full. */
export function workBrief(w: WorkOutput, index: number): string {
  const first = w.authors[0] ? `${surnameFirst(w.authors[0])}${w.author_count > 1 ? " et al." : ""}` : null;
  const facts = [w.status === "retracted" ? "RETRACTED" : w.status === "concern" ? "EXPRESSION OF CONCERN" : null, first, w.year, w.container, `DOI ${w.doi}`].filter(Boolean);
  return `${index}. ${w.title} — ${facts.join(" — ")}`;
}

const SEPARATOR = "\n\n";

/**
 * A numbered list for the model, kept to a length it can read. The view gets
 * every entry whatever happens here. Entries are written out in full until
 * they have used FULL_ENTRIES_CHARS, then in one line each until those have
 * used BRIEF_ENTRIES_CHARS, and the rest are counted, not listed. A note at
 * the top says which is which, and `more` says how to read the rest.
 */
export function boundedList<T>(
  items: T[],
  options: { first?: number; full: (item: T, index: number) => string; brief: (item: T, index: number) => string; more: string },
): string {
  const start = options.first ?? 1;
  const whole: string[] = [];
  let used = 0;
  let i = 0;
  for (; i < items.length; i++) {
    const entry = options.full(items[i], start + i);
    // The first entry is always given, however long it is
    if (i > 0 && used + entry.length > FULL_ENTRIES_CHARS) break;
    whole.push(entry);
    used += entry.length;
  }
  if (i === items.length) return whole.join(SEPARATOR);
  const inFull = i;
  const lines: string[] = [];
  used = 0;
  for (; i < items.length; i++) {
    const entry = options.brief(items[i], start + i);
    if (used + entry.length > BRIEF_ENTRIES_CHARS) break;
    lines.push(entry);
    used += entry.length;
  }
  const span = (from: number, to: number): string => (from === to ? num(start + from) : `${num(start + from)}–${num(start + to)}`);
  const parts = [`${span(0, inFull - 1)} in full`];
  if (lines.length > 0) parts.push(`${span(inFull, i - 1)} in one line each`);
  const left = items.length - i;
  const note = `This list is too long to give whole: ${parts.join(", ")}${left > 0 ? `, and ${span(i, items.length - 1)} ${left === 1 ? "is" : "are"} not listed here` : ""}. ${options.more}`;
  return [note, "", whole.join(SEPARATOR), ...(lines.length > 0 ? ["", "---", "", "In one line each:", ...lines] : []), ...(left > 0 ? ["", `…and ${num(left)} more, not listed here.`] : [])].join("\n");
}

/** A list of works for the model. */
export function worksText(works: WorkOutput[], first: number, more: string): string {
  return boundedList(works, { first, full: workEntry, brief: workBrief, more });
}

/** Lists cut abstracts to this length; one work on its own carries all of it */
export const listWork = (item: CrossrefItem): WorkOutput => toWork(item, LIST_ABSTRACT_CHARS);
