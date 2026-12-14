import { render } from "preact";
import type { ReferencesOutput } from "../server/output-types";
import { AppShell } from "./shared/components/AppShell";
import { ReferenceList } from "./shared/components/ReferenceList";
import "./shared/styles/base.css";
import "./shared/styles/components.css";

render(
  <AppShell<ReferencesOutput> toolName="crossref_references">{(data, ctx) => <ReferenceList data={data} ctx={ctx} />}</AppShell>,
  document.getElementById("app")!
);
