import { useState } from "preact/hooks";
import type { DoiLookupOutput, ExportOutput, ReferencesOutput, WorkDetailOutput } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { CitationBox } from "./Citation";
import { CopyButton } from "./CopyButton";
import { MetricBadge } from "./MetricBadge";
import { ReferenceList } from "./ReferenceList";
import { StatusNote } from "./WorkCard";
import { formatNumber, sourceText } from "../utils/format";
import { useLoader } from "../utils/loader";

const FORMATS = [
  { format: "ris", label: "RIS", tool: "crossref_export_ris" },
  { format: "bibtex", label: "BibTeX", tool: "crossref_export_bibtex" },
] as const;

/** Buttons that save this one work as a citation file. */
export function ExportButtons({ doi, ctx }: { doi: string; ctx: ShellContext }) {
  const [state, setState] = useState<{ working: string | null; note: string | null; file: ExportOutput | null }>({ working: null, note: null, file: null });
  const callTool = ctx.callTool;
  if (!callTool) return null;
  const save = async (tool: string, label: string) => {
    setState({ working: label, note: null, file: null });
    const result = await callTool<ExportOutput>(tool, { dois: [doi], include_file: false });
    if (!result.data || result.data.records === 0) {
      setState({ working: null, note: `The export failed: ${result.error ?? "it came back empty."}`, file: null });
      return;
    }
    const file = result.data;
    const saved = await ctx.download({ filename: file.filename, mimeType: file.mime_type, text: file.content });
    setState({ working: null, note: saved ? `Saved as ${file.filename}.` : `The ${label} file could not be saved from here. Copy its text instead.`, file: saved ? null : file });
  };
  return (
    <>
      <div class="button-row">
        {FORMATS.map(({ tool, label }) => (
          <button key={tool} type="button" class="export-button" disabled={state.working !== null} onClick={() => save(tool, label)}>
            {state.working === label ? "Exporting…" : `Export ${label}`}
          </button>
        ))}
      </div>
      {state.note && (
        <p class="muted" role="status">
          {state.note} {state.file && <CopyButton text={state.file.content} label="file text" />}
        </p>
      )}
    </>
  );
}

function Fact({ label, children }: { label: string; children: preact.ComponentChildren }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

const ext = (url: string, text?: string) => (
  <a href={url} target="_blank" rel="noopener noreferrer" class="external-link">{text ?? url}</a>
);

/** Everything Crossref holds about one work. */
export function WorkDetail({ data, ctx, nested }: { data: Extract<DoiLookupOutput, { kind: "work" }>; ctx: ShellContext; nested?: boolean }) {
  const w: WorkDetailOutput = data.work;
  const [refsOpen, setRefsOpen] = useState(false);
  const refs = useLoader<ReferencesOutput>(ctx, "crossref_references");
  const toggleRefs = () => {
    setRefsOpen(!refsOpen);
    if (!refsOpen && !refs.data) void refs.load({ doi: w.doi });
  };
  const source = sourceText(w);
  const affiliated = w.authors.some((a) => a.affiliations.length > 0 || a.orcid);
  const dates = [
    w.dates.online && ["Online", w.dates.online],
    w.dates.print && ["Print", w.dates.print],
    !w.dates.online && !w.dates.print && w.date && ["Published", w.date],
    w.dates.approved && ["Approved", w.dates.approved],
    w.dates.created && ["DOI registered", w.dates.created],
  ].filter(Boolean) as [string, string][];
  return (
    <div class={nested ? "detail nested-detail" : "detail"}>
      {data.notices.map((n, i) => (
        <div key={i} class="notice" role="status">{n}</div>
      ))}
      {!nested && (
        <header class="header-section">
          <h1 class="detail-title">
            {w.title}
            {w.subtitle && <span class="detail-year">: {w.subtitle}</span>}
          </h1>
          <p class="results-subtitle">
            {[w.type_label, w.year, source].filter(Boolean).join(" · ")}
          </p>
        </header>
      )}
      <StatusNote work={w} />

      <section class="metrics-row">
        <MetricBadge label="Cited by" value={w.cited_by} title="Crossref works that cite this one (Crossref does not list them)" />
        {w.references_count > 0 && (
          <MetricBadge
            label="References"
            value={w.references_count}
            onClick={ctx.callTool && !nested ? toggleRefs : undefined}
            open={refsOpen}
            title="Show the reference list, with each cited work checked for retractions"
          />
        )}
        {w.open_licence && <span class="badge badge-green">{w.open_licence}</span>}
        {w.full_text && (
          <a class="text-link" href={w.full_text.url} target="_blank" rel="noopener noreferrer" title={`Full text through your library, via ${w.full_text.via}`}>
            Full text
          </a>
        )}
      </section>
      {refsOpen && (
        <div class="inline-panel">
          {refs.loading && <p class="muted" role="status">Fetching the references and checking each cited work…</p>}
          {refs.error && <div class="notice" role="alert">The references could not be fetched: {refs.error}</div>}
          {refs.data && <ReferenceList data={refs.data} ctx={ctx} nested onClose={() => setRefsOpen(false)} />}
        </div>
      )}

      {w.authors.length > 0 && (
        <section class="detail-section">
          <h3>Authors ({formatNumber(w.author_count)})</h3>
          {affiliated ? (
            <ul class="plain-list author-list">
              {w.authors.map((a, i) => (
                <li key={i}>
                  <span class="author-name">{a.name}</span>
                  {a.orcid && <> {ext(a.orcid, "ORCID")}</>}
                  {a.affiliations.length > 0 && <span class="author-affiliation">{a.affiliations.join("; ")}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p class="author-line">{w.authors.map((a) => a.name).join(", ")}</p>
          )}
        </section>
      )}

      <section class="detail-section">
        <h3>Record</h3>
        <dl class="detail-facts">
          <Fact label="DOI">
            {ext(w.url, w.doi)} <CopyButton text={w.doi} />
          </Fact>
          {source && <Fact label="Published in">{source}</Fact>}
          {w.event && w.event !== w.container && <Fact label="Event">{w.event}</Fact>}
          {w.editors.length > 0 && <Fact label="Editors">{w.editors.join(", ")}</Fact>}
          {w.publisher && <Fact label="Publisher">{w.publisher}{w.member && <span class="muted"> · Crossref member {w.member}</span>}</Fact>}
          {dates.map(([label, value]) => <Fact key={label} label={label}>{value}</Fact>)}
          {w.issn.length > 0 && <Fact label="ISSN">{w.issn.join(", ")}</Fact>}
          {w.isbn.length > 0 && <Fact label="ISBN">{w.isbn.join(", ")}</Fact>}
          {w.subjects.length > 0 && <Fact label="Subjects">{w.subjects.join(", ")}</Fact>}
          {w.clinical_trials.length > 0 && <Fact label="Clinical trials">{w.clinical_trials.join(", ")}</Fact>}
          {w.alternative_ids.length > 0 && <Fact label="Publisher IDs">{w.alternative_ids.join(", ")}</Fact>}
        </dl>
      </section>

      {w.relations.length > 0 && (
        <section class="detail-section">
          <h3>Related</h3>
          <dl class="detail-facts">
            {w.relations.map((g) => (
              <Fact key={g.type} label={g.label}>
                {g.items.slice(0, 12).map((it, i) => (
                  <span key={i}>
                    {i > 0 && "; "}
                    {it.url ? ext(it.url, it.id_type === "doi" ? it.id : it.url) : it.id}
                  </span>
                ))}
                {g.items.length > 12 && <span class="muted"> and {g.items.length - 12} more</span>}
              </Fact>
            ))}
          </dl>
        </section>
      )}

      {w.funders.length > 0 && (
        <section class="detail-section">
          <h3>Funding</h3>
          <ul class="plain-list">
            {w.funders.map((f, i) => (
              <li key={i}>
                <span class="author-name">{f.name}</span>
                {f.id && <span class="muted"> · {f.id}</span>}
                {f.awards.length > 0 && <span class="author-affiliation">Awards: {f.awards.join(", ")}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {w.licences.length > 0 && (
        <section class="detail-section">
          <h3>Licences</h3>
          <ul class="plain-list">
            {w.licences.map((l, i) => (
              <li key={i}>
                {ext(l.url, l.label ?? l.url)}
                <span class="muted">
                  {l.version && ` · ${l.version === "vor" ? "published version" : l.version === "am" ? "accepted manuscript" : l.version === "tdm" ? "text and data mining" : l.version}`}
                  {l.start && ` · from ${l.start}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {w.abstract && (
        <section class="detail-section">
          <h3>Abstract</h3>
          <p class="abstract-text">{w.abstract}</p>
        </section>
      )}

      <section class="detail-section">
        <h3>Cite and export</h3>
        <CitationBox doi={w.doi} ctx={ctx} />
        <ExportButtons doi={w.doi} ctx={ctx} />
      </section>
    </div>
  );
}
