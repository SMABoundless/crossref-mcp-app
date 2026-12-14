import { render } from "preact";
import type { FormatCitationsOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CitationText } from "./shared/components/Citation";
import { CopyButton } from "./shared/components/CopyButton";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

function Citations({ data, ctx }: { data: FormatCitationsOutput; ctx: ShellContext }) {
  const done = data.citations.filter((c) => c.text);
  const known = data.styles.some((s) => s.id === data.style);
  const label = data.styles.find((s) => s.id === data.style)?.label ?? data.style;
  const restyle = (style: string) => ctx.navigate?.({ style });
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>{data.citations.length > 0 ? `${done.length} citation${done.length === 1 ? "" : "s"} in ${label}` : `No style called “${data.style}”`}</h2>
        <p class="results-subtitle">
          Formatted by doi.org from the registered metadata · {data.locale} · check capitalisation and names before use
        </p>
      </header>

      {data.suggestions.length > 0 && (
        <div class="sort-row" role="group" aria-label="Styles with those words">
          <span class="sort-label">Did you mean</span>
          {data.suggestions.map((s) => (
            <button key={s} type="button" class="copy-button" disabled={!ctx.navigate || ctx.busy} onClick={() => restyle(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      {ctx.navigate && (
        <div class="sort-row">
          <label class="sort-label" for="style">Style</label>
          <select id="style" class="style-select" value={known ? data.style : ""} disabled={ctx.busy} onChange={(e) => restyle((e.target as HTMLSelectElement).value)}>
            {!known && <option value="">{data.style}</option>}
            {data.styles.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
          {ctx.busy && <span class="muted" role="status">Formatting…</span>}
          <span class="selection-spacer" />
          {done.length > 1 && <CopyButton text={done.map((c) => c.text).join("\n\n")} label="all" />}
        </div>
      )}

      <ol class="citation-list">
        {data.citations.map((c, i) => (
          <li key={`${c.doi}-${i}`} class="citation-row">
            {c.text ? (
              <>
                <p class="citation-text"><CitationText runs={c.runs} /></p>
                <CopyButton text={c.text} />
              </>
            ) : (
              <p class="muted">
                <code>{c.doi}</code>: {c.error}
              </p>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

render(
  <AppShell<FormatCitationsOutput> toolName="crossref_format_citations">{(data, ctx) => <Citations data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
