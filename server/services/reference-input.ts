// Reading the references a user pastes: a reference list in any style, bare
// DOIs, BibTeX entries or RIS records, mixed as they come. Everything here is
// pure, so it can be tested directly.
//
// The helpers that pick a title and a first author out of a free-text
// citation come from the reference check of the Semantic Scholar app in this
// family (which took them from the OpenAlex app's).
import type { CitedFields } from "../output-types.js";
import { normalizeDoi } from "./dois.js";

export interface InputReference {
  /** The reference as given, on one line */
  text: string;
  format: "text" | "doi" | "bibtex" | "ris";
  key: string | null;
  cited: CitedFields;
  /** What to search Crossref with when the DOI does not settle it */
  query: string;
  /** For a free-text citation: true when more than a bare identifier was given, so there is something to compare */
  hasText: boolean;
}

// ============================================
// Comparing text
// ============================================

/** Lower-case, accents removed, punctuation turned into spaces. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** The words of a text that are longer than one character. */
export function words(text: string): string[] {
  return normalizeText(text).split(" ").filter(w => w.length > 1);
}

// Words too common to tell one title from another
const STOP_WORDS = new Set(["an", "the", "of", "and", "in", "on", "for", "to", "with", "by", "from", "at", "as", "is", "are", "or"]);

/** The distinct words of a title that carry meaning. */
export function significantWords(text: string): Set<string> {
  return new Set(words(text).filter(w => !STOP_WORDS.has(w)));
}

/** Four-digit years mentioned in a citation. */
export function yearsIn(text: string): number[] {
  return (text.match(/(?<![\d.])(1[5-9]\d\d|20\d\d)(?![\d])/g) ?? []).map(Number);
}

// ============================================
// Free-text citations
// ============================================

const INITIALS = /^(?:[A-Z]\.?-?){1,3},?$/;
const AUTHOR_FILLER = new Set(["et", "al", "and", "&"]);

/** True when a piece of a citation looks like a list of author names. */
function looksLikeAuthors(piece: string): boolean {
  const parts = piece.split(/\s+/);
  const initials = parts.filter(p => INITIALS.test(p) || AUTHOR_FILLER.has(p.toLowerCase().replace(/[.,]/g, ""))).length;
  const commas = (piece.match(/,/g) ?? []).length;
  return initials / parts.length > 0.25 || commas / parts.length > 0.3;
}

// "Hinton G" or "van Zuylen MM": a family name and initials with no full stops, as Vancouver style writes an author
const VANCOUVER_AUTHOR = /^(?:[\p{L}'’-]+\s+){1,3}[A-Z]{1,3}$/u;

/**
 * Vancouver style ends its author list with an initial and a full stop, so the
 * title runs on from it: "LeCun Y, Bengio Y, Hinton G. Deep learning". Returns
 * what follows the author list, or null when the piece does not start with one.
 */
function afterAuthorList(piece: string): string | null {
  let rest = piece;
  let cut = false;
  for (;;) {
    const boundary = rest.match(/(?<=\b[A-Z]{1,3})\.\s+(?=\p{Lu})/u);
    if (!boundary || boundary.index == null) break;
    const head = rest.slice(0, boundary.index);
    const lastAuthor = head.slice(head.lastIndexOf(",") + 1).replace(/^\s*(?:and|&)\s+/i, "").trim();
    if (!VANCOUVER_AUTHOR.test(lastAuthor)) break;
    rest = rest.slice(boundary.index + boundary[0].length);
    cut = true;
  }
  return cut ? rest : null;
}

/**
 * The pieces of a citation most likely to be its title, best guess first:
 * anything in quotation marks, then the longest pieces that do not look like
 * an author list.
 */
export function titleCandidates(citation: string): string[] {
  const quoted = [...citation.matchAll(/["“]([^"”]{10,})["”]/g)].map(m => m[1].trim().replace(/[.,;:]+$/, ""));
  const pieces = citation
    .split(/(?<=[a-z0-9)\]])[.?!]\s+|\s*["“”]\s*|\(\d{4}[a-z]?\)[.,:]?\s*|;\s+/)
    .map(p => p.trim().replace(/^[\s.,;:]+|[\s.,;:]+$/g, ""))
    .map(p => {
      const tail = afterAuthorList(p);
      // A title that follows its authors directly may be short ("Deep learning"); a piece on its own needs three words
      return tail == null ? { text: p, least: 3 } : { text: tail.replace(/[\s.,;:]+$/, ""), least: 2 };
    })
    .filter(p => p.text.split(/\s+/).length >= p.least)
    .map(p => ({ text: p.text, authors: looksLikeAuthors(p.text), length: p.text.split(/\s+/).length }))
    .sort((a, b) => Number(a.authors) - Number(b.authors) || b.length - a.length)
    .map(p => p.text);
  return [...new Set([...quoted, ...pieces])];
}

// Words that open a citation without being a surname
const NOT_A_SURNAME = new Set(["the", "van", "von", "de", "der", "den", "del", "della", "di", "da", "du", "la", "le", "el", "al", "and", "et"]);

/**
 * The first author's family name, as far as it can be told: the first word of
 * the citation that is not an initial. Styles that put given names first
 * ("Arman Cohan, …") yield the given name, so a free-text citation's first
 * author is only ever checked the other way round: is Crossref's first author named in it?
 */
export function firstSurname(citation: string): string | null {
  const start = stripNumbering(citation);
  for (const raw of start.split(/[\s,;]+/).slice(0, 4)) {
    const word = raw.replace(/[^\p{L}'’-]/gu, "");
    if (word.length < 3 || NOT_A_SURNAME.has(word.toLowerCase())) continue;
    if (!/^\p{Lu}/u.test(word)) return null;
    return word;
  }
  return null;
}

/** A list number at the start of a reference: "[12]", "12.", "(3)", "3)". */
export function stripNumbering(text: string): string {
  return text.trim().replace(/^(?:\[\d{1,4}\]|\(\d{1,4}\)|\d{1,4}[.)\]:])\s+/, "");
}

const DOI_IN_TEXT = /\b10\.\d{4,9}\/[^\s"'<>]+/i;

/** A page range in a citation: "436-444", "pp. 1–9". Years and DOIs are not ranges. */
export function pageRangeIn(text: string): string | null {
  const without = text.replace(DOI_IN_TEXT, " ").replace(/https?:\/\/\S+/g, " ");
  for (const m of without.matchAll(/(?<![\d./])([A-Za-z]?\d{1,6})\s*[-–—]\s*([A-Za-z]?\d{1,6})(?![\d/])/g)) {
    const [a, b] = [m[1], m[2]];
    // 2019-2020 is a span of years
    if (/^(1[5-9]|20)\d\d$/.test(a) && /^(1[5-9]|20)\d\d$/.test(b)) continue;
    return `${a}-${b}`;
  }
  return null;
}

/** Reads a free-text citation, or a bare DOI. */
export function readCitation(raw: string): InputReference {
  const text = stripNumbering(raw.replace(/\s+/g, " "));
  const doiMatch = text.match(DOI_IN_TEXT);
  const doi = doiMatch ? normalizeDoi(doiMatch[0].replace(/[.,;:)\]]+$/, "")) : null;
  const rest = doiMatch
    ? text.replace(doiMatch[0], " ").replace(/https?:\/\/(dx\.)?doi\.org\/?/gi, " ").replace(/\bdoi:?/gi, " ").replace(/\s+/g, " ").trim()
    : text;
  const hasText = significantWords(rest).size >= 3;
  if (doi && !hasText) {
    return { text, format: "doi", key: null, cited: { ...EMPTY_FIELDS, doi }, query: "", hasText: false };
  }
  const years = yearsIn(rest);
  const surname = firstSurname(rest);
  return {
    text,
    format: "text",
    key: null,
    cited: {
      title: titleCandidates(rest)[0] ?? null,
      authors: surname ? [surname] : [],
      year: years.length > 0 ? years[0] : null,
      journal: null,
      volume: null,
      issue: null,
      pages: pageRangeIn(rest),
      doi,
    },
    query: rest.replace(/https?:\/\/\S+/g, " ").replace(/\s+/g, " ").trim(),
    hasText,
  };
}

const EMPTY_FIELDS: CitedFields = { title: null, authors: [], year: null, journal: null, volume: null, issue: null, pages: null, doi: null };

// ============================================
// BibTeX
// ============================================

const TEX_ACCENTS: Record<string, string> = {
  "'": "́", "`": "̀", "^": "̂", '"': "̈", "~": "̃", "=": "̄", ".": "̇",
  c: "̧", v: "̌", u: "̆", H: "̋", k: "̨", r: "̊", d: "̣", b: "̱",
};
const TEX_LETTERS: Record<string, string> = {
  ss: "ß", o: "ø", O: "Ø", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", l: "ł", L: "Ł", i: "ı", j: "ȷ",
};

/** A BibTeX value as plain text: accent commands become letters, braces and LaTeX's escapes go. */
export function fromTex(value: string): string {
  let text = value
    // \'{e}, \'e, {\'e}, \v{s}, \c c
    .replace(/\\([`'^"~=.]|[cvuHkrdb](?=[\s{]))\s*\{?\s*(\\?[A-Za-z])\s*\}?/g, (_m, accent: string, letter: string) => {
      const base = letter === "\\i" ? "i" : letter === "\\j" ? "j" : letter.replace("\\", "");
      return (base + (TEX_ACCENTS[accent] ?? "")).normalize("NFC");
    })
    .replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|j)(?![A-Za-z])\s*/g, (_m, name: string) => TEX_LETTERS[name] ?? name)
    .replace(/\\([&%$#_{}])/g, "$1")
    .replace(/\\(?:emph|textit|textbf|textsc|mathrm|mathit|mbox|text)\s*/g, "")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/~/g, " ")
    .replace(/[{}]/g, "");
  text = text.replace(/\s+/g, " ").trim();
  return text;
}

/** The value of a field that starts at `start` (just after "="): braced, quoted or bare. Returns the raw value and where it ends. */
function readValue(src: string, start: number): { value: string; end: number } {
  let i = start;
  while (/\s/.test(src[i] ?? "")) i++;
  const parts: string[] = [];
  for (;;) {
    const ch = src[i];
    if (ch === "{") {
      let depth = 0;
      let j = i;
      for (; j < src.length; j++) {
        if (src[j] === "\\") {
          j++;
          continue;
        }
        if (src[j] === "{") depth++;
        else if (src[j] === "}" && --depth === 0) break;
      }
      parts.push(src.slice(i + 1, j));
      i = j + 1;
    } else if (ch === '"') {
      let j = i + 1;
      let depth = 0;
      for (; j < src.length; j++) {
        if (src[j] === "\\") {
          j++;
          continue;
        }
        if (src[j] === "{") depth++;
        else if (src[j] === "}") depth--;
        else if (src[j] === '"' && depth === 0) break;
      }
      parts.push(src.slice(i + 1, j));
      i = j + 1;
    } else {
      const m = src.slice(i).match(/^[^\s,#}]+/);
      parts.push(m ? m[0] : "");
      i += m ? m[0].length : 0;
    }
    while (/\s/.test(src[i] ?? "")) i++;
    if (src[i] === "#") {
      i++;
      while (/\s/.test(src[i] ?? "")) i++;
      continue;
    }
    return { value: parts.join(""), end: i };
  }
}

export interface BibtexEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
  /** The entry's source text */
  source: string;
}

/** The entries of a BibTeX file. @string, @preamble and @comment are skipped; field names are lower-cased. */
export function parseBibtex(src: string): BibtexEntry[] {
  const entries: BibtexEntry[] = [];
  const start = /@\s*([A-Za-z]+)\s*[{(]/g;
  let m: RegExpExecArray | null;
  while ((m = start.exec(src))) {
    const type = m[1].toLowerCase();
    let i = m.index + m[0].length;
    if (["string", "preamble", "comment"].includes(type)) continue;
    const keyMatch = src.slice(i).match(/^\s*([^,\s{}()]*)\s*,/);
    const key = keyMatch ? keyMatch[1] : "";
    if (keyMatch) i += keyMatch[0].length;
    const fields: Record<string, string> = {};
    for (;;) {
      const nameMatch = src.slice(i).match(/^\s*([A-Za-z][\w:-]*)\s*=/);
      if (!nameMatch) break;
      i += nameMatch[0].length;
      const { value, end } = readValue(src, i);
      fields[nameMatch[1].toLowerCase()] = value;
      i = end;
      if (src[i] === ",") i++;
    }
    while (i < src.length && !/[})]/.test(src[i])) i++;
    entries.push({ type, key, fields, source: src.slice(m.index, i + 1) });
    start.lastIndex = i + 1;
  }
  return entries;
}

/** Family names from a BibTeX author field: "LeCun, Yann and Bengio, Y." or "Yann LeCun and Yoshua Bengio". */
export function bibtexFamilies(field: string): string[] {
  return field
    .split(/\s+and\s+/i)
    .map(name => fromTex(name).trim())
    .filter(name => name && name.toLowerCase() !== "others")
    .map(name => {
      if (name.includes(",")) return name.split(",")[0].trim();
      // "Ludwig van Beethoven": the family name with its lower-case particles
      const parts = name.split(/\s+/);
      const firstLower = parts.findIndex((p, i) => i > 0 && /^\p{Ll}/u.test(p));
      return firstLower > 0 ? parts.slice(firstLower).join(" ") : parts[parts.length - 1];
    });
}

/** Page fields as "436-444" or "e123". */
function pagesValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = fromTex(value).replace(/\s*[-–—]+\s*/g, "-").trim();
  return v || null;
}

function fromBibtex(e: BibtexEntry): InputReference {
  const f = (name: string): string | null => (e.fields[name] != null ? fromTex(e.fields[name]) || null : null);
  const authors = e.fields.author ? bibtexFamilies(e.fields.author) : e.fields.editor ? bibtexFamilies(e.fields.editor) : [];
  const yearText = f("year") ?? f("date");
  const year = yearText ? yearsIn(yearText)[0] ?? null : null;
  const doiField = f("doi") ?? (f("url")?.match(DOI_IN_TEXT)?.[0] ?? null);
  const cited: CitedFields = {
    title: f("title") ?? f("booktitle"),
    authors,
    year,
    journal: f("journal") ?? f("journaltitle") ?? (e.fields.title ? f("booktitle") : null),
    volume: f("volume"),
    issue: f("number") ?? f("issue"),
    pages: pagesValue(e.fields.pages),
    doi: doiField ? normalizeDoi(doiField) : null,
  };
  return { text: oneLine(e.source), format: "bibtex", key: e.key || null, cited, query: queryFrom(cited), hasText: Boolean(cited.title) };
}

// ============================================
// RIS
// ============================================

/** The records of an RIS file, each as its tags and values. */
export function parseRis(src: string): { tags: [string, string][]; source: string }[] {
  const records: { tags: [string, string][]; source: string }[] = [];
  let current: [string, string][] = [];
  let lines: string[] = [];
  for (const line of src.split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9])\s{1,2}-\s?(.*)$/);
    if (!m) {
      // A value that runs on to the next line
      if (current.length > 0 && line.trim()) current[current.length - 1][1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value] = m;
    if (tag === "TY") {
      current = [];
      lines = [];
    }
    current.push([tag, value.trim()]);
    lines.push(line);
    if (tag === "ER") {
      records.push({ tags: current, source: lines.join("\n") });
      current = [];
      lines = [];
    }
  }
  if (current.length > 1) records.push({ tags: current, source: lines.join("\n") });
  return records;
}

function fromRis(record: { tags: [string, string][]; source: string }): InputReference {
  const get = (...tags: string[]): string | null => {
    for (const t of tags) {
      const hit = record.tags.find(([tag, v]) => tag === t && v);
      if (hit) return hit[1];
    }
    return null;
  };
  const authors = record.tags
    .filter(([t, v]) => (t === "AU" || t === "A1") && v)
    .map(([, v]) => (v.includes(",") ? v.split(",")[0] : v.split(/\s+/).pop() ?? v).trim());
  const yearText = get("PY", "Y1", "DA");
  const sp = get("SP");
  const ep = get("EP");
  const doi = get("DO");
  const cited: CitedFields = {
    title: get("TI", "T1", "CT"),
    authors,
    year: yearText ? yearsIn(yearText)[0] ?? null : null,
    journal: get("JO", "JF", "T2", "JA", "J2", "BT"),
    volume: get("VL"),
    issue: get("IS"),
    pages: sp ? (ep && ep !== sp ? `${sp}-${ep}` : sp) : null,
    doi: doi ? normalizeDoi(doi.match(DOI_IN_TEXT)?.[0] ?? doi) : null,
  };
  return { text: oneLine(record.source), format: "ris", key: null, cited, query: queryFrom(cited), hasText: Boolean(cited.title) };
}

// ============================================
// Putting it together
// ============================================

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A citation made from a structured record's fields, to search Crossref with. */
export function queryFrom(c: CitedFields): string {
  return [c.authors.slice(0, 3).join(", "), c.year, c.title, c.journal, c.volume, c.pages].filter(v => v != null && v !== "").join(" ");
}

const BIBTEX_START = /@\s*[A-Za-z]+\s*[{(]/;
const RIS_START = /^TY\s{1,2}-/m;

/**
 * The references in what was pasted. A BibTeX file gives one per entry and an
 * RIS file one per record; otherwise blank lines separate references when
 * there are any, and lines do when there are not.
 */
export function splitReferences(src: string): InputReference[] {
  const text = src.replace(/\r\n?/g, "\n").trim();
  if (!text) return [];
  if (BIBTEX_START.test(text) && parseBibtex(text).length > 0) return parseBibtex(text).map(fromBibtex);
  if (RIS_START.test(text)) {
    const records = parseRis(text);
    if (records.length > 0) return records.map(fromRis);
  }
  const blocks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n/) : text.split("\n");
  return blocks.map(b => b.trim()).filter(Boolean).map(readCitation);
}

/** The references in each string given; one string may hold several BibTeX entries or RIS records. */
export function readReferences(inputs: string[]): InputReference[] {
  return inputs.flatMap(input => {
    const t = input.trim();
    if (!t) return [];
    if ((BIBTEX_START.test(t) && parseBibtex(t).length > 0) || RIS_START.test(t)) return splitReferences(t);
    return [readCitation(t)];
  });
}
