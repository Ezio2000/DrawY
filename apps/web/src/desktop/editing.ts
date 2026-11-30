import { useEffect, useRef, useState } from "react";
import type { Canvas, CanvasTool } from "../../../../modules/canvas/index.ts";
import { drawingOf, getAt, type Bounds, type Point, type Work, type WorkEdit } from "../../../../modules/contracts/index.ts";
import {
  applied,
  carried,
  childrenOf,
  composed,
  duplicateItem,
  following,
  insertItem,
  isClip,
  labelOf,
  listOf,
  moveItem,
  moveItemTo,
  outdentItem,
  pasteOutline,
  retarget as retargetItem,
  setAt,
  setEach,
  wordsFor,
  wordsOf,
  type Alignment,
  type Clip,
  type Look,
  type Side,
  type Stacking,
} from "../../../../modules/editing/index.ts";
import type { DrawingMaterial, Material, PictureMaterial } from "@drawy/materials/schema";
import { CLIP_TYPE, Clipboard, newer } from "../session/clip.ts";
import { incoming } from "../interchange.ts";
import { useSelect, useStore } from "../session/store.ts";
import type { WorkSession } from "../session/work.ts";
import { useT } from "../i18n.tsx";
import type { Retyped } from "../Editor.tsx";

/* Editing by hand with a mouse and a keyboard: the tools in the tray beside the canvas, the
 * menu on a right click, the system clipboard and the shortcuts. The session's operations
 * act on the parts they are given; here they act on what is selected. */

/** The shapes a figure is built from, each a tool of its own: drawn as a box dragged out on
 * the canvas, or placed at a press. */
export const shapes = ["box", "pill", "circle", "diamond", "cylinder", "document", "callout"] as const;
export type Shape = (typeof shapes)[number];
/** What a press on the canvas does while editing: select and move, move the view, place
 * words, draw a shape, draw a line freehand (pen) or straight (arrow: a link wherever an end
 * lands on a module or a link), or rub parts out. */
export type Tool = "select" | "hand" | "text" | "pen" | "arrow" | "erase" | Shape;
const isShape = (tool: Tool): tool is Shape => (shapes as readonly string[]).includes(tool);

/** The library drawing a shape is drawn with, the data that makes it that shape around its
 * words, and the size it takes where it is placed without a box. */
const stamps: Record<
  Shape,
  { material: string; data: (words: string) => Record<string, unknown>; size: [number, number] }
> = {
  box: { material: "node", data: (title) => ({ title }), size: [180, 80] },
  pill: { material: "node", data: (title) => ({ title, shape: "pill" }), size: [180, 72] },
  circle: { material: "node", data: (title) => ({ title, shape: "circle" }), size: [120, 120] },
  diamond: { material: "node", data: (title) => ({ title, shape: "diamond" }), size: [180, 120] },
  cylinder: { material: "node", data: (title) => ({ title, shape: "cylinder" }), size: [160, 110] },
  document: { material: "node", data: (title) => ({ title, shape: "document" }), size: [170, 110] },
  callout: { material: "callout", data: (text) => ({ text }), size: [240, 100] },
};
/** The canvas's tool for each of the editor's. */
const canvasTool = (tool: Tool): CanvasTool =>
  tool === "select" || tool === "hand" || tool === "pen" || tool === "arrow" || tool === "erase"
    ? tool
    : "draw";

/** The parts last copied, shared by every work and, through local storage, every tab. */
const clipboard = new Clipboard();
/** The look last copied from a part, to give to others in any scene of this page. */
let brush: Look | null = null;

const typing = (target: EventTarget | null) =>
  !!(target as Element | null)?.closest?.("input,textarea,select,[contenteditable]");
/** Keys typed after a key made a new item and before the field to type into it is there:
 * kept for that field, so they neither go nowhere nor pick up the tools their letters name.
 * It stops keeping them once the field takes them, or after a while if none comes. */
const ahead = {
  keys: "",
  until: 0,
  get open() {
    return Date.now() < this.until;
  },
  start() {
    this.keys = "";
    this.until = Date.now() + 1500;
  },
  take() {
    const keys = this.keys;
    this.keys = "";
    this.until = 0;
    return keys;
  },
};

export function useEditing({
  session,
  canvas,
  editing,
  selected,
  links,
  pick,
  retype,
  help,
}: {
  session: WorkSession;
  canvas: Canvas | undefined;
  /** Whether the editor is open. */
  editing: boolean;
  /** The modules selected. */
  selected: string[];
  /** The links selected, with the modules or alone. */
  links: string[];
  /** Asks for a material from the library, of one kind. */
  pick: (kind: "picture" | "drawing", chosen: (m: Material) => void) => void;
  /** Starts changing words where they are drawn. */
  retype: (p: Retyped) => void;
  /** Shows the shortcuts and gestures. */
  help: () => void;
}) {
  const [tool, setTool] = useState<Tool>("select");
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  // Mermaid or Excalidraw being brought in, in a dialog of its own.
  const [bringing, setBringing] = useState(false);
  const [brushed, setBrushed] = useState(!!brush);
  const t = useT();
  const clipped = useStore(clipboard);
  const base = session.ops;
  const canvasRef = useRef(canvas);
  canvasRef.current = canvas;
  const { locked, sceneId } = useSelect(session, (s) => ({ locked: s.locked, sceneId: s.sceneId }));
  useEffect(() => canvas?.setTool(canvasTool(tool)), [tool, canvas]);
  useEffect(() => {
    if (!editing) {
      setTool("select");
      setMenu(undefined);
      setBringing(false);
    }
  }, [editing]);
  /** Types into a new item at once, selected as the part it is: the field opens straight
   * away, where the part pressed on is until the new item is drawn, so nothing typed waits
   * for the edit to be saved. Its words start as `words`, selected to be typed over. */
  const typeInto = (moduleId: string, path: string, words: string, near?: string) => {
    const c = canvasRef.current;
    const w = session.get().shown;
    const m = w?.scenes[sceneId]?.modules.find((x) => x.id === moduleId);
    if (!c || !w || !m) return;
    const at = wordsOf(w, m, path);
    c.selectPart({ moduleId, path });
    ahead.start();
    retype({
      kind: "text",
      moduleId,
      path: at,
      text: words,
      place: () => (c.wordsAt(moduleId, at) ?? (near ? c.wordsAt(moduleId, near) : undefined) ?? c.wordsIn(moduleId))!.place(),
      typed: () => ahead.take(),
    });
  };
  /** The value that folds a part's own items away (a topic's `collapsed`), if it has one: a
   * toggle of the part that is one value of its own. */
  const foldOf = (moduleId: string, part: string) =>
    canvasRef.current?.editMap(moduleId)?.toggles.find((g) => g.part === part && g.paths.length === 1 && g.paths[0].startsWith(part + "."))?.paths[0];
  /** Inserts a new item into a list of a module, showing words to type over, and types into
   * it; `near` is the part the key or press came from. `open` is a toggle turned off with it,
   * as a folded topic opens to show the topic added under it. */
  const insertTyped = (moduleId: string, list: string, index: number, values: Record<string, unknown> = {}, near?: string, open?: string) => {
    let path = "";
    const words = t.edit.newText;
    void base.edit((w, s) => {
      const opened = open ? setAt(w, s, moduleId, open, false) : null;
      const w2 = opened ? applied(w, opened) : w;
      const m = w2.scenes[s]?.modules.find((x) => x.id === moduleId);
      const r = insertItem(w2, s, moduleId, list, index, { ...(m ? wordsFor(w2, m, list, words) : {}), ...values });
      path = r.path;
      return opened ? (composed(opened, r.edit) as WorkEdit) : r.edit;
    });
    // The edit is drawn as soon as it is made, before it is saved.
    if (path) typeInto(moduleId, path, words, near);
  };
  /** What is done to the items of a drawing's lists on the canvas: each one hand edit. */
  const items = {
    insert({ moduleId, list, index }: { moduleId: string; list: string; index: number }) {
      // Pressed under a folded topic, the topic opens to show what is added.
      const holder = canvasRef.current?.editMap(moduleId)?.parts.find((p) => p.children === list || (list.startsWith(p.path + ".") && !list.slice(p.path.length + 1).includes(".")));
      const fold = holder && foldOf(moduleId, holder.path);
      const m = session.get().shown?.scenes[sceneId]?.modules.find((x) => x.id === moduleId);
      const shut = fold && m && getAt({ ...(drawingOf(session.get().shown!, m.drawingId)?.defaults ?? {}), ...m.data }, fold) ? fold : undefined;
      insertTyped(moduleId, list, index, {}, holder?.path, shut);
    },
    toggle({ moduleId, paths, value }: { moduleId: string; paths: string[]; value: boolean }) {
      void base.edit((w, s) => setEach(w, s, moduleId, paths, value));
    },
    reorder({ moduleId, list, item, to, into }: { moduleId: string; list: string; item: string | number; to: number; into?: string }) {
      if (!into || into === list) return void base.edit((w, s) => moveItem(w, s, moduleId, list, item, to));
      // A topic taken to another branch stays selected where it went.
      let path = "";
      void base
        .edit((w, s) => {
          const r = moveItemTo(w, s, moduleId, list, item, into, to);
          path = r?.path ?? "";
          return r?.edit ?? null;
        })
        .then((done) => done && path && canvasRef.current?.selectPart({ moduleId, path }));
    },
    retarget({ moduleId, path, to }: { moduleId: string; path: string; to: string }) {
      void base.edit((w, s) => retargetItem(w, s, moduleId, path, to));
    },
    setValue({ moduleId, path, value }: { moduleId: string; path: string; value: unknown }) {
      // A place given as fields of its record (a point on a map) changes those fields.
      if (value && typeof value === "object" && !Array.isArray(value))
        base.setItem(moduleId, path, value as Record<string, unknown>);
      else void base.edit((w, s) => setAt(w, s, moduleId, path, value));
    },
    create({ moduleId, list, index, values }: { moduleId: string; list: string; index: number; values: Record<string, unknown> }) {
      insertTyped(moduleId, list, index, values);
    },
  };
  /** What the keyboard does to the part selected inside a module, if it does anything, as
   * in outliners and mind maps: Enter makes the next item as its list says (Shift+Enter the
   * one before), Tab an item under it (a node of a tree, the centre of a mind map), or else
   * the one its list makes with Tab; Shift+Tab takes a node of a tree out a level. The arrows
   * go to the nearest part that way, Alt with them moves it among its list, Delete takes it
   * out with what referred to it, Cmd+D copies it and F2 changes its words. A part that is
   * no item of a list (a mind map's centre) is never taken out or copied. */
  const partKey = (e: KeyboardEvent): boolean => {
    const c = canvasRef.current;
    const part = c?.selectedPart;
    const w = session.get().shown;
    const m = part && w?.scenes[sceneId]?.modules.find((x) => x.id === part.moduleId);
    if (!c || !part || !w || !m) return false;
    const at = listOf(w, m, part.path);
    const under = childrenOf(w, m, part.path) ?? c.editMap(m.id)?.parts.find((p) => p.path === part.path)?.children;
    const mod = e.metaKey || e.ctrlKey;
    const moveTo = (make: (w2: Work, s: string) => { edit: WorkEdit; path: string } | null) => {
      let path = "";
      void base
        .edit((w2, s) => {
          const r = make(w2, s);
          if (!r) return null;
          path = r.path;
          return r.edit;
        })
        .then((done) => done && path && c.selectPart({ moduleId: m.id, path }));
    };
    // The toggle of the part (a topic's folding, or every branch's from a mind map's centre),
    // and the value that folds its own items away, if they are.
    const own = c.editMap(m.id)?.toggles.find((g) => g.part === part.path);
    const fold = foldOf(m.id, part.path);
    const shut = fold && getAt({ ...(drawingOf(w, m.drawingId)?.defaults ?? {}), ...m.data }, fold) ? fold : undefined;
    if (own && mod && e.code === "Slash") {
      c.toggle(m.id, own.paths);
      return true;
    }
    const childCount = () => {
      const list = under && getAt({ ...(drawingOf(w, m.drawingId)?.defaults ?? {}), ...m.data }, under);
      return Array.isArray(list) ? list.length : 0;
    };
    if (e.key === "F2") {
      const words = c.wordsAt(m.id, part.path);
      if (words) retype(words);
      return !!words;
    }
    const way = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const;
    if (e.key in way && !mod && !e.altKey && !e.shiftKey) {
      const next = c.partToward(m.id, part.path, way[e.key as keyof typeof way]);
      if (next) c.selectPart(next);
      return true;
    }
    if (e.key === "Enter" && !mod) {
      if (at) insertTyped(m.id, at.list, e.shiftKey ? at.place : at.place + 1, following(at.value, at.field.next?.enter), part.path);
      else if (under) insertTyped(m.id, under, childCount(), {}, part.path, shut);
      else return false;
      return true;
    }
    if (e.key === "Tab" && !mod) {
      if (e.shiftKey && at?.field.item.type === "tree") moveTo((w2, s) => outdentItem(w2, s, m.id, part.path));
      else if (!e.shiftKey && under) insertTyped(m.id, under, childCount(), {}, part.path, shut);
      else if (at?.field.next?.tab) insertTyped(m.id, at.list, e.shiftKey ? at.place : at.place + 1, following(at.value, at.field.next.tab), part.path);
      else return false;
      return true;
    }
    // A part that is no item stays: the key does nothing to it, nor to its module.
    if (!at) return e.key === "Delete" || e.key === "Backspace" || (mod && e.code === "KeyD");
    if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const to = at.place + (e.key === "ArrowUp" ? -1 : 1);
      void base.edit((w2, s) => moveItem(w2, s, m.id, at.list, at.item, to));
      return true;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      base.removeItem(m.id, at.list, at.item);
      c.selectPart(null);
      return true;
    }
    if (mod && e.code === "KeyD") {
      moveTo((w2, s) => duplicateItem(w2, s, m.id, at.list, at.item));
      return true;
    }
    return false;
  };
  /** Words pasted with a topic of a tree selected (or a part holding items, such as a mind
   * map's centre): its lines become topics under it, nested as they are indented, opening
   * it if it was folded. False when nothing selected takes them. */
  const pasteUnder = (text: string): boolean => {
    const c = canvasRef.current;
    const part = c?.selectedPart;
    const w = session.get().shown;
    const m = part && w?.scenes[sceneId]?.modules.find((x) => x.id === part.moduleId);
    if (!c || !part || !w || !m) return false;
    const under = childrenOf(w, m, part.path) ?? c.editMap(m.id)?.parts.find((p) => p.path === part.path)?.children;
    const fold = foldOf(m.id, part.path);
    if (!under) return false;
    void base.edit((w2, s) => {
      const now = w2.scenes[s]?.modules.find((x) => x.id === m.id);
      const shut = fold && now && getAt({ ...(drawingOf(w2, now.drawingId)?.defaults ?? {}), ...now.data }, fold);
      const opened = shut ? setAt(w2, s, m.id, fold, false) : null;
      const r = pasteOutline(opened ? applied(w2, opened) : w2, s, m.id, under, text);
      if (!r) return null;
      return opened ? (composed(opened, r.edit) as WorkEdit) : r.edit;
    });
    return true;
  };
  /** Changes a new module's words where they are drawn, once it is. */
  const retypeNew = (made: Promise<string | undefined>) =>
    void made.then((id) => {
      const words = id && canvasRef.current?.wordsIn(id);
      if (words) retype(words);
    });
  /** Everything selected: the modules, then the links. */
  const parts = () => [...selected, ...links];

  const ops = {
    ...base,
    /** Takes out what is selected: modules and links. */
    remove: () => base.remove(parts()),
    /** Takes out the parts the eraser went over. */
    erase: (ids: string[]) => base.remove(ids),
    /** Links two modules; drawn with the arrow tool, the hand then takes up selecting. */
    connect(...args: Parameters<typeof base.connect>) {
      if (tool === "arrow") setTool("select");
      base.connect(...args);
    },
    /** Turns links round: the selected ones unless others are named. */
    reverse: (ids = links) => base.reverse(ids),
    duplicate: () => base.duplicate(selected),
    /** Copies of modules, dragged off them this far. */
    duplicateBy: (ids: string[], by: Point) => base.duplicate(ids, by),
    stack: (to: Stacking) => base.stack(selected, to),
    group: () => base.group(selected),
    ungroup: () => base.ungroup(selected),
    align: (to: Alignment) => base.align(selected, to),
    distribute: (axis: "x" | "y") => base.distribute(selected, axis),
    matchSize: (what: "width" | "height" | "both") => base.matchSize(selected, what),
    /** Changes the same values on everything selected. */
    restyle: (patch: Record<string, unknown>) => base.restyle(parts(), patch),
    /** Keeps how the first selected part looks, to give to others. */
    copyLook() {
      const id = parts()[0];
      const look = id ? base.look(id) : null;
      if (!look) return;
      brush = look;
      setBrushed(true);
    },
    pasteLook() {
      if (brush) base.pasteLook(parts(), brush);
    },
    selectAll: () => canvas?.selectAll(),
    /** Selects every module and link drawn with the same drawing as one of those
     * selected. */
    selectSame() {
      const scene = session.get().scene;
      if (!scene) return;
      const chosen = new Set(parts());
      const drawings = new Set(
        [...scene.modules, ...scene.links].filter((p) => chosen.has(p.id)).map((p) => p.drawingId),
      );
      canvas?.select(
        scene.modules.filter((m) => drawings.has(m.drawingId)).map((m) => m.id),
        scene.links.filter((l) => drawings.has(l.drawingId)).map((l) => l.id),
      );
    },
    /** Selects what the selected modules hold: the modules drawn over them and wholly
     * inside them, as the steps in a zone. */
    selectInside() {
      const modules = session.get().scene?.modules ?? [];
      const inside = carried(modules, selected);
      if (inside.length) canvas?.select(inside);
    },
    /** Selects the whole group of the modules selected inside one. */
    selectGroup() {
      const modules = session.get().scene?.modules ?? [];
      const groups = new Set(modules.filter((m) => selected.includes(m.id)).flatMap((m) => (m.group ? [m.group] : [])));
      if (groups.size) canvas?.select(modules.filter((m) => m.group && groups.has(m.group)).map((m) => m.id));
    },
    /** Selects the next module in the stacking order, or the one before. */
    cycle(back: boolean) {
      const modules = session.get().scene?.modules ?? [];
      if (!modules.length) return;
      const at = modules.findIndex((m) => m.id === selected.at(-1));
      const next =
        at < 0
          ? back
            ? modules.length - 1
            : 0
          : (at + (back ? -1 : 1) + modules.length) % modules.length;
      canvas?.select([modules[next].id]);
    },
    /** Copies the selected modules, keeping the clip for pasting anywhere. */
    copy: (): Clip | null => {
      const clip = base.copy(selected);
      return clip && clipboard.keep(clip);
    },
    cut() {
      if (ops.copy()) ops.remove();
    },
    paste(clip = clipboard.kept()) {
      if (clip) base.paste(clip);
    },
    /** Adds words, a picture or a library drawing at a point, or in the middle of the
     * view; words are ready to type once drawn. */
    add(kind: "text" | "picture" | "drawing", at?: Point, box?: Bounds) {
      if (kind === "text") retypeNew(base.text(t.edit.newText, at, box));
      else if (kind === "picture")
        pick("picture", (m) => void base.picture(m as PictureMaterial, at));
      else pick("drawing", (m) => void base.drawing(m as DrawingMaterial, at));
    },
    /** Draws a shape at a point, or filling the box dragged out for it, ready to type in. */
    shape(shape: Shape, at?: Point, box?: Bounds) {
      const stamp = stamps[shape];
      const centre = at ?? canvas?.center();
      const [width, height] = stamp.size;
      retypeNew(
        base.shape(
          stamp.material,
          stamp.data(t.edit.newText),
          centre,
          box ??
            (centre && { x: centre.x - width / 2, y: centre.y - height / 2, width, height }),
        ),
      );
    },
    /** Grows the figure from a module: a new one like it beyond a side, or at a point,
     * linked to it and ready to type in. */
    extend(from: { moduleId: string; side: Side }, at?: Point) {
      retypeNew(base.extend(from, t.edit.newText, at));
    },
  };
  /** A press with the tool in hand at a point of the scene, or the box dragged out with it:
   * the shape or the words it makes go there, and the hand takes the selecting tool again.
   * A double click on the paper with the selecting tool puts words there. */
  const place = (at: Point, box?: Bounds) => {
    const now = tool;
    setTool("select");
    if (isShape(now)) ops.shape(now, at, box);
    else ops.add("text", at, box);
  };

  /** A line drawn with the pen, which stays in hand for the next, or with the arrow tool,
   * after which the hand takes the selecting tool again, as drawing apps do. */
  const ink = (points: Point[], how: { kind: "pen" | "arrow"; upright?: boolean }) => {
    if (how.kind === "arrow") setTool("select");
    void base.ink(points, how.kind, how.upright);
  };

  // Copy, cut and paste go through the system clipboard: parts copied in one tab or work
  // paste into another, pictures paste as pictures and words as words.
  const latest = useRef({ ops, editing, locked, selected, links, pasteUnder });
  latest.current = { ops, editing, locked, selected, links, pasteUnder };
  useEffect(() => {
    const active = (e: Event) =>
      latest.current.editing && !latest.current.locked && !typing(e.target);
    const onCopy = (e: ClipboardEvent) => {
      if (!active(e)) return;
      // Links alone are taken out by cutting them; they are copied with the modules they
      // join.
      if (!latest.current.selected.length) {
        if (e.type === "cut" && latest.current.links.length && !getSelection()?.toString()) {
          e.preventDefault();
          latest.current.ops.remove();
        }
        return;
      }
      if (getSelection()?.toString()) return;
      const clip = latest.current.ops.copy();
      if (!clip) return;
      e.preventDefault();
      e.clipboardData?.setData(CLIP_TYPE, JSON.stringify(clip));
      e.clipboardData?.setData("text/plain", clip.modules.map(labelOf).join("\n"));
      if (e.type === "cut") latest.current.ops.remove();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!active(e)) return;
      const data = e.clipboardData;
      e.preventDefault();
      const mine = clipboard.kept();
      try {
        const clip = JSON.parse(data?.getData(CLIP_TYPE) || "null");
        if (isClip(clip)) return latest.current.ops.paste(mine ? newer(clip, mine) : clip);
      } catch {}
      const files = [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      if (files.length) return latest.current.ops.pictures(files);
      const text = data?.getData("text/plain")?.trim() ?? "";
      // The words written beside a clip mean the clip itself.
      if (mine && text === mine.modules.map(labelOf).join("\n"))
        return latest.current.ops.paste(mine);
      // Mermaid source and Excalidraw's elements come in as what they draw.
      const what = text && incoming(text);
      if (what) return latest.current.ops.bringIn(what);
      // Lines pasted on a selected topic become topics under it.
      if (text && latest.current.pasteUnder(text)) return;
      if (text) return latest.current.ops.words(text.slice(0, 2000));
      if (mine) latest.current.ops.paste(mine);
    };
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  // The keyboard while editing: tools by letter, the selection's operations by their
  // usual shortcuts, the view by the keys drawing apps zoom with, and the arrow keys
  // nudging (ten times as far with Shift). Nudges are kept together once the keys rest,
  // where the modules then are.
  const nudged = useRef<{ timer?: ReturnType<typeof setTimeout>; ids: Set<string> }>({
    ids: new Set(),
  });
  useEffect(() => {
    if (!editing) return;
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || e.defaultPrevented) return;
      // Words typed for a new item before its field is there are kept for it.
      if (ahead.open && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        ahead.keys += e.key;
        e.preventDefault();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      const plain = !mod && !e.altKey && !e.shiftKey;
      const ids = selected;
      const step = (e.shiftKey ? 10 : 1) / (canvas?.scale || 1);
      const arrow = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }[e.key];
      const code = e.code;
      const letter = plain ? toolKeys[code] : undefined;
      if (e.key === "Escape") {
        if (menu) setMenu(undefined);
        else if (tool !== "select") setTool("select");
        // Out of a part first, back to the whole module; then nothing selected.
        else if (canvas?.selectedPart) canvas.selectPart(null);
        else if (ids.length || links.length) canvas?.select([]);
        else return;
      }
      // The view: closer, further, as drawn, the whole drawing, and what is selected.
      else if (mod && (code === "Equal" || code === "NumpadAdd")) canvas?.zoom(1.25);
      else if (mod && (code === "Minus" || code === "NumpadSubtract")) canvas?.zoom(0.8);
      else if (mod && code === "Digit0") canvas?.zoomTo(1);
      else if (e.shiftKey && !mod && !e.altKey && code === "Digit1") canvas?.fit(true, 520, "whole");
      else if (e.shiftKey && !mod && !e.altKey && code === "Digit2") canvas?.frameSelection();
      else if (e.key === "?" && !mod) help();
      else if (locked) return;
      else if (partKey(e)) {
        // The part selected took the key.
      }
      // R turns the selected links round; with anything else it takes up the rectangle.
      else if (links.length && !ids.length && plain && code === "KeyR") ops.reverse();
      else if (letter) setTool(letter);
      else if (mod && code === "KeyA") ops.selectAll();
      // Tab steps through the parts only from the canvas; elsewhere it moves the focus.
      else if (
        e.key === "Tab" &&
        (e.target === document.body || (e.target as Element).closest?.("[data-canvas]"))
      )
        ops.cycle(e.shiftKey);
      else if (mod && e.altKey && code === "KeyC" && (ids.length || links.length)) ops.copyLook();
      else if (mod && e.altKey && code === "KeyV" && (ids.length || links.length)) ops.pasteLook();
      else if (links.length && !ids.length) {
        if (e.key === "Delete" || e.key === "Backspace") ops.remove();
        else return;
      } else if (!ids.length) return;
      else if (e.key === "Delete" || e.key === "Backspace") ops.remove();
      // Enter or F2 changes the words of the one selected module where they are drawn.
      else if (
        (e.key === "Enter" || e.key === "F2") &&
        !mod &&
        ids.length === 1 &&
        !(e.target as Element).closest?.("button,a")
      ) {
        const words = canvas?.wordsIn(ids[0]);
        if (!words) return;
        retype(words);
      } else if (mod && code === "KeyD") ops.duplicate();
      else if (mod && code === "KeyG") e.shiftKey ? ops.ungroup() : ops.group();
      else if (mod && (code === "BracketRight" || code === "BracketLeft"))
        ops.stack(
          code === "BracketRight"
            ? e.altKey
              ? "forward"
              : "front"
            : e.altKey
              ? "backward"
              : "back",
        );
      else if (e.altKey && !mod && e.shiftKey && (code === "KeyH" || code === "KeyV"))
        ops.distribute(code === "KeyH" ? "x" : "y");
      else if (e.altKey && !mod && !e.shiftKey && code in alignKeys)
        ops.align(alignKeys[code]);
      else if (arrow && canvas) {
        for (const m of canvas.nudge(ids, arrow[0], arrow[1])) nudged.current.ids.add(m.id);
        clearTimeout(nudged.current.timer);
        nudged.current.timer = setTimeout(() => {
          const moves = [...nudged.current.ids].flatMap((id) => {
            const m = canvas.renderer.instances.get(id);
            return m ? [{ id, bounds: { ...m.bounds } }] : [];
          });
          nudged.current.ids.clear();
          ops.move(moves);
        }, 450);
      } else return;
      e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [editing, locked, selected, links, sceneId, tool, menu, canvas]);

  return { ops, items, tool, setTool, place, ink, menu, setMenu, clipped, brushed, bringing, setBringing };
}
/** A tool by the letter drawing apps give it. */
const toolKeys: Record<string, Tool> = {
  KeyV: "select",
  KeyH: "hand",
  KeyT: "text",
  KeyL: "arrow",
  KeyP: "pen",
  KeyA: "arrow",
  KeyE: "erase",
  KeyR: "box",
  KeyO: "circle",
  KeyD: "diamond",
};
/** Alt with a letter lines the selection up, as in drawing apps. */
const alignKeys: Record<string, Alignment> = {
  KeyA: "left",
  KeyD: "right",
  KeyW: "top",
  KeyS: "bottom",
  KeyH: "center",
  KeyV: "middle",
};
export type Editing = ReturnType<typeof useEditing>;
export type EditOps = Editing["ops"];
