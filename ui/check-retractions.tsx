import { render } from "preact";
import { useState } from "preact/hooks";
import type { CheckRetractionsOutput, UpdateLevel, WorkOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CopyButton } from "./shared/components/CopyButton";
import { WorkList } from "./shared/components/WorkList";
import { LEVEL_CLASS, formatNumber } from "./shared/utils/format";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

type Show = "flagged" | "all" | "none" | "missing";

const ORDER: (UpdateLevel | null)[] = ["retracted", "concern", "corrected", "updated", null];

/** Most serious first, otherwise in the order given */
const bySeverity = (works: WorkOutput[]) => works.map((w, i) => ({ w, i })).sort((a, b) => ORDER.indexOf(a.w.status) - ORDER.indexOf(b.w.status) || a.i - b.i).map((x) => x.w);

function RetractionView({ data, ctx }: { data: CheckRetractionsOutput; ctx: ShellContext }) {
  const c = data.counts;
  const flaggedCount = c.retracted + c.concern + c.corrected + c.updated;
  const [show, setShow] = useState<Show>(flaggedCount > 0 ? "flagged" : "all");
  const works = show === "flagged" ? bySeverity(data.works.filter((w) => w.status)) : show === "none" ? data.works.filter((w) => !w.status) : bySeverity(data.works);
  const options: [Show, string, number][] = [
    ["flagged", "With a notice", flaggedCount],
    ["all", "All in Crossref", data.works.length],
    ["none", "No notice", c.none],
    ["missing", "Not in Crossref", data.not_found.length],
  ];
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{formatNumber(data.checked)} DOI{data.checked === 1 ? "" : "s"} checked for retractions</h2>
        <p class="results-subtitle">{formatNumber(data.works.length)} in Crossref · notices recorded by publishers and Retraction Watch</p>
      </header>
      <section class="metrics-row">
        {c.retracted > 0 && <span class={`badge ${LEVEL_CLASS.retracted}`}>{formatNumber(c.retracted)} retracted</span>}
        {c.concern > 0 && <span class={`badge ${LEVEL_CLASS.concern}`}>{formatNumber(c.concern)} under concern</span>}
        {c.corrected > 0 && <span class="badge badge-quiet">{formatNumber(c.corrected)} corrected</span>}
        {c.updated > 0 && <span class="badge badge-quiet">{formatNumber(c.updated)} other notice</span>}
        <span class="badge status-good">{formatNumber(c.none)} no notice</span>
        {data.not_found.length > 0 && <span class="badge badge-quiet">{formatNumber(data.not_found.length)} not in Crossref</span>}
      </section>
      <p class="muted table-note">No notice does not prove a work was never retracted or corrected: not every publisher records them.</p>
      {data.invalid.length > 0 && <div class="notice" role="status">Not DOIs, so skipped: {data.invalid.join(", ")}</div>}
      <div class="sort-row" role="group" aria-label="Show">
        <span class="sort-label">Show</span>
        {options
          .filter(([, , n]) => n > 0)
          .map(([key, label, n]) => (
            <button key={key} type="button" class={`copy-button${show === key ? " is-active" : ""}`} aria-pressed={show === key} onClick={() => setShow(key)}>
              {label} ({formatNumber(n)})
            </button>
          ))}
      </div>
      {show === "missing" ? (
        <div class="chart-container">
          <div class="split-row">
            <p class="muted">Registered with another agency (DataCite for most datasets) or mistyped. Look one up to see which.</p>
            <CopyButton text={data.not_found.join("\n")} label="DOIs" />
          </div>
          <ul class="plain-list">
            {data.not_found.map((d) => (
              <li key={d}>
                <a class="external-link" href={`https://doi.org/${d}`} target="_blank" rel="noopener noreferrer">{d}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <WorkList key={show} works={works} ctx={ctx} emptyMessage="None." />
      )}
    </div>
  );
}

render(
  <AppShell<CheckRetractionsOutput> toolName="crossref_check_retractions">{(data, ctx) => <RetractionView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
