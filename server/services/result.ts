import { errorMessage } from "./client.js";
import { forgetList } from "./store.js";

interface TextContent {
  type: "text";
  text: string;
  [key: string]: unknown;
}

/** A tool result: text for the model, and the same data in structured form for the view. */
export function toolResult<T extends object>(
  text: string,
  data: T
): { content: TextContent[]; structuredContent: Record<string, unknown> } {
  return {
    content: [{ type: "text", text }],
    structuredContent: data as unknown as Record<string, unknown>,
  };
}

/** `what` names the thing asked for, for a "not found" message: e.g. "DOI 10.1/x". */
export function toolError(error: unknown, what?: string): { isError: true; content: TextContent[] } {
  return { isError: true, content: [{ type: "text", text: errorMessage(error, what) }] };
}

/** Every tool only reads from Crossref and doi.org. */
export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

/**
 * An error from a tool that lists works. The last list is forgotten too, so that
 * "export those" says there is nothing to export instead of giving the results
 * of the call before.
 */
export function listError(error: unknown, subject?: string): ReturnType<typeof toolError> {
  forgetList();
  return toolError(error, subject);
}
