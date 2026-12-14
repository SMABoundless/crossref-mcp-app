import { render } from "preact";
import { useState } from "preact/hooks";
import type { CountWorksOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { BarList, YearChart } from "./shared/components/Charts";
import { SearchResults } from "./shared/components/SearchResults";
import { formatNumber } from "./shared/utils/format";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

function CountView({ data, ctx }: { data: CountWorksOutput; ctx: ShellContext }) {
  const [year, setYear] = useState<string | null>(null);
  const works = useLoader<SearchOutput>(ctx, "crossref_search");
  const pick = (y: string) => {
    if (year === y) {
      setYear(null);
      return;
    }
    setYear(y);
    void works.load({ ...data.search, year_from: Number(y), year_to: Number(y), count: 10, sort: "is-referenced-by-count" });
  };
  const scope = [data.query, ...data.filters].filter(Boolean).join(" · ") || "All of Crossref";
  const years = data.groups.find((g) => g.dimension === "year");
  const others = data.groups.filter((g) => g.dimension !== "year");
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{formatNumber(data.total)} works</h2>
        <p class="results-subtitle">{scope}</p>
      </header>
      {years && (
        <section class="chart-section">
          <h3>By year</h3>
          <YearChart values={years.values} unit="works" onPick={ctx.callTool ? pick : undefined} picked={year} />
          {year && (
            <div class="inline-panel">
              {works.loading && !works.data && <p class="muted" role="status">Fetching the most cited works from {year}…</p>}
              {works.error && <div class="notice" role="alert">The works could not be fetched: {works.error}</div>}
              {works.data && (
                <SearchResults data={works.data} ctx={ctx} nested busy={works.loading} onNavigate={(c) => void works.load(c, true)} onClose={() => setYear(null)} />
              )}
            </div>
          )}
        </section>
      )}
      {others.length > 0 && (
        <section class="chart-section">
          <div class="chart-grid">
            {others.map((g) => (
              <BarList key={g.dimension} title={g.label} values={g.values} total={data.total} limited={g.limited} />
            ))}
          </div>
          {others.some((g) => g.dimension === "subject") && <p class="muted table-note">Subjects are the journal's, not the work's, and many works have none.</p>}
          {others.some((g) => g.dimension === "affiliation") && <p class="muted table-note">Affiliations are as publishers wrote them, so one institution can appear under several spellings.</p>}
        </section>
      )}
    </div>
  );
}

render(
  <AppShell<CountWorksOutput> toolName="crossref_count_works">{(data, ctx) => <CountView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
