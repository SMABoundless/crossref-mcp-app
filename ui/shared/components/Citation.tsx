import { useState } from "preact/hooks";
import { COMMON_STYLES } from "../../../server/constants";
import type { FormatCitationsOutput, TextRun } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { CopyButton } from "./CopyButton";
import { useLoader } from "../utils/loader";

/** A formatted citation, with its italics, bold and super- and subscripts. */
export function CitationText({ runs }: { runs: TextRun[] }) {
  return (
    <>
      {runs.map((r, i) => {
        let node: preact.ComponentChildren = r.text;
        if (r.sup) node = <sup>{node}</sup>;
        if (r.sub) node = <sub>{node}</sub>;
        if (r.bold) node = <strong>{node}</strong>;
        if (r.italic) node = <em>{node}</em>;
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

/** A style picker and the work's citation in that style, fetched from doi.org when asked for. */
export function CitationBox({ doi, ctx }: { doi: string; ctx: ShellContext }) {
  const [style, setStyle] = useState("apa");
  const cite = useLoader<FormatCitationsOutput>(ctx, "crossref_format_citations");
  if (!ctx.callTool) return null;
  const pick = (next: string) => {
    setStyle(next);
    void cite.load({ dois: [doi], style: next });
  };
  const c = cite.data?.citations[0];
  return (
    <div class="citation-box">
      <div class="sort-row">
        <label class="sort-label" for={`style-${doi}`}>Cite as</label>
        <select id={`style-${doi}`} class="style-select" value={style} onChange={(e) => pick((e.target as HTMLSelectElement).value)} disabled={cite.loading}>
          {COMMON_STYLES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        {!cite.data && !cite.loading && (
          <button type="button" class="copy-button" onClick={() => pick(style)}>
            Format
          </button>
        )}
        {cite.loading && <span class="muted" role="status">Formatting…</span>}
      </div>
      {cite.error && <div class="notice" role="alert">{cite.error}</div>}
      {c && (c.text ? (
        <div class="citation-row">
          <p class="citation-text"><CitationText runs={c.runs} /></p>
          <CopyButton text={c.text} />
        </div>
      ) : (
        <p class="muted">{c.error}</p>
      ))}
    </div>
  );
}
