import { render } from "preact";
import { useState } from "preact/hooks";
import type { FunderRecordOutput, FunderSearchOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CopyButton } from "./shared/components/CopyButton";
import { SearchResults } from "./shared/components/SearchResults";
import { formatNumber } from "./shared/utils/format";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

/** Other names shown before "and more" */
const ALT_NAMES = 6;

function FunderCard({ f, ctx }: { f: FunderRecordOutput; ctx: ShellContext }) {
  const [open, setOpen] = useState(false);
  const works = useLoader<SearchOutput>(ctx, "crossref_search");
  const toggle = () => {
    setOpen(!open);
    if (!open && !works.data) void works.load({ funder: f.id, count: 10, sort: "published" });
  };
  return (
    <div class="card">
      <div class="card-title">
        <a href={`https://doi.org/${f.doi}`} target="_blank" rel="noopener noreferrer" title="The funder in the Crossref Funder Registry">
          {f.name}
        </a>
      </div>
      <div class="card-meta">
        {f.location ?? "Country not recorded"} · ID <code>{f.id}</code>
      </div>
      {f.alt_names.length > 0 && (
        <p class="card-meta">
          Also: {f.alt_names.slice(0, ALT_NAMES).join("; ")}
          {f.alt_names.length > ALT_NAMES && <span class="muted"> and {f.alt_names.length - ALT_NAMES} more</span>}
        </p>
      )}
      {(f.replaced_by.length > 0 || f.replaces.length > 0) && (
        <p class="card-meta">
          {f.replaced_by.length > 0 && <span class="badge status-warn">Replaced by {f.replaced_by.join(", ")}</span>}
          {f.replaces.length > 0 && <span class="muted"> Replaces {f.replaces.join(", ")}</span>}
        </p>
      )}
      <div class="metric-row">
        {ctx.callTool && (
          <button type="button" class={`badge badge-metric badge-button${open ? " is-open" : ""}`} aria-expanded={open} onClick={toggle}>
            <span class="metric-label">Funded works</span>
            {works.data ? formatNumber(works.data.page.total) : "Show"}
            <span class="badge-caret" aria-hidden="true">▾</span>
          </button>
        )}
        <CopyButton text={f.id} label="ID" />
      </div>
      {open && (
        <div class="inline-panel">
          {works.loading && !works.data && <p class="muted" role="status">Fetching the works this funder paid for…</p>}
          {works.error && <div class="notice" role="alert">The works could not be fetched: {works.error}</div>}
          {works.data && (
            <SearchResults data={works.data} ctx={ctx} nested busy={works.loading} onNavigate={(c) => void works.load(c, true)} onClose={() => setOpen(false)} />
          )}
        </div>
      )}
    </div>
  );
}

render(
  <AppShell<FunderSearchOutput> toolName="crossref_funder_search">
    {(data, ctx) => (
      <div class="results-container">
        <header class="results-header">
          <h2>{formatNumber(data.total)} funder{data.total === 1 ? "" : "s"}</h2>
          <p class="results-subtitle">
            “{data.query}” · {data.order === "names" ? "exact names first" : "in Crossref's order"} · works are those whose publishers recorded the funder
          </p>
        </header>
        {data.funders.length === 0 ? (
          <div class="empty-state">
            <p>No funders found.</p>
          </div>
        ) : (
          <ol class="results-list numbered-list">
            {data.funders.map((f) => (
              <li key={f.id} class="numbered-item">
                <FunderCard f={f} ctx={ctx} />
              </li>
            ))}
          </ol>
        )}
      </div>
    )}
  </AppShell>,
  document.getElementById("app")!
);
