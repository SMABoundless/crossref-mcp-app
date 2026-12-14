import { render } from "preact";
import { useState } from "preact/hooks";
import type { JournalProfileOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { BarList, CoverageTable, NoticeBadges, YearChart } from "./shared/components/Charts";
import { CopyButton } from "./shared/components/CopyButton";
import { MetricBadge } from "./shared/components/MetricBadge";
import { SearchResults } from "./shared/components/SearchResults";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

function JournalView({ data, ctx }: { data: JournalProfileOutput; ctx: ShellContext }) {
  const j = data.journal;
  const issn = j.issns[0]?.value;
  const [open, setOpen] = useState<"latest" | "notices" | null>(null);
  const works = useLoader<SearchOutput>(ctx, "crossref_search");
  const show = (which: "latest" | "notices") => {
    if (open === which) {
      setOpen(null);
      return;
    }
    setOpen(which);
    void works.load(which === "latest" ? { issn, count: 10, sort: "published" } : { issn, filter: "is-update:true", count: 10, sort: "published" });
  };
  const noticeTotal = data.notices.by_type.reduce((n, v) => n + v.count, 0);
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{j.title}</h2>
        <p class="results-subtitle">
          {j.publisher ?? "Publisher not recorded"}
          {j.issns.map((s) => (
            <span key={s.value}>
              {" · "}
              <code>{s.value}</code>
              {s.type && <span class="muted"> {s.type}</span>}
            </span>
          ))}{" "}
          {issn && <CopyButton text={issn} label="ISSN" />}
        </p>
      </header>
      {data.found_by === "name" && data.others.length > 0 && (
        <p class="muted table-note">The best match for the name asked for. Others: {data.others.map((o) => `${o.title}${o.issn ? ` (${o.issn})` : ""}`).join("; ")}.</p>
      )}
      <section class="metrics-row">
        <MetricBadge label="DOIs" value={j.dois_total} onClick={ctx.callTool && issn ? () => show("latest") : undefined} open={open === "latest"} title="Show its latest works" />
        <MetricBadge label="Recent" value={j.dois_current} title="DOIs from this year and the two before" />
        <MetricBadge label="Older" value={data.dois_backfile} />
        {noticeTotal > 0 && (
          <MetricBadge label="Notices" value={noticeTotal} onClick={ctx.callTool && issn ? () => show("notices") : undefined} open={open === "notices"} title="Show its latest retraction and correction notices" />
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
        <h3>Notices it has published</h3>
        <NoticeBadges notices={data.notices} verb="published" />
        {data.notices.by_type.length > 0 && <BarList title="By type" values={data.notices.by_type} initial={8} />}
      </section>
      <section class="chart-section">
        <h3>DOIs by year of publication</h3>
        <YearChart values={data.by_year} unit="DOIs" />
      </section>
      {j.subjects.length > 0 && (
        <section class="detail-section">
          <h3>Subjects</h3>
          <div class="tags-container">
            {j.subjects.map((s) => (
              <span key={s} class="tag">{s}</span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

render(
  <AppShell<JournalProfileOutput> toolName="crossref_get_journal">{(data, ctx) => <JournalView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
