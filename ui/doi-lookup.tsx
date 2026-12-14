import { render } from "preact";
import type { DoiLookupOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { CitationBox } from "./shared/components/Citation";
import { WorkDetail } from "./shared/components/WorkDetail";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

/** A DOI another agency registered: who, and what it says. */
function Elsewhere({ data, ctx }: { data: Extract<DoiLookupOutput, { kind: "elsewhere" }>; ctx: ShellContext }) {
  const r = data.record;
  return (
    <div class="detail">
      {data.notices.map((n, i) => (
        <div key={i} class="notice" role="status">{n}</div>
      ))}
      <header class="header-section">
        <h1 class="detail-title">{r?.title ?? data.doi}</h1>
        <p class="results-subtitle">{[r?.type, r?.year, r?.container ?? r?.publisher].filter(Boolean).join(" · ")}</p>
      </header>
      <div class="notice" role="note">
        This DOI is registered with <strong>{data.agency}</strong>, not Crossref, so Crossref holds no record of it.
        {r ? ` What follows is what ${data.agency} records.` : ` ${data.agency} gave no record that could be read.`}
      </div>
      <section class="detail-section">
        <h3>Record</h3>
        <dl class="detail-facts">
          <dt>DOI</dt>
          <dd>
            <a href={`https://doi.org/${data.doi}`} target="_blank" rel="noopener noreferrer">{data.doi}</a>
          </dd>
          {r && r.authors.length > 0 && (
            <>
              <dt>Authors</dt>
              <dd>{r.authors.join(", ")}</dd>
            </>
          )}
          {r?.publisher && (
            <>
              <dt>Publisher</dt>
              <dd>{r.publisher}</dd>
            </>
          )}
          {r?.url && (
            <>
              <dt>Landing page</dt>
              <dd>
                <a href={r.url} target="_blank" rel="noopener noreferrer" class="external-link">{r.url}</a>
              </dd>
            </>
          )}
        </dl>
      </section>
      <section class="detail-section">
        <h3>Cite</h3>
        <CitationBox doi={data.doi} ctx={ctx} />
      </section>
    </div>
  );
}

render(
  <AppShell<DoiLookupOutput> toolName="crossref_doi_lookup">
    {(data, ctx) => (data.kind === "work" ? <WorkDetail data={data} ctx={ctx} /> : <Elsewhere data={data} ctx={ctx} />)}
  </AppShell>,
  document.getElementById("app")!
);
