// A guide to the tools, offered as a resource for clients that read them, and
// in short as the server's instructions for those that do not.
import type { McpServer } from "@modelcontextprotocol/server";

export const SKILL_URI = "skill://crossref-guide/SKILL.md";

/** Read by every client on connecting: short, as it costs context in every conversation. */
export const INSTRUCTIONS = `Crossref holds the metadata publishers deposit for 180 million+ DOIs: bibliographic detail, authors with ORCID iDs, funders and grant numbers, licences, reference lists, and retractions and corrections (with Retraction Watch's data). Its abstracts are patchy and it does not list citing works.
Find works: crossref_search (bibliographic= matches a whole citation; funder= takes an ID from crossref_funder_search), crossref_title_search, crossref_author_search, crossref_journal_works (ISSN from crossref_journal_search).
One work: crossref_doi_lookup (follows retired DOIs; names the agency for DataCite and other DOIs). Its references, each checked for retractions: crossref_references.
Citations and files: crossref_format_citations (any CSL style), crossref_export_ris, crossref_export_bibtex (the last results, or DOIs named).
Mention any retraction or expression of concern a result carries. The fuller guide is the resource ${SKILL_URI}.`;

export const SKILL = `---
name: crossref-guide
description: How to use the Crossref MCP App's tools well: searching Crossref, checking DOIs and reference lists for retractions, formatting citations and exporting to reference managers.
---

# Using the Crossref tools

Crossref is the DOI registration agency for most journals, books and conference proceedings. It holds what publishers deposit, so:

- It is **strong on**: exact bibliographic detail, DOIs, ISSNs and ISBNs, author ORCID iDs and affiliations, funders and grant numbers, licences, deposited reference lists, links between versions (preprint to published), and retractions, expressions of concern and corrections. Since 2023 Crossref includes Retraction Watch's database, so retractions are recorded even when the publisher did not deposit a notice.
- It is **weak on**: abstracts (many publishers do not deposit them), subject classification, and who cites a work. Crossref gives a count of citing works but not the list; use OpenAlex or Semantic Scholar for that.
- About one DOI in six is not Crossref's: DataCite registers most datasets and software. crossref_doi_lookup names the agency and gives its record.

## Choosing a tool

| Task | Tool |
|---|---|
| Find works on a topic | crossref_search with query, plus year_from, work_type… |
| Match a reference string to its DOI | crossref_search with bibliographic: the whole citation as written |
| A known title | crossref_title_search |
| An author's works | crossref_author_search; check ORCID iDs, as names are matched as words |
| Everything about one DOI | crossref_doi_lookup |
| Check a paper's bibliography for retracted sources | crossref_references (check_status is on by default) |
| A journal's recent or most-cited works | crossref_journal_search for the ISSN, then crossref_journal_works |
| Works a funder paid for | crossref_funder_search for the ID, then crossref_search with funder |
| Works on a grant | crossref_search with award_number (and funder) |
| Formatted citations | crossref_format_citations (style apa by default; any CSL style) |
| A file for Zotero, EndNote, Covidence | crossref_export_ris |
| A file for LaTeX | crossref_export_bibtex; pass taken_keys to avoid key clashes |

## Filters worth knowing

crossref_search's filter argument takes any Crossref filter, comma-separated:

- update-type:retraction (or expression_of_concern, correction): notices of that kind
- is-update:true: only notices
- updates:10.xxxx/yyy: notices about one DOI
- has-full-text:true, has-funder:true, has-clinical-trial-number:true, has-relation:true
- from-online-pub-date:2024-01, until-created-date:2025-06-30
- prefix:10.1016 (one publisher's DOIs), member:78
- relation.type:is-preprint-of

## Retractions and corrections

Every work in every list carries its updates: retraction, expression of concern, correction, withdrawal and so on, with the notice's DOI and who recorded it (the publisher, Retraction Watch, or both). When a result is retracted or under an expression of concern, say so plainly. No notice does not prove a work is sound: not every publisher records them, and Retraction Watch's coverage has gaps.

## Paging and limits

- Results come a page at a time; the reply gives the offset for the next page. Offsets stop at 10,000: narrow the search to go further.
- Crossref allows about one search a second (three with CROSSREF_MAILTO set). The app spaces its requests to suit, so a long reference check can take several seconds.

## Exports

The export tools export the most recent list any tool returned (a search, the cited works of crossref_references, or one work looked up), or up to 200 works named by DOI. Retracted works say so in the file (RIS N1, BibTeX note). BibTeX keys look like LeCun2015Deep.
`;

export function registerSkill(server: McpServer): void {
  server.registerResource("Crossref guide", SKILL_URI, {
    title: "Guide to the Crossref tools",
    description: "When to use each Crossref tool, useful filters, and what Crossref's data can and cannot say",
    mimeType: "text/markdown",
  }, async uri => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: SKILL }] }));
}
