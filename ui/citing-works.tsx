import { render } from "preact";
import type { CitingWorksOutput } from "../server/output-types";
import { AppShell } from "./shared/components/AppShell";
import { CitingList } from "./shared/components/CitingList";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

render(
  <AppShell<CitingWorksOutput> toolName="crossref_citing_works">
    {(data, ctx) => <CitingList data={data} ctx={ctx} onNavigate={ctx.navigate} busy={ctx.busy} />}
  </AppShell>,
  document.getElementById("app")!
);
