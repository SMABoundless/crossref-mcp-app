import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { CitingWorksOutput, DoiLookupOutput, ReferencesOutput, UpdateOutput, WorkOutput } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { MetricBadge } from "./MetricBadge";
// A card can open the work's references, citing works or full record, and those show cards: the components refer to each other on purpose
import { CitingList, citingWorksOn } from "./CitingList";
import { ReferenceList } from "./ReferenceList";
import { WorkDetail } from "./WorkDetail";
import { LEVEL_CLASS, LEVEL_LABEL, formatAuthors, sourceText, sourcesText } from "../utils/format";
import { useLoader } from "../utils/loader";

/** One notice, in a sentence: "Retraction, 2021-12-15, recorded by Retraction Watch. Notice: 10.x/y" */
export function UpdateLine({ u, about }: { u: UpdateOutput; about?: boolean }) {
  return (
    <li>
      <strong>{u.label}</strong>
      {u.date && <>, {u.date}</>}
      {u.sources.length > 0 && <span class="muted"> · recorded by {sourcesText(u.sources)}</span>}
      {u.doi && (
        <>
          {" · "}
          {about ? "about " : "notice "}
          <a href={`https://doi.org/${u.doi}`} target="_blank" rel="noopener noreferrer">{u.doi}</a>
        </>
      )}
    </li>
  );
}

/**
 * The band at the top of a work that has been retracted or is under an
 * expression of concern, or that is itself such a notice. Corrections are
 * listed more quietly.
 */
export function StatusNote({ work, compact }: { work: Pick<WorkOutput, "status" | "updates" | "update_to">; compact?: boolean }) {
  const serious = work.status === "retracted" || work.status === "concern";
  if (!serious && work.updates.length === 0 && work.update_to.length === 0) return null;
  if (!serious && compact) return null;
  return (
    <div class={`status-note${serious ? ` status-note-${work.status}` : ""}`} role={serious ? "note" : undefined}>
      {serious && <p class="status-head">{work.status === "retracted" ? "This work has been retracted" : "This work is under an expression of concern"}</p>}
      {work.updates.length > 0 && (
        <ul class="status-list">
          {work.updates.map((u, i) => <UpdateLine key={i} u={u} />)}
        </ul>
      )}
      {work.update_to.length > 0 && (
        <>
          <p class="status-head status-head-quiet">This record is itself a notice</p>
          <ul class="status-list">
            {work.update_to.map((u, i) => <UpdateLine key={i} u={u} about />)}
          </ul>
        </>
      )}
    </div>
  );
}

interface WorkCardProps {
  work: WorkOutput;
  /** Whether the work is ticked for export. The checkbox shows only when onToggle is given. */
  selected?: boolean;
  onToggle?: () => void;
  selectionFull?: boolean;
  /** Badges placed first in the row of facts */
  marks?: ComponentChildren;
  /** Given when the card may open the work's record and references in place */
  ctx?: ShellContext;
}

type Panel = "details" | "references" | "citing";

export function WorkCard({ work, selected, onToggle, selectionFull, marks, ctx }: WorkCardProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const detail = useLoader<DoiLookupOutput>(ctx, "crossref_doi_lookup");
  const refs = useLoader<ReferencesOutput>(ctx, "crossref_references");
  const citing = useLoader<CitingWorksOutput>(ctx, "crossref_citing_works");
  const can = Boolean(ctx?.callTool);
  const open = (which: Panel) => {
    if (panel === which) {
      setPanel(null);
      return;
    }
    setPanel(which);
    if (which === "details" && !detail.data) void detail.load({ doi: work.doi });
    if (which === "references" && !refs.data) void refs.load({ doi: work.doi });
    if (which === "citing" && !citing.data) void citing.load({ doi: work.doi, rows: 10 });
  };
  const source = sourceText(work);
  const minor = work.status === "corrected" || work.status === "updated";
  return (
    <div class={`card${onToggle ? " card-selectable" : ""}${selected ? " card-selected" : ""}${work.status === "retracted" ? " card-retracted" : ""}`}>
      {onToggle && (
        <input
          type="checkbox"
          class="card-check"
          checked={Boolean(selected)}
          disabled={!selected && selectionFull}
          onChange={onToggle}
          aria-label={`Select: ${work.title}`}
        />
      )}
      {(work.status === "retracted" || work.status === "concern") && (
        <span class={`badge status-badge ${LEVEL_CLASS[work.status]}`}>{LEVEL_LABEL[work.status]}</span>
      )}
      <div class="card-title">
        <a href={work.url} target="_blank" rel="noopener noreferrer" title={`doi.org/${work.doi}`}>
          {work.title}
          {work.subtitle && <span class="card-subtitle">: {work.subtitle}</span>}
        </a>
      </div>
      <div class="card-meta">
        {formatAuthors(work)}
        {work.year != null && <> &middot; {work.year}</>}
        {source && <> &middot; {source}</>}
      </div>
      <div class="metric-row">
        {marks}
        <span class="badge type-badge">{work.type_label}</span>
        <MetricBadge
          label="Cited by"
          value={work.cited_by}
          onClick={can && citingWorksOn() && work.cited_by > 0 ? () => open("citing") : undefined}
          open={panel === "citing"}
          title={can && citingWorksOn() ? "Crossref's count. Press to list the citing works, from OpenCitations" : "Crossref works that cite this one (Crossref does not list them)"}
        />
        {work.references_count > 0 && (
          <MetricBadge
            label="References"
            value={work.references_count}
            onClick={can ? () => open("references") : undefined}
            open={panel === "references"}
            title={can ? "Show the reference list, with each cited work checked for retractions" : undefined}
          />
        )}
        {minor && <span class={`badge ${LEVEL_CLASS[work.status!]}`}>{LEVEL_LABEL[work.status!]}</span>}
        {work.update_to.length > 0 && <span class="badge badge-quiet">Notice: {work.update_to[0].label.toLowerCase()}</span>}
        {work.open_licence && <span class="badge badge-green" title="An open licence on the published version">{work.open_licence}</span>}
        {work.full_text && (
          <a class="text-link" href={work.full_text.url} target="_blank" rel="noopener noreferrer" title={`Full text through your library, via ${work.full_text.via}`}>
            Full text
          </a>
        )}
        <a class="text-link" href={work.url} target="_blank" rel="noopener noreferrer" title={work.doi}>
          DOI
        </a>
        {can && (
          <button type="button" class={`link-button text-link${panel === "details" ? " is-open" : ""}`} aria-expanded={panel === "details"} onClick={() => open("details")}>
            {panel === "details" ? "Hide record" : "Full record"}
          </button>
        )}
      </div>
      {(work.status === "retracted" || work.status === "concern") && (
        <ul class="status-list status-list-card">
          {work.updates.filter((u) => u.level === work.status).slice(0, 3).map((u, i) => <UpdateLine key={i} u={u} />)}
        </ul>
      )}
      {work.abstract && (
        <details class="expandable">
          <summary>Abstract</summary>
          <p class="card-abstract">
            {work.abstract}
            {work.abstract_truncated && <span class="muted"> (cut short here; the full record and exports carry all of it)</span>}
          </p>
        </details>
      )}
      {panel && ctx && (
        <div class="inline-panel">
          {panel === "details" && (
            <>
              {detail.loading && <p class="muted" role="status">Fetching the full record…</p>}
              {detail.error && <div class="notice" role="alert">The record could not be fetched: {detail.error}</div>}
              {detail.data?.kind === "work" && <WorkDetail data={detail.data} ctx={ctx} nested />}
            </>
          )}
          {panel === "citing" && (
            <>
              {citing.loading && !citing.data && <p class="muted" role="status">Fetching the citing works from OpenCitations…</p>}
              {citing.error && <div class="notice" role="alert">The citing works could not be fetched: {citing.error}</div>}
              {citing.data && <CitingList data={citing.data} ctx={ctx} nested busy={citing.loading} onNavigate={(c) => void citing.load(c, true)} onClose={() => setPanel(null)} />}
            </>
          )}
          {panel === "references" && (
            <>
              {refs.loading && <p class="muted" role="status">Fetching the references and checking each cited work…</p>}
              {refs.error && <div class="notice" role="alert">The references could not be fetched: {refs.error}</div>}
              {refs.data && <ReferenceList data={refs.data} ctx={ctx} nested onClose={() => setPanel(null)} />}
            </>
          )}
        </div>
      )}
    </div>
  );
}
