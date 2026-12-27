# Crossref MCP App

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25474345.svg)](https://doi.org/10.5281/zenodo.25474345)

An MCP server for [Crossref](https://www.crossref.org/), the registry of the metadata publishers deposit for more than 180 million DOIs, with interactive views for hosts that support [MCP Apps](https://modelcontextprotocol.io).

This is an unofficial app. It is not affiliated with or endorsed by Crossref. Crossref does not publish an MCP server of its own.

## What Crossref offers that other indexes do not

- **The publisher's own record.** Crossref holds what the publisher registered with the DOI: exact titles, volume, issue and pages, ISSNs and ISBNs, author ORCID iDs and affiliations, licences, and links between versions such as a preprint and its published article.
- **Retractions, expressions of concern and corrections**, from the publishers' notices and, since 2023, from the Retraction Watch database, so a retraction is recorded even when the publisher deposited no notice. Every list, record, reference list and export file in this app marks them.
- **Reference lists** as the publisher deposited them. The app checks the DOIs in a reference list for retractions too, so a retracted source cited by a paper shows up.
- **A check of your own reference list.** Paste citations, DOIs, BibTeX or RIS, and each reference is matched to the publisher's record: wrong years, journals, volumes, pages, authors and DOIs are named, retractions flagged, and corrected BibTeX given back under your own keys.
- **Links between works** that publishers deposit: preprints and the articles they became, peer reviews, notices, datasets and supplements.
- **Who cites a work**, listed from [OpenCitations](https://opencitations.net/) (Crossref only counts them), each citing work with its own retraction status. For a retracted paper, the citations are split into those published before and after the retraction.
- **Counts and profiles.** How many works match a search, by year, type, publisher, journal, funder, licence or notice; and profiles of a funder, publisher or journal, with how fully its records carry references, abstracts, ORCID iDs, affiliations and funding.
- **Funders and grant numbers**, from the Funder Registry.
- **Citations in any of about 2,700 styles**, formatted by doi.org from the registered record.
- **Every DOI, not only Crossref's.** A DOI registered with DataCite or another agency is named as such, with the record that agency gives.

## Tools

| Tool | What it does |
|---|---|
| `crossref_search` | Search works by words anywhere, title, author, journal, affiliation or a whole citation, with filters for year, type, ISSN, funder, award number, abstract, references, ORCID and licence, or any other Crossref filter |
| `crossref_title_search` | Search by title |
| `crossref_author_search` | An author's works, optionally narrowed by topic words |
| `crossref_journal_works` | A journal's works by ISSN, newest first |
| `crossref_doi_lookup` | One work in full: authors with ORCID iDs, funding, licences, abstract, related works, and any retraction or correction; or, for a DOI another agency registered, what that agency records |
| `crossref_references` | A work's deposited reference list, with each cited DOI checked for retractions and corrections |
| `crossref_journal_search` | Find journals by name, with how many DOIs each has and how fully its records carry abstracts, references, ORCID iDs, licences and funders |
| `crossref_funder_search` | Find funders in the Funder Registry, with their IDs for filtering works |
| `crossref_format_citations` | Format up to 25 DOIs as citations in a CSL style (APA by default) and locale; an unknown style name gets suggestions |
| `crossref_export_ris` | Export works as RIS, named by DOI or the most recent results |
| `crossref_export_bibtex` | Export works as BibTeX, with keys that do not clash with ones you already use |
| `crossref_check_references` | Check up to 50 references (citations, DOIs, BibTeX or RIS) against Crossref: each is found, found with errors, not found or cannot be verified, with retractions flagged and corrected BibTeX |
| `crossref_check_retractions` | Check up to 500 DOIs, given as a list or picked out of text, for retractions, expressions of concern and corrections |
| `crossref_related_works` | A work's preprints, published versions, reviews, notices, datasets and supplements, from its own record and from the records that point at it |
| `crossref_count_works` | Count the works a search finds, or all of Crossref, by year, type, publisher, journal, funder, licence, affiliation, subject, ROR ID, ORCID iD, notice or relation |
| `crossref_get_funder` | A funder's profile, by ID or name: its works by year, type and journal, its parent and sub-organisations, its latest works; or the works for one award number |
| `crossref_get_publisher` | A publisher's profile, by member ID, DOI prefix, DOI or name: DOIs by year and type, how complete its records are, and the notices it has deposited |
| `crossref_get_journal` | A journal's profile, by ISSN or name: DOIs by year, how complete its records are, and the notices it has published |
| `crossref_citing_works` | The works citing a work, from OpenCitations, newest or oldest first, each with its Crossref record and status; for a retracted work or one under an expression of concern, counted and listed before and after the notice |

The first ten have the names and arguments of the tools in the Python [crossref-mcp-server](https://github.com/SMABoundless/crossref-mcp-server), so prompts and settings written for it keep working. The other nine are new.

### Checking references

Each reference is looked up by its DOI when it has one, and otherwise by searching Crossref with the whole citation. A match is accepted only when the title agrees and the authors or year agree too, so a DOI pasted beside the wrong citation is reported as belonging to another work. Then each field the reference gives is compared with Crossref's record:

| Verdict | Meaning |
|---|---|
| Found | Crossref holds the work, and the reference agrees with its record |
| Found with errors | Crossref holds the work, but the reference gets something wrong; each difference is named, e.g. "The year is 2019; Crossref has 2020" |
| Not found | No Crossref record matches. This does not prove a reference is invented: books, reports, web pages and many smaller publishers' works are not in Crossref. The nearest record is shown when one came close |
| Cannot verify | The DOI is registered with another agency such as DataCite, or the reference has too little to search on |

Journal abbreviations (*Proc Natl Acad Sci*), accented and prefixed surnames (*van der Berg*), page ranges written short (*436-44*) and a year given as print, online or issue date are all accepted.

### Citing works

`crossref_citing_works` asks the [OpenCitations Index](https://opencitations.net/index) for the works citing a DOI. OpenCitations reads the references deposited openly with Crossref, DataCite, PubMed, JaLC and OpenAIRE, and publishes them under CC0, so its count differs from Crossref's "Cited by" and misses works whose references are closed. Both counts are shown. The citing works on the page shown are looked up in Crossref, so each carries its own retraction or correction.

When the cited work has a retraction (or, failing that, an expression of concern), each citing work is placed by its publication date:

| Place | Meaning |
|---|---|
| Before | Published before the notice |
| After | Published after it; "a year or more after" is counted apart, as works published soon after a retraction were often written before it |
| Too close to tell | Dated only to the notice's year or month |

Citing a retracted work is not always an error: some cite it to discuss the retraction. In every view, a work's "Cited by" count opens its citing works in place. Set `CITING_WORKS=off` to remove the tool and that button; OpenCitations is then never contacted.

### What Crossref does not have

- **No list of citing works.** Crossref counts the Crossref works that cite a work, but does not say which they are. `crossref_citing_works` gets the list from OpenCitations instead; see [Citing works](#citing-works).
- **Abstracts are patchy.** Many publishers do not deposit them.
- **No subject classification.** Search by words, journal or funder instead.
- **Lists can be read only as far as their 10,000th work.** Narrow the search to go further.
- **A reference count may come without the list.** The publisher deposited the references but has not made them open.

## The views

| View | Shown for | What you can do in it |
|---|---|---|
| Works | the four searches | Page, re-sort, open abstracts, see retractions, concerns and corrections marked, open a work's reference list or full record under it, tick works across pages and export them as RIS or BibTeX, copy their DOIs |
| Work | `crossref_doi_lookup` | Read the full record and any notice, open the reference list in place, format a citation in another style, export |
| References | `crossref_references` | Show all references, only those with a problem, or only those with a DOI; tick and export the ones with DOIs |
| Journals | `crossref_journal_search` | Compare how fully each journal's records are filled in, open a journal's latest works in place |
| Funders | `crossref_funder_search` | See a funder's other names and the funder it replaced, open the works it funded in place |
| Citations | `crossref_format_citations` | Pick another style, follow a suggestion for a misspelt style, copy one citation or all |
| Export | the two export tools | Download the file or copy its text |
| Reference check | `crossref_check_references` | Show only the references that need a look, or one verdict; see each problem beside Crossref's value; copy one corrected BibTeX entry or download them all; tick matched works and export them |
| Retraction check | `crossref_check_retractions` | Show works with a notice, without one, or not in Crossref; export them |
| Related works | `crossref_related_works` | See each related work grouped by kind, with who records the link: this work, the other work, or both |
| Counts | `crossref_count_works` | Read counts as columns by year and bars for the rest; press a year to list its works, most cited first |
| Citing works | `crossref_citing_works`, and any work's "Cited by" count | Show the citing works published after the notice, before it, or too close to tell; sort newest or oldest first; page; tick and export |
| Funder, Publisher, Journal | the three profile tools | See works or DOIs by year (the last 40 years, or every year), how complete the records are now and before, the notices deposited; open the latest works or retraction notices in place |

Views arrive folded to one labelled line, so a conversation with many results stays readable; press a line to open it. Nothing is fetched in the background: a view asks Crossref for more only when you press something. A count with a small arrow beside it is a button. The views carry no Crossref logo, and say "Unofficial app" in their header.

## Requirements

- Node.js 22 or later
- An email address for `CROSSREF_MAILTO` is optional but recommended: with one, Crossref serves requests from its faster "polite" pool.

## Install

```bash
git clone https://github.com/SMABoundless/crossref-mcp-app.git
cd crossref-mcp-app
npm install
npm run build
```

## Use with Claude Desktop

Add this to `claude_desktop_config.json` (on macOS: `~/Library/Application Support/Claude/`), then restart Claude Desktop:

```json
{
  "mcpServers": {
    "crossref": {
      "command": "node",
      "args": ["/absolute/path/to/crossref-mcp-app/dist/server/index.js"],
      "env": {
        "CROSSREF_MAILTO": "you@example.org"
      }
    }
  }
}
```

If the Python crossref-mcp-server is also configured, replace it with this one: the tool names are the same.

## Use with Claude Code

```bash
claude mcp add crossref -e CROSSREF_MAILTO=you@example.org -- node /absolute/path/to/crossref-mcp-app/dist/server/index.js
```

## Configuration

| Variable | Purpose | Default |
|---|---|---|
| `CROSSREF_MAILTO` | Your email address, so Crossref can reach you about your use and serves you from its polite pool | none |
| `CROSSREF_PLUS_TOKEN` | A Crossref Metadata Plus token, for subscribers | none |
| `CITING_WORKS` | `off` to leave out the citing-works tool and never contact OpenCitations | `on` |
| `OPENCITATIONS_TOKEN` | An [OpenCitations access token](https://opencitations.net/accesstoken), which the service encourages its users to get | none |
| `VIEWS_START` | Whether views arrive `folded` or `open` | `folded` |
| `FULL_TEXT_LINKS` | Where "Full text" links go: `libkey`, `resolver` or `off` | `libkey`, or `resolver` when `LINK_RESOLVER_URL` is set |
| `LIBKEY_LIBRARY_ID` | Your library's LibKey number, to skip LibKey's "choose your library" step | none |
| `LINK_RESOLVER_URL` | Your library's link resolver or proxy; see [Full-text links](#full-text-links) | none |
| `FULL_TEXT_LINK_NAME` | What the link's destination is called, e.g. `Example University Library` | `LibKey`, or `library link resolver` |
| `TRANSPORT` | `stdio`, or `http` | `stdio` |
| `PORT` | Port for the HTTP transport | `3000` |
| `HOST` | Address the HTTP transport listens on | `127.0.0.1` |
| `MCP_AUTH_TOKEN` | Secret for the HTTP transport, presented as `Authorization: Bearer <secret>` or `/mcp?key=<secret>` | none |

### Pacing

Crossref limits how fast it may be asked, with a lower limit for searches than for single records. Without `CROSSREF_MAILTO` that is one search and five single records a second; with it, three and ten. Crossref states its current limits with each reply, and the server spaces its requests by what it is told. A request refused for going too fast, or met by a server error, is tried again up to three times.

The HTTP transport (`POST /mcp`, `GET /health`) listens on `127.0.0.1` unless `HOST` says otherwise, sends no CORS headers, and refuses to start on an address other computers can reach unless `MCP_AUTH_TOKEN` is set. Everyone who uses one HTTP server shares its contact address and its allowance. "Export the most recent results" then means the most recent results anyone was shown; exports that name their works, which is what the views do, are unaffected.

### Full-text links

A work gets a "Full text" link that sends the reader to a copy through a library: with LibKey, by its DOI; or with a link resolver. Four settings, all optional, decide where it goes.

| You want | Set | A work's link becomes |
|---|---|---|
| LibKey, each reader choosing their own library (the default) | nothing | `https://libkey.io/10.1038/s41586-020-2649-2` |
| LibKey for one library | `LIBKEY_LIBRARY_ID=603` | `https://libkey.io/libraries/603/10.1038/s41586-020-2649-2` |
| Your library's link resolver | `LINK_RESOLVER_URL=https://resolver.example.edu/openurl` | that address with an OpenURL request for the work added |
| Your library's proxy, or any other address | `LINK_RESOLVER_URL=https://ezproxy.example.edu/login?url=https://doi.org/{doi}` | the address with the work's details filled in |
| No library link | `FULL_TEXT_LINKS=off` | none; the DOI remains |

- **LibKey** is a service libraries subscribe to. With no library number, a reader picks their library the first time and LibKey remembers it in their browser. Your library's number is the one after `/libraries/` in the LibKey or BrowZine addresses your library uses.
- **A link resolver** (Alma or Primo, SFX, 360 Link, EBSCO Full Text Finder and others) takes an [OpenURL](https://en.wikipedia.org/wiki/OpenURL). Give its base address with no placeholders, and the app adds what it knows of the work.
- **A template** is an address with placeholders in braces: `{doi}`, `{doi_url}`, `{title}`, `{journal}`, `{year}`, `{author}`, `{volume}`, `{issue}`, `{page}`, `{issn}` and `{isbn}`. A work that lacks something the template asks for gets no link.

A setting the app cannot use is ignored, and the server says so in its log when it starts. RIS and BibTeX files carry the DOI, not the library link.

### Retractions and corrections

A work is marked when Crossref records a notice that updates it:

| Mark | Meaning |
|---|---|
| Retracted | A retraction, partial retraction, withdrawal or removal; the title is struck through |
| Expression of concern | The publisher has warned readers about the work, without retracting it |
| Corrected | A correction, erratum, corrigendum, addendum or clarification |
| Updated | Any other notice, such as a new version |

Each mark gives the date, who recorded it (the publisher, Retraction Watch or both) and the notice's DOI. In RIS and BibTeX files, a retracted work or one under an expression of concern carries a note saying so. An unmarked work is not proof that all is well: a notice is marked only when the publisher or Retraction Watch has linked it to the work in Crossref.

### Long lists

A tool's reply has two halves: text for the model to read, and data for the view. The view always gets every entry. The text is kept to a length a model can read: the first entries are written out in full, the next in one line each, and the rest are counted, with a note at the top saying which is which. An export file's text is put in the reply only up to 100 records, unless `include_file` asks for it; the view always has it.

### What the server keeps

Nothing is written to disk. While it runs, the server holds in memory the last list of results (for "export those"; a call that fails clears it, so the results before it are not exported by mistake), up to 2,000 works it has shown (so works ticked on several pages can be exported without asking again), the list of citation style names, and the citing-works lists of the last eight works asked about, for an hour, so paging does not fetch a long list again. All are gone when the server stops.

### Other services contacted

- `api.crossref.org`, for everything about Crossref's works, journals and funders.
- `doi.org`, to ask which agency registered a DOI Crossref does not hold, and to format citations. doi.org hands these requests on to the agency that registered the DOI: Crossref, or for example DataCite.
- `citation.doi.org`, for the list of style names, when a style name is not recognised.
- `api.opencitations.net`, for the works citing a work, unless `CITING_WORKS=off`. It answers with the whole list at once (26 MB for a paper cited 70,000 times, in a few seconds), and its server sometimes closes a reply partway through, so a reply is checked to be whole and asked for again up to four times.

The contact address in `CROSSREF_MAILTO` and the Metadata Plus token are sent only to `api.crossref.org`; the OpenCitations token only to `api.opencitations.net`. The views load nothing from the network: fonts are built in. Links you press open in your browser.

## Development

```bash
npm test                # offline: unit tests, and end-to-end tests with Crossref, doi.org and OpenCitations replaced by canned replies
npm run typecheck:test  # type-checks the tests and scripts, which neither npm test nor the build does
npm run build           # type-checks the views against the server's output types, then builds everything
npm run test:live       # eleven checks against the real Crossref, doi.org and OpenCitations; needs the network
npm run preview         # writes dist/preview/*.html: each view with made-up data, to open in a browser
```

`test/contrast.test.ts` checks every text and background colour pairing in both themes against WCAG AA.

The preview pages check layout and colour only. Links, the clipboard, downloads and tool calls from a view go through the host, so test those in Claude Desktop.

### Layout

- `server/tools/` holds the tools; `server/services/` the Crossref client, the record shaping, the work store, the search, citation and registration-agency services, the RIS and BibTeX writers, the reference reader and checker, relations, counts and profiles, and the OpenCitations client; `server/output-types.ts` the structured data each tool returns.
- `ui/` holds one page per tool and `ui/shared/` the components and styles. Each view is built into a single self-contained HTML file with fonts inlined, because views run in a sandboxed frame with no network.
- The look is a house style shared with sibling apps. An app sets only `--app-accent` and `--app-accent-soft` at the top of `ui/shared/styles/base.css`; this one uses green.

### Build phases

The app replaces the Python [crossref-mcp-server](https://github.com/SMABoundless/crossref-mcp-server) and was built in three phases in December 2026, each adding tools and views on top of the last.

| Phase | Added | Tools |
|---|---|---|
| 1. Port and groundwork | The Python server's ten tools, with the same names and arguments, now with views. Plus the groundwork every later tool uses: pacing by Crossref's stated rate limits, DOI clean-up (doi.org links, trailing punctuation, retired DOIs, DOIs from other agencies), retraction and correction marks on every record, full-text links through LibKey or a link resolver, RIS and BibTeX writers, and doi.org citation formatting | 11 |
| 2. Checking and exploring ([#1](https://github.com/SMABoundless/crossref-mcp-app/pull/1)) | Checking a reference list field by field, with corrected BibTeX; batch retraction checks; related works, read from both directions; counts by year, type, journal, funder, licence and notice; funder, publisher and journal profiles with metadata coverage | 18 |
| 3. Citing works ([#2](https://github.com/SMABoundless/crossref-mcp-app/pull/2)) | The works citing a work, from OpenCitations, with citations of a retracted work split around its retraction; every "Cited by" count opens the list | 19 |

Snowballing (following references and citations outward to find more works) was left out: [openalex-mcp-app](https://github.com/SMABoundless/openalex-mcp-app) does it with OpenAlex's fuller citation graph.

### Quirks of Crossref that the server handles

- `offset` plus `rows` may not pass 10,000.
- Some publishers retract in place: the retracted article is its own retraction notice, and lists itself among the works it updates. The server reads that as a retraction, not as a related work.
- A DOI that was merged into another is answered with the other's record. The server says which DOI to cite.
- A DOI copied from a sentence often carries the sentence's full stop or bracket. When no such DOI is registered, the server tries it without, and says so.
- Funder search gives no count of works funded.
- doi.org answers an unknown style name with HTTP 406, and an unknown DOI with an HTML page.
- Some styles format a record with no editors as "edited by ,"; the server removes the empty phrase.
- A relation is often recorded on one side only. The server also asks which records point at the work (the `relation.object` filter, which is case-sensitive, so the DOI is tried as held, in lower case and in upper case).
- Notice types come misspelt as well as spelt right ("retration"); counts merge them. Licences at `http` and `https` addresses are counted as one.
- A funder's "descendant work count" includes its own works.

## Citing

To cite the app, use the DOI [10.5281/zenodo.25474345](https://doi.org/10.5281/zenodo.25474345), which always resolves to the latest release; each release on [Zenodo](https://doi.org/10.5281/zenodo.25474345) also has a DOI of its own. GitHub's "Cite this repository" button gives the same record from [CITATION.cff](CITATION.cff).

## License

MIT; see [LICENSE](LICENSE). The bundled fonts (Fraunces, Inter, JetBrains Mono) are under the SIL Open Font License; see `ui/shared/fonts/`.
