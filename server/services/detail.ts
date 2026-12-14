// The text the model reads for one work: everything Crossref holds about it.
import type { WorkDetailOutput } from "../output-types.js";
import { authorsLine, num, sourceLine, statusLines, surnameFirst } from "./works.js";

const AUTHORS_IN_DETAIL = 50;

export function workDetailText(w: WorkDetailOutput): string {
  const lines = [`# ${w.title}${w.subtitle ? `: ${w.subtitle}` : ""}`];
  lines.push(...statusLines(w.updates, w.update_to));
  if (w.author_count > 0) {
    lines.push(`Authors: ${authorsLine(w, AUTHORS_IN_DETAIL)}`);
    const withOrcid = w.authors.filter(a => a.orcid).slice(0, 10);
    if (withOrcid.length > 0) lines.push(`ORCID iDs: ${withOrcid.map(a => `${surnameFirst(a)} ${a.orcid}`).join("; ")}`);
    const affiliations = [...new Set(w.authors.flatMap(a => a.affiliations))];
    if (affiliations.length > 0) lines.push(`Affiliations: ${affiliations.slice(0, 12).join("; ")}${affiliations.length > 12 ? `; and ${affiliations.length - 12} more` : ""}`);
  } else lines.push("No author listed");
  if (w.editors.length > 0) lines.push(`Editors: ${w.editors.join("; ")}`);
  const source = sourceLine(w);
  if (source) lines.push(`Published in: ${source}`);
  if (w.event && w.event !== w.container) lines.push(`Event: ${w.event}`);
  lines.push(`Type: ${w.type_label}`);
  const dates = [w.date ? `Published ${w.date}` : null, w.dates.print && w.dates.online && w.dates.print !== w.dates.online ? `print ${w.dates.print}, online ${w.dates.online}` : null, w.dates.created ? `DOI registered ${w.dates.created}` : null].filter(Boolean);
  if (dates.length > 0) lines.push(dates.join(" · "));
  if (w.publisher) lines.push(`Publisher: ${w.publisher}${w.member ? ` (Crossref member ${w.member})` : ""}`);
  lines.push(`DOI: ${w.doi} (${w.url})`);
  if (w.issn.length > 0) lines.push(`ISSN: ${w.issn.join(", ")}`);
  if (w.isbn.length > 0) lines.push(`ISBN: ${w.isbn.join(", ")}`);
  lines.push(`Cited by: ${num(w.cited_by)} Crossref works · References deposited: ${num(w.references_count)}${w.references_count > 0 ? " (crossref_references lists them)" : ""}`);
  if (w.licences.length > 0) {
    lines.push(`Licences: ${w.licences.map(l => `${l.label ?? l.url}${l.version ? ` [${l.version}]` : ""}${l.start ? ` from ${l.start}` : ""}`).join("; ")}`);
  }
  if (w.full_text) lines.push(`Full text via the reader's library (${w.full_text.via}): ${w.full_text.url}`);
  if (w.funders.length > 0) {
    lines.push(`Funders: ${w.funders.map(f => `${f.name}${f.id ? ` (${f.id})` : ""}${f.awards.length > 0 ? `, awards ${f.awards.join(", ")}` : ""}`).join("; ")}`);
  }
  for (const g of w.relations) {
    const shown = g.items.slice(0, 10).map(i => (i.id_type === "doi" ? `DOI ${i.id}` : i.url ?? i.id));
    lines.push(`${g.label}: ${shown.join("; ")}${g.items.length > 10 ? `; and ${g.items.length - 10} more` : ""}`);
  }
  if (w.clinical_trials.length > 0) lines.push(`Clinical trials: ${w.clinical_trials.join(", ")}`);
  if (w.subjects.length > 0) lines.push(`Subjects: ${w.subjects.join(", ")}`);
  if (w.alternative_ids.length > 0) lines.push(`Publisher's identifiers: ${w.alternative_ids.join(", ")}`);
  if (w.abstract) lines.push("", "Abstract:", w.abstract);
  else lines.push("", "No abstract deposited with Crossref.");
  return lines.join("\n");
}
