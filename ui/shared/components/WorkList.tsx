import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { WorkOutput } from "../../../server/output-types";
import type { ShellContext } from "./AppShell";
import { SelectionBar } from "./SelectionBar";
import { WorkCard } from "./WorkCard";
import { MAX_SELECTED, toggleSelected } from "../utils/selection";

interface WorkListProps {
  works: WorkOutput[];
  ctx: ShellContext;
  emptyMessage: string;
  /** The number of the first work, when the list is one page of a longer one */
  start?: number;
  /** Cards may open records and references in place; off for a list already nested in a card */
  nested?: boolean;
  /** The pager, placed under the list */
  children?: ComponentChildren;
}

/**
 * A list of work cards. Each card has a checkbox; ticked works stay ticked
 * while paging and can be exported together from the bar above the list.
 */
export function WorkList({ works, ctx, emptyMessage, start = 1, nested, children }: WorkListProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set<string>());
  if (works.length === 0) {
    return (
      <>
        <div class="empty-state">
          <p>{emptyMessage}</p>
        </div>
        {children}
      </>
    );
  }
  const full = selected.size >= MAX_SELECTED;
  return (
    <>
      <SelectionBar pageIds={works.map((w) => w.doi)} selected={selected} onChange={setSelected} ctx={ctx} />
      <ol class="results-list numbered-list" start={start}>
        {works.map((work, i) => (
          <li key={`${work.doi}-${i}`} class="numbered-item">
            <WorkCard
              work={work}
              ctx={nested ? undefined : ctx}
              selected={selected.has(work.doi)}
              onToggle={() => setSelected((s) => toggleSelected(s, work.doi))}
              selectionFull={full}
            />
          </li>
        ))}
      </ol>
      {children}
    </>
  );
}
