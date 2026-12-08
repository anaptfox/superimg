const HTML_ESCAPE_TEST = /[&<>"']/;
const HTML_ESCAPE_RE = /[&<>"']/g;
const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#039;",
};
const replaceEntity = (character: string): string => HTML_ENTITIES[character] ?? character;

/** Escape text inserted by layout-tree primitives. */
export function escapeHtml(value: string): string {
  if (typeof value === "string" && !HTML_ESCAPE_TEST.test(value)) return value;
  return value.replace(HTML_ESCAPE_RE, replaceEntity);
}
