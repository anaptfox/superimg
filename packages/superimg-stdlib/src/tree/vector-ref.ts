import { isMediaElement } from "./h.js";
import type { MediaChild, MediaElement } from "./node-types.js";

const prefix = "si-vref-";
const referenceProps = new Set(["id", "clip", "clip-path", "mask", "filter", "fill", "stroke", "href", "xlink:href"]);
const localUrl = /url\(\s*(['"]?)#(si-vref-[\w.-]+)\1\s*\)/g;

export function isVectorRef(value: string): boolean {
  return value.startsWith(prefix);
}

/** A stable local definition name, qualified independently for each Vector occurrence. */
export function ref(name: string): string {
  if (!/^[\w.-]+$/.test(name)) throw new TypeError("vector.ref() needs a nonempty name containing only letters, digits, _, . or -");
  return prefix + name;
}

export function scopeVectorRefs(root: MediaElement, occurrence?: string): MediaElement {
  function visit(node: MediaElement, path: string, inheritedScope?: string): MediaElement {
    const scope = node.type === "Vector" ? path : inheritedScope;
    let props = node.props;
    if (scope !== undefined) {
      const qualify = (id: string) => `si-v-${scope.length}-${scope}-${id.slice(prefix.length)}`;
      const urls = (value: string) => value.replace(localUrl, (_, quote: string, id: string) => `url(${quote}#${qualify(id)}${quote})`);
      for (const [key, value] of Object.entries(node.props)) {
        let next = value;
        if (typeof value === "string" && referenceProps.has(key)) {
          const hash = value.startsWith("#") ? "#" : "";
          const id = value.slice(hash.length);
          if (isVectorRef(id)) {
            const qualified = qualify(id);
            next = key === "fill" || key === "stroke" ? `url(#${qualified})` : hash + qualified;
          } else next = urls(value);
        } else if (key === "style") {
          if (typeof value === "string") next = urls(value);
          else if (value && typeof value === "object" && !Array.isArray(value)) {
            const entries = Object.entries(value);
            const updated = entries.map(([property, entry]) => [property, typeof entry === "string" ? urls(entry) : entry]);
            if (updated.some(([, entry], i) => entry !== entries[i]?.[1])) next = Object.fromEntries(updated);
          }
        }
        if (next !== value) props = { ...props, [key]: next };
      }
    }
    function childAt(child: MediaChild, childPath: string): MediaChild {
      if (isMediaElement(child)) return visit(child, childPath, scope);
      if (!Array.isArray(child)) return child;
      return visitChildren(child, childPath);
    }
    function visitChildren(source: readonly MediaChild[], parentPath: string): readonly MediaChild[] {
      const children: MediaChild[] = [];
      let changed = false;
      // Read contents by index. Authored arrays can override map or species.
      for (let index = 0; index < source.length; index++) {
        const child = childAt(source[index], `${parentPath}-${index}`);
        if (child !== source[index]) changed = true;
        children.push(child);
      }
      return changed ? children : source;
    }
    const children = visitChildren(node.children, path);
    return props === node.props && children === node.children ? node : { ...node, props, children };
  }
  return visit(root, occurrence ?? "0", occurrence);
}
