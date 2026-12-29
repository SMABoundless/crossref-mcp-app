// Judging a reference against a Crossref record: is it the same work, and if
// so, what does the reference get wrong? Everything here is pure.
//
// A work is accepted as the one cited when most of its title is in the
// reference and an author or the year agrees too (both, for a short title).
// Once accepted, each field the reference gives is compared with the record:
// the DOI, the title, the first author, the year, and for a structured record
// (BibTeX, RIS) the journal, volume, issue and pages. A free-text citation's
// fields are guesses, so only what can be checked safely is: whether
// Crossref's first author is named in it, whether one of its years agrees, and
// whether a page range in it starts where the work does.
import type { CitedFields, ReferenceProblem } from "../output-types.js";
import { fieldDate } from "./dates.js";
import { doiKey } from "./dois.js";
import { type InputReference, normalizeText, significantWords, words } from "./reference-input.js";
import { first } from "./text.js";
import type { CrossrefItem } from "./works.js";

// Publishers append notes such as "(Retracted article. See vol 375, pg 445, 2010)"
// to a title, or put "RETRACTED:" or "WITHDRAWN:" in front of it. Nobody cites those words.
const TITLE_NOTE = /\s*[([][^()[\]]*\bretract[^()[\]]*[)\]]\s*$|^\s*(?:retract(?:ed|ion)(?:\s+article)?|withdrawn|removed)\s*[:—–-]\s*/gi;

export function titleWithoutNotes(title: string): string {
  return title.replace(TITLE_NOTE, "").trim() || title;
}

/** Share of the record title's significant words that appear in the text, 0-1, and how many words the title has. */
export function titleCoverage(title: string, text: string): { share: number; size: number } {
  const titleWords = significantWords(titleWithoutNotes(title));
  if (titleWords.size === 0) return { share: 0, size: 0 };
  const textWords = new Set(words(text));
  let shared = 0;
  for (const w of titleWords) if (textWords.has(w)) shared++;
  return { share: shared / titleWords.size, size: titleWords.size };
}

/** How alike two titles are, 0-1: shared significant words over the larger set. */
export function titleLikeness(a: string, b: string): number {
  const x = significantWords(titleWithoutNotes(a));
  const y = significantWords(titleWithoutNotes(b));
  if (x.size === 0 || y.size === 0) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.max(x.size, y.size);
}

/** The record's title, with its subtitle when it has one. */
function recordTitles(item: CrossrefItem): string[] {
  const title = first(item.title) || first(item["original-title"]);
  const subtitle = first(item.subtitle);
  return [title, subtitle ? `${title}: ${subtitle}` : null].filter((t): t is string => Boolean(t));
}

/**
 * How well the record's title fits the reference, 0-1. A structured
 * reference's title is compared with the record's; a free-text citation is
 * searched for the record title's words, as its own title is only a guess.
 */
export function titleFit(item: CrossrefItem, ref: InputReference): { score: number; size: number } {
  let best = { score: 0, size: 0 };
  for (const t of recordTitles(item)) {
    const fit = ref.format === "text"
      ? (() => {
        const c = titleCoverage(t, ref.text);
        return { score: c.share, size: c.size };
      })()
      : { score: ref.cited.title ? titleLikeness(t, ref.cited.title) : 0, size: significantWords(titleWithoutNotes(t)).size };
    if (fit.score > best.score) best = fit;
  }
  return best;
}

/** Every year the work could be cited with: online, print, issue and Crossref's earliest. */
export function recordYears(item: CrossrefItem): number[] {
  const years = new Set<number>();
  for (const field of ["published", "published-online", "published-print", "issued", "approved"]) {
    const d = fieldDate(item, field);
    if (d) years.add(Number(d.slice(0, 4)));
  }
  return [...years].sort();
}

interface Person {
  family: string;
  given: string;
}

function recordAuthors(item: CrossrefItem): Person[] {
  const list = Array.isArray(item.author) && item.author.length > 0 ? item.author : Array.isArray(item.editor) ? item.editor : [];
  return (list as CrossrefItem[])
    .map(a => ({ family: String(a?.family ?? a?.name ?? "").trim(), given: String(a?.given ?? "").trim() }))
    .filter(a => a.family);
}

/** The words of a family name that identify it ("van der Walt" → walt; "García Márquez" → garcia, marquez). */
function familyWords(family: string): string[] {
  const particles = new Set(["van", "von", "der", "den", "de", "del", "della", "di", "da", "du", "la", "le", "dos", "das", "ter", "ten", "bin", "ibn", "al", "el"]);
  return words(family).filter(w => !particles.has(w));
}

/** True when two family names are the same, whatever their accents, case or particles. */
export function sameFamily(a: string, b: string): boolean {
  const x = familyWords(a);
  const y = familyWords(b);
  if (x.length === 0 || y.length === 0) return normalizeText(a) === normalizeText(b);
  // "García Márquez" cited as "Márquez", or the other way round
  return x.every(w => y.includes(w)) || y.every(w => x.includes(w));
}

/** True when the family name is named in the text. */
function familyIn(family: string, text: string): boolean {
  const fw = familyWords(family);
  if (fw.length === 0) return false;
  const tw = new Set(words(text));
  return fw.every(w => tw.has(w));
}

/** Whether an author of the record agrees with the reference; null when there is nothing to compare. */
function authorAgrees(item: CrossrefItem, ref: InputReference): boolean | null {
  const people = recordAuthors(item);
  if (people.length === 0) return null;
  if (ref.format === "text") return people.slice(0, 10).some(p => familyIn(p.family, ref.text));
  if (ref.cited.authors.length === 0) return null;
  return ref.cited.authors.slice(0, 5).some(c => people.some(p => sameFamily(p.family, c)));
}

/** Whether a year in the reference is one the work can be cited with; null when the reference gives none. */
function yearAgrees(item: CrossrefItem, ref: InputReference): boolean | null {
  const years = recordYears(item);
  if (years.length === 0) return null;
  const cited = ref.format === "text" ? citedYears(ref) : ref.cited.year != null ? [ref.cited.year] : [];
  if (cited.length === 0) return null;
  return cited.some(y => years.includes(y));
}

function citedYears(ref: InputReference): number[] {
  const all = (ref.text.match(/(?<![\d.])(1[5-9]\d\d|20\d\d)(?![\d])/g) ?? []).map(Number);
  return [...new Set(all)];
}

/** A title needs this many significant words before a match on it alone means much */
const SHORT_TITLE = 3;

export interface Fit {
  /** Accepted as the work the reference cites */
  accepted: boolean;
  /** How the title fits, 0-1 */
  title: number;
  author: boolean | null;
  year: boolean | null;
}

/**
 * Whether the record is the work the reference cites. Most of the title must
 * be there, with an author or the year agreeing; a short title ("Deep
 * learning") needs both, as many works share it.
 */
export function fitOf(item: CrossrefItem, ref: InputReference): Fit {
  const { score, size } = titleFit(item, ref);
  const author = authorAgrees(item, ref);
  const year = yearAgrees(item, ref);
  const support = [author, year].filter(v => v === true).length;
  const against = [author, year].filter(v => v === false).length;
  let accepted: boolean;
  if (size < SHORT_TITLE) accepted = score >= 0.99 && support === 2;
  else if (score >= 0.8) accepted = support >= 1 && against < 2;
  else if (score >= 0.6) accepted = support === 2;
  else accepted = false;
  return { accepted, title: score, author, year };
}

/** The best of the candidates a search found, with how it fits; accepted ones first, then by title. */
export function bestFit(items: CrossrefItem[], ref: InputReference): { item: CrossrefItem; fit: Fit } | null {
  let best: { item: CrossrefItem; fit: Fit } | null = null;
  for (const item of items) {
    const fit = fitOf(item, ref);
    const better = !best
      || Number(fit.accepted) - Number(best.fit.accepted) > 0
      || (fit.accepted === best.fit.accepted && (fit.title - best.fit.title > 0.001
        || (Math.abs(fit.title - best.fit.title) <= 0.001 && agreeing(fit) > agreeing(best.fit))));
    if (better) best = { item, fit };
  }
  return best;
}

const agreeing = (f: Fit): number => [f.author, f.year].filter(v => v === true).length;

// ============================================
// What the reference gets wrong
// ============================================

/** The digits and letters of a volume, issue or page, for comparing. */
const plain = (v: string): string => v.toLowerCase().replace(/[^a-z0-9]/g, "");

function firstPage(pages: string): string {
  return plain(pages.split(/[-–—]/)[0] ?? pages);
}

/** True when `short` can stand for `word`: the same first letter, and its letters in order within the word. */
export function abbreviates(short: string, word: string): boolean {
  if (!short || short[0] !== word[0]) return false;
  let i = 0;
  for (const ch of word) if (ch === short[i]) i++;
  return i === short.length;
}

/** True when a cited journal name is the record's, or an abbreviation of it ("J Am Chem Soc", "Proc. Natl. Acad. Sci."). */
export function journalAgrees(cited: string, names: string[]): boolean {
  const c = words(cited).filter(w => !["the", "of", "and", "for", "in", "on", "de", "la", "und"].includes(w));
  if (c.length === 0) return true;
  for (const name of names) {
    const n = words(name).filter(w => !["the", "of", "and", "for", "in", "on", "de", "la", "und"].includes(w));
    if (n.length === 0) continue;
    if (c.join(" ") === n.join(" ")) return true;
    // Each cited word abbreviates a word of the name, in order: "Natl" for National, "Soc" for Society
    let j = 0;
    let ok = true;
    for (const w of c) {
      while (j < n.length && !abbreviates(w, n[j])) j++;
      if (j === n.length) {
        ok = false;
        break;
      }
      j++;
    }
    if (ok) return true;
  }
  return false;
}

/**
 * The fields the reference gets wrong, compared with the record it was
 * matched to. `doiWork` is what the reference's own DOI leads to, when it
 * leads somewhere else.
 */
export function problemsWith(item: CrossrefItem, ref: InputReference, doiWork?: { doi: string; title: string } | null): ReferenceProblem[] {
  const problems: ReferenceProblem[] = [];
  const c: CitedFields = ref.cited;
  const doi = String(item.DOI ?? "");
  if (c.doi && doiKey(c.doi) !== doiKey(doi)) {
    problems.push({
      field: "doi",
      cited: c.doi,
      crossref: doi,
      note: doiWork
        ? `The DOI ${c.doi} belongs to another work (“${doiWork.title}”). This work's DOI is ${doi}.`
        : `The DOI ${c.doi} is not registered. This work's DOI is ${doi}.`,
    });
  }
  const titles = recordTitles(item);
  const fit = titleFit(item, ref);
  // A bare DOI, or an entry without a title, gives none to be wrong
  if (c.title && fit.score < 0.9) {
    problems.push({
      field: "title",
      cited: c.title,
      crossref: titles[titles.length - 1] ?? null,
      note: `The title differs from Crossref's: “${titles[titles.length - 1]}”.`,
    });
  }
  const people = recordAuthors(item);
  if (people.length > 0) {
    const firstFamily = people[0].family;
    if (ref.format === "text") {
      if (!familyIn(firstFamily, ref.text)) {
        problems.push({ field: "author", cited: c.authors[0] ?? null, crossref: firstFamily, note: `Crossref's first author, ${firstFamily}, is not named in the reference.` });
      }
    } else if (c.authors.length > 0 && !sameFamily(firstFamily, c.authors[0])) {
      const elsewhere = people.findIndex(p => sameFamily(p.family, c.authors[0]));
      problems.push({
        field: "author",
        cited: c.authors[0],
        crossref: firstFamily,
        note: elsewhere > 0
          ? `The first author is ${firstFamily}; the reference puts ${c.authors[0]}, author ${elsewhere + 1} in Crossref's record, first.`
          : `The first author is ${firstFamily}; the reference has ${c.authors[0]}, who is not among Crossref's authors.`,
      });
    }
  }
  const years = recordYears(item);
  if (years.length > 0) {
    const cited = ref.format === "text" ? citedYears(ref) : c.year != null ? [c.year] : [];
    if (cited.length > 0 && !cited.some(y => years.includes(y))) {
      problems.push({
        field: "year",
        cited: String(cited[0]),
        crossref: years.join(" or "),
        note: `The year is ${cited[0]}; Crossref has ${years.join(" (or ")}${years.length > 1 ? ")" : ""}.`,
      });
    }
  }
  if (ref.format !== "text") {
    const containers = [...(Array.isArray(item["container-title"]) ? item["container-title"] : []), ...(Array.isArray(item["short-container-title"]) ? item["short-container-title"] : [])].map(String);
    if (c.journal && containers.length > 0 && !journalAgrees(c.journal, containers)) {
      problems.push({ field: "journal", cited: c.journal, crossref: containers[0], note: `The journal is ${containers[0]}, not ${c.journal}.` });
    }
    const volume = item.volume != null ? String(item.volume) : null;
    if (c.volume && volume && plain(c.volume) !== plain(volume)) {
      problems.push({ field: "volume", cited: c.volume, crossref: volume, note: `The volume is ${volume}, not ${c.volume}.` });
    }
    const issue = item.issue != null ? String(item.issue) : null;
    if (c.issue && issue && plain(c.issue) !== plain(issue)) {
      problems.push({ field: "issue", cited: c.issue, crossref: issue, note: `The issue is ${issue}, not ${c.issue}.` });
    }
  }
  const pages = item.page != null ? String(item.page) : item["article-number"] != null ? String(item["article-number"]) : null;
  if (c.pages && pages && firstPage(c.pages) !== firstPage(pages)) {
    // A free-text citation's page range is a guess: only a plainly numeric one is compared
    if (ref.format !== "text" || /^\d+$/.test(firstPage(pages))) {
      problems.push({ field: "pages", cited: c.pages, crossref: pages, note: `The pages are ${pages.replace(/-/g, "–")}, not ${c.pages.replace(/-/g, "–")}.` });
    }
  }
  return problems;
}
