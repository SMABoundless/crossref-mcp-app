// Turning Crossref works into RIS and BibTeX.
//
// BibTeX is written here, not taken from Crossref's own BibTeX, whose keys
// look like "LeCun_2015" (or "Macr__2022" for a name it cannot read), whose
// titles keep raw markup and which leaves out article numbers. Keys here are
// FamilyYearWord in plain ASCII, made unique within the file and against keys
// the caller already uses.
//
// A retracted work, or one under an expression of concern, says so in the
// file (RIS N1, BibTeX note), so the warning travels into the reference manager.
import type { WorkDetailOutput } from "../output-types.js";
import { doiKey } from "./dois.js";
import { plainText } from "./text.js";
import { LEVEL_WORDS, updateLine } from "./updates.js";
import { toWorkDetail, type CrossrefItem } from "./works.js";

const RIS_TYPES: Record<string, string> = {
  "journal-article": "JOUR",
  "book": "BOOK",
  "monograph": "BOOK",
  "reference-book": "BOOK",
  "edited-book": "EDBOOK",
  "book-chapter": "CHAP",
  "book-part": "CHAP",
  "book-section": "CHAP",
  "book-track": "CHAP",
  "reference-entry": "ENCYC",
  "proceedings-article": "CONF",
  "proceedings": "CONF",
  "dissertation": "THES",
  "report": "RPRT",
  "report-component": "RPRT",
  "dataset": "DATA",
  "database": "DBASE",
  "posted-content": "UNPB",
  "standard": "STAND",
  "grant": "GRANT",
};

const BIBTEX_TYPES: Record<string, string> = {
  "journal-article": "article",
  "book": "book",
  "monograph": "book",
  "reference-book": "book",
  "edited-book": "book",
  "book-chapter": "incollection",
  "book-part": "incollection",
  "book-section": "incollection",
  "book-track": "incollection",
  "reference-entry": "incollection",
  "proceedings-article": "inproceedings",
  "proceedings": "proceedings",
  "dissertation": "phdthesis",
  "report": "techreport",
  "report-component": "techreport",
  "posted-content": "misc",
  "dataset": "misc",
};

/** One line of text: RIS is read a line at a time, so line breaks inside a value are removed. */
const oneLine = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, " ").trim();

// ============================================
// Names
// ============================================

/** A person's name in parts, or a whole name as `family` with no given name. */
interface ExportName {
  family: string;
  given: string;
  suffix: string;
  /** An organisation or a group, whose name must not be split */
  group: boolean;
}

// Words that mark a group. Whole words only: "Studyvin" is a person.
const GROUP_WORDS = /(?<!\p{L})(?:groups?|consorti(?:um|a)|collaborat(?:ions?|ives?)|investigators|network|committee|council|teams?|task ?force|working party|initiative|alliance|societ(?:y|ies)|association|foundation|federation|organi[sz]ations?|commission|agency|ministry|department|institut(?:e|es|ion)?|universit(?:y|ies)|hospitals?|cent(?:er|re|ers|res)|program(?:me)?|project|registry)(?!\p{L})/iu;

/** The people and groups in an author or editor list, in order. Entries with no name at all are left out. */
function exportNames(value: unknown): ExportName[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((a): a is CrossrefItem => Boolean(a) && typeof a === "object")
    .map(a => {
      const family = oneLine(plainText(a.family));
      // Commas separate the parts of a name in both formats
      const given = oneLine(plainText(a.given)).replace(/,/g, "");
      const suffix = oneLine(plainText(a.suffix));
      if (family && given) return { family, given, suffix, group: false };
      // Crossref's own field for organisations
      const organisation = family ? "" : oneLine(plainText(a.name));
      if (organisation) return { family: organisation, given: "", suffix: "", group: true };
      // Some publishers put a person's whole name in the family name field
      // ("Dunya S. Elik"), and a few put a group's there
      const whole = [family || given, suffix].filter(Boolean).join(" ");
      return { family: whole, given: "", suffix: "", group: GROUP_WORDS.test(whole) };
    })
    .filter(n => n.family);
}

/** "Jack, Clifford, Jr.": the order RIS asks for. */
const risName = (n: ExportName): string => [n.family, n.given, n.suffix].filter(Boolean).join(", ");

/**
 * "Jack, Jr., Clifford": the order BibTeX asks for, escaped. A group is braced:
 * BibTeX would otherwise split its name into first and last names, and into
 * two authors at any "and". A person's whole name is left for BibTeX to split.
 */
function bibtexName(n: ExportName): string {
  if (!n.given) return n.group && /[\s,]/.test(n.family) ? `{${texEscape(n.family)}}` : texEscape(n.family);
  return [n.family, n.suffix, n.given].filter(Boolean).map(p => (/\sand\s/i.test(p) ? `{${texEscape(p)}}` : texEscape(p))).join(", ");
}

/**
 * The RIS tag for a work's editors. It depends on the type: an edited book's AU
 * is its editor, and in other books A2 is the series editor.
 */
function editorTag(type: string, hasAuthors: boolean): string {
  if (type === "EDBOOK" && !hasAuthors) return "AU";
  return type === "BOOK" || type === "EDBOOK" ? "A3" : "A2";
}

/** What a retracted or concerned work's export note says; null for others. */
export function warningNote(w: WorkDetailOutput): string | null {
  const serious = w.updates.filter(u => u.level === "retracted" || u.level === "concern");
  if (serious.length === 0) return null;
  return `${LEVEL_WORDS[serious[0].level]} per Crossref: ${serious.map(u => updateLine(u)).join("; ")}`;
}

/** Works without repeats (DOIs compared whatever their case), in their first order. */
export function dedupe(items: CrossrefItem[]): { items: CrossrefItem[]; removed: number } {
  const seen = new Set<string>();
  const out: CrossrefItem[] = [];
  for (const item of items) {
    const key = doiKey(String(item?.DOI ?? ""));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return { items: out, removed: items.length - out.length };
}

export function toRis(items: CrossrefItem[], includeAbstracts = true): string {
  return items
    .map(item => {
      const w = toWorkDetail(item);
      const tag = RIS_TYPES[w.type] ?? "GEN";
      const lines = [`TY  - ${tag}`];
      const add = (key: string, value: string | null | undefined): void => {
        if (value && value.trim()) lines.push(`${key}  - ${oneLine(value)}`);
      };
      add("TI", w.subtitle ? `${w.title}: ${w.subtitle}` : w.title);
      const authors = exportNames(item.author);
      for (const a of authors) add("AU", risName(a));
      for (const e of exportNames(item.editor)) add(editorTag(tag, authors.length > 0), risName(e));
      if (w.year != null) add("PY", String(w.year));
      if (w.date) {
        const [y, m, d] = w.date.split("-");
        add("DA", `${y}/${m ?? ""}/${d ?? ""}/`);
      }
      if (["CHAP", "ENCYC"].includes(tag)) add("T2", w.container);
      else if (tag === "CONF") add("T2", w.container ?? w.event);
      else if (tag === "JOUR") {
        add("JO", w.container);
        add("T2", w.container);
      } else add("T2", w.container);
      add("VL", w.volume);
      add("IS", w.issue);
      if (w.pages) {
        const [start, end] = w.pages.split("-");
        add("SP", start);
        add("EP", end);
      }
      add("PB", w.publisher);
      for (const sn of [...w.issn, ...w.isbn]) add("SN", sn);
      if (includeAbstracts) add("AB", w.abstract);
      for (const s of w.subjects) add("KW", s);
      add("DO", w.doi);
      add("UR", w.url);
      add("N1", warningNote(w));
      if (tag === "UNPB") add("M3", w.type_label);
      lines.push("ER  - ");
      return lines.join("\n");
    })
    .join("\n\n");
}

// ============================================
// BibTeX
// ============================================

const BIBTEX_ESCAPES: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

// Accents written as LaTeX commands, so files work with BibTeX as well as Biber
const ACCENTS: Record<string, string> = {
  "̀": "`", "́": "'", "̂": "^", "̃": "~", "̄": "=", "̆": "u", "̇": ".",
  "̈": '"', "̊": "r", "̋": "H", "̌": "v", "̧": "c", "̨": "k",
};
const LETTERS: Record<string, string> = {
  ß: "{\\ss}", æ: "{\\ae}", Æ: "{\\AE}", ø: "{\\o}", Ø: "{\\O}", œ: "{\\oe}", Œ: "{\\OE}", ł: "{\\l}", Ł: "{\\L}", ı: "{\\i}",
  "–": "--", "—": "---", "“": "``", "”": "''", "‘": "`", "’": "'",
};

/**
 * The braces in a text that have no partner. BibTeX counts braces even after
 * a backslash, so "\{" on its own would leave the field open, and "\}"
 * would close it early: either way the rest of the file is misread.
 */
function loneBraces(chars: string[]): Set<number> {
  const lone = new Set<number>();
  const open: number[] = [];
  chars.forEach((c, i) => {
    if (c === "{") open.push(i);
    else if (c === "}" && open.pop() === undefined) lone.add(i);
  });
  for (const i of open) lone.add(i);
  return lone;
}
const LONE_BRACE: Record<string, string> = { "{": "\\textbraceleft{}", "}": "\\textbraceright{}" };

/** Text for a BibTeX value: LaTeX's special characters escaped, accented letters as commands, a brace with no partner as a command. */
export function texEscape(value: string): string {
  const chars = [...value.normalize("NFD")];
  const lone = loneBraces(chars);
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    // A letter followed by combining marks: the first mark becomes a command, the rest (rare) are dropped
    if (/[A-Za-z]/.test(ch) && /[̀-ͯ]/.test(chars[i + 1] ?? "")) {
      let j = i + 1;
      while (/[̀-ͯ]/.test(chars[j] ?? "")) j++;
      const cmd = ACCENTS[chars[i + 1]];
      const letter = ch === "i" ? "\\i" : ch;
      out += !cmd ? (ch + chars.slice(i + 1, j).join("")).normalize("NFC") : /[a-z]/i.test(cmd) ? `{\\${cmd}{${letter}}}` : `{\\${cmd}${letter}}`;
      i = j - 1;
      continue;
    }
    // Other characters go back to their composed form (the decomposition above split some that have no mark command)
    out += lone.has(i) ? LONE_BRACE[ch] : (BIBTEX_ESCAPES[ch] ?? LETTERS[ch] ?? ch);
  }
  return out.normalize("NFC");
}

/**
 * A DOI or an address for a BibTeX field. LaTeX packages read these fields as
 * they stand, so nothing in them is escaped. BibTeX still counts their braces,
 * though, and one with no partner would leave the field open or close it early.
 * Such a brace is written as %7B or %7D, the way a web address writes a brace,
 * so a link made from the field still leads to the same place.
 */
export function bibtexVerbatim(value: string): string {
  const chars = [...value];
  const lone = loneBraces(chars);
  return chars.map((c, i) => (lone.has(i) ? (c === "{" ? "%7B" : "%7D") : c)).join("");
}

/** Words of a title that LaTeX styles must not lower-case: acronyms and words with a capital after the first letter (DNA, mRNA, COVID-19, iPhone). */
export function protectCase(title: string): string {
  return title.replace(/(?<![{\\\w])([A-Za-z]*[A-Z][A-Za-z]*[A-Z0-9][\w-]*|[a-z]+[A-Z][\w-]*)/g, "{$1}");
}

/** Plain ASCII letters and digits, accents dropped: for keys. */
export function asciiWord(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/Æ/g, "AE")
    .replace(/ø/g, "o")
    .replace(/Ø/g, "O")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/[^A-Za-z0-9]/g, "");
}

const KEY_STOP_WORDS = new Set(["a", "an", "the", "on", "of", "in", "for", "and", "to", "at", "by", "with", "from", "is", "are", "le", "la", "les", "der", "die", "das", "el"]);

/** "LeCun2015Deep": the first author's family name, the year and the title's first word that says something. */
export function baseKey(w: Pick<WorkDetailOutput, "authors" | "year" | "title" | "doi">): string {
  const family = w.authors[0] ? asciiWord(w.authors[0].family ?? w.authors[0].name.split(/\s+/).pop() ?? "") : "";
  const word = w.title.split(/[\s\-‐–—/:]+/).map(asciiWord).find(t => t.length > 0 && !KEY_STOP_WORDS.has(t.toLowerCase())) ?? "";
  const key = `${family || "Anon"}${w.year ?? "nd"}${word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ""}`;
  return key.slice(0, 60);
}

/** Keys for these works, unique within the list and against `taken` (compared whatever their case): a clash gets a, b, c… */
export function bibtexKeys(works: Pick<WorkDetailOutput, "authors" | "year" | "title" | "doi">[], taken: string[] = []): string[] {
  const used = new Set(taken.map(k => k.trim().toLowerCase()).filter(Boolean));
  return works.map(w => {
    const base = baseKey(w);
    let key = base;
    for (let n = 0; used.has(key.toLowerCase()); n++) key = `${base}${suffix(n)}`;
    used.add(key.toLowerCase());
    return key;
  });
}

/** a, b, … z, aa, ab, … */
function suffix(n: number): string {
  let s = "";
  let i = n;
  do {
    s = String.fromCharCode(97 + (i % 26)) + s;
    i = Math.floor(i / 26) - 1;
  } while (i >= 0);
  return s;
}

/**
 * BibTeX for the works. `fixed` gives a key to keep for a work (the key a
 * reference already had); the others get new keys that clash with none of
 * those or of `taken`.
 */
export function toBibtex(items: CrossrefItem[], includeAbstracts = true, taken: string[] = [], fixed: (string | null)[] = []): string {
  const works = items.map(toWorkDetail);
  const kept = fixed.filter((k): k is string => Boolean(k));
  const made = bibtexKeys(works.filter((_, i) => !fixed[i]), [...taken, ...kept]);
  let next = 0;
  const keys = works.map((_, i) => fixed[i] || made[next++]);
  return works
    .map((w, i) => {
      const type = BIBTEX_TYPES[w.type] ?? "misc";
      // "raw" values are written as they are: numbers, and names already escaped.
      // "verbatim" ones are DOIs and addresses: not escaped, but kept from unbalancing the file's braces
      const fields: [string, string, "text" | "raw" | "verbatim" | "title"][] = [];
      const add = (name: string, value: string | null | undefined, kind: "text" | "raw" | "verbatim" | "title" = "text") => {
        if (value && value.trim()) fields.push([name, value.trim(), kind]);
      };
      add("title", w.subtitle ? `${w.title}: ${w.subtitle}` : w.title, "title");
      add("author", exportNames(items[i].author).map(bibtexName).join(" and "), "raw");
      if (["book", "incollection", "inproceedings", "proceedings"].includes(type)) add("editor", exportNames(items[i].editor).map(bibtexName).join(" and "), "raw");
      if (w.year != null) add("year", String(w.year), "raw");
      if (w.date && w.date.length >= 7) add("month", String(Number(w.date.slice(5, 7))), "raw");
      if (type === "article") add("journal", w.container);
      else if (type === "incollection" || type === "inproceedings") add("booktitle", w.container ?? w.event);
      else if (type === "misc" && w.container) add("howpublished", w.container);
      add("volume", w.volume);
      add("number", w.issue);
      if (w.pages) add("pages", w.pages.includes("-") ? w.pages.replace("-", "--") : w.pages);
      add("publisher", w.publisher);
      if (type === "phdthesis") add("school", w.publisher);
      if (type === "techreport") add("institution", w.publisher);
      add("issn", w.issn.join(", "));
      add("isbn", w.isbn.join(", "));
      add("doi", w.doi, "verbatim");
      add("url", w.url, "verbatim");
      if (includeAbstracts) add("abstract", w.abstract);
      add("keywords", w.subjects.join(", "));
      if (w.type === "posted-content") add("note", w.type_label);
      add("note", warningNote(w));
      // Two notes become one
      const notes = fields.filter(f => f[0] === "note").map(f => f[1]);
      const kept = fields.filter(f => f[0] !== "note");
      if (notes.length > 0) kept.push(["note", notes.join(". "), "text"]);
      const lines = [`@${type}{${keys[i]},`];
      for (const [name, value, kind] of kept) {
        const body = kind === "raw" ? value : kind === "verbatim" ? bibtexVerbatim(value) : kind === "title" ? protectCase(texEscape(value)) : texEscape(value);
        lines.push(`  ${name} = {${body}},`);
      }
      lines.push("}");
      return lines.join("\n");
    })
    .join("\n\n");
}

export interface ExportFile {
  filename: string;
  mimeType: string;
  content: string;
  label: string;
}

export function exportFile(items: CrossrefItem[], format: "ris" | "bibtex", includeAbstracts: boolean, taken: string[] = []): ExportFile {
  // The reader's own date, not UTC's
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (format === "ris") {
    return { filename: `crossref-export-${date}.ris`, mimeType: "application/x-research-info-systems", content: toRis(items, includeAbstracts), label: "RIS" };
  }
  return { filename: `crossref-export-${date}.bib`, mimeType: "application/x-bibtex", content: toBibtex(items, includeAbstracts, taken), label: "BibTeX" };
}
