// Argument shapes the tools share.
import { z } from "zod";
import { MAX_ROWS, SORTS, WORK_TYPES } from "../constants.js";

// Coerced, because the Python server (and calls written for it) gave years as strings such as "2020".
export const YearSchema = z.coerce.number().int().min(1000).max(2100);

export const CountSchema = (fallback: number) =>
  z.number().int().min(1).max(MAX_ROWS).default(fallback).describe(`Works per page (1-${MAX_ROWS}, default ${fallback})`);

export const OffsetSchema = z.number().int().min(0).max(9_999).default(0).describe("Results to skip, for the next page: the reply says which offset to use. Crossref pages only to result 10,000.");

export const SortSchema = (fallback: (typeof SORTS)[number]) =>
  z.enum(SORTS).default(fallback).describe(`relevance, published (newest first), oldest, is-referenced-by-count (most cited first) or references-count. Default ${fallback}.`);

export const WorkTypeSchema = z.enum(WORK_TYPES).optional().describe("Only works of this Crossref type, e.g. journal-article, book-chapter, book, proceedings-article, posted-content (preprints), dataset, dissertation, report");

export const DoiSchema = z.string().min(3).max(500).describe("A DOI, bare (10.1038/nature14539) or as a doi.org address");

/** Arguments every list of works takes, past the ones that say what to look for. */
export const listFilters = {
  year_from: YearSchema.optional().describe("Published in or after this year"),
  year_to: YearSchema.optional().describe("Published in or before this year"),
  work_type: WorkTypeSchema,
};

/** What crossref_search (and crossref_count_works) look for: words in fields, and filters. */
export const searchFields = {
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
};

export type SearchFields = z.infer<z.ZodObject<typeof searchFields>>;
