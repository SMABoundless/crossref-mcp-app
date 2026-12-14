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
