// Cleaning text as Crossref and doi.org send it. Titles and abstracts carry
// JATS and MathML markup (<jats:p>, <i>, <mml:math>…); formatted citations
// come as HTML with entities. Everything here is pure.
import type { TextRun } from "../output-types.js";

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", thinsp: " ", ensp: " ", emsp: " ", minus: "−", times: "×",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
  });
}

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

// Tags that arrive as entities ("&lt;p&gt;"). Known names only, because "a &lt; b" is text.
const ESCAPED_BREAK = /<\/(?:jats:)?(?:p|div|title|sec)>|<br\s*\/?>/gi;
const ESCAPED_TAG = /<\/?(?:jats:)?(?:p|div|br|title|sec|i|b|u|em|strong|sub|sup|scp|italic|bold|span)(?:\s[^<>]*=[^<>]*)?\s*\/?>/gi;

/**
 * Entities decoded, in text whose own tags are gone. Some records encode
 * their markup and symbols twice, so tags can appear only now ("&lt;p&gt;")
 * and entities can be left over ("&amp;gt;").
 */
function decodeMarkup(text: string, paragraphBreak = " "): string {
  return decodeEntities(decodeEntities(text).replace(ESCAPED_BREAK, paragraphBreak).replace(ESCAPED_TAG, ""));
}

/** One line of plain text from a title or name that may carry markup. */
export function plainText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return collapse(decodeMarkup(String(value).replace(/<[^>]*>/g, "")));
}

/** The first entry of one of Crossref's lists of strings (titles come as lists), as plain text. */
export function first(value: unknown): string {
  if (Array.isArray(value)) {
    for (const v of value) {
      const text = plainText(v);
      if (text) return text;
    }
    return "";
  }
  return plainText(value);
}

/** Every entry of one of Crossref's lists of strings, as plain text, without repeats. */
export function all(value: unknown): string[] {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return [...new Set(values.map(plainText).filter(Boolean))];
}

/**
 * An abstract as plain text. Paragraphs are kept apart by a blank line, and a
 * heading that only says "Abstract" is dropped.
 */
export function abstractText(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  let text = value.replace(/<(?:jats:)?title[^>]*>\s*(?:abstract|summary)\s*<\/(?:jats:)?title>/gi, "");
  // Section headings and paragraphs end a paragraph
  text = text.replace(/<\/(?:jats:)?(?:p|title|sec)>/gi, "\n\n");
  text = text.replace(/<[^>]*>/g, "");
  return decodeMarkup(text, "\n\n")
    .split(/\n\s*\n/)
    .map(collapse)
    .filter(Boolean)
    .join("\n\n");
}

/** Text cut to a length at a word boundary, with an ellipsis; whether it was cut. */
export function cut(text: string, max: number): { text: string; cut: boolean } {
  if (text.length <= max) return { text, cut: false };
  const head = text.slice(0, max);
  const space = head.lastIndexOf(" ");
  return { text: `${(space > max * 0.6 ? head.slice(0, space) : head).trimEnd()}…`, cut: true };
}

const STYLE_TAGS: Record<string, keyof Omit<TextRun, "text">> = { i: "italic", em: "italic", b: "bold", strong: "bold", sup: "sup", sub: "sub" };

/**
 * A formatted citation as runs of text with their styling. Only italics,
 * bold, superscript and subscript are kept; other markup is dropped, so the
 * view can show the runs without ever reading the text as HTML.
 */
export function citationRuns(html: string): TextRun[] {
  const runs: TextRun[] = [];
  const open: Record<string, number> = { italic: 0, bold: 0, sup: 0, sub: 0 };
  // A <span> may carry italics in its style; remember which spans did
  const spans: (string | null)[] = [];
  const push = (raw: string) => {
    const text = decodeEntities(raw).replace(/\s+/g, " ");
    if (!text) return;
    const run: TextRun = { text };
    for (const key of ["italic", "bold", "sup", "sub"] as const) if (open[key] > 0) run[key] = true;
    const prev = runs[runs.length - 1];
    if (prev && (["italic", "bold", "sup", "sub"] as const).every(k => Boolean(prev[k]) === Boolean(run[k]))) prev.text += text;
    else runs.push(run);
  };
  let last = 0;
  for (const match of html.matchAll(/<(\/?)([a-z][a-z0-9]*)([^>]*)>/gi)) {
    push(html.slice(last, match.index));
    last = (match.index ?? 0) + match[0].length;
    const closing = match[1] === "/";
    const tag = match[2].toLowerCase();
    if (tag === "span") {
      if (closing) {
        const style = spans.pop();
        if (style) open[style] = Math.max(0, open[style] - 1);
      } else {
        const style = /font-style:\s*italic/i.test(match[3]) ? "italic" : /font-weight:\s*bold/i.test(match[3]) ? "bold" : null;
        spans.push(style);
        if (style) open[style]++;
      }
      continue;
    }
    const key = STYLE_TAGS[tag];
    if (!key) continue;
    open[key] = Math.max(0, open[key] + (closing ? -1 : 1));
  }
  push(html.slice(last));
  if (runs.length > 0) {
    runs[0].text = runs[0].text.trimStart();
    runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd();
  }
  return runs.filter(r => r.text);
}

/** The runs as plain text. */
export function runsText(runs: TextRun[]): string {
  return runs.map(r => r.text).join("");
}
