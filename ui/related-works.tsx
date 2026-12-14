import { render } from "preact";
import { useState } from "preact/hooks";
import type { RelatedItem, RelatedWorksOutput } from "../server/output-types";
import { AppShell, type ShellContext } from "./shared/components/AppShell";
import { SelectionBar } from "./shared/components/SelectionBar";
import { StatusNote, WorkCard } from "./shared/components/WorkCard";
import { formatAuthors, formatNumber, sourceText } from "./shared/utils/format";
import { MAX_SELECTED, toggleSelected } from "./shared/utils/selection";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

/** Who recorded the link, when it is not only this work's own record */
function AssertedBy({ item }: { item: RelatedItem }) {
  const subject = item.asserted_by.includes("subject");
  const object = item.asserted_by.includes("object");
  if (object && !subject) return <span class="badge badge-quiet" title="Only the other work's record names this link">Recorded by the other work</span>;
  if (object && subject) return <span class="badge badge-quiet" title="Both records name this link">Both records</span>;
  return null;
}

function RelatedView({ data, ctx }: { data: RelatedWorksOutput; ctx: ShellContext }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  const w = data.work;
  const dois = [...new Set(data.groups.flatMap((g) => g.items.filter((i) => i.work).map((i) => i.work!.doi)))];
  const full = selected.size >= MAX_SELECTED;
  return (
    <div class="results-container">
      <header class="results-header">
        <h2>
          Related to:{" "}
          <a href={w.url} target="_blank" rel="noopener noreferrer">{w.title}</a>
        </h2>
        <p class="results-subtitle">{[formatAuthors(w), w.year, sourceText(w), w.type_label].filter(Boolean).join(" · ")}</p>
      </header>
      <StatusNote work={w} />
      {data.groups.length === 0 ? (
        <div class="empty-state">
          <p>Crossref records nothing related to this work. Publishers record versions, reviews and notices unevenly, so this does not prove there are none.</p>
        </div>
      ) : (
        <>
          <section class="metrics-row">
            <span class="badge badge-metric"><span class="metric-label">Related</span>{formatNumber(data.total)}</span>
            {data.found_from_other_side > 0 && (
              <span class="badge badge-quiet" title="Links the other work's record names that this work's record does not">{formatNumber(data.found_from_other_side)} found only from the other side</span>
            )}
          </section>
          {dois.length > 0 && <SelectionBar pageIds={dois} selected={selected} onChange={setSelected} ctx={ctx} selectLabel="Select all" unselectLabel="Unselect all" />}
          {data.groups.map((g) => (
            <section key={g.type} class="detail-section">
              <h3>
                {g.label} <span class="muted">({formatNumber(g.items.length + g.more)})</span>
              </h3>
              <ol class="results-list related-list">
                {g.items.map((i) => (
                  <li key={`${g.type}-${i.id}`}>
                    {i.work ? (
                      <WorkCard
                        work={i.work}
                        ctx={ctx}
                        marks={<AssertedBy item={i} />}
                        selected={selected.has(i.work.doi)}
                        onToggle={() => setSelected((s) => toggleSelected(s, i.work!.doi))}
                        selectionFull={full}
                      />
                    ) : (
                      <div class="related-plain">
                        {i.url ? (
                          <a class="external-link" href={i.url} target="_blank" rel="noopener noreferrer">{i.id}</a>
                        ) : (
                          <code>{i.id}</code>
                        )}
                        <span class="muted"> {i.id_type === "doi" ? "· no Crossref record" : `· ${i.id_type}`}</span> <AssertedBy item={i} />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              {g.more > 0 && <p class="muted">…and {formatNumber(g.more)} more, not listed.</p>}
            </section>
          ))}
        </>
      )}
    </div>
  );
}

render(
  <AppShell<RelatedWorksOutput> toolName="crossref_related_works">{(data, ctx) => <RelatedView data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
