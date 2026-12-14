// Reading DOIs as people paste them.

/** A DOI: "10.", a registrant code, a slash, then anything. */
const DOI_SHAPE = /^10\.\d{4,9}\/\S+$/;

/**
 * A DOI in its bare form. Accepts a doi.org or dx.doi.org address, "doi:"
 * before it, URL-encoding and surrounding space. Returns null when what is
 * left is not shaped like a DOI.
 */
export function normalizeDoi(input: string): string | null {
  let value = input.trim().replace(/^<|>$/g, "");
  value = value.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, "");
  value = value.replace(/^doi:\s*/i, "");
  if (/%[0-9a-f]{2}/i.test(value)) {
    try {
      value = decodeURIComponent(value);
    } catch {
      // Left as it is
    }
  }
  value = value.trim();
  return DOI_SHAPE.test(value) ? value : null;
}

/** DOIs are the same whatever their case; this is the form used to compare them. */
export function doiKey(doi: string): string {
  return doi.trim().toLowerCase();
}

/**
 * The DOI without punctuation that ended the sentence it was copied from: a
 * full stop, comma, semicolon, colon or quote mark, or a closing bracket with
 * no opening one in the DOI. Null when there is nothing to take off, or when
 * taking it off would leave nothing after the slash.
 */
export function withoutTrailingPunctuation(doi: string): string | null {
  let value = doi;
  for (;;) {
    const last = value.slice(-1);
    if (/[.,;:'"”’]/.test(last)) {
      value = value.slice(0, -1);
      continue;
    }
    if (last === ")" && count(value, "(") < count(value, ")")) {
      value = value.slice(0, -1);
      continue;
    }
    if (last === "]" && count(value, "[") < count(value, "]")) {
      value = value.slice(0, -1);
      continue;
    }
    break;
  }
  if (value === doi) return null;
  const suffix = value.slice(value.indexOf("/") + 1);
  return suffix.length > 0 ? value : null;
}

function count(text: string, ch: string): number {
  return text.split(ch).length - 1;
}

/**
 * The address a DOI resolves at. Characters that would end or break an
 * address (#, ?, %, < and the like, found in some older DOIs) are encoded, as
 * doi.org asks; the slash is kept.
 */
export function doiUrl(doi: string): string {
  return `https://doi.org/${doi.replace(/[%"#?<>{}^[\]`|\\\s]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)}`;
}
