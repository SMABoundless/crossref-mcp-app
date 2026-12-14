import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { MAX_ROWS } from "../constants.js";
import type { DoiLookupOutput } from "../output-types.js";
import { foreignRecord, registrationAgencies } from "../services/agencies.js";
import { workDetailText } from "../services/detail.js";
import { doiKey, normalizeDoi, withoutTrailingPunctuation } from "../services/dois.js";
import { funderId, normalizeIssn } from "../services/registry.js";
import { READ_ONLY_ANNOTATIONS, toolError, toolResult } from "../services/result.js";
import { runSearch, type WorkQuery } from "../services/search.js";
import { fetchWork, remember } from "../services/store.js";
import { toWorkDetail } from "../services/works.js";
import { CountSchema, DoiSchema, OffsetSchema, SortSchema, listFilters } from "./schemas.js";

const LIST_RETURNS = `Returns: one page of works, each with title, authors, year, journal or book, volume, issue and pages, type, DOI, how many Crossref works cite it, its abstract where the publisher deposited one, an open licence where there is one, and any retraction, expression of concern or correction Crossref records (from the publisher or Retraction Watch). The reply says the offset of the next page.`;

const PAGING_ARGS = `  - count (number): works per page (1-${MAX_ROWS})
  - offset (number): results to skip, for the next page (Crossref pages only to result 10,000)`;

/** A funder argument as Crossref's filter takes it, or an error to give. */
function funderFilter(value: string | undefined): { id?: string; error?: string } {
  if (!value) return {};
  const id = funderId(value);
  return id ? { id } : { error: `"${value}" is not a Funder Registry ID. Find the funder's ID with crossref_funder_search, then pass it here (e.g. 100000001 for the US National Science Foundation).` };
}

export function registerWorkTools(server: McpServer): void {
  registerAppTool(server, "crossref_search", {
    title: "Search Crossref",
    description: `Search Crossref's 180 million+ scholarly records (journal articles, books and chapters, conference papers, preprints, datasets, reports, dissertations, standards, grants) by keyword, field and filter. Crossref holds what publishers deposit, so it is strong on bibliographic detail, funders, licences and retractions, and its abstracts are patchy.

Args:
  - query (string, optional): words matched anywhere in the record
  - title, author, container_title, affiliation (string, optional): words matched in that field only. container_title is the journal, book or proceedings.
  - bibliographic (string, optional): a whole citation, or part of one: "LeCun Bengio Hinton 2015 Deep learning Nature". The best way to find a work from a reference.
  - year_from, year_to (number, optional): published in or after, in or before
  - work_type (string, optional): e.g. journal-article, book-chapter, posted-content (preprints)
  - has_abstract, has_references, has_orcid, has_licence (boolean, optional): only works with one
  - funder (string, optional): a Funder Registry ID from crossref_funder_search, e.g. 100000001
  - award_number (string, optional): a grant number
  - issn (string, optional): only works in this journal
  - filter (string, optional): any other Crossref filters, comma-separated, e.g. "has-full-text:true,is-update:true" or "update-type:retraction"
  - sort (string): relevance (default), published (newest first), oldest, is-referenced-by-count (most cited) or references-count
${PAGING_ARGS} (default 25)

At least one of the words or filters is needed.

${LIST_RETURNS}`,
    inputSchema: z.object({
      query: z.string().trim().max(1000).optional().describe("Words matched anywhere in the record"),
      title: z.string().trim().max(500).optional().describe("Words matched in the title"),
      author: z.string().trim().max(300).optional().describe("Words matched in author names"),
      container_title: z.string().trim().max(300).optional().describe("Words matched in the journal, book or proceedings title"),
      bibliographic: z.string().trim().max(2000).optional().describe("A whole or partial citation"),
      affiliation: z.string().trim().max(300).optional().describe("Words matched in author affiliations"),
      ...listFilters,
      has_abstract: z.boolean().optional().describe("Only works with an abstract"),
      has_references: z.boolean().optional().describe("Only works whose reference list was deposited"),
      has_orcid: z.boolean().optional().describe("Only works with at least one author ORCID iD"),
      has_licence: z.boolean().optional().describe("Only works with a licence recorded"),
      funder: z.string().trim().max(100).optional().describe("A Funder Registry ID, e.g. 100000001"),
      award_number: z.string().trim().max(100).optional().describe("A grant or award number"),
      issn: z.string().trim().max(20).optional().describe("Only works in the journal with this ISSN"),
      filter: z.string().trim().max(1000).optional().describe('Other Crossref filters, e.g. "update-type:retraction"'),
      sort: SortSchema("relevance"),
      count: CountSchema(25),
      offset: OffsetSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/search.html" } },
  }, async args => {
    try {
      const words = [args.query, args.title, args.author, args.container_title, args.bibliographic, args.affiliation].some(Boolean);
      const filtered = [args.year_from, args.year_to, args.work_type, args.has_abstract, args.has_references, args.has_orcid, args.has_licence, args.funder, args.award_number, args.issn, args.filter].some(v => v != null && v !== false && v !== "");
      if (!words && !filtered) return toolError(new Error("Give some words to search for (query, title, author…) or a filter."));
      const funder = funderFilter(args.funder);
      if (funder.error) return toolError(new Error(funder.error));
      let issn: string | undefined;
      if (args.issn) {
        const n = normalizeIssn(args.issn);
        if (!n) return toolError(new Error(`"${args.issn}" is not an ISSN (it looks like 0028-0836).`));
        issn = n;
      }
      const { output, text } = await runSearch({ ...args, funder: funder.id, issn }, "Search");
      return toolResult(text, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_title_search", {
    title: "Search Crossref by Title",
    description: `Find works by words in their title, in Crossref. Use it to find a known work when you have its title, or part of it.

Args:
  - title (string): words from the title
  - year_from, year_to (number, optional)
  - work_type (string, optional)
  - sort (string): relevance (default), published, oldest, is-referenced-by-count or references-count
${PAGING_ARGS} (default 10)

${LIST_RETURNS}`,
    inputSchema: z.object({
      title: z.string().trim().min(1).max(500).describe("Words from the title"),
      ...listFilters,
      sort: SortSchema("relevance"),
      count: CountSchema(10),
      offset: OffsetSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/title-search.html" } },
  }, async args => {
    try {
      const { output, text } = await runSearch(args, "Title search");
      return toolResult(text, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_author_search", {
    title: "Search Crossref by Author",
    description: `Find works by an author's name in Crossref, optionally narrowed by words on the topic. Crossref matches names as words, so common names bring in other people with the same name: add a topic, a year range, or look at the ORCID iDs in the results to tell them apart.

Args:
  - author (string): the author's name, e.g. "Yann LeCun"
  - query (string, optional): words on the topic, to narrow the list
  - year_from, year_to (number, optional)
  - work_type (string, optional)
  - sort (string): relevance (default), published, oldest, is-referenced-by-count or references-count
${PAGING_ARGS} (default 25)

${LIST_RETURNS}`,
    inputSchema: z.object({
      author: z.string().trim().min(1).max(300).describe("The author's name"),
      query: z.string().trim().max(1000).optional().describe("Words on the topic, to narrow the list"),
      ...listFilters,
      sort: SortSchema("relevance"),
      count: CountSchema(25),
      offset: OffsetSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/author-search.html" } },
  }, async args => {
    try {
      const { output, text } = await runSearch(args, `Works by ${args.author}`);
      return toolResult(text, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_journal_works", {
    title: "List a Journal's Works",
    description: `List the works Crossref holds for one journal, by its ISSN: its latest articles, its most cited, or those matching some words. Find the ISSN with crossref_journal_search.

Args:
  - issn (string): the journal's ISSN, print or electronic, e.g. 0028-0836
  - query (string, optional): words to match within the journal
  - year_from, year_to (number, optional)
  - work_type (string, optional)
  - sort (string): published (newest first, default), relevance, oldest, is-referenced-by-count or references-count
${PAGING_ARGS} (default 25)

${LIST_RETURNS}`,
    inputSchema: z.object({
      issn: z.string().trim().min(8).max(20).describe("The journal's ISSN, e.g. 0028-0836"),
      query: z.string().trim().max(1000).optional().describe("Words to match within the journal"),
      ...listFilters,
      sort: SortSchema("published"),
      count: CountSchema(25),
      offset: OffsetSchema,
    }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/journal-works.html" } },
  }, async ({ issn, ...rest }) => {
    try {
      const n = normalizeIssn(issn);
      if (!n) return toolError(new Error(`"${issn}" is not an ISSN (it looks like 0028-0836).`));
      const q: WorkQuery = { ...rest, issn: n };
      const { output, text } = await runSearch(q, `Works in ISSN ${n}`);
      // The journal's name, from its own works, saves a request
      const journal = output.works.find(w => w.container)?.container;
      if (journal) {
        output.label = `Works in ${journal}`;
        output.filters = output.filters.filter(f => f !== `ISSN ${n}`);
        output.filters.unshift(`ISSN ${n}`);
      }
      return toolResult(journal ? text.replace(`Works in ISSN ${n}`, `Works in ${journal}`) : text, output);
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "crossref_doi_lookup", {
    title: "Look Up a DOI",
    description: `Everything Crossref holds about one work, by its DOI: full author list with ORCID iDs and affiliations, dates, publisher, licences, funders and grant numbers, the full abstract where deposited, retractions, expressions of concern and corrections, and related works (preprints and published versions, peer reviews, data, translations).

Forgiving of how the DOI is given: a doi.org address, "doi:" before it, or punctuation copied from the end of a sentence. A DOI Crossref has retired in favour of another is followed to the current one, and the reply says so. A DOI registered with another agency (DataCite for most datasets and software, mEDRA, JaLC and others) is not in Crossref: the reply names the agency and gives what it records.

Args:
  - doi (string): the DOI

Returns: the work's full record, or for another agency's DOI its basic record.`,
    inputSchema: z.object({ doi: DoiSchema }),
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { resourceUri: "ui://crossref/doi-lookup.html" } },
  }, async ({ doi: given }) => {
    try {
      const asked = normalizeDoi(given);
      if (!asked) return toolError(new Error(`"${given}" is not a DOI. A DOI starts with 10., then a number, a slash and the rest, e.g. 10.1038/nature14539.`));
      const notices: string[] = [];
      let doi = asked;
      let item = await fetchWork(doi);
      if (!item) {
        const trimmed = withoutTrailingPunctuation(doi);
        if (trimmed) {
          item = await fetchWork(trimmed);
          if (item) {
            notices.push(`No DOI "${doi}" is registered, so the punctuation at its end was taken to belong to the sentence it was copied from: this is ${trimmed}.`);
            doi = trimmed;
          }
        }
      }
      if (item) {
        const current = String(item.DOI ?? doi);
        if (doiKey(current) !== doiKey(doi)) notices.push(`${doi} is a retired alias: Crossref keeps this record under ${current}. Cite ${current}.`);
        remember([item]);
        const work = toWorkDetail(item);
        const output: DoiLookupOutput = { kind: "work", asked, work, notices };
        return toolResult([...notices, ...(notices.length > 0 ? [""] : []), workDetailText(work)].join("\n"), output);
      }
      // Not Crossref's: ask doi.org who registered it
      const agencies = await registrationAgencies([doi]);
      const agency = agencies.get(doi) ?? null;
      if (!agency) {
        return toolError(new Error(`No agency has registered the DOI ${doi}: not Crossref, DataCite or any other. Check it for typing errors; a DOI copied from a PDF often has a hyphen or a character changed.`));
      }
      if (/crossref/i.test(agency)) {
        return toolError(new Error(`doi.org says Crossref registered ${doi}, but Crossref's API has no record of it. It may be newly registered; try again later.`));
      }
      const record = await foreignRecord(doi);
      const output: DoiLookupOutput = { kind: "elsewhere", asked, doi, agency, record, notices };
      const lines = [...notices, `${doi} is registered with ${agency}, not Crossref, so Crossref holds no record of it.`];
      if (record) {
        lines.push("", `What ${agency} records:`);
        if (record.title) lines.push(`Title: ${record.title}`);
        if (record.authors.length > 0) lines.push(`Authors: ${record.authors.slice(0, 20).join("; ")}${record.authors.length > 20 ? `; and ${record.authors.length - 20} more` : ""}`);
        const facts = [record.year, record.container, record.publisher, record.type].filter(Boolean);
        if (facts.length > 0) lines.push(facts.join(" · "));
        lines.push(`Link: ${record.url}`);
      } else lines.push(`${agency} gave no record that could be read. The DOI resolves at https://doi.org/${doi}.`);
      if (/datacite/i.test(agency)) lines.push("", "crossref_format_citations can still format a citation for it.");
      return toolResult(lines.join("\n"), output);
    } catch (error) {
      return toolError(error, `DOI ${given}`);
    }
  });
}
