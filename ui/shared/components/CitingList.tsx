import { useState } from "preact/hooks";
import type { CitingItem, CitingPeriod, CitingWorksOutput } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { YearChart } from "./Charts";
import { Pager } from "./Pager";
import { SelectionBar } from "./SelectionBar";
import { WorkCard } from "./WorkCard";
import { formatNumber } from "../utils/format";
import { MAX_SELECTED, toggleSelected } from "../utils/selection";

interface CitingListProps {
  data: CitingWorksOutput;
  ctx: ShellContext;
  /** Fetches again with some arguments changed: period, sort or offset */
  onNavigate?: (changes: Record<string, unknown>) => void;
  busy?: boolean;
  /** Shown under a work card: no heading of its own, and the cards do not open further lists */
  nested?: boolean;
  onClose?: () => void;
}

const PERIOD_LABEL: Record<CitingPeriod, string> = { before: "Before", after: "After", unclear: "Too close to tell" };

/** Whether this installation lists citing works; the server writes it on the page. */
export function citingWorksOn(): boolean {
  return typeof document === "undefined" || document.documentElement.dataset.citingWorks !== "off";
}

function PeriodBadge({ period, what }: { period: CitingPeriod | null; what: string }) {
  if (!period) return null;
  if (period === "after") return <span class="badge status-bad">Cited after the {what}</span>;
  if (period === "before") return <span class="badge badge-quiet">Cited before the {what}</span>;
  return <span class="badge badge-quiet" title={`Dated only to the ${what}'s year or month`}>Too close to tell</span>;
}

/** A citing work with no Crossref record: its identifier and date. */
function PlainItem({ item }: { item: CitingItem }) {
  const pmid = item.ids.find((id) => id.startsWith("pmid:"));
  const link = item.doi
    ? { href: `https://doi.org/${item.doi}`, text: item.doi }
    : pmid
      ? { href: `https://pubmed.ncbi.nlm.nih.gov/${pmid.slice(5)}/`, text: `PubMed ${pmid.slice(5)}` }
      : null;
  return (
    <div class="related-plain">
      {link ? (
        <a class="external-link" href={link.href} target="_blank" rel="noopener noreferrer">{link.text}</a>
      ) : (
        <code>{item.ids[0] ?? "no identifier"}</code>
      )}
      <span class="muted">
        {item.date ? ` · ${item.date}` : ""} · {item.doi ? "no Crossref record (another agency's DOI)" : "no DOI"}
      </span>
    </div>
  );
}

export function CitingList({ data, ctx, onNavigate, busy, nested, onClose }: CitingListProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  const n = data.notice;
  const what = n?.level === "retracted" ? "retraction" : "expression of concern";
  const withWork = data.citing.filter((c) => c.work);
  const full = selected.size >= MAX_SELECTED;
  const periods: ["all" | CitingPeriod, string, number][] = n
    ? [
        ["all", "All", data.total],
        ["after", "After", n.after],
        ["before", "Before", n.before],
        ["unclear", "Too close to tell", n.unclear],
      ]
    : [];
  return (
    <div class="results-container">
      <header class="results-header">
        <div class="split-row">
          <h2>
            {nested ? (
              "Citing works"
            ) : (
              <>
                Citing:{" "}
                <a href={data.work.url} target="_blank" rel="noopener noreferrer">{data.work.title}</a>
              </>
            )}
          </h2>
          {onClose && (
            <button type="button" class="copy-button" onClick={onClose}>
              Close
            </button>
          )}
        </div>
        <p class="results-subtitle">
          {formatNumber(data.total)} listed by OpenCitations · Crossref counts {formatNumber(data.crossref_count)}
        </p>
      </header>

      {data.total === 0 ? (
        <div class="empty-state">
          <p>OpenCitations lists no works citing this one. It reads the references deposited openly, so works whose references are closed are missing.</p>
        </div>
      ) : (
        <>
          {!nested && (
            <section class="metrics-row">
              <span class="badge badge-metric"><span class="metric-label">With a DOI</span>{formatNumber(data.with_doi)}</span>
              {data.self_author > 0 && <span class="badge badge-quiet">{formatNumber(data.self_author)} share an author</span>}
              {data.self_journal > 0 && <span class="badge badge-quiet">{formatNumber(data.self_journal)} in the same journal</span>}
            </section>
          )}

          {n && (
            <section class="chart-container citing-notice">
              <p class="citing-notice-head">
                <span class={`badge ${n.level === "retracted" ? "status-bad" : "status-warn"}`}>{n.level === "retracted" ? "Retracted" : "Expression of concern"}</span>{" "}
                <strong>{n.label}</strong>, {n.date}
                {n.doi && (
                  <>
                    {" "}· notice{" "}
                    <a class="external-link" href={`https://doi.org/${n.doi}`} target="_blank" rel="noopener noreferrer">{n.doi}</a>
                  </>
                )}
              </p>
              <p class="citing-split">
                <span><strong>{formatNumber(n.after)}</strong> published after it</span>
                <span><strong>{formatNumber(n.a_year_on)}</strong> a year or more after</span>
                <span><strong>{formatNumber(n.before)}</strong> before</span>
                {n.unclear > 0 && <span><strong>{formatNumber(n.unclear)}</strong> too close to tell</span>}
                {n.undated > 0 && <span><strong>{formatNumber(n.undated)}</strong> undated</span>}
              </p>
              <p class="muted table-note">
                Works published soon after the {what} were often written before it, so "a year or more after" is the fairer count. Some cite the work to discuss the {what}.
              </p>
            </section>
          )}

          {!nested && data.by_year.length > 1 && (
            <section class="chart-section">
              <h3>Citing works by year</h3>
              <YearChart
                values={data.by_year}
                unit="citing works"
                mark={n ? { year: n.date.slice(0, 4), label: `${n.level === "retracted" ? "Retracted" : "Concern"} ${n.date.slice(0, 4)}` } : undefined}
              />
            </section>
          )}

          {onNavigate && (
            <div class="sort-row" role="group" aria-label="Show and sort">
              {periods.length > 0 && <span class="sort-label">Show</span>}
              {periods
                .filter(([key, , count]) => count > 0 || key === data.period)
                .map(([key, label, count]) => (
                  <button key={key} type="button" class={`copy-button${data.period === key ? " is-active" : ""}`} aria-pressed={data.period === key} disabled={busy} onClick={() => onNavigate({ period: key, offset: 0 })}>
                    {label} ({formatNumber(count)})
                  </button>
                ))}
              <span class="sort-label">Sort</span>
              {(["newest", "oldest"] as const).map((sort) => (
                <button key={sort} type="button" class={`copy-button${data.sort === sort ? " is-active" : ""}`} aria-pressed={data.sort === sort} disabled={busy} onClick={() => onNavigate({ sort, offset: 0 })}>
                  {sort === "newest" ? "Newest" : "Oldest"}
                </button>
              ))}
            </div>
          )}

          {withWork.length > 0 && <SelectionBar pageIds={withWork.map((c) => c.work!.doi)} selected={selected} onChange={setSelected} ctx={ctx} />}
          <ol class="results-list numbered-list" start={data.page.offset + 1}>
            {data.citing.map((c, i) => (
              <li key={`${c.doi ?? c.ids[0] ?? ""}-${i}`} class="numbered-item">
                {c.work ? (
                  <WorkCard
                    work={c.work}
                    ctx={nested ? undefined : ctx}
                    selected={selected.has(c.work.doi)}
                    onToggle={() => setSelected((s) => toggleSelected(s, c.work!.doi))}
                    selectionFull={full}
                    marks={
                      <>
                        <PeriodBadge period={c.period} what={what} />
                        {c.author_self && <span class="badge badge-quiet" title="The citing and cited works share an author">Self-citation</span>}
                      </>
                    }
                  />
                ) : (
                  <PlainItem item={c} />
                )}
              </li>
            ))}
          </ol>
          <Pager page={data.page} onNavigate={onNavigate} busy={busy} />
        </>
      )}
      <p class="muted table-note">
        Citing works from{" "}
        <a class="text-link" href="https://opencitations.net/" target="_blank" rel="noopener noreferrer">OpenCitations</a>
        , dated by the citing work's publication.
      </p>
    </div>
  );
}
