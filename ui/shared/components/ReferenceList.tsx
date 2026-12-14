import { useState } from "preact/hooks";
import type { ReferenceOutput, ReferencesOutput } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { MetricBadge } from "./MetricBadge";
import { SelectionBar } from "./SelectionBar";
import { UpdateLine } from "./WorkCard";
import { LEVEL_CLASS, LEVEL_LABEL, formatNumber } from "../utils/format";
import { MAX_SELECTED, toggleSelected } from "../utils/selection";

type Show = "all" | "problems" | "doi";

const isProblem = (r: ReferenceOutput) => r.work?.status === "retracted" || r.work?.status === "concern";

function ReferenceItem({ r, checked, selected, onToggle, full }: { r: ReferenceOutput; checked: boolean; selected: boolean; onToggle?: () => void; full: boolean }) {
  const w = r.work;
  const serious = isProblem(r);
  return (
    <li class={`reference-item${onToggle ? " card-selectable" : ""}${selected ? " card-selected" : ""}${serious ? ` reference-flagged reference-${w!.status}` : ""}`}>
      {onToggle && (
        <input type="checkbox" class="card-check" checked={selected} disabled={!selected && full} onChange={onToggle} aria-label={`Select reference ${r.index}`} />
      )}
      <span class="reference-index">{r.index}</span>
      <div class="reference-body">
        <p class="reference-text">{r.text}</p>
        <div class="metric-row reference-facts">
          {w?.status && <span class={`badge ${LEVEL_CLASS[w.status]}`}>{LEVEL_LABEL[w.status]}</span>}
          {r.doi ? (
            <a class="text-link" href={`https://doi.org/${r.doi}`} target="_blank" rel="noopener noreferrer">
              {r.doi}
            </a>
          ) : (
            <span class="muted">No DOI</span>
          )}
          {r.doi && r.doi_asserted_by === "crossref" && <span class="muted" title="The publisher deposited the citation without a DOI; Crossref matched it">matched by Crossref</span>}
          {checked && r.doi && !w && <span class="muted">not in Crossref</span>}
          {w?.full_text && (
            <a class="text-link" href={w.full_text.url} target="_blank" rel="noopener noreferrer" title={`Full text through your library, via ${w.full_text.via}`}>
              Full text
            </a>
          )}
        </div>
        {serious && w && (
          <ul class="status-list">
            {w.updates.filter((u) => u.level === w.status).map((u, i) => <UpdateLine key={i} u={u} />)}
          </ul>
        )}
      </div>
    </li>
  );
}

interface ReferenceListProps {
  data: ReferencesOutput;
  ctx: ShellContext;
  /** Inside a card: a smaller heading and a Close button */
  nested?: boolean;
  onClose?: () => void;
}

/** A work's reference list, each cited work checked for retractions, with the problems easy to pick out. */
export function ReferenceList({ data, ctx, nested, onClose }: ReferenceListProps) {
  const problems = data.references.filter(isProblem).length;
  const [show, setShow] = useState<Show>(problems > 0 ? "problems" : "all");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  const shown = data.references.filter((r) => (show === "problems" ? isProblem(r) : show === "doi" ? Boolean(r.doi) : true));
  const full = selected.size >= MAX_SELECTED;
  const f = data.flagged;
  return (
    <div class="results-container">
      <header class="results-header">
        <div class="split-row">
          <h2>{nested ? "References" : `References of ${data.work.title}`}</h2>
          {onClose && (
            <button type="button" class="copy-button" onClick={onClose}>
              Close
            </button>
          )}
        </div>
        {!nested && (
          <p class="results-subtitle">
            {[data.work.authors, data.work.year, data.work.container].filter(Boolean).join(" · ")} ·{" "}
            <a href={`https://doi.org/${data.work.doi}`} target="_blank" rel="noopener noreferrer">{data.work.doi}</a>
          </p>
        )}
      </header>

      {data.references.length === 0 ? (
        <div class="empty-state">
          <p>The publisher has not deposited an open reference list with Crossref.</p>
        </div>
      ) : (
        <>
          <section class="metrics-row">
            <MetricBadge label="References" value={data.references.length} />
            <MetricBadge label="With a DOI" value={data.with_doi} />
            {data.checked && f.retracted > 0 && <span class={`badge ${LEVEL_CLASS.retracted}`}>{formatNumber(f.retracted)} retracted</span>}
            {data.checked && f.concern > 0 && <span class={`badge ${LEVEL_CLASS.concern}`}>{formatNumber(f.concern)} under concern</span>}
            {data.checked && f.corrected > 0 && <span class="badge badge-quiet">{formatNumber(f.corrected)} corrected</span>}
            {data.checked && data.not_in_crossref > 0 && <span class="badge badge-quiet" title="Registered with another agency, or mistyped">{formatNumber(data.not_in_crossref)} not in Crossref</span>}
          </section>
          {data.checked ? (
            problems === 0 && <p class="muted table-note">No cited work with a Crossref DOI is retracted or under an expression of concern, as far as Crossref records. Not every publisher records notices.</p>
          ) : (
            data.with_doi > 0 && <p class="muted table-note">The cited works were not checked for retractions.</p>
          )}
          <div class="sort-row" role="group" aria-label="Show">
            <span class="sort-label">Show</span>
            {(
              [
                ["all", `All ${data.references.length}`],
                ...(problems > 0 ? ([["problems", `Retracted or concern (${problems})`]] as const) : []),
                ["doi", `With a DOI (${data.with_doi})`],
              ] as [Show, string][]
            ).map(([key, label]) => (
              <button key={key} type="button" class={`copy-button${show === key ? " is-active" : ""}`} aria-pressed={show === key} onClick={() => setShow(key)}>
                {label}
              </button>
            ))}
          </div>
          {data.with_doi > 0 && (
            <SelectionBar
              pageIds={shown.map((r) => r.doi ?? "").filter(Boolean)}
              selected={selected}
              onChange={setSelected}
              ctx={ctx}
              selectLabel="Select shown"
              unselectLabel="Unselect shown"
            />
          )}
          <ol class="reference-list">
            {shown.map((r) => (
              <ReferenceItem
                key={r.index}
                r={r}
                checked={data.checked}
                selected={Boolean(r.doi && selected.has(r.doi))}
                onToggle={r.doi ? () => setSelected((s) => toggleSelected(s, r.doi!)) : undefined}
                full={full}
              />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
