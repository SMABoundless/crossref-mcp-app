import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { COMMON_STYLES, MAX_CITATIONS } from "../constants.js";
import type { CitationOutput, FormatCitationsOutput } from "../output-types.js";
import { UnknownStyleError, formatCitation, styleId } from "../services/citations.js";
import { normalizeDoi } from "../services/dois.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";

export function registerCitationTools(server: McpServer): void {
  registerAppTool(server, "crossref_format_citations", {
    title: "Format Citations",
    description: `Format works as citations in any of about 2,700 citation styles (CSL), by DOI. doi.org does the formatting from the registered metadata, so it works for DataCite and other agencies' DOIs as well as Crossref's.

Args:
  - dois (string[]): 1-${MAX_CITATIONS} DOIs
  - style (string): a CSL style name (default apa). Common ones: ${COMMON_STYLES.map(s => s.id).join(", ")}. Short names such as mla, ama, vancouver and harvard are accepted. An unknown name returns styles whose names contain its words.
  - locale (string): language and region for the words in the citation, e.g. en-US (default), en-GB, de-DE, fr-FR

Returns: one formatted citation per DOI, in the order given; italics are kept in the view. The citation is only as good as the metadata registered: check capitalisation and author names before use.`,
    inputSchema: z.object({
      dois: z.array(z.string().min(3).max(500)).min(1).max(MAX_CITATIONS).describe(`1-${MAX_CITATIONS} DOIs`),
      style: z.string().trim().min(1).max(120).default("apa").describe("A CSL style name, e.g. apa, modern-language-association, chicago-author-date, ieee"),
      locale: z.string().trim().regex(/^[a-z]{2,3}(-[A-Z][A-Za-z]{1,3})?$/, "A locale looks like en-US or de-DE").default("en-US").describe("e.g. en-US, en-GB, de-DE"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/format-citations.html" } },
  }, async ({ dois, style, locale }) => {
    try {
      const id = styleId(style);
      const citations: CitationOutput[] = [];
      const seen = new Set<string>();
      for (const given of dois) {
        const doi = normalizeDoi(given);
        if (!doi) {
          citations.push({ doi: given, text: null, runs: [], error: "Not a DOI." });
          continue;
        }
        if (seen.has(doi.toLowerCase())) continue;
        seen.add(doi.toLowerCase());
        citations.push(await formatCitation(doi, id, locale));
      }
      const output: FormatCitationsOutput = { style: id, locale, citations, styles: COMMON_STYLES, suggestions: [] };
      const done = citations.filter(c => c.text);
      const lines = [`${done.length} of ${citations.length} citation${citations.length === 1 ? "" : "s"} in ${id} (${locale}):`, ""];
      for (const c of citations) lines.push(c.text ? c.text : `${c.doi}: not formatted. ${c.error}`, "");
      return toolResult(lines.join("\n").trimEnd(), output);
    } catch (error) {
      if (error instanceof UnknownStyleError) {
        const output: FormatCitationsOutput = { style: styleId(style), locale, citations: [], styles: COMMON_STYLES, suggestions: error.suggestions };
        const text = error.suggestions.length > 0
          ? `${error.message} Styles whose names contain those words: ${error.suggestions.join(", ")}.`
          : `${error.message} Common styles: ${COMMON_STYLES.map(s => s.id).join(", ")}.`;
        return { ...toolResult(text, output), isError: true };
      }
      return toolError(error);
    }
  });
}
