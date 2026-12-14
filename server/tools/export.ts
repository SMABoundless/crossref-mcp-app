import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { EXPORT_MAX_WORKS, INLINE_FILE_MAX_RECORDS } from "../constants.js";
import type { ExportOutput } from "../output-types.js";
import { normalizeDoi } from "../services/dois.js";
import { dedupe, exportFile, warningNote } from "../services/export.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { lastWorks, worksByDoi } from "../services/store.js";
import { num, toWorkDetail, type CrossrefItem } from "../services/works.js";

const DoisSchema = z.array(z.string().min(3).max(500)).min(1).max(EXPORT_MAX_WORKS).optional()
  .describe(`DOIs to export (up to ${EXPORT_MAX_WORKS}). Leave out to export the most recent results.`);

const COMMON_ARGS = `  - dois (string[], optional): the works to export, by DOI (up to ${EXPORT_MAX_WORKS}). Leave out to export the most recent results any tool returned: the last search, the cited works of the last reference list, or the last work looked up.
  - include_abstracts (boolean): include abstracts where Crossref has them (default true)
  - include_file (boolean, optional): put the file's text in the reply. Defaults to true for up to ${INLINE_FILE_MAX_RECORDS} records; above that the view's Download button saves it.`;

const NOTE = `A work that has been retracted or is under an expression of concern says so in the file, so the warning reaches the reference manager.`;

interface Gathered {
  items: CrossrefItem[];
  notFound: string[];
  invalid: string[];
}

async function gather(dois: string[] | undefined): Promise<Gathered> {
  if (!dois || dois.length === 0) return { items: lastWorks(), notFound: [], invalid: [] };
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const d of dois) {
    const n = normalizeDoi(d);
    if (n) valid.push(n);
    else invalid.push(d);
  }
  const { items, notFound } = valid.length > 0 ? await worksByDoi(valid) : { items: [], notFound: [] };
  return { items, notFound, invalid };
}

async function runExport(format: "ris" | "bibtex", args: { dois?: string[]; include_abstracts: boolean; include_file?: boolean; taken_keys?: string[] }) {
  const gathered = await gather(args.dois);
  // Repeats are counted among the DOIs asked for, so one asked twice shows as removed
  const { items, removed } = dedupe(gathered.items);
  const asked = args.dois ? args.dois.length - gathered.invalid.length - gathered.notFound.length : gathered.items.length;
  const repeats = Math.max(removed, asked - items.length);
  const file = exportFile(items, format, args.include_abstracts, args.taken_keys ?? []);
  const flagged = items.filter(i => warningNote(toWorkDetail(i)) != null).length;
  const output: ExportOutput = {
    format, filename: file.filename, mime_type: file.mimeType, content: file.content, records: items.length,
    abstracts: args.include_abstracts, duplicates_removed: repeats, not_found: [...gathered.invalid, ...gathered.notFound], flagged,
    exported_at: new Date().toISOString(),
  };
  const missing: string[] = [];
  if (gathered.invalid.length > 0) missing.push(`Not DOIs, so not in the file: ${gathered.invalid.join(", ")}`);
  if (gathered.notFound.length > 0) missing.push(`Not in Crossref, so not in the file: ${gathered.notFound.join(", ")}. crossref_doi_lookup says which agency registered them.`);
  if (items.length === 0) {
    return toolResult(missing.length > 0 ? missing.join("\n") : "Nothing to export. Run a search first, or name the works with dois.", output);
  }
  const inline = args.include_file ?? items.length <= INLINE_FILE_MAX_RECORDS;
  const lines = [`${file.label} export: ${num(items.length)} record${items.length === 1 ? "" : "s"}, as ${file.filename}.`];
  if (repeats > 0) lines.push(`${num(repeats)} repeated record${repeats === 1 ? "" : "s"} removed.`);
  if (flagged > 0) lines.push(`${num(flagged)} record${flagged === 1 ? " is" : "s are"} retracted or under an expression of concern; the file notes it on ${flagged === 1 ? "that record" : "each"}.`);
  lines.push(...missing);
  if (!args.include_abstracts) lines.push("Abstracts left out.");
  lines.push(inline ? `\n${file.content}` : "The file is not repeated here because it is long. The view's Download button saves it; pass include_file=true to have its text in the reply.");
  return toolResult(lines.join("\n"), output);
}

export function registerExportTools(server: McpServer): void {
  registerAppTool(server, "crossref_export_ris", {
    title: "Export as RIS",
    description: `Export works as an RIS file, for Zotero, EndNote, Mendeley, Covidence, Rayyan and most reference managers. ${NOTE}

Args:
${COMMON_ARGS}

Returns: the file, with counts of records, repeats removed and flagged works.`,
    inputSchema: z.object({
      dois: DoisSchema,
      include_abstracts: z.boolean().default(true).describe("Include abstracts (default true)"),
      include_file: z.boolean().optional().describe(`Put the file's text in the reply (default: only up to ${INLINE_FILE_MAX_RECORDS} records)`),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/export-ris.html" } },
  }, async args => {
    try {
      return await runExport("ris", args);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_export_bibtex", {
    title: "Export as BibTeX",
    description: `Export works as a BibTeX file, for LaTeX, Overleaf, JabRef and BibDesk. Keys read like LeCun2015Deep (first author, year, first word of the title), in plain ASCII, made unique within the file with a, b, c. Accented letters are written as LaTeX commands, so the file works with BibTeX as well as Biber, and acronyms in titles are braced so styles keep their capitals. ${NOTE}

Args:
${COMMON_ARGS}
  - taken_keys (string[], optional): keys already in the reader's .bib file, so new keys do not clash with them

Returns: the file, with counts of records, repeats removed and flagged works.`,
    inputSchema: z.object({
      dois: DoisSchema,
      include_abstracts: z.boolean().default(true).describe("Include abstracts (default true)"),
      include_file: z.boolean().optional().describe(`Put the file's text in the reply (default: only up to ${INLINE_FILE_MAX_RECORDS} records)`),
      taken_keys: z.array(z.string().max(200)).max(20_000).optional().describe("Keys already in use, so new keys do not clash"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/export-bibtex.html" } },
  }, async args => {
    try {
      return await runExport("bibtex", args);
    } catch (error) {
      return toolError(error);
    }
  });
}
