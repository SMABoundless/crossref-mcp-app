import fs from "node:fs/promises";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppResource, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { citingSettings } from "../services/opencitations.js";
import { viewSettings, withViewSettings } from "../services/view-settings.js";

const UI_DIR = path.join(import.meta.dirname, "..", "..", "ui");

/** One view per tool, named for it */
export const UI_FILES = [
  "search", "title-search", "author-search", "journal-works", "doi-lookup", "references",
  "journal-search", "funder-search", "format-citations", "export-ris", "export-bibtex",
  "check-references", "check-retractions", "related-works", "count-works", "get-funder", "get-publisher", "get-journal",
  "citing-works",
];

export function registerAllUiResources(server: McpServer): void {
  const { start } = viewSettings();
  const citing = citingSettings().enabled;
  for (const name of UI_FILES) {
    const uri = `ui://crossref/${name}.html`;
    registerAppResource(server, `Crossref ${name}`, uri, {}, async () => {
      const html = await fs.readFile(path.join(UI_DIR, `${name}.html`), "utf-8");
      return {
        contents: [{
          uri,
          mimeType: RESOURCE_MIME_TYPE,
          // The page carries the installation's choices: folded or open views, citing works on or off
          text: withViewSettings(html, start, citing),
          // Views run in a sandboxed frame. Without this permission the copy
          // buttons' clipboard writes silently do nothing.
          _meta: { ui: { permissions: { clipboardWrite: {} } } },
        }],
      };
    });
  }
}
