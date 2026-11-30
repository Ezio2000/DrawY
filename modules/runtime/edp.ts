import type { Bounds, Fields, Point } from "../contracts/index.ts";
import { getAt, isItemId, textsIn } from "../contracts/index.ts";
import { boxOutline } from "../contracts/geometry.ts";

/* The editable drawing protocol: a drawing says which of what it draws stands for which of
 * its data, so a person can change it there. Words are a data path, a group of shapes an
 * item of a list, a spot a place for a new item, a region something a reference can point
 * at, a mark something to drag. The renderer gathers what a module declared each time it is
 * drawn, checks every path against the module's data, and measures it on the scene only when
 * the editor asks; the editor reads nothing else of a drawing. */

export type HandleKind = "ref" | "scalar" | "point";
/** What a drawing declares, in its own units (its box from 0,0). */
export interface Declared {
  slots: { list: string; index: number; at: Point }[];
  /** A point handle carries how a place in the drawing's units reads as its value. */
  handles: { path: string; kind: HandleKind; at: Point; axis?: "x" | "y"; scale?: number; unproject?: (x: number, y: number) => unknown }[];
  creates: { list: string; between: [string, string]; fields?: Record<string, unknown>; rows?: "x" | "y" }[];
  /** Marks a press on which turns values on or off together, such as a topic folded (on
   * when all are), and the part they belong to: the one the first is a value of, unless the
   * drawing named another. */
  toggles: { paths: string[]; at: Point; part: string }[];
  outline?: string | Bounds;
  /** The size the drawing needs to show its data without crowding it, in its own units. */
  needs?: { width: number; height: number };
}
/** Everything a module offers to edit, on the scene. */
export interface EditMap {
  texts: { path: string; box: Bounds }[];
  /** `children` is the list a part that is no item of a list holds its own items in: the
   * centre of a mind map, whose items are its branches. */
  parts: { path: string; box: Bounds; reorder?: "x" | "y"; children?: string }[];
  slots: { list: string; index: number; at: Point }[];
  anchors: { list: string; id: string; box: Bounds; shape?: string }[];
  handles: Declared["handles"];
  creates: Declared["creates"];
  toggles: Declared["toggles"];
  /** Where links meet it, as a line round it; its box unless it declared one. */
  outline: Point[];
  needs?: Declared["needs"];
}
/** The calls a drawing makes to declare what it draws. Each that marks an element takes it
 * last, or returns the attributes to write into markup instead. */
export interface EditableAPI {
  /** These words are the value at `path`. Numbers, units and the like go in another element. */
  text(path: string, el?: Element): string | Element;
  /** These shapes are one item of a list, at `path`; `reorder` the axis dragging moves it along.
   * A part that is no item (a mind map's centre) names in `children` the list its items go in. */
  part(path: string, options?: { reorder?: "x" | "y"; children?: string } | Element, el?: Element): string | Element;
  /** A new item of `list` can go in here, before the item at `index`. */
  slot(list: string, index: number, at: Point): string;
  /** What a reference to item `id` of `list` can be dropped on, such as a lifeline. */
  anchor(list: string, id: string, options?: { shape?: string } | Element, el?: Element): string | Element;
  /** A mark to drag: onto an anchor to point a reference elsewhere, along an axis to change a
   * number (`scale` data units per unit dragged), or on a map to move a place. */
  handle(path: string, options: { kind: HandleKind; at: Point; axis?: "x" | "y"; scale?: number; unproject?: (x: number, y: number) => unknown }): string;
  /** Dragging from one anchor of `list`'s references to another makes an item of `list` with
   * `between` set to the two, placed among the slots along `rows`. */
  create(options: { list: string; between: [string, string]; fields?: Record<string, unknown>; rows?: "x" | "y" }): string;
  /** Where links meet the module: an SVG path in its units, or a box. */
  outline(shape: string | Bounds): string;
  /** A mark at `at` a press on which turns the value at `path` on or off: a topic folded
   * or opened. Given several paths, it is on when all are and turns them all, as a mind
   * map's centre folds or opens every branch. It belongs to the part the (first) value is a
   * field of, or to `part`. */
  toggle(path: string | string[], at: Point, options?: { part?: string }): string;
  /** The path of an item of a list: by its id when it has one, else by its place. */
  path(list: string, item: unknown, index: number): string;
  /** The size the drawing needs to show its data without crowding it: a module drawn
   * smaller grows to it as a person adds to it, and the author is told it is crowded. */
  needs(size: { width: number; height: number }): string;
}
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
/** A drawing's declarations, made as it draws. `live` is false for a drawing drawn inside
 * another, whose marks would name data that is not the module's. */
export function editable(live = true) {
  const declared: Declared = { slots: [], handles: [], creates: [], toggles: [] };
  const mark = (name: string, value: string, el?: Element): string | Element => {
    if (el) {
      if (live) el.setAttribute(name, value);
      return el;
    }
    return live ? ` ${name}="${attr(value)}"` : "";
  };
  const api: EditableAPI = {
    text: (path, el) => mark("data-edp-text", path, el),
    part: (path, options, el) => {
      const element = options instanceof Element ? options : el;
      const o = options instanceof Element ? undefined : options;
      return mark("data-edp-part", o?.reorder || o?.children ? [path, o.reorder ?? "", o.children ?? ""].join("|") : path, element);
    },
    anchor: (list, id, options, el) => {
      const element = options instanceof Element ? options : el;
      const shape = options instanceof Element ? undefined : options?.shape;
      return mark("data-edp-anchor", [list, id, shape ?? ""].join("|"), element);
    },
    slot: (list, index, at) => {
      if (live) declared.slots.push({ list, index, at: { x: at.x, y: at.y } });
      return "";
    },
    handle: (path, o) => {
      if (live)
        declared.handles.push({
          path,
          kind: o.kind,
          at: { x: o.at.x, y: o.at.y },
          ...(o.axis ? { axis: o.axis } : {}),
          ...(o.scale ? { scale: o.scale } : {}),
          ...(typeof o.unproject === "function" ? { unproject: o.unproject } : {}),
        });
      return "";
    },
    create: (o) => {
      if (live) declared.creates.push({ ...o });
      return "";
    },
    toggle: (path, at, o) => {
      const paths = [path].flat();
      if (live && paths.length) declared.toggles.push({ paths, at: { x: at.x, y: at.y }, part: o?.part ?? paths[0].slice(0, Math.max(0, paths[0].lastIndexOf("."))) });
      return "";
    },
    outline: (shape) => {
      if (live) declared.outline = shape;
      return "";
    },
    needs: (size) => {
      if (live && Number.isFinite(size?.width) && Number.isFinite(size?.height))
        declared.needs = { width: Math.ceil(size.width), height: Math.ceil(size.height) };
      return "";
    },
    path: (list, item, index) =>
      `${list}.${item && typeof item === "object" && isItemId((item as { id?: unknown }).id) ? "#" + (item as { id: string }).id : index}`,
  };
  return { api, declared };
}
/** What a drawing marked in what it drew, as written. */
function marks(root: ParentNode) {
  const all = (name: string) => [...root.querySelectorAll(`[${name}]`)].map((el) => ({ el, value: el.getAttribute(name)! }));
  return {
    texts: all("data-edp-text").map(({ el, value }) => ({ el, path: value })),
    parts: all("data-edp-part").map(({ el, value }) => {
      const [path, reorder, children] = value.split("|");
      return { el, path, reorder: (reorder || undefined) as "x" | "y" | undefined, ...(children ? { children } : {}) };
    }),
    anchors: all("data-edp-anchor").map(({ el, value }) => {
      const [list, id, shape] = value.split("|");
      return { el, list, id, shape: shape || undefined };
    }),
  };
}
/** The paths a drawing declared that its data does not hold, each said once. */
export function strayPaths(root: ParentNode, declared: Declared, data: Record<string, unknown>) {
  const m = marks(root);
  const wrong = new Set<string>();
  const there = (path: string) => getAt(data, path) !== undefined;
  for (const { path } of [...m.texts, ...m.parts]) if (!there(path)) wrong.add(path);
  for (const h of declared.handles) if (!there(h.path)) wrong.add(h.path);
  for (const a of m.anchors) {
    const list = getAt(data, a.list);
    if (!Array.isArray(list) || !list.some((x) => x && typeof x === "object" && (x as { id?: unknown }).id === a.id))
      wrong.add(`${a.list}.#${a.id}`);
  }
  for (const s of declared.slots) {
    const list = getAt(data, s.list);
    if (list !== undefined && (!Array.isArray(list) || s.index < 0 || s.index > list.length)) wrong.add(`${s.list}.${s.index}`);
  }
  for (const c of declared.creates) if (getAt(data, c.list) !== undefined && !Array.isArray(getAt(data, c.list))) wrong.add(c.list);
  return [...wrong];
}
/** The words of a part's data its drawing shows without marking them as that data. */
export function unmarkedTexts(root: ParentNode, fields: Fields, data: Record<string, unknown>) {
  const marked = new Set(marks(root).texts.map((t) => t.path));
  // Only words outside marked ones count: a tick marked as its own words may hold the unit.
  const shown: string[] = [];
  const walk = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const parent = walk.currentNode.parentElement;
    if (parent && !parent.closest("style,script,defs,title,[data-edp-text]")) shown.push(walk.currentNode.textContent ?? "");
  }
  const drawn = shown.join("\n");
  return textsIn(fields, data).filter((t) => !marked.has(t.path) && drawn.includes(t.text));
}
const sampled = (d: string, root: Node): Point[] => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  root.appendChild(svg);
  try {
    const length = path.getTotalLength();
    const n = Math.min(160, Math.max(8, Math.ceil(length / 6)));
    return Array.from({ length: n + 1 }, (_, i) => {
      const p = path.getPointAtLength((length * i) / n);
      return { x: p.x, y: p.y };
    });
  } catch {
    return [];
  } finally {
    svg.remove();
  }
};
/** What a drawn module declared, measured on the scene: `host` holds it at `bounds`. */
export function measure(host: HTMLElement, bounds: Bounds, declared: Declared): EditMap | undefined {
  const root = host.shadowRoot;
  const frame = host.getBoundingClientRect();
  if (!root || !frame.width || !frame.height) return undefined;
  const k = frame.width / bounds.width;
  const box = (el: Element): Bounds | undefined => {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return undefined;
    return {
      x: bounds.x + (r.left - frame.left) / k,
      y: bounds.y + (r.top - frame.top) / k,
      width: Math.max(1, r.width / k),
      height: Math.max(1, r.height / k),
    };
  };
  const at = (p: Point) => ({ x: bounds.x + p.x, y: bounds.y + p.y });
  const m = marks(root);
  const placed = <T extends { el: Element }>(list: T[]) =>
    list.flatMap(({ el, ...rest }) => {
      const b = box(el);
      return b ? [{ ...rest, box: b }] : [];
    });
  const shape = declared.outline;
  const outline =
    typeof shape === "string"
      ? sampled(shape, root).map(at)
      : shape
        ? boxOutline({ ...shape, x: bounds.x + shape.x, y: bounds.y + shape.y })
        : boxOutline(bounds);
  return {
    texts: placed(m.texts),
    parts: placed(m.parts),
    anchors: placed(m.anchors),
    slots: declared.slots.map((s) => ({ ...s, at: at(s.at) })),
    handles: declared.handles.map((h) => ({ ...h, at: at(h.at) })),
    creates: declared.creates,
    toggles: declared.toggles.map((g) => ({ ...g, at: at(g.at) })),
    outline: outline.length > 1 ? outline : boxOutline(bounds),
    ...(declared.needs ? { needs: declared.needs } : {}),
  };
}
