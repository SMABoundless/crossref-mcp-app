import { render } from "preact";
import { useState } from "preact/hooks";
import type { FunderProfileOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { BarList, YearChart } from "./shared/components/Charts";
import { CopyButton } from "./shared/components/CopyButton";
import { MetricBadge } from "./shared/components/MetricBadge";
import { SearchResults } from "./shared/components/SearchResults";
import { WorkList } from "./shared/components/WorkList";
import { formatNumber } from "./shared/utils/format";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

/** Other names listed before "and N more" */
const NAMES = 6;

function FunderView({ data, ctx }: { data: FunderProfileOutput; ctx: ShellContext }) {
  const f = data.funder;
  const [open, setOpen] = useState(false);
  const works = useLoader<SearchOutput>(ctx, "crossref_search");
  const all = () => {
    setOpen(!open);
    if (!open && !works.data) void works.load({ funder: f.id, ...(data.award ? { award_number: data.award } : {}), count: 25, sort: "published" });
  };
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{f.name}</h2>
        <p class="results-subtitle">
          {[f.location, `Funder Registry ID ${f.id}`].filter(Boolean).join(" · ")} ·{" "}
          <a href={data.uri} target="_blank" rel="noopener noreferrer">{data.uri.replace(/^https?:\/\//, "")}</a> <CopyButton text={f.id} label="ID" />
        </p>
      </header>
      {data.others.length > 0 && <p class="muted table-note">The best match for the name asked for. Others: {data.others.map((o) => `${o.name} (${o.id})`).join("; ")}.</p>}
      {data.parents.length > 0 && (
        <p class="card-meta">
          Part of: {data.parents.map((p, i) => (
            <span key={p.id}>
              {i > 0 && " › "}
              {p.name} <span class="muted">({p.id})</span>
            </span>
          ))}
        </p>
      )}
      {f.alt_names.length > 0 && (
        <p class="alt-names">
          Also: {f.alt_names.slice(0, NAMES).join("; ")}
          {f.alt_names.length > NAMES && <span> and {formatNumber(f.alt_names.length - NAMES)} more</span>}
        </p>
      )}
      {f.replaced_by.length > 0 && <div class="notice" role="status">This funder was replaced by {f.replaced_by.join(", ")} in the Funder Registry.</div>}
      <section class="metrics-row">
        <MetricBadge
          label="Works naming it"
          value={data.work_count}
          onClick={!data.award && ctx.callTool && data.total > 0 ? all : undefined}
          open={open}
          title="List every work Crossref records with this funder, newest first"
        />
        {data.descendant_count > 0 && data.with_descendants != null && (
          <MetricBadge label="With its sub-organisations" value={data.with_descendants} title="Works naming it or any of its sub-organisations" />
        )}
        {data.award && (
          <MetricBadge label={`Award ${data.award}`} value={data.total} onClick={ctx.callTool && data.total > 0 ? all : undefined} open={open} title="List the award's works, newest first" />
        )}
      </section>
      {open && (
        <div class="inline-panel">
          {works.loading && !works.data && <p class="muted" role="status">Fetching the works…</p>}
          {works.error && <div class="notice" role="alert">The works could not be fetched: {works.error}</div>}
          {works.data && <SearchResults data={works.data} ctx={ctx} nested busy={works.loading} onNavigate={(c) => void works.load(c, true)} onClose={() => setOpen(false)} />}
        </div>
      )}
      {data.children.length > 0 && (
        <section class="detail-section">
          <h3>
            Sub-organisations <span class="muted">({formatNumber(data.children.length)}{data.descendant_count > data.children.length ? `; ${formatNumber(data.descendant_count)} at every level` : ""})</span>
          </h3>
          <div class="tags-container">
            {data.children.map((c) => (
              <span key={c.id} class="tag" title={`Funder Registry ID ${c.id}`}>{c.name}</span>
            ))}
          </div>
        </section>
      )}
      {data.total > 0 && (
        <>
          <section class="chart-section">
            <h3>{data.award ? `Works for award ${data.award}, by year` : "Works by year"}</h3>
            <YearChart values={data.by_year} unit="works" />
          </section>
          <section class="chart-section">
            <div class="chart-grid">
              <BarList title="Type" values={data.by_type} total={data.total} />
              <BarList title="Most often in" values={data.journals} total={data.total} limited={data.journals.length >= 10} />
            </div>
          </section>
          <section class="detail-section">
            <h3>Latest works</h3>
            <WorkList works={data.latest} ctx={ctx} emptyMessage="None." />
          </section>
        </>
      )}
      {data.total === 0 && <div class="empty-state"><p>Crossref records no works {data.award ? `for award ${data.award}` : "naming this funder"}.</p></div>}
    </div>
  );
}

render(
  <AppShell<FunderProfileOutput> toolName="crossref_get_funder">{(data, ctx) => <FunderView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
