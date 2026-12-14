import { render } from "preact";
import { useState } from "preact/hooks";
import type { PublisherProfileOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { BarList, CoverageTable, NoticeBadges, YearChart } from "./shared/components/Charts";
import { CopyButton } from "./shared/components/CopyButton";
import { MetricBadge } from "./shared/components/MetricBadge";
import { SearchResults } from "./shared/components/SearchResults";
import { formatNumber } from "./shared/utils/format";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

const NAMES = 8;
const PREFIXES = 12;

function PublisherView({ data, ctx }: { data: PublisherProfileOutput; ctx: ShellContext }) {
  const [open, setOpen] = useState<"latest" | "retractions" | null>(null);
  const works = useLoader<SearchOutput>(ctx, "crossref_search");
  const show = (which: "latest" | "retractions") => {
    if (open === which) {
      setOpen(null);
      return;
    }
    setOpen(which);
    void works.load(
      which === "latest"
        ? { filter: `member:${data.id}`, count: 10, sort: "published" }
        : { filter: `member:${data.id},update-type:retraction`, count: 10, sort: "published" },
    );
  };
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{data.name}</h2>
        <p class="results-subtitle">
          {[data.location, `Crossref member ${data.id}`].filter(Boolean).join(" · ")} <CopyButton text={data.id} label="ID" />
        </p>
      </header>
      {data.found_by === "name" && data.others.length > 0 && (
        <p class="muted table-note">The best match for the name asked for. Others: {data.others.map((o) => `${o.name} (member ${o.id}, ${formatNumber(o.dois)} DOIs)`).join("; ")}.</p>
      )}
      {data.names.length > 0 && (
        <p class="alt-names">
          Also publishes as: {data.names.slice(0, NAMES).join("; ")}
          {data.names.length > NAMES && <span> and {formatNumber(data.names.length - NAMES)} more</span>}
        </p>
      )}
      <p class="card-meta">
        DOI prefixes: {data.prefixes.slice(0, PREFIXES).map((p, i) => (
          <span key={p.value}>
            {i > 0 && ", "}
            <code title={p.name ?? undefined}>{p.value}</code>
          </span>
        ))}
        {data.prefixes.length > PREFIXES && <span class="muted"> and {formatNumber(data.prefixes.length - PREFIXES)} more</span>}
      </p>
      <section class="metrics-row">
        <MetricBadge label="DOIs" value={data.dois_total} onClick={ctx.callTool ? () => show("latest") : undefined} open={open === "latest"} title="Show its latest works" />
        <MetricBadge label="Recent" value={data.dois_current} title="DOIs from this year and the two before" />
        <MetricBadge label="Older" value={data.dois_backfile} />
        {data.notices.retracted > 0 && (
          <MetricBadge label="Retraction notices" value={data.notices.by_type.find((t) => t.value === "retraction")?.count ?? 0} onClick={ctx.callTool ? () => show("retractions") : undefined} open={open === "retractions"} title="Show its latest retraction notices" />
        )}
      </section>
      {open && (
        <div class="inline-panel">
          {works.loading && !works.data && <p class="muted" role="status">Fetching…</p>}
          {works.error && <div class="notice" role="alert">The works could not be fetched: {works.error}</div>}
          {works.data && <SearchResults data={works.data} ctx={ctx} nested busy={works.loading} onNavigate={(c) => void works.load(c, true)} onClose={() => setOpen(null)} />}
        </div>
      )}
      <section class="chart-section">
        <h3>How complete its records are</h3>
        <CoverageTable coverage={data.coverage} />
      </section>
      <section class="chart-section">
        <h3>Notices it has deposited</h3>
        <NoticeBadges notices={data.notices} verb="deposited" />
        {data.notices.by_type.length > 0 && <BarList title="By type" values={data.notices.by_type} initial={8} />}
      </section>
      <section class="chart-section">
        <h3>DOIs by year of publication</h3>
        <YearChart values={data.by_year} unit="DOIs" />
      </section>
      {data.by_type.length > 0 && (
        <section class="chart-section">
          <BarList title="DOIs by type" values={data.by_type} initial={8} />
          {data.by_type.some((t) => t.value === "component") && <p class="muted table-note">Components are parts of works, such as figures and tables, given DOIs of their own.</p>}
        </section>
      )}
    </div>
  );
}

render(
  <AppShell<PublisherProfileOutput> toolName="crossref_get_publisher">{(data, ctx) => <PublisherView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
