import { useEffect, useRef, useState } from "preact/hooks";
import type { CountValue, CoverageOutput, NoticeCounts } from "../../../server/output-types";
import { formatNumber, percent } from "../utils/format";

/** Years shown before "Show every year" */
const RECENT_YEARS = 40;

interface YearChartProps {
  values: CountValue[];
  /** What the bars count, e.g. "works" or "DOIs" */
  unit: string;
  /** Given when a bar can be pressed to list that year's works */
  onPick?: (year: string) => void;
  picked?: string | null;
  /** A year to mark with a line, e.g. a retraction: its bars and those after it are drawn in the warning colour */
  mark?: { year: string; label: string };
}

/**
 * Counts by year as columns. Long histories show their last 40 years first.
 * Each bar is labelled for screen readers, and is a button when it opens the year's works.
 */
export function YearChart({ values, unit, onPick, picked, mark }: YearChartProps) {
  const [all, setAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  // The every-year chart is wider than the view: it opens at its latest years
  useEffect(() => {
    if (all && scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [all]);
  if (values.length === 0) return <p class="muted">No years recorded.</p>;
  const shown = all ? values : values.slice(-RECENT_YEARS);
  const max = Math.max(...shown.map((v) => v.count), 1);
  const barW = 14;
  const gap = shown.length > 60 ? 1 : 3;
  const chartH = 120;
  // Room for the largest count beside the axis
  const left = 16 + formatNumber(max).length * 7;
  const width = left + shown.length * (barW + gap);
  const height = chartH + 22;
  const every = Math.max(1, Math.ceil(shown.length / 12));
  return (
    <div class="chart-container">
      <div class="split-row">
        <div class="chart-label">
          {formatNumber(shown.reduce((n, v) => n + v.count, 0))} {unit}, {shown[0].value}–{shown[shown.length - 1].value}
        </div>
        {values.length > RECENT_YEARS && (
          <button type="button" class="link-button text-link" onClick={() => setAll(!all)}>
            {all ? `Last ${RECENT_YEARS} years` : `Every year from ${values[0].value}`}
          </button>
        )}
      </div>
      <div class="chart-scroll" ref={scroller}>
        {/* The last 40 years fit the view's width; every year keeps its size and scrolls */}
        <svg width={all ? width : "100%"} height={all ? height : undefined} style={all ? undefined : { maxWidth: `${width}px` }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${unit} by year: ${shown.map((v) => `${v.value}: ${formatNumber(v.count)}`).join(", ")}`}>
          <line x1={left - 4} x2={width} y1={chartH} y2={chartH} class="chart-axis" />
          <text x={left - 8} y={10} text-anchor="end" class="chart-tick">{formatNumber(max)}</text>
          <text x={left - 8} y={chartH} text-anchor="end" class="chart-tick">0</text>
          {mark && (() => {
            const at = shown.findIndex((v) => v.value === mark.year);
            if (at < 0) return null;
            const x = left + at * (barW + gap) - gap / 2;
            const right = at > shown.length / 2;
            return (
              <g aria-hidden="true">
                <line x1={x} x2={x} y1={14} y2={chartH} class="chart-mark" />
                <text x={right ? x - 4 : x + 4} y={10} text-anchor={right ? "end" : "start"} class="chart-tick chart-mark-label">{mark.label}</text>
              </g>
            );
          })()}
          {shown.map((v, i) => {
            const h = Math.max(v.count > 0 ? 1 : 0, Math.round((v.count / max) * (chartH - 4)));
            const x = left + i * (barW + gap);
            const label = `${v.value}: ${formatNumber(v.count)} ${unit}`;
            return (
              <g key={v.value}>
                {onPick ? (
                  <rect
                    x={x} y={chartH - h} width={barW} height={h}
                    class={`chart-bar chart-bar-button${picked === v.value ? " is-picked" : ""}`}
                    role="button" tabIndex={0} aria-label={`${label}; show them`} aria-pressed={picked === v.value}
                    onClick={() => onPick(v.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onPick(v.value);
                      }
                    }}
                  >
                    <title>{label}</title>
                  </rect>
                ) : (
                  <rect x={x} y={chartH - h} width={barW} height={h} class={`chart-bar${mark && v.value >= mark.year ? " chart-bar-after" : ""}`}>
                    <title>{label}</title>
                  </rect>
                )}
                {i % every === 0 && (
                  <text x={x + barW / 2} y={chartH + 15} text-anchor="middle" class="chart-tick">{v.value}</text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {onPick && <p class="muted chart-hint">Press a bar to list that year's works.</p>}
    </div>
  );
}

interface BarListProps {
  title: string;
  values: CountValue[];
  /** Shares are of this; without it, of the largest value */
  total?: number;
  /** True when only the largest values were asked for */
  limited?: boolean;
  /** Values listed before "Show all" */
  initial?: number;
}

/** Counts of named values as horizontal bars, largest first. */
/** A share as people read it: 76%, 7.3%, 0.4%, or under 0.1% */
function share(count: number, total: number): string {
  const p = (count / total) * 100;
  if (p > 0 && p < 0.1) return "<0.1%";
  return `${p.toFixed(p < 10 ? 1 : 0)}%`;
}

export function BarList({ title, values, total, limited, initial = 12 }: BarListProps) {
  const [all, setAll] = useState(false);
  const shown = all ? values : values.slice(0, initial);
  const max = Math.max(...values.map((v) => v.count), 1);
  return (
    <div class="chart-container">
      <div class="chart-label">
        {title}
        {limited && <span class="muted"> · the largest {formatNumber(values.length)}</span>}
      </div>
      {values.length === 0 ? (
        <p class="muted">None recorded.</p>
      ) : (
        <ul class="bar-list">
          {shown.map((v) => (
            <li key={v.value} class="hbar-row">
              <span class="hbar-label" title={v.label !== v.value ? `${v.label} (${v.value})` : v.label}>
                {/^https?:\/\//.test(v.value) && v.label === v.value ? (
                  <a href={v.value} target="_blank" rel="noopener noreferrer">{v.value.replace(/^https?:\/\/(www\.)?/, "")}</a>
                ) : (
                  v.label
                )}
              </span>
              <span class="hbar-track">
                <span class="hbar-fill" style={{ width: `${Math.max(1, Math.round((v.count / max) * 100))}%` }} />
              </span>
              <span class="hbar-value">
                {formatNumber(v.count)}
                {total ? <span class="muted"> {share(v.count, total)}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {values.length > initial && (
        <button type="button" class="link-button text-link" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${formatNumber(values.length)}`}
        </button>
      )}
    </div>
  );
}

const COVERAGE_ROWS: [keyof CoverageOutput, string, string][] = [
  ["references", "References", "a deposited reference list"],
  ["abstracts", "Abstracts", "an abstract"],
  ["orcids", "ORCID iDs", "at least one author ORCID iD"],
  ["affiliations", "Affiliations", "author affiliations"],
  ["ror_ids", "ROR IDs", "institution identifiers"],
  ["funders", "Funders", "a funder"],
  ["award_numbers", "Award numbers", "a grant number"],
  ["licences", "Licences", "a licence"],
  ["update_policies", "Crossmark", "a correction and retraction policy (Crossmark)"],
  ["resource_links", "Full-text links", "links to full text"],
];

/** How complete a publisher's or journal's records are: recent and older side by side. */
export function CoverageTable({ coverage }: { coverage: { current: CoverageOutput; backfile: CoverageOutput } }) {
  const bar = (v: number | null) => (
    <span class="coverage-cell">
      <span class="hbar-track">
        <span class="hbar-fill" style={{ width: `${Math.round((v ?? 0) * 100)}%` }} />
      </span>
      <span class="hbar-value">{percent(v)}</span>
    </span>
  );
  return (
    <div class="chart-container">
      <table class="coverage-table">
        <caption class="chart-label">Share of records carrying each kind of metadata</caption>
        <thead>
          <tr>
            <th scope="col"><span class="visually-hidden">Metadata</span></th>
            <th scope="col">Recent <span class="muted">(this year and the two before)</span></th>
            <th scope="col">Older</th>
          </tr>
        </thead>
        <tbody>
          {COVERAGE_ROWS.map(([key, label, what]) => (
            <tr key={key}>
              <th scope="row" title={`Records with ${what}`}>{label}</th>
              <td>{bar(coverage.current[key])}</td>
              <td>{bar(coverage.backfile[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Retraction, concern and correction notices, as badges. */
export function NoticeBadges({ notices, verb }: { notices: NoticeCounts; verb: string }) {
  if (notices.by_type.length === 0) return <p class="muted">No retraction or correction notices {verb}.</p>;
  return (
    <div class="metric-row">
      {notices.retracted > 0 && <span class="badge status-bad">{formatNumber(notices.retracted)} retractions and withdrawals</span>}
      {notices.concern > 0 && <span class="badge status-warn">{formatNumber(notices.concern)} expressions of concern</span>}
      {notices.corrected > 0 && <span class="badge badge-quiet">{formatNumber(notices.corrected)} corrections</span>}
      {notices.updated > 0 && <span class="badge badge-quiet">{formatNumber(notices.updated)} other notices</span>}
    </div>
  );
}
