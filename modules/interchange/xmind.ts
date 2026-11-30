import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Work } from "../contracts/index.ts";
import { drawingOf, isItemId } from "../contracts/index.ts";
import { ClipMaker, type Adjusted, type Brought } from "./clip.ts";
import { MINDMAP } from "./library.ts";

/* XMind files and the library's mind map. An XMind file is a zip: XMind 2020 and later keep
 * the map in content.json, XMind 8 in content.xml, and a file written here holds both, so
 * either opens it. Each sheet comes in as one mind map, its central topic the centre and its
 * topics the branches and their points, as deep as they go; a scene's mind maps go out as
 * the sheets of one file. What a mind map has no place for (floating topics, relationships,
 * summaries, boundaries, and the notes, labels, markers, pictures and links on topics) is
 * left out and counted. */

/** A topic and the topics attached to it, in order. */
export interface Topic {
  id?: string;
  title: string;
  children: Topic[];
}
/** One sheet of an XMind file: its title and its central topic. */
export interface Sheet {
  title: string;
  root: Topic;
}
/** What a mind map leaves out of an XMind file, counted. */
type Left = Required<Pick<Adjusted, "floating" | "relations" | "summaries" | "boundaries" | "extras">>;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The sheets of an XMind file, and what of them a mind map leaves out. Throws when the
 * bytes are not an XMind file. */
export function readXmind(bytes: Uint8Array): { sheets: Sheet[]; left: Left } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "content.json" || f.name === "content.xml" });
  } catch {
    throw Error("not an XMind file");
  }
  const left: Left = { floating: 0, relations: 0, summaries: 0, boundaries: 0, extras: 0 };
  if (files["content.json"]) return { sheets: fromJson(JSON.parse(strFromU8(files["content.json"])), left), left };
  if (files["content.xml"]) return { sheets: fromXml(parseXml(strFromU8(files["content.xml"])), left), left };
  throw Error("not an XMind file");
}

/** XMind 2020 and later: an array of sheets, each with its root topic. */
function fromJson(content: unknown, left: Left): Sheet[] {
  const topic = (t: unknown): Topic => {
    const r = isRecord(t) ? t : {};
    const kids = isRecord(r.children) ? r.children : {};
    left.floating += list(kids.detached).length;
    left.summaries += list(r.summaries).length;
    left.boundaries += list(r.boundaries).length;
    const notes = isRecord(r.notes) && Object.keys(r.notes).length > 0;
    if (notes || list(r.labels).length || list(r.markers).length || r.image || r.href) left.extras++;
    return { id: text(r.id) || undefined, title: text(r.title), children: list(kids.attached).map(topic) };
  };
  return list(content).flatMap((s) => {
    if (!isRecord(s) || !isRecord(s.rootTopic)) return [];
    left.relations += list(s.relationships).length;
    return [{ title: text(s.title), root: topic(s.rootTopic) }];
  });
}

/** XMind 8: sheets of nested topic elements. */
function fromXml(root: XmlElement, left: Left): Sheet[] {
  const topic = (t: XmlElement): Topic => {
    const groups = child(t, "children")?.children.filter(isElement) ?? [];
    const of = (type: string) => groups.filter((g) => g.name === "topics" && g.attrs.type === type).flatMap((g) => elements(g, "topic"));
    left.floating += of("detached").length;
    left.summaries += elements(child(t, "summaries"), "summary").length;
    left.boundaries += elements(child(t, "boundaries"), "boundary").length;
    if (["notes", "labels", "marker-refs", "img"].some((n) => child(t, n)) || t.attrs.href) left.extras++;
    return { id: t.attrs.id || undefined, title: words(child(t, "title")), children: of("attached").map(topic) };
  };
  return elements(root, "sheet").flatMap((s) => {
    const t = child(s, "topic");
    if (!t) return [];
    left.relations += elements(child(s, "relationships"), "relationship").length;
    return [{ title: words(child(s, "title")), root: topic(t) }];
  });
}

/* —— a mind map's data —— */

/** A point of a mind map as its data holds it. */
export interface MindNode {
  id: string;
  label: string;
  children?: MindNode[];
}
export interface MindmapData {
  center: string;
  branches: MindNode[];
}
/** A topic's children as a mind map's points, each with an id unique within the map: the
 * topic's own where it can be one. */
function nodes(topics: Topic[], taken: Set<string>): MindNode[] {
  return topics.map((t) => {
    let id = t.id && isItemId(t.id) && !taken.has(t.id) ? t.id : "";
    for (let n = taken.size + 1; !id; n++) if (!taken.has("t" + n)) id = "t" + n;
    taken.add(id);
    const children = nodes(t.children, taken);
    return children.length ? { id, label: t.title, children } : { id, label: t.title };
  });
}
export const mindmapOf = (sheet: Sheet): MindmapData => ({
  center: sheet.root.title,
  branches: nodes(sheet.root.children, new Set()),
});

/** About how wide words are drawn at a size: a full width for Chinese, Japanese and Korean,
 * a little over half for the rest. */
const wide = (s: string, size: number) =>
  [...s].reduce((w, ch) => w + (/[⺀-鿿가-힯＀-￯]/.test(ch) ? 1 : 0.58), 0) * size;
/** The box a mind map needs to draw at its text size without crowding: as tall as its
 * busier side's points stacked a line apart, as wide as its widest words at each level. */
export function mindmapSize(data: MindmapData, size = 14) {
  const leaves = (n: MindNode | string): number =>
    typeof n === "string" || !n.children?.length ? 1 : n.children.reduce((s, c) => s + leaves(c), 0);
  const half = Math.ceil(data.branches.length / 2);
  const sides = [data.branches.slice(0, half), data.branches.slice(half)];
  const tall = Math.max(1, ...sides.map((side) => side.reduce((s, b) => s + leaves(b), 0)));
  const reach = (side: MindNode[]) => {
    const widest: number[] = [];
    const walk = (n: MindNode, depth: number) => {
      const w = depth === 1 ? wide(n.label, size) * 1.1 + size * 1.6 : wide(n.label, size * 0.92) + size * 0.4;
      widest[depth] = Math.max(widest[depth] ?? 0, w);
      n.children?.forEach((c) => walk(c, depth + 1));
    };
    side.forEach((b) => walk(b, 1));
    const levels = widest.filter((w) => w !== undefined);
    return levels.reduce((s, w) => s + w, 0) + size * (1.6 + 1.4 * levels.length);
  };
  const centre = wide(data.center, size * 1.25) * 1.1 + size * 2.5;
  return {
    width: Math.round(Math.max(760, centre + 2 * Math.max(...sides.map(reach)) + size)),
    height: Math.round(Math.max(380, tall * size * 2.4 + size * 2)),
  };
}

/** An XMind file as a clip: each sheet a mind map, side by side, with what was left out. */
export function fromXmind(bytes: Uint8Array): Brought {
  const { sheets, left } = readXmind(bytes);
  const made = new ClipMaker();
  let x = 0;
  for (const sheet of sheets) {
    const data = mindmapOf(sheet);
    const { width, height } = mindmapSize(data);
    made.module(
      {
        bounds: { x, y: 0, width, height },
        drawingId: made.material(MINDMAP),
        data: { ...data },
        ...(sheet.title && sheet.title !== data.center ? { label: sheet.title } : {}),
      },
      "mindmap",
    );
    x += width + 80;
  }
  return { clip: made.clip(), adjusted: left };
}

/* —— out —— */

/** The scene's mind maps as XMind sheets, in reading order; none when it has none. */
export function sheetsOf(work: Work, sceneId: string): Sheet[] {
  const maps = work.scenes[sceneId].modules
    .filter((m) => m.drawingId === MINDMAP && !work.drawings[m.drawingId])
    .sort((a, b) => a.bounds.y - b.bounds.y || a.bounds.x - b.bounds.x);
  return maps.map((m) => {
    const d = { ...(drawingOf(work, m.drawingId)?.defaults ?? {}), ...m.data } as Record<string, unknown>;
    const topic = (n: unknown): Topic =>
      typeof n === "string"
        ? { title: n, children: [] }
        : isRecord(n)
          ? { id: text(n.id) || undefined, title: text(n.label), children: list(n.children).map(topic) }
          : { title: "", children: [] };
    const center = text(d.center);
    return { title: m.label || center, root: { title: center, children: list(d.branches).map(topic) } };
  });
}

/** Sheets as an XMind file both XMind 2020 and later and XMind 8 open. */
export function toXmind(sheets: Sheet[]): Uint8Array {
  // Every sheet and topic has an id unique in the file: its own where it has one.
  const taken = new Set<string>();
  const idOf = (own?: string) => {
    let id = own && !taken.has(own) ? own : "";
    for (let n = taken.size + 1; !id; n++) if (!taken.has("drawy-" + n)) id = "drawy-" + n;
    taken.add(id);
    return id;
  };
  type Ided = { id: string; title: string; children: Ided[] };
  const ided = (t: Topic): Ided => ({ id: idOf(t.id), title: t.title, children: t.children.map(ided) });
  const all = sheets.map((s, i) => ({ id: idOf(), title: s.title || `Sheet ${i + 1}`, root: ided(s.root) }));
  const json = (t: Ided, root = false): Record<string, unknown> => ({
    id: t.id,
    class: "topic",
    title: t.title,
    ...(root ? { structureClass: STRUCTURE } : {}),
    ...(t.children.length ? { children: { attached: t.children.map((c) => json(c)) } } : {}),
  });
  const xml = (t: Ided, root = false): string =>
    `<topic id="${escape(t.id)}"${root ? ` structure-class="${STRUCTURE}"` : ""}><title>${escape(t.title)}</title>` +
    (t.children.length ? `<children><topics type="attached">${t.children.map((c) => xml(c)).join("")}</topics></children>` : "") +
    "</topic>";
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="no"?>';
  return zipSync({
    "content.json": strToU8(JSON.stringify(all.map((s) => ({ id: s.id, class: "sheet", title: s.title, rootTopic: json(s.root, true) })))),
    "metadata.json": strToU8(JSON.stringify({ dataStructureVersion: "2", creator: { name: "DrawY" } })),
    "manifest.json": strToU8(JSON.stringify({ "file-entries": { "content.json": {}, "metadata.json": {} } })),
    "content.xml": strToU8(
      `${head}<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" xmlns:fo="http://www.w3.org/1999/XSL/Format" xmlns:svg="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink" version="2.0">` +
        all.map((s) => `<sheet id="${escape(s.id)}">${xml(s.root, true)}<title>${escape(s.title)}</title></sheet>`).join("") +
        "</xmap-content>",
    ),
    "META-INF/manifest.xml": strToU8(
      `${head}<manifest xmlns="urn:xmind:xmap:xmlns:manifest:1.0"><file-entry full-path="content.xml" media-type="text/xml"/><file-entry full-path="META-INF/" media-type=""/><file-entry full-path="META-INF/manifest.xml" media-type="text/xml"/></manifest>`,
    ),
  });
}
/** Branches on both sides, clockwise from the top right, as the library's mind map draws them. */
const STRUCTURE = "org.xmind.ui.map.clockwise";

/* —— the XML XMind 8 writes —— */

interface XmlElement {
  /** The name without its namespace prefix. */
  name: string;
  attrs: Record<string, string>;
  children: (XmlElement | string)[];
}
const isElement = (n: XmlElement | string): n is XmlElement => typeof n !== "string";
const child = (el: XmlElement | undefined, name: string) => el?.children.find((c): c is XmlElement => isElement(c) && c.name === name);
const elements = (el: XmlElement | undefined, name: string) =>
  el?.children.filter((c): c is XmlElement => isElement(c) && c.name === name) ?? [];
const words = (el: XmlElement | undefined): string =>
  el ? el.children.map((c) => (isElement(c) ? words(c) : c)).join("") : "";
const escape = (s: string) =>
  s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) =>
    e[0] === "#" ? String.fromCodePoint(parseInt(e[1] === "x" || e[1] === "X" ? e.slice(2) : e.slice(1), e[1] === "x" || e[1] === "X" ? 16 : 10)) : (ENTITIES[e] ?? all),
  );
const local = (name: string) => name.slice(name.indexOf(":") + 1);
/** A well-formed XML document's root element: elements, attributes and text, with
 * declarations, comments and processing instructions passed over. */
export function parseXml(source: string): XmlElement {
  const top: XmlElement = { name: "", attrs: {}, children: [] };
  const open = [top];
  const tag = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  const attr = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let at = 0;
  for (let m: RegExpExecArray | null; (m = tag.exec(source)); ) {
    const here = open.at(-1)!;
    if (m.index > at) here.children.push(unescape(source.slice(at, m.index)));
    at = tag.lastIndex;
    if (m[1] !== undefined) here.children.push(m[1]);
    else if (m[2]) {
      if (open.length > 1) open.pop();
    } else if (m[3]) {
      const el: XmlElement = { name: local(m[3]), attrs: {}, children: [] };
      for (const a of (m[4] ?? "").matchAll(attr)) el.attrs[local(a[1])] = unescape(a[2] ?? a[3] ?? "");
      here.children.push(el);
      if (!m[5]) open.push(el);
    }
  }
  const root = top.children.find(isElement);
  if (!root) throw Error("not XML");
  return root;
}
