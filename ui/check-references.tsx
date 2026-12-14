import { render } from "preact";
import { useState } from "preact/hooks";
import type { CheckedField, CheckedReference, CheckReferencesOutput, ReferenceVerdict } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CopyButton } from "./shared/components/CopyButton";
import { SelectionBar } from "./shared/components/SelectionBar";
import { UpdateLine } from "./shared/components/WorkCard";
import { LEVEL_CLASS, LEVEL_LABEL, formatNumber, sourceText } from "./shared/utils/format";
import { MAX_SELECTED, toggleSelected } from "./shared/utils/selection";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

const VERDICT: Record<ReferenceVerdict, { label: string; badge: string; card: string }> = {
  found: { label: "Found", badge: "status-good", card: "" },
  found_with_errors: { label: "Found with errors", badge: "status-warn", card: " check-errors" },
  not_found: { label: "Not found", badge: "status-bad", card: " check-missing" },
  unverifiable: { label: "Cannot verify", badge: "badge-quiet", card: "" },
};

const FIELD: Record<CheckedField, string> = {
  doi: "DOI", title: "Title", author: "Author", year: "Year", journal: "Journal", volume: "Volume", issue: "Issue", pages: "Pages",
};

type Show = "all" | "attention" | ReferenceVerdict;

const serious = (r: CheckedReference) => r.verdict.startsWith("found") && (r.work?.status === "retracted" || r.work?.status === "concern");
const needsLook = (r: CheckedReference) => r.verdict !== "found" || serious(r);

function CheckedItem({ r, selected, onToggle, full }: { r: CheckedReference; selected: boolean; onToggle?: () => void; full: boolean }) {
  const [bib, setBib] = useState(false);
  const v = VERDICT[r.verdict];
  const matched = r.verdict === "found" || r.verdict === "found_with_errors";
  const w = r.work;
  return (
    <li class={`reference-item check-item${v.card}${serious(r) ? ` reference-flagged reference-${w!.status}` : ""}${onToggle ? " card-selectable" : ""}${selected ? " card-selected" : ""}`}>
      {onToggle && <input type="checkbox" class="card-check" checked={selected} disabled={!selected && full} onChange={onToggle} aria-label={`Select reference ${r.index}`} />}
      <span class="reference-index">{r.index}</span>
      <div class="reference-body">
        <div class="metric-row check-head">
          <span class={`badge ${v.badge}`}>{v.label}</span>
          {matched && w?.status && <span class={`badge ${LEVEL_CLASS[w.status]}`}>{LEVEL_LABEL[w.status]}</span>}
          {r.key && <code class="check-key">{r.key}</code>}
          {r.agency && <span class="muted">registered with {r.agency}</span>}
        </div>
        <p class="reference-text">{r.text}</p>
        {w && (
          <div class={`check-match${matched ? "" : " check-nearest"}`}>
            <span class="check-match-label">{matched ? (r.found_by === "search" ? "Crossref, by search:" : "Crossref, by DOI:") : "Nearest in Crossref:"}</span>{" "}
            <a href={w.url} target="_blank" rel="noopener noreferrer" class="check-match-title">{w.title}</a>
            <span class="muted"> · {[w.authors[0]?.name ? `${w.authors[0].name}${w.author_count > 1 ? " et al." : ""}` : null, w.year, sourceText(w)].filter(Boolean).join(" · ")}</span>
            <span class="muted"> · </span>
            <code>{w.doi}</code>
          </div>
        )}
        {r.problems.length > 0 && (
          <ul class="problem-list">
            {r.problems.map((p, i) => (
              <li key={i}>
                <span class="problem-field">{FIELD[p.field]}</span> {p.note}
              </li>
            ))}
          </ul>
        )}
        {matched && serious(r) && w && (
          <ul class="status-list">
            {w.updates.filter((u) => u.level === w.status).map((u, i) => <UpdateLine key={i} u={u} />)}
          </ul>
        )}
        {r.notes.length > 0 && (
          <ul class="check-notes">
            {r.notes.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
        )}
        {r.bibtex && (
          <div class="metric-row check-actions">
            <button type="button" class="link-button text-link" aria-expanded={bib} onClick={() => setBib(!bib)}>
              {bib ? "Hide BibTeX" : "BibTeX from Crossref"}
            </button>
            <CopyButton text={r.bibtex} label="BibTeX" />
            {w?.full_text && (
              <a class="text-link" href={w.full_text.url} target="_blank" rel="noopener noreferrer" title={`Full text through your library, via ${w.full_text.via}`}>
                Full text
              </a>
            )}
          </div>
        )}
        {bib && r.bibtex && <pre class="file-preview">{r.bibtex}</pre>}
      </div>
    </li>
  );
}

function CheckView({ data, ctx }: { data: CheckReferencesOutput; ctx: ShellContext }) {
  const attention = data.references.filter(needsLook).length;
  const [show, setShow] = useState<Show>(attention > 0 && attention < data.references.length ? "attention" : "all");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  const [saved, setSaved] = useState<"idle" | "saved" | "failed">("idle");
  const c = data.counts;
  const shown = data.references.filter((r) => (show === "all" ? true : show === "attention" ? needsLook(r) : r.verdict === show));
  const matchedDois = (rs: CheckedReference[]) => rs.filter((r) => r.verdict.startsWith("found") && r.work).map((r) => r.work!.doi);
  const full = selected.size >= MAX_SELECTED;
  const options: [Show, string, number][] = [
    ["all", "All", data.references.length],
    ["attention", "Needs a look", attention],
    ["found", "Found", c.found],
    ["found_with_errors", "With errors", c.found_with_errors],
    ["not_found", "Not found", c.not_found],
    ["unverifiable", "Cannot verify", c.unverifiable],
  ];
  const saveBib = async () => {
    const ok = await ctx.download({ filename: "crossref-checked-references.bib", mimeType: "application/x-bibtex", text: data.bibtex });
    setSaved(ok ? "saved" : "failed");
  };
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{formatNumber(data.references.length)} reference{data.references.length === 1 ? "" : "s"} checked</h2>
        <p class="results-subtitle">Matched against Crossref by DOI, or by searching with the whole citation</p>
      </header>
      <section class="metrics-row">
        <span class="badge status-good">{formatNumber(c.found)} found</span>
        {c.found_with_errors > 0 && <span class="badge status-warn">{formatNumber(c.found_with_errors)} with errors</span>}
        {c.not_found > 0 && <span class="badge status-bad">{formatNumber(c.not_found)} not found</span>}
        {c.unverifiable > 0 && <span class="badge badge-quiet">{formatNumber(c.unverifiable)} cannot verify</span>}
        {data.flagged.retracted > 0 && <span class={`badge ${LEVEL_CLASS.retracted}`}>{formatNumber(data.flagged.retracted)} retracted</span>}
        {data.flagged.concern > 0 && <span class={`badge ${LEVEL_CLASS.concern}`}>{formatNumber(data.flagged.concern)} under concern</span>}
      </section>
      {c.not_found > 0 && (
        <p class="muted table-note">Not found does not prove a reference is invented: books, reports, web pages and many smaller publishers' works are not in Crossref.</p>
      )}
      {data.bibtex && (
        <div class="button-row">
          <button type="button" class="primary-button" onClick={saveBib}>
            {saved === "saved" ? "Saved" : "Download corrected BibTeX"}
          </button>
          <CopyButton text={data.bibtex} label="all BibTeX" />
        </div>
      )}
      {saved === "failed" && <div class="notice" role="status">The file could not be saved from here. Use "Copy all BibTeX" instead.</div>}
      <div class="sort-row" role="group" aria-label="Show">
        <span class="sort-label">Show</span>
        {options
          .filter(([key, , n]) => key === "all" || n > 0)
          .map(([key, label, n]) => (
            <button key={key} type="button" class={`copy-button${show === key ? " is-active" : ""}`} aria-pressed={show === key} onClick={() => setShow(key)}>
              {label} ({formatNumber(n)})
            </button>
          ))}
      </div>
      {matchedDois(data.references).length > 0 && (
        <SelectionBar pageIds={matchedDois(shown)} selected={selected} onChange={setSelected} ctx={ctx} selectLabel="Select shown" unselectLabel="Unselect shown" />
      )}
      {shown.length === 0 ? (
        <div class="empty-state">
          <p>None to show.</p>
        </div>
      ) : (
        <ol class="reference-list">
          {shown.map((r) => {
            const doi = r.verdict.startsWith("found") ? r.work?.doi : undefined;
            return (
              <CheckedItem
                key={r.index}
                r={r}
                selected={Boolean(doi && selected.has(doi))}
                onToggle={doi ? () => setSelected((s) => toggleSelected(s, doi)) : undefined}
                full={full}
              />
            );
          })}
        </ol>
      )}
    </div>
  );
}

render(
  <AppShell<CheckReferencesOutput> toolName="crossref_check_references">{(data, ctx) => <CheckView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
