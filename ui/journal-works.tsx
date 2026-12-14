import { render } from "preact";
import type { SearchOutput } from "../server/output-types";
import { AppShell } from "./shared/components/AppShell";
import { SearchResults } from "./shared/components/SearchResults";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

render(
  <AppShell<SearchOutput> toolName="crossref_journal_works">
    {(data, ctx) => <SearchResults data={data} ctx={ctx} onNavigate={ctx.navigate} busy={ctx.busy} />}
  </AppShell>,
  document.getElementById("app")!
);
