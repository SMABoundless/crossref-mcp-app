/** The colour groups of the family style. Works take the app's accent. */
export type Category = "works" | "authors" | "institutions" | "sources" | "topics" | "funders";

const CATEGORY_OF_TOOL: Record<string, { category: Category; label: string }> = {
  crossref_search: { category: "works", label: "Works" },
  crossref_title_search: { category: "works", label: "Works" },
  crossref_author_search: { category: "authors", label: "Author's works" },
  crossref_journal_works: { category: "sources", label: "Journal's works" },
  crossref_doi_lookup: { category: "works", label: "Work" },
  crossref_references: { category: "funders", label: "References" },
  crossref_journal_search: { category: "sources", label: "Journals" },
  crossref_funder_search: { category: "institutions", label: "Funders" },
  crossref_format_citations: { category: "topics", label: "Citations" },
  crossref_export_ris: { category: "works", label: "Export" },
  crossref_export_bibtex: { category: "works", label: "Export" },
  crossref_check_references: { category: "funders", label: "Reference check" },
  crossref_check_retractions: { category: "funders", label: "Retraction check" },
  crossref_related_works: { category: "works", label: "Related works" },
  crossref_count_works: { category: "topics", label: "Counts" },
  crossref_get_funder: { category: "institutions", label: "Funder" },
  crossref_get_publisher: { category: "institutions", label: "Publisher" },
  crossref_get_journal: { category: "sources", label: "Journal" },
  crossref_citing_works: { category: "funders", label: "Citing works" },
};

/** The kind of thing a tool's view shows, and its colour group. */
export function categoryOf(toolName: string, _data?: unknown): { category: Category; label: string } {
  return CATEGORY_OF_TOOL[toolName] ?? { category: "works", label: "Works" };
}

/**
 * Where the data comes from, at the top of an open view. The kind of record
 * shown is on the fold strip above it. It deliberately carries no logo or
 * symbol, and no Crossref wordmark, so the app is not mistaken for theirs.
 */
export function BrandNote() {
  return (
    <p class="brand-note">
      Unofficial app · data from{" "}
      <a href="https://www.crossref.org" target="_blank" rel="noopener noreferrer">Crossref</a>
    </p>
  );
}
