import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { FunderSearchOutput, JournalOutput, JournalSearchOutput } from "../output-types.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { searchFunders, searchJournals } from "../services/registry.js";
import { num } from "../services/works.js";

const OrderSchema = z.enum(["names", "crossref"]).default("names").describe('names (default): exact name matches first, then the largest; crossref: Crossref\'s own order');

const pct = (v: number | null): string | null => (v == null ? null : `${Math.round(v * 100)}%`);

function journalEntry(j: JournalOutput, i: number): string {
  const lines = [`${i}. ${j.title}${j.publisher ? ` — ${j.publisher}` : ""}`];
  if (j.issns.length > 0) lines.push(`   ISSN: ${j.issns.map(s => `${s.value}${s.type ? ` (${s.type})` : ""}`).join(", ")}`);
  lines.push(`   DOIs: ${num(j.dois_total)} in all, ${num(j.dois_current)} current (this year and the two before)`);
  const c = j.coverage;
  const cov = [["abstracts", c.abstracts], ["references", c.references], ["ORCID iDs", c.orcids], ["licences", c.licences], ["funders", c.funders]]
    .filter(([, v]) => v != null)
    .map(([k, v]) => `${k} ${pct(v as number)}`);
  if (cov.length > 0 && j.dois_current > 0) lines.push(`   Recent records with: ${cov.join(", ")}`);
  if (j.subjects.length > 0) lines.push(`   Subjects: ${j.subjects.join(", ")}`);
  return lines.join("\n");
}

export function registerRegistryTools(server: McpServer): void {
  registerAppTool(server, "crossref_journal_search", {
    title: "Search Journals",
    description: `Find journals in Crossref by name, to get their ISSNs for crossref_journal_works or crossref_search's issn filter. Each journal comes with its publisher, how many DOIs it has, and how complete its recent records are: the share that carry abstracts, reference lists, ORCID iDs, licences and funders.

Crossref's own order puts small namesakes first ("nature" finds NatureJobs before Nature), so by default exact names come first, then the journals with the most DOIs.

Args:
  - query (string): the journal's name, or words from it
  - count (number): journals to return (1-50, default 20)
  - order (string): names (default) or crossref

Returns: the journals, each with ISSNs, publisher, DOI counts, metadata coverage and subjects.`,
    inputSchema: z.object({
      query: z.string().trim().min(1).max(300).describe("The journal's name, or words from it"),
      count: z.number().int().min(1).max(50).default(20).describe("Journals to return (1-50, default 20)"),
      order: OrderSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/journal-search.html" } },
  }, async ({ query, count, order }) => {
    try {
      const { total, journals } = await searchJournals(query, count, order);
      const output: JournalSearchOutput = { query, total, order, journals };
      if (journals.length === 0) return toolResult(`No journals found for “${query}”.`, output);
      const head = `Journals matching “${query}”: ${num(total)} in all; ${num(journals.length)} shown, ${order === "names" ? "exact names first, then the largest" : "in Crossref's order"}. Pass an ISSN to crossref_journal_works to list a journal's works.`;
      return toolResult(`${head}\n\n${journals.map((j, i) => journalEntry(j, i + 1)).join("\n\n")}`, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_funder_search", {
    title: "Search Funders",
    description: `Find research funders in the Crossref Funder Registry by name or acronym, to get the funder ID that crossref_search's funder argument takes (the works a funder paid for, as publishers recorded them).

Crossref's own order is poor here ("national science foundation" puts the US NSF twelfth), so by default funders whose name or other name matches exactly come first.

Args:
  - query (string): the funder's name or acronym, e.g. "Wellcome Trust" or "NSF"
  - count (number): funders to return (1-50, default 10)
  - order (string): names (default) or crossref

Returns: each funder's ID, name, country, other names, and the IDs of funders it replaced or was replaced by.`,
    inputSchema: z.object({
      query: z.string().trim().min(1).max(300).describe("The funder's name or acronym"),
      count: z.number().int().min(1).max(50).default(10).describe("Funders to return (1-50, default 10)"),
      order: OrderSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/funder-search.html" } },
  }, async ({ query, count, order }) => {
    try {
      const { total, funders } = await searchFunders(query, count, order);
      const output: FunderSearchOutput = { query, total, order, funders };
      if (funders.length === 0) return toolResult(`No funders found for “${query}”.`, output);
      const lines = [`Funders matching “${query}”: ${num(total)} in all; ${num(funders.length)} shown. Pass an ID as crossref_search's funder argument to list the works it funded.`, ""];
      for (const [i, f] of funders.entries()) {
        lines.push(`${i + 1}. ${f.name}${f.location ? ` (${f.location})` : ""} — ID ${f.id}`);
        if (f.alt_names.length > 0) lines.push(`   Also: ${f.alt_names.slice(0, 8).join("; ")}${f.alt_names.length > 8 ? `; and ${f.alt_names.length - 8} more` : ""}`);
        if (f.replaced_by.length > 0) lines.push(`   Replaced by: ${f.replaced_by.join(", ")}`);
        if (f.replaces.length > 0) lines.push(`   Replaces: ${f.replaces.join(", ")}`);
      }
      return toolResult(lines.join("\n"), output);
    } catch (error) {
      return toolError(error);
    }
  });
}
