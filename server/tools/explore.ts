import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { COUNT_DEFAULT_VALUES, COUNT_MAX_VALUES } from "../constants.js";
import type {
  CountDimension, CountValue, CountWorksOutput, CoverageOutput, NoticeCounts, RelatedItem,
} from "../output-types.js";
import { normalizeDoi } from "../services/dois.js";
import { countWorks, DIMENSIONS, FACETS } from "../services/facets.js";
import { funderProfile, journalProfile, NotFoundError, publisherProfile } from "../services/profiles.js";
import { relatedWorks } from "../services/related.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { searchParams } from "../services/search.js";
import { fetchWork, forgetList } from "../services/store.js";
import { LEVEL_WORDS } from "../services/updates.js";
import { num, sourceLine } from "../services/works.js";
import { DoiSchema, searchFields } from "./schemas.js";
import { searchArgs } from "./works.js";

const pct = (v: number | null): string => (v == null ? "–" : `${Math.round(v * 100)}%`);

const COVERAGE_WORDS: Record<keyof CoverageOutput, string> = {
  references: "references",
  abstracts: "abstracts",
  orcids: "ORCID iDs",
  affiliations: "affiliations",
  ror_ids: "ROR IDs",
  funders: "funders",
  award_numbers: "award numbers",
  licences: "licences",
  update_policies: "Crossmark (correction policy)",
  resource_links: "full-text links",
};

export function coverageLines(c: { current: CoverageOutput; backfile: CoverageOutput }): string[] {
  const line = (cov: CoverageOutput) => (Object.keys(COVERAGE_WORDS) as (keyof CoverageOutput)[])
    .filter(k => cov[k] != null)
    .map(k => `${COVERAGE_WORDS[k]} ${pct(cov[k])}`)
    .join(", ");
  return [
    `Recent records (this year and the two before) with: ${line(c.current) || "not given"}`,
    `Older records with: ${line(c.backfile) || "not given"}`,
  ];
}

function noticeLine(n: NoticeCounts): string {
  if (n.by_type.length === 0) return "Notices deposited: none recorded.";
  return `Notices deposited: ${n.by_type.map(v => `${num(v.count)} ${v.label.toLowerCase()}`).join(", ")}.`;
}

/** "2019: 1,204 · 2020: 1,377 · …", the last `n` years. */
function yearsLine(values: CountValue[], n = 12): string {
  const recent = values.slice(-n);
  return recent.map(v => `${v.value}: ${num(v.count)}`).join(" · ");
}

function itemLine(i: RelatedItem): string {
  const by = i.asserted_by.length === 0 ? "" : i.asserted_by.includes("subject") && i.asserted_by.includes("object") ? " [both records say so]" : i.asserted_by.includes("object") ? " [the other record says so]" : "";
  const w = i.work;
  if (!w) return `- ${i.id_type === "doi" ? `DOI ${i.id}` : `${i.id_type}: ${i.id}`}${by}`;
  const flag = w.status === "retracted" || w.status === "concern" ? ` **${LEVEL_WORDS[w.status]}**` : "";
  return `- ${w.title} (${[w.year, sourceLine(w), w.type_label].filter(Boolean).join(", ")}) — DOI ${w.doi}${flag}${by}`;
}

const notFound = (e: unknown) => (e instanceof NotFoundError ? toolError(new Error(e.message)) : toolError(e));

export function registerExploreTools(server: McpServer): void {
  registerAppTool(server, "crossref_related_works", {
    title: "Find Related Works",
    description: `Everything Crossref links to a work: its preprint or published version, other versions, peer reviews, comments and replies, supplementary material, translations, parts, data and software, and the notices (corrections, retractions) about it. Use it to find the published version of a preprint or the other way round, to see whether two records are one work, or to find a paper's open peer review.

Links are read from the work's own record and from the records that name it, as publishers often record a link on one side only. Each says which side recorded it.

Args:
  - doi (string): the work's DOI

Returns: the related items grouped by kind, each with its title, year and status where it has a Crossref DOI.`,
    inputSchema: z.object({ doi: DoiSchema }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/related-works.html" } },
  }, async ({ doi: given }) => {
    try {
      const doi = normalizeDoi(given);
      if (!doi) return toolError(new Error(`"${given}" is not a DOI, e.g. 10.1038/nature14539.`));
      const item = await fetchWork(doi);
      if (!item) return toolError(new Error(`Crossref has no record of the DOI ${doi}. crossref_doi_lookup says whether another agency registered it.`));
      const output = await relatedWorks(item);
      const w = output.work;
      const head = [`Related to: ${w.title} (${[w.year, sourceLine(w)].filter(Boolean).join(", ")}) — DOI ${w.doi}`];
      if (output.groups.length === 0) {
        head.push("Crossref records nothing related to this work: no versions, reviews, comments, supplements or notices. Publishers record these unevenly, so this does not prove there are none.");
        return toolResult(head.join("\n"), output);
      }
      head.push(`${num(output.total)} related item${output.total === 1 ? "" : "s"} in ${output.groups.length} group${output.groups.length === 1 ? "" : "s"}${output.found_from_other_side > 0 ? `; ${num(output.found_from_other_side)} found only in the other work's record` : ""}.`);
      const sections = output.groups.map(g => [`## ${g.label} (${num(g.items.length + g.more)})`, ...g.items.map(itemLine), ...(g.more > 0 ? [`…and ${num(g.more)} more.`] : [])].join("\n"));
      return toolResult(`${head.join("\n")}\n\n${sections.join("\n\n")}`, output);
    } catch (error) {
      return toolError(error, `DOI ${given}`);
    }
  });

  registerAppTool(server, "crossref_count_works", {
    title: "Count Works",
    description: `Count the works a Crossref search finds, broken down by year, type, publisher, journal, funder, licence, affiliation, subject, institution (ROR), author (ORCID iD), notice type or relation type. One request, however many works match, so it suits "how has X grown", "which journals publish most on X", "what share of X is openly licensed" or "how many retractions in X".

Takes the same words and filters as crossref_search, and may take none, to count all of Crossref.

Args:
  - the search fields of crossref_search (query, title, author, container_title, bibliographic, affiliation, year_from, year_to, work_type, has_abstract, has_references, has_orcid, has_licence, funder, award_number, issn, filter), all optional
  - by (string[]): what to count by: ${DIMENSIONS.join(", ")}. Default ["year", "type"].
  - limit (number): values for each, largest first (1-${COUNT_MAX_VALUES}, default ${COUNT_DEFAULT_VALUES}). Year, type, notice and relation always give every value.

Returns: the number of works, and the counts for each breakdown.

Note: subject is the journal's subject, not the work's; affiliation is matched as publishers wrote it, so one institution can appear under several spellings.`,
    inputSchema: z.object({
      ...searchFields,
      by: z.array(z.enum(DIMENSIONS as [CountDimension, ...CountDimension[]])).min(1).max(6).default(["year", "type"]).describe("What to count by (default year and type)"),
      limit: z.number().int().min(1).max(COUNT_MAX_VALUES).default(COUNT_DEFAULT_VALUES).describe(`Values for each breakdown, largest first (default ${COUNT_DEFAULT_VALUES})`),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/count-works.html" } },
  }, async ({ by, limit, ...fields }) => {
    try {
      const prepared = searchArgs(fields);
      // Counting all of Crossref is allowed: an empty search is not an error here
      const query = prepared.query ?? fields;
      if (prepared.error && !prepared.error.startsWith("Give some words")) return toolError(new Error(prepared.error));
      const { params, query: asked, filters } = searchParams({ ...query, count: 0 });
      delete params.sort;
      delete params.order;
      const dimensions = [...new Set(by)];
      const { total, groups } = await countWorks(params, dimensions, limit);
      const search: Record<string, unknown> = Object.fromEntries(Object.entries(query).filter(([, v]) => v != null && v !== ""));
      const output: CountWorksOutput = { query: asked, filters, total, groups, search };
      const scope = [asked, ...filters].filter(Boolean).join(" · ") || "all of Crossref";
      const lines = [`${num(total)} works — ${scope}.`];
      for (const g of groups) {
        lines.push("", `## ${g.label}${g.limited ? ` (largest ${num(g.values.length)})` : ""}`);
        if (g.values.length === 0) lines.push("None recorded.");
        const shown = g.dimension === "year" ? g.values : g.values.slice(0, limit);
        for (const v of shown) lines.push(`${v.label}${v.label !== v.value && g.dimension === "licence" ? ` (${v.value})` : ""}: ${num(v.count)}${total > 0 ? ` (${(v.count / total * 100).toFixed(1)}%)` : ""}`);
      }
      if (dimensions.includes("subject")) lines.push("", "Subjects are the journal's, not the work's, and many works have none.");
      return toolResult(lines.join("\n"), output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_get_funder", {
    title: "Funder Profile",
    description: `A funder's profile from the Crossref Funder Registry: its names, place in its organisation (parent bodies and sub-organisations), how many works name it, works by year and type, the journals they appear in, and its latest works. With an award number, the counts and works are for that grant: "what came out of grant X?".

Args:
  - funder (string): a Funder Registry ID (100000001), its DOI, or a name (the best match is used, and the others are listed)
  - award (string, optional): a grant or award number

Returns: the profile, with counts and the latest works. The counts cover works that publishers recorded with this funder's ID; works naming only a sub-organisation are counted under it.`,
    inputSchema: z.object({
      funder: z.string().trim().min(1).max(300).describe("A Funder Registry ID, its DOI, or the funder's name"),
      award: z.string().trim().min(1).max(100).optional().describe("A grant or award number"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/get-funder.html" } },
  }, async ({ funder, award }) => {
    try {
      const o = await funderProfile(funder, award ?? null);
      const f = o.funder;
      const lines = [`${f.name}${f.location ? ` (${f.location})` : ""} — Funder Registry ID ${f.id}, ${o.uri}`];
      if (o.others.length > 0) lines.push(`Taken to be the funder meant by “${funder}”. Others that match: ${o.others.map(x => `${x.name} (${x.id})`).join("; ")}.`);
      if (f.alt_names.length > 0) lines.push(`Also called: ${f.alt_names.slice(0, 10).join("; ")}${f.alt_names.length > 10 ? `; and ${num(f.alt_names.length - 10)} more` : ""}`);
      if (o.parents.length > 0) lines.push(`Part of: ${o.parents.map(p => `${p.name} (${p.id})`).join(" › ")}`);
      if (o.children.length > 0) lines.push(`Sub-organisations: ${o.children.slice(0, 15).map(c => `${c.name} (${c.id})`).join("; ")}${o.children.length > 15 ? `; and ${num(o.children.length - 15)} more` : ""}${o.descendant_count > o.children.length ? ` (${num(o.descendant_count)} at every level)` : ""}`);
      if (f.replaced_by.length > 0) lines.push(`Replaced by: ${f.replaced_by.join(", ")}`);
      lines.push(`Works naming it: ${num(o.work_count)}${o.descendant_count > 0 && o.with_descendants != null ? `; naming it or one of its sub-organisations: ${num(o.with_descendants)}` : ""}.`);
      if (o.award) lines.push("", `Award ${o.award}: ${num(o.total)} work${o.total === 1 ? "" : "s"}.`);
      if (o.by_year.length > 0) lines.push(`By year (latest): ${yearsLine(o.by_year)}`);
      if (o.by_type.length > 0) lines.push(`By type: ${o.by_type.map(v => `${v.label} ${num(v.count)}`).join(", ")}`);
      if (o.journals.length > 0) lines.push(`Most often in: ${o.journals.map(v => `${v.label} (${num(v.count)})`).join("; ")}`);
      if (o.latest.length > 0) {
        lines.push("", `Latest works${o.award ? " for the award" : ""}:`);
        for (const w of o.latest) lines.push(`- ${w.title} (${[w.year, w.container].filter(Boolean).join(", ")}) — DOI ${w.doi}${w.status === "retracted" || w.status === "concern" ? ` **${LEVEL_WORDS[w.status]}**` : ""}`);
      }
      lines.push("", `crossref_search with funder ${f.id}${o.award ? ` and award_number ${o.award}` : ""} lists all the works.`);
      return toolResult(lines.join("\n"), o);
    } catch (error) {
      forgetList(); // the funder's latest works would have become the last list
      return notFound(error);
    }
  });

  registerAppTool(server, "crossref_get_publisher", {
    title: "Publisher Profile",
    description: `A publisher's profile as a Crossref member: its names and DOI prefixes, how many DOIs it has registered by year and type, how complete its metadata is (the share of recent and older records with references, abstracts, ORCID iDs, affiliations, ROR IDs, funders, licences, Crossmark and full-text links), and how many retraction and correction notices it has deposited. Use it to judge how far to trust what Crossref holds for a publisher, or to find who publishes under a DOI prefix.

Args:
  - publisher (string): a Crossref member ID (78), a DOI prefix (10.1016), any DOI (its prefix is used), or a name (the best match is used, and the others are listed)

Returns: the profile.`,
    inputSchema: z.object({
      publisher: z.string().trim().min(1).max(300).describe("A member ID, DOI prefix, DOI or name"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/get-publisher.html" } },
  }, async ({ publisher }) => {
    try {
      const o = await publisherProfile(publisher);
      const lines = [`${o.name}${o.location ? ` (${o.location})` : ""} — Crossref member ${o.id}`];
      if (o.found_by === "name" && o.others.length > 0) lines.push(`Taken to be the publisher meant by “${publisher}”. Others that match: ${o.others.map(x => `${x.name} (member ${x.id}, ${num(x.dois)} DOIs)`).join("; ")}.`);
      if (o.found_by === "doi" || o.found_by === "prefix") lines.push(`Found from the prefix of “${publisher}”.`);
      if (o.names.length > 0) lines.push(`Also publishes as: ${o.names.slice(0, 10).join("; ")}${o.names.length > 10 ? `; and ${num(o.names.length - 10)} more` : ""}`);
      lines.push(`DOI prefixes: ${o.prefixes.slice(0, 12).map(p => p.value).join(", ")}${o.prefixes.length > 12 ? `, and ${num(o.prefixes.length - 12)} more` : ""}`);
      lines.push(`DOIs: ${num(o.dois_total)} (${num(o.dois_current)} from this year and the two before, ${num(o.dois_backfile)} older)`);
      if (o.by_type.length > 0) lines.push(`By type: ${o.by_type.slice(0, 8).map(v => `${v.label} ${num(v.count)}`).join(", ")}`);
      if (o.by_year.length > 0) lines.push(`By year (latest): ${yearsLine(o.by_year)}`);
      lines.push(...coverageLines(o.coverage));
      lines.push(noticeLine(o.notices));
      return toolResult(lines.join("\n"), o);
    } catch (error) {
      return notFound(error);
    }
  });

  registerAppTool(server, "crossref_get_journal", {
    title: "Journal Profile",
    description: `A journal's profile in Crossref: its publisher and ISSNs, how many DOIs it has by year, how complete its metadata is (recent and older records), and how many retraction and correction notices it has published. Use it to see how far to trust what Crossref holds for a journal, or how its output has grown.

Args:
  - journal (string): an ISSN (0028-0836) or the journal's name (the best match is used, and the others are listed)

Returns: the profile. crossref_journal_works lists the journal's works.`,
    inputSchema: z.object({
      journal: z.string().trim().min(1).max(300).describe("An ISSN or the journal's name"),
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/get-journal.html" } },
  }, async ({ journal }) => {
    try {
      const o = await journalProfile(journal);
      const j = o.journal;
      const lines = [`${j.title}${j.publisher ? ` — ${j.publisher}` : ""}`];
      if (o.found_by === "name" && o.others.length > 0) lines.push(`Taken to be the journal meant by “${journal}”. Others that match: ${o.others.map(x => `${x.title}${x.issn ? ` (${x.issn})` : ""}`).join("; ")}.`);
      if (j.issns.length > 0) lines.push(`ISSN: ${j.issns.map(s => `${s.value}${s.type ? ` (${s.type})` : ""}`).join(", ")}`);
      lines.push(`DOIs: ${num(j.dois_total)} (${num(j.dois_current)} from this year and the two before, ${num(o.dois_backfile)} older)`);
      if (o.by_year.length > 0) lines.push(`By year (latest): ${yearsLine(o.by_year)}`);
      lines.push(...coverageLines(o.coverage));
      lines.push(noticeLine(o.notices).replace("deposited", "published"));
      if (j.subjects.length > 0) lines.push(`Subjects: ${j.subjects.join(", ")}`);
      lines.push(`crossref_journal_works with issn ${j.issns[0]?.value ?? ""} lists its works.`);
      return toolResult(lines.join("\n"), o);
    } catch (error) {
      return notFound(error);
    }
  });
}

/** For the tests: the facet behind each dimension. */
export const FACET_NAMES = Object.fromEntries(Object.entries(FACETS).map(([k, v]) => [k, v.name]));
