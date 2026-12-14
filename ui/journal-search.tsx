import { render } from "preact";
import { useState } from "preact/hooks";
import type { JournalOutput, JournalSearchOutput, SearchOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CopyButton } from "./shared/components/CopyButton";
import { MetricBadge } from "./shared/components/MetricBadge";
import { SearchResults } from "./shared/components/SearchResults";
import { formatNumber, percent } from "./shared/utils/format";
import { useLoader } from "./shared/utils/loader";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

const COVERAGE: [keyof JournalOutput["coverage"], string][] = [
  ["abstracts", "Abstracts"],
  ["references", "References"],
  ["orcids", "ORCID iDs"],
  ["licences", "Licences"],
  ["funders", "Funders"],
];

function JournalCard({ j, ctx }: { j: JournalOutput; ctx: ShellContext }) {
  const [open, setOpen] = useState(false);
  const works = useLoader<SearchOutput>(ctx, "crossref_journal_works");
  const issn = j.issns[0]?.value;
  const toggle = () => {
    setOpen(!open);
    if (!open && !works.data && issn) void works.load({ issn, count: 10, sort: "published" });
  };
  return (
    <div class="card">
      <div class="card-title">{j.title}</div>
      <div class="card-meta">
        {j.publisher ?? "Publisher not recorded"}
        {j.issns.length > 0 && (
          <>
            {" · ISSN "}
            {j.issns.map((s, i) => (
              <span key={s.value}>
                {i > 0 && ", "}
                <code>{s.value}</code>
                {s.type && <span class="muted"> {s.type}</span>}
              </span>
            ))}
          </>
        )}
      </div>
      <div class="metric-row">
        <MetricBadge
          label="DOIs"
          value={j.dois_total}
          onClick={ctx.callTool && issn && j.dois_total > 0 ? toggle : undefined}
          open={open}
          title="Show this journal's latest works"
        />
        <MetricBadge label="Current" value={j.dois_current} title="DOIs from this year and the two before" />
        {issn && <CopyButton text={issn} label="ISSN" />}
      </div>
      {j.dois_current > 0 && (
        <div class="coverage" aria-label="Share of current records with each kind of metadata">
          {COVERAGE.map(([key, label]) => {
            const v = j.coverage[key];
            return (
              <div key={key} class="hbar-row">
                <span class="hbar-label">{label}</span>
                <span class="hbar-track">
                  <span class="hbar-fill" style={{ width: `${Math.round((v ?? 0) * 100)}%` }} />
                </span>
                <span class="hbar-value">{percent(v)}</span>
              </div>
            );
          })}
        </div>
      )}
      {j.subjects.length > 0 && (
        <div class="tags-container">
          {j.subjects.map((s) => (
            <span key={s} class="tag">{s}</span>
          ))}
        </div>
      )}
      {open && (
        <div class="inline-panel">
          {works.loading && !works.data && <p class="muted" role="status">Fetching the latest works…</p>}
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
  <AppShell<JournalSearchOutput> toolName="crossref_journal_search">
    {(data, ctx) => (
      <div class="results-container">
        <header class="results-header">
          <h2>{formatNumber(data.total)} journal{data.total === 1 ? "" : "s"}</h2>
          <p class="results-subtitle">
            “{data.query}” · {data.order === "names" ? "exact names first, then the largest" : "in Crossref's order"} · coverage bars show the share of recent records carrying each kind of metadata
          </p>
        </header>
        {data.journals.length === 0 ? (
          <div class="empty-state">
            <p>No journals found.</p>
          </div>
        ) : (
          <ol class="results-list numbered-list">
            {data.journals.map((j) => (
              <li key={j.issns[0]?.value ?? j.title} class="numbered-item">
                <JournalCard j={j} ctx={ctx} />
              </li>
            ))}
          </ol>
        )}
      </div>
    )}
  </AppShell>,
  document.getElementById("app")!
);
