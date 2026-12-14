// The structured data each tool returns alongside its text. The views are
// type-checked against these, so a field renamed here is caught at build time.

/** How a list of works is ordered. "published" is newest first and "oldest" the reverse; the two counts are highest first. */
export type SortKey = "relevance" | "published" | "oldest" | "is-referenced-by-count" | "references-count";

/** Where a page of results sits in the whole list. Offsets count from 0. */
export interface OffsetPage {
  total: number;
  offset: number;
  /** Results on this page */
  count: number;
  /** Results asked for per page */
  rows: number;
  /** The offset of the next page, or null on the last page or where Crossref's offset paging stops */
  next: number | null;
}

/** A link to full text through a library: LibKey, or the link resolver the installation names. */
export interface FullTextLink {
  url: string;
  /** What the destination is called, e.g. "LibKey" or "Example University Library" */
  via: string;
}

export interface AuthorOutput {
  /** "Given Family", or an organisation's name */
  name: string;
  family: string | null;
  given: string | null;
  /** The ORCID iD as an address, e.g. https://orcid.org/0000-0002-1825-0097 */
  orcid: string | null;
  affiliations: string[];
}

/**
 * How serious an update is.
 * retracted: retraction, partial retraction, withdrawal or removal.
 * concern: an expression of concern.
 * corrected: a correction, erratum, corrigendum, addendum or clarification.
 * updated: a new version or edition, or anything else.
 */
export type UpdateLevel = "retracted" | "concern" | "corrected" | "updated";

/** A notice recorded against a work (in its `updated-by`), or a work a notice is about (in `update-to`). */
export interface UpdateOutput {
  /** Crossref's type, tidied: retraction, expression_of_concern, correction, new_version… */
  type: string;
  /** For people, e.g. "Retraction", "Expression of concern" */
  label: string;
  level: UpdateLevel;
  /** The other end: the notice's DOI in `updated-by`, the updated work's DOI in `update-to` */
  doi: string | null;
  /** YYYY-MM-DD, as far as known */
  date: string | null;
  /** Who recorded it: "publisher", "retraction-watch", or both when they agree */
  sources: string[];
}

export interface LicenceOutput {
  url: string;
  /** e.g. "CC BY 4.0"; null for a licence that is not a known open one */
  label: string | null;
  /** Creative Commons or public domain */
  open: boolean;
  /** Which version it covers: vor (published), am (accepted manuscript), tdm (text mining), unspecified */
  version: string | null;
  /** YYYY-MM-DD from which it applies */
  start: string | null;
}

/** One work in a list. */
export interface WorkOutput {
  doi: string;
  /** https://doi.org/… */
  url: string;
  title: string;
  subtitle: string | null;
  authors: AuthorOutput[];
  /** Every author listed, where `authors` may be cut short */
  author_count: number;
  year: number | null;
  /** YYYY, YYYY-MM or YYYY-MM-DD: the earliest of print and online publication */
  date: string | null;
  /** Journal, book, proceedings or the like */
  container: string | null;
  volume: string | null;
  issue: string | null;
  /** Pages, or an article number */
  pages: string | null;
  /** Crossref's type, e.g. journal-article */
  type: string;
  type_label: string;
  publisher: string | null;
  issn: string[];
  isbn: string[];
  /** Crossref DOIs that cite the work, as far as Crossref knows */
  cited_by: number;
  /** Entries in the reference list the publisher deposited */
  references_count: number;
  abstract: string | null;
  /** True when `abstract` is cut short in this list (exports carry all of it) */
  abstract_truncated: boolean;
  /** Notices recorded against the work, most serious first. Empty does not prove none was issued. */
  updates: UpdateOutput[];
  /** The most serious of `updates`, or null */
  status: UpdateLevel | null;
  /** When the work is itself a notice: what it is about */
  update_to: UpdateOutput[];
  /** An open licence on the published version that is already in force, e.g. "CC BY 4.0" */
  open_licence: string | null;
  full_text: FullTextLink | null;
  /** How many related items Crossref records (preprints, versions, reviews…): crossref_doi_lookup lists them */
  relation_count: number;
}

export interface RelationItem {
  /** A DOI, a web address or another identifier */
  id: string;
  /** doi, uri, arxiv, pmid… */
  id_type: string;
  /** A link to it, when one can be made */
  url: string | null;
  /** "subject" (the work's own publisher said so) or "object" (the other side said so) */
  asserted_by: string | null;
}

export interface RelationGroup {
  /** Crossref's relation type, e.g. has-preprint */
  type: string;
  /** For people, e.g. "Preprint" */
  label: string;
  items: RelationItem[];
}

export interface FunderOutput {
  name: string;
  /** The funder's DOI in the Funder Registry (10.13039/…) or its ROR address */
  id: string | null;
  awards: string[];
}

export interface WorkLinkOutput {
  url: string;
  content_type: string | null;
  /** vor, am, tdm… */
  version: string | null;
  /** text-mining, similarity-checking, syndication or unspecified */
  application: string | null;
}

/** One work with everything Crossref holds about it. */
export interface WorkDetailOutput extends WorkOutput {
  editors: string[];
  subjects: string[];
  licences: LicenceOutput[];
  funders: FunderOutput[];
  relations: RelationGroup[];
  links: WorkLinkOutput[];
  /** The Crossref member that deposited the record */
  member: string | null;
  clinical_trials: string[];
  /** Other identifiers the publisher gave, such as its own article number */
  alternative_ids: string[];
  /** The conference, for a proceedings paper */
  event: string | null;
  dates: { print: string | null; online: string | null; issued: string | null; created: string | null; approved: string | null };
}

/** crossref_doi_lookup: a work Crossref holds, or a DOI another agency registered. */
export type DoiLookupOutput =
  | {
      kind: "work";
      /** The DOI as asked for, tidied */
      asked: string;
      work: WorkDetailOutput;
      /** Things done on the way, e.g. a retired DOI followed to its current one */
      notices: string[];
    }
  | {
      kind: "elsewhere";
      asked: string;
      doi: string;
      /** The registration agency that holds the DOI, e.g. DataCite */
      agency: string;
      /** What that agency says about it, when it could be read */
      record: ForeignRecord | null;
      notices: string[];
    };

/** A DOI registered with another agency, read from doi.org in CSL JSON. */
export interface ForeignRecord {
  title: string | null;
  authors: string[];
  year: number | null;
  container: string | null;
  publisher: string | null;
  type: string | null;
  url: string;
}

export interface SearchOutput {
  /** Heading for the list, e.g. "Search", "Works in Nature" */
  label: string;
  /** What was asked, for people: e.g. “open access” · title: “deep learning” */
  query: string;
  /** Filters in force, for people: e.g. ["from 2020", "journal articles"] */
  filters: string[];
  sort: SortKey;
  page: OffsetPage;
  works: WorkOutput[];
  /** True when the list cannot be paged further by offset (Crossref stops at 10,000) */
  capped: boolean;
}

export interface ReferenceOutput {
  /** Its place in the list, from 1 */
  index: number;
  /** The citation as deposited, or put together from its parts */
  text: string;
  doi: string | null;
  /** "publisher" when the publisher deposited the DOI, "crossref" when Crossref matched it */
  doi_asserted_by: string | null;
  year: string | null;
  /** The cited work's record, when its DOI was looked up */
  work: WorkOutput | null;
}

export interface ReferencesOutput {
  work: { doi: string; title: string; year: number | null; container: string | null; authors: string };
  references: ReferenceOutput[];
  with_doi: number;
  /** Whether the referenced DOIs were looked up for retractions and corrections */
  checked: boolean;
  /** Referenced DOIs Crossref holds no record for (registered elsewhere, or mistyped) */
  not_in_crossref: number;
  /** How many cited works have each level of update */
  flagged: Record<UpdateLevel, number>;
}

export interface JournalOutput {
  title: string;
  publisher: string | null;
  /** Each ISSN with its kind: print or electronic */
  issns: { value: string; type: string | null }[];
  dois_total: number;
  /** DOIs from the last two years and the current one */
  dois_current: number;
  /** Shares of current records that carry each kind of metadata, 0 to 1 */
  coverage: { abstracts: number | null; references: number | null; orcids: number | null; licences: number | null; funders: number | null };
  subjects: string[];
}

export interface JournalSearchOutput {
  query: string;
  total: number;
  /** How the list was ordered: "names" (exact names, then largest) or "crossref" */
  order: "names" | "crossref";
  journals: JournalOutput[];
}

export interface FunderRecordOutput {
  /** Funder Registry ID, e.g. 100000001 */
  id: string;
  /** 10.13039/… */
  doi: string;
  name: string;
  location: string | null;
  alt_names: string[];
  /** Registry IDs of funders this one replaced, or that replaced it */
  replaces: string[];
  replaced_by: string[];
}

export interface FunderSearchOutput {
  query: string;
  total: number;
  order: "names" | "crossref";
  funders: FunderRecordOutput[];
}

export interface ExportOutput {
  format: "ris" | "bibtex";
  filename: string;
  mime_type: string;
  content: string;
  records: number;
  abstracts: boolean;
  /** Repeated DOIs left out */
  duplicates_removed: number;
  /** DOIs asked for that Crossref holds no record for */
  not_found: string[];
  /** Records in the file with a retraction or expression of concern noted */
  flagged: number;
  /** ISO date and time of the export */
  exported_at: string;
}

/** A run of formatted citation text, with its styling. */
export interface TextRun {
  text: string;
  italic?: boolean;
  bold?: boolean;
  sup?: boolean;
  sub?: boolean;
}

export interface CitationOutput {
  doi: string;
  /** Plain text */
  text: string | null;
  /** The same, with italics and the like kept, for the view */
  runs: TextRun[];
  error: string | null;
}

export interface FormatCitationsOutput {
  style: string;
  locale: string;
  citations: CitationOutput[];
  /** Styles for the view's picker */
  styles: { id: string; label: string }[];
  /** When the style was not known: names that contain the words asked for */
  suggestions: string[];
}
