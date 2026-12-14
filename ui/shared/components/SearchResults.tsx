import type { SearchOutput, SortKey } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { Pager } from "./Pager";
import { WorkList } from "./WorkList";
import { formatNumber } from "../utils/format";

const SORTS: { sort: SortKey; label: string }[] = [
  { sort: "relevance", label: "Relevance" },
  { sort: "published", label: "Newest" },
  { sort: "oldest", label: "Oldest" },
  { sort: "is-referenced-by-count", label: "Most cited" },
];

interface SearchResultsProps {
  data: SearchOutput;
  ctx: ShellContext;
  /** Re-runs the search with changed arguments: the view's own tool, or a loader's */
  onNavigate?: (changes: Record<string, unknown>) => void;
  busy: boolean;
  /** Inside another view: a smaller heading, and cards that do not open further panels */
  nested?: boolean;
  onClose?: () => void;
}

/** A page of works from any search, with its sort buttons and pager. */
export function SearchResults({ data, ctx, onNavigate, busy, nested, onClose }: SearchResultsProps) {
  const total = data.page.total;
  const flagged = data.works.filter((w) => w.status === "retracted" || w.status === "concern").length;
  return (
    <div class="results-container">
      <header class="results-header">
        <div class="split-row">
          <h2>
            {nested ? data.label : `${formatNumber(total)} work${total === 1 ? "" : "s"}`}
            {nested && <span class="muted"> · {formatNumber(total)}</span>}
          </h2>
          {onClose && (
            <button type="button" class="copy-button" onClick={onClose}>
              Close
            </button>
          )}
        </div>
        {!nested && data.label !== "Search" && <p class="results-subtitle">{data.label}</p>}
        {(data.query || data.filters.length > 0) && <p class="results-subtitle">{[data.query, ...data.filters].filter(Boolean).join(" · ")}</p>}
        {data.capped && <p class="results-subtitle">Crossref pages only to result 10,000: narrow the search to reach works past that.</p>}
      </header>
      {flagged > 0 && (
        <div class="notice notice-bad" role="note">
          {flagged === 1 ? "One work on this page is" : `${flagged} works on this page are`} retracted or under an expression of concern.
        </div>
      )}
      {onNavigate && data.works.length > 1 && (
        <div class="sort-row" role="group" aria-label="Order">
          <span class="sort-label">Order</span>
          {SORTS.filter((s) => s.sort !== "relevance" || data.query).map((s) => (
            <button
              key={s.sort}
              type="button"
              class={`copy-button${data.sort === s.sort ? " is-active" : ""}`}
              aria-pressed={data.sort === s.sort}
              disabled={busy}
              onClick={() => onNavigate({ sort: s.sort, offset: 0 })}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      <WorkList works={data.works} ctx={ctx} nested={nested} start={data.page.offset + 1} emptyMessage={data.page.offset > 0 ? "No works on this page." : "No works found."}>
        <Pager page={data.page} onNavigate={onNavigate} busy={busy} />
      </WorkList>
    </div>
  );
}
