import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Material } from "@drawy/materials/schema";
import { linkEnds, scenePlacing } from "../contracts/geometry.ts";
import { normalizeData, validateData, type Bounds, type DataProblem, type Fields, type Instance, type Work } from "../contracts/index.ts";
import { localize } from "../contracts/messages.ts";
import { useOf } from "../materials/index.ts";
import { sequenceFrom, sequenceSource, unexpressed } from "../interchange/index.ts";
import { fixture } from "../runtime/fixture.ts";
import { composed } from "./apply.ts";
import {
  applied,
  changesBetween,
  connect,
  danglingIn,
  dataPatch,
  duplicateItem,
  indentItem,
  isEmptyEdit,
  outdentItem,
  revert,
  spansOf,
  wrapItems,
  insertItem,
  itemOf,
  moveItem,
  moveParts,
  removeItem,
  replace,
  retarget,
  setAt,
  trailOf,
  childrenOf,
  moveItemTo,
  outlineOf,
  pasteOutline,
  wordsFor,
  wordsOf,
} from "./index.ts";

/* The problems found running the editor by hand, each held to what fixing it must do. */

/** A curated drawing as a work holds it, its code read from the seed. */
const curated = (id: string) => {
  const seed = JSON.parse(readFileSync(new URL("../../content/seed/drawings.json", import.meta.url), "utf8")) as Material[];
  const m = seed.find((x) => x.id === id)!;
  return {
    material: useOf({ ...m, source: readFileSync(new URL(`../../content/seed/drawings/${id}.js`, import.meta.url), "utf8") } as Material)!,
    example: (m as { example: Record<string, unknown> }).example,
  };
};
const blank = (): Work => ({ ...fixture(), drawings: {}, scenes: { root: { ...fixture().scenes.root, modules: [], links: [], checks: [] } } });
const box = (id: string, bounds: Bounds, drawingId = "label"): Instance => ({ id, bounds, drawingId, data: {} });

type Sequence = {
  participants: { id: string; label: string; kind?: string }[];
  messages: { id: string; from: string; to: string; label: string; kind?: string }[];
  notes: { id: string; over: string[]; after?: string; text: string }[];
  fragments: { id: string; kind: string; label?: string; from: string; to: string; sections?: { id: string; from: string; label?: string }[] }[];
};
const data = (w: Work) => w.scenes.root.modules.find((m) => m.id === "seq")!.data as Sequence;
/** A work with the library's sequence diagram drawn from its example. */
function sequenceWork() {
  const { material, example } = curated("sequence");
  const work = blank();
  work.materials.sequence = material;
  work.scenes.root.modules = [{ ...box("seq", { x: 0, y: 0, width: 640, height: 360 }, "sequence"), data: structuredClone(example) }];
  return work;
}

describe("diagnosis", () => {
  it("problem 1: messages drawn between two lifelines stay at the heights they were drawn at, and follow their participants", () => {
    const work = blank();
    work.materials.label = curated("label").material;
    work.materials.arrow = curated("arrow").material;
    work.scenes.root.modules = [box("a", { x: 0, y: 200, width: 160, height: 60 }), box("b", { x: 400, y: 200, width: 160, height: 60 })];
    const look = { drawingId: "arrow", data: {} };
    // A line pulled down from each box's bottom edge: bound there, free where it was let go.
    let w = work;
    const lifeline = (m: string, x: number) => {
      const made = connect(w, "root", { moduleId: m, at: "bottom" }, { x, y: 600 }, look);
      w = applied(w, made.edit);
      return made.id;
    };
    const la = lifeline("a", 80),
      lb = lifeline("b", 480);
    // Messages drawn from one lifeline to the other, at the heights they were drawn at.
    const share = (y: number) => (y - 260) / (600 - 260);
    const messages = [330, 470].map((y) => {
      const made = connect(w, "root", { linkId: la, along: share(y) }, { linkId: lb, along: share(y) }, look);
      w = applied(w, made.edit);
      return made.id;
    });
    const at = (v: Work, id: string) => linkEnds(v.scenes.root.links.find((l) => l.id === id)!, scenePlacing(v.scenes.root));
    expect(messages.map((id) => at(w, id).from)).toMatchObject([
      { x: 80, y: 330 },
      { x: 80, y: 470 },
    ]);
    // Dragging the first participant takes its lifeline and the messages' ends on it along.
    const moved = applied(w, moveParts(w, "root", [{ id: "a", bounds: { x: 40, y: 230, width: 160, height: 60 } }]));
    expect(at(moved, la)).toMatchObject({ from: { x: 120, y: 290 }, to: { x: 120, y: 630 } });
    expect(messages.map((id) => at(moved, id))).toMatchObject([
      { from: { x: 120, y: 360 }, to: { x: 480, y: 330 } },
      { from: { x: 120, y: 500 }, to: { x: 480, y: 470 } },
    ]);
    // Taking a participant out leaves its lifeline where it was, loose; the messages on it
    // keep to it.
    const gone = applied(moved, { remove: { modules: ["a"] } });
    expect(gone.scenes.root.links.find((l) => l.id === la)).toMatchObject({ from: { x: 120, y: 290 }, to: { x: 120, y: 630 } });
    expect(danglingIn(gone, "root")).toEqual([la]);
    expect(at(gone, messages[0]).from).toEqual({ x: 120, y: 360, side: null });
  });
  it("problem 3A: renaming a participant keeps every message on the participant it was on", () => {
    const work = sequenceWork();
    // Which participant each message runs between, by its place among them.
    const ends = (w: Work) => {
      const d = data(w);
      const place = (ref: string) => d.participants.findIndex((p) => p.id === ref);
      return d.messages.map((m) => [place(m.from), place(m.to)]);
    };
    const before = ends(work);
    // The name is retyped where it is drawn, at the path the drawing marks it with, or
    // found in the data by its words: either way the messages keep to their ids.
    const marked = applied(work, setAt(work, "root", "seq", "participants.#server.label", "API 网关")!);
    expect(data(marked).participants[1].label).toBe("API 网关");
    expect(ends(marked)).toEqual(before);
    const found = applied(work, replace(work, "root", "seq", "text", "服务器", "API 网关")!);
    expect(ends(found)).toEqual(before);
  });
});

describe("items of a drawing's data", () => {
  it("tells the author which items of a part's lists the person changed, by id", () => {
    const work = sequenceWork();
    let after = applied(work, setAt(work, "root", "seq", "messages.#m3.label", "查库")!);
    after = applied(after, moveItem(after, "root", "seq", "messages", "m1", 2)!);
    after = applied(after, insertItem(after, "root", "seq", "messages", 5, { from: "browser", to: "server", label: "退出" }).edit);
    after = applied(after, removeItem(after, "root", "seq", "notes", "n1").edit);
    const [scene] = changesBetween(work, after).scenes;
    expect(scene.changed).toEqual(["seq"]);
    expect(scene.items.seq).toEqual(["messages: m6 added; m3 changed; reordered", "notes: n1 removed"]);
  });
  it("changes, appends and deletes list items by id, and composes such changes onto a list given whole", () => {
    const work = sequenceWork();
    const w = applied(work, { modules: [{ id: "seq", data: { messages: { "#m2": { label: "查用户" }, "#m9": { from: "db", to: "browser", label: "推送" }, "#m5": null } } }] });
    expect(data(w).messages.map((m) => [m.id, m.label])).toEqual([
      ["m1", "登录请求"],
      ["m2", "查用户"],
      ["m3", "用户记录"],
      ["m4", "校验密码"],
      ["m9", "推送"],
    ]);
    const whole = { modules: [{ id: "seq", data: { messages: data(work).messages.slice(0, 2) } }] };
    const both = composed(whole, { modules: [{ id: "seq", data: { messages: { "#m1": { label: "一" } } } }] });
    expect((both as { modules: { data: { messages: { label: string }[] } }[] }).modules[0].data.messages.map((m) => m.label)).toEqual(["一", "查询用户"]);
  });
  it("adds to a list of references the first item it does not yet refer to, and to places a copy of its last, never an empty value", () => {
    const work = sequenceWork();
    const ids = data(work).participants.map((p) => p.id);
    const w1 = applied(work, insertItem(work, "root", "seq", "notes.#n1.over").edit);
    expect(data(w1).notes[0].over).toEqual(["server", ids.find((id) => id !== "server")]);
    // A note just added has no one it is over yet: the first participant comes first.
    const note = insertItem(w1, "root", "seq", "notes", undefined, { over: [], text: "新注释" });
    const w3 = applied(w1, note.edit);
    const added = applied(w3, insertItem(w3, "root", "seq", `${note.path}.over`).edit);
    expect(data(added).notes.at(-1)!.over).toEqual([ids[0]]);
    const map = blank();
    const { material, example } = curated("geomap");
    map.materials.geomap = material;
    map.scenes.root.modules = [{ ...box("map", { x: 0, y: 0, width: 640, height: 360 }, "geomap"), data: structuredClone(example) }];
    const route = (example as { routes: { id: string; points: unknown[] }[] }).routes[0];
    const w2 = applied(map, insertItem(map, "root", "map", `routes.#${route.id}.points`).edit);
    const points = (w2.scenes.root.modules[0].data as typeof example & { routes: { points: unknown[] }[] }).routes[0].points;
    expect(points).toEqual([...route.points, route.points.at(-1)]);
  });
  it("adds to lists of switches, choices and numbers a value their schema accepts", () => {
    const work = blank();
    const params: Fields = {
      flags: { type: "list", item: { type: "boolean" } },
      modes: { type: "list", item: { type: "choice", options: [{ value: "fast" }, { value: "slow" }] } },
      sizes: { type: "list", item: { type: "number", min: 5, max: 9 } },
    };
    work.drawings.own = { id: "own", name: "自画", source: "return api.svg('<svg/>')", params };
    work.scenes.root.modules = [{ ...box("own", { x: 0, y: 0, width: 200, height: 100 }, "own"), data: { flags: [], modes: [], sizes: [] } }];
    let w = work;
    for (const list of ["flags", "modes", "sizes"]) w = applied(w, insertItem(w, "root", "own", list).edit);
    const made = w.scenes.root.modules[0].data;
    expect(made).toEqual({ flags: [false], modes: ["fast"], sizes: [5] });
    const problems: DataProblem[] = [];
    validateData(params, made, "data", problems);
    expect(problems).toEqual([]);
  });
  it("adds, moves, copies and takes out items of a list its drawing does not declare, as the panel shows it", () => {
    const work = blank();
    work.drawings.own = { id: "own", name: "自画", source: "return api.svg('<svg/>')", params: {} };
    work.scenes.root.modules = [{ ...box("own", { x: 0, y: 0, width: 200, height: 100 }, "own"), data: { items: [{ label: "一" }, { label: "二" }] } }];
    const items = (w: Work) => w.scenes.root.modules[0].data.items as { id?: string; label?: string }[];
    const added = applied(work, insertItem(work, "root", "own", "items", 1, { label: "新" }).edit);
    expect(items(added).map((x) => x.label)).toEqual(["一", "新", "二"]);
    const moved = applied(added, moveItem(added, "root", "own", "items", 0, 2)!);
    expect(items(moved).map((x) => x.label)).toEqual(["新", "二", "一"]);
    const copied = applied(moved, duplicateItem(moved, "root", "own", "items", 0).edit);
    expect(items(copied).map((x) => x.label)).toEqual(["新", "新", "二", "一"]);
    const gone = applied(copied, removeItem(copied, "root", "own", "items", 3).edit);
    expect(items(gone).map((x) => x.label)).toEqual(["新", "新", "二"]);
  });
  it("inserts, moves, copies and takes out items with what referred to them, as the smallest patch", () => {
    const work = sequenceWork();
    // A new message between the first two, made as the schema makes one, after Enter's rule.
    const made = insertItem(work, "root", "seq", "messages", 1, { from: "browser", to: "server" });
    const w1 = applied(work, made.edit);
    expect(made.path).toBe("messages.#m6");
    expect(data(w1).messages[1]).toEqual({ id: "m6", label: "", kind: "sync", from: "browser", to: "server" });
    // Moving gives the list whole, as its order is what changes.
    const moved = moveItem(w1, "root", "seq", "messages", "m6", 4)!;
    expect(data(applied(w1, moved)).messages.map((m) => m.id)).toEqual(["m1", "m2", "m3", "m4", "m6", "m5"]);
    const copied = duplicateItem(work, "root", "seq", "messages", "m4");
    expect(data(applied(work, copied.edit)).messages[4]).toMatchObject({ label: "校验密码", from: "server" });
    // Taking out the database takes the two messages to and from it, by id.
    const gone = removeItem(work, "root", "seq", "participants", "db");
    expect(gone.along).toBe(2);
    expect(gone.edit.modules![0].data).toEqual({ participants: { "#db": null }, messages: { "#m2": null, "#m3": null } });
    // A message's end dropped on another lifeline refers to that participant.
    const turned = applied(work, retarget(work, "root", "seq", "messages.#m1.to", "db")!);
    expect(data(turned).messages[0].to).toBe("db");
    expect(() => retarget(work, "root", "seq", "messages.#m1.to", "nobody")).toThrow(/没有 nobody/);
  });
  it("names the way into a part, and patches only what changed", () => {
    const work = sequenceWork();
    const m = work.scenes.root.modules[0];
    expect(trailOf(work, m, "messages.#m3.label")).toEqual([
      { key: "messages", label: { zh: "消息", en: "Messages" }, place: 3 },
      { key: "label", label: { zh: "文字", en: "Words" } },
    ]);
    expect(itemOf("messages.#m3")).toEqual({ list: "messages", item: "m3" });
    expect(itemOf("branches.#b1.children.2")).toEqual({ list: "branches.#b1.children", item: 2 });
    expect(dataPatch({ a: [{ id: "x", v: 1 }, { id: "y", v: 2 }], b: 1 }, { a: [{ id: "x", v: 3 }, { id: "y", v: 2 }] })).toEqual({ a: { "#x": { v: 3 } }, b: null });
  });
});

it("says in English what a data check refuses", () => {
  const fields: Fields = {
    people: { type: "list", item: { type: "record", fields: { id: { type: "id" }, name: { type: "text" } } }, title: "name", max: 1 },
    size: { type: "number", min: 1, max: 9 },
    tone: { type: "choice", options: [{ value: "warm" }, { value: "cool" }] },
    on: { type: "boolean" },
    cell: { type: "cell" },
    who: { type: "ref", to: "people" },
    place: { type: "geo" },
    box: { type: "record", fields: { a: { type: "text" } } },
  };
  const problems: DataProblem[] = [];
  const data = normalizeData(fields, { people: [{ id: "a", name: "Ann" }, { id: "a", name: "Ann" }], who: "Bo" }, "data", problems);
  normalizeData(fields, { people: [{ id: "a", name: "Ann" }, { id: "b", name: "Ann" }], who: "Ann" }, "data", problems);
  validateData(fields, { ...data, size: 12, tone: "hot", on: 1, cell: [], who: 3, place: "x", box: { b: 1 } }, "data", problems);
  validateData(fields, { people: [{ name: "none" }], who: "z", size: "1" }, "data", problems);
  const said = problems.map((p) => localize(p.problem, "en"));
  expect(said.length).toBeGreaterThan(10);
  for (const line of [
    ...said,
    "画法 bars 不读 items：它读 tone、size",
    "连线 l 沿着的连线又沿着它，绕成了一圈",
    "连线 l 的一端沿着的连线 m 不在场景 root 里",
    "最多 3 项",
    "数据里没有 items.#x",
    "fragments 里没有 f9",
    "连线至少要有一端连着东西",
    "应该是 [经度, 纬度] 或 cities 里一项的 id（还有 2 处问题）",
  ])
    expect(localize(line, "en")).not.toMatch(/[\u4e00-\u9fff]/);
});

describe("structure edited on the canvas", () => {
  it("wraps messages in a fragment found from the schema, and moves tree items in and out", () => {
    const work = sequenceWork();
    const m = work.scenes.root.modules[0];
    expect(spansOf(work, m, "messages").map((s) => [s.list, s.from, s.to, s.choice?.[0]])).toEqual([["fragments", "from", "to", "kind"]]);
    const wrapped = applied(work, wrapItems(work, "root", "seq", ["messages.#m4", "messages.#m2"], "fragments", "loop").edit);
    expect((wrapped.scenes.root.modules[0].data as { fragments: unknown[] }).fragments).toEqual([{ id: "f1", kind: "loop", label: "", from: "m2", to: "m4" }]);
    // A tree: the second child goes under the first, and back out after it.
    const { material, example } = curated("hierarchy");
    const tree = blank();
    tree.materials.hierarchy = material;
    tree.scenes.root.modules = [{ ...box("h", { x: 0, y: 0, width: 600, height: 300 }, "hierarchy"), data: structuredClone(example) }];
    const kids = (w: Work) => ((w.scenes.root.modules[0].data as { root: { children: { id: string; children?: { id: string }[] }[] } }).root.children);
    const [first, second] = kids(tree);
    const inner = indentItem(tree, "root", "h", `root.children.#${second.id}`)!;
    const indented = applied(tree, inner.edit);
    expect(kids(indented).map((c) => c.id)).toEqual([first.id, kids(tree)[2].id]);
    expect(kids(indented)[0].children!.at(-1)!.id).toBe(second.id);
    expect(inner.path).toBe(`root.children.#${first.id}.children.#${second.id}`);
    const outer = outdentItem(indented, "root", "h", inner.path)!;
    expect(kids(applied(indented, outer.edit)).map((c) => c.id)).toEqual(kids(tree).map((c) => c.id));
    expect(indentItem(tree, "root", "h", `root.children.#${first.id}`)).toBeNull();
  });
  it("moves a topic of a mind map to another branch, at any level, never under itself", () => {
    const { material, example } = curated("mindmap");
    const work = blank();
    work.materials.mindmap = material;
    work.scenes.root.modules = [{ ...box("map", { x: 0, y: 0, width: 760, height: 380 }, "mindmap"), data: structuredClone(example) }];
    type Topic = { id: string; label: string; children?: Topic[] };
    const branches = (w: Work) => (w.scenes.root.modules[0].data as { branches: Topic[] }).branches;
    const m = work.scenes.root.modules[0];
    // The first branch's first point, with points of its own, goes after the second branch's first.
    const [concept, method] = branches(work);
    const point = concept.children![0];
    const moved = moveItemTo(work, "root", "map", `branches.#${concept.id}.children`, point.id, `branches.#${method.id}.children`, 1)!;
    const after = applied(work, moved.edit);
    expect(branches(after)[0].children!.map((c) => c.id)).toEqual(concept.children!.slice(1).map((c) => c.id));
    expect(branches(after)[1].children!.map((c) => c.id)).toEqual([method.children![0].id, point.id, ...method.children!.slice(1).map((c) => c.id)]);
    expect(branches(after)[1].children![1]).toEqual(point);
    expect(moved.path).toBe(`branches.#${method.id}.children.#${point.id}`);
    // Up to be a branch of its own, and down under a leaf.
    const up = moveItemTo(after, "root", "map", `branches.#${method.id}.children`, point.id, "branches", 0)!;
    expect(branches(applied(after, up.edit))[0].id).toBe(point.id);
    const leaf = method.children![0];
    const down = moveItemTo(after, "root", "map", `branches.#${method.id}.children`, point.id, `branches.#${method.id}.children.#${leaf.id}.children`, 0)!;
    expect(branches(applied(after, down.edit))[1].children![0].children![0].id).toBe(point.id);
    // An id the other list already has gives way to a new one.
    const twin = structuredClone(work);
    const twins = branches(twin);
    twins[1].children![0].id = point.id;
    const clashed = moveItemTo(twin, "root", "map", `branches.#${concept.id}.children`, point.id, `branches.#${method.id}.children`, 0)!;
    const ids = branches(applied(twin, clashed.edit))[1].children!.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(clashed.path).toBe(`branches.#${method.id}.children.#${ids[0]}`);
    expect(branches(applied(twin, clashed.edit))[1].children![0].label).toBe(point.label);
    // Lines pasted under a topic become topics under it, nested by their indent, bullets off.
    expect(outlineOf("- 登录\n\t1. 正确密码\n\t2. 错误密码\n        锁定\n\n* 注册")).toEqual([
      { words: "登录", children: [{ words: "正确密码", children: [] }, { words: "错误密码", children: [{ words: "锁定", children: [] }] }] },
      { words: "注册", children: [] },
    ]);
    const pasted = pasteOutline(work, "root", "map", `branches.#${method.id}.children`, "估算误差\n  量级\n复核")!;
    expect(pasted.count).toBe(3);
    const got = branches(applied(work, pasted.edit))[1].children!;
    expect(got.slice(-2).map((c) => [c.label, (c.children ?? []).map((x) => x.label)])).toEqual([["估算误差", ["量级"]], ["复核", []]]);
    expect(new Set(got.map((c) => c.id)).size).toBe(got.length);
    expect(pasteOutline(work, "root", "map", `branches.#${method.id}.children`, "  \n")).toBeNull();
    // Not under itself.
    expect(() => moveItemTo(work, "root", "map", "branches", concept.id, `branches.#${concept.id}.children`, 0)).toThrow();
    expect(() => moveItemTo(work, "root", "map", "branches", concept.id, `branches.#${concept.id}.children.#${point.id}.children`, 0)).toThrow();
    // What Tab adds to and what a new topic shows: a topic's children, its words.
    expect(childrenOf(work, m, `branches.#${concept.id}`)).toBe(`branches.#${concept.id}.children`);
    expect(childrenOf(work, m, "center")).toBeUndefined();
    expect(wordsFor(work, m, `branches.#${concept.id}.children`, "输入文字")).toEqual({ label: "输入文字" });
    expect(wordsOf(work, m, `branches.#${concept.id}.children.#${point.id}`)).toBe(`branches.#${concept.id}.children.#${point.id}.label`);
    // The way to a topic reads as the topics it is under.
    expect(trailOf(work, m, `branches.#${concept.id}.children.#${point.id}`).map((s) => s.named)).toEqual([concept.label, point.label]);
  });
  it("reads a Mermaid sequence diagram as the drawing's data and writes it back, keeping ids", () => {
    const read = {
      actors: [
        { key: "web", name: "浏览器", type: "actor" },
        { key: "api", name: "服务", type: "participant" },
        { key: "db", name: "数据库", type: "database" },
      ],
      messages: [
        { from: "web", to: "api", text: "登录", type: 0 },
        { text: "重试", type: 10 },
        { from: "api", to: "db", text: "查询", type: 0 },
        { from: "db", to: "api", text: "结果", type: 1 },
        { text: "", type: 11 },
        { from: "api", to: "api", text: "校验", type: 2, placement: 2 },
        { from: "api", to: "web", text: "推送", type: 24 },
      ],
      numbered: true,
    };
    const data = sequenceFrom(read);
    expect(data).toEqual({
      participants: [
        { id: "web", label: "浏览器", kind: "actor" },
        { id: "api", label: "服务" },
        { id: "db", label: "数据库", kind: "database" },
      ],
      messages: [
        { id: "m1", from: "web", to: "api", label: "登录" },
        { id: "m2", from: "api", to: "db", label: "查询" },
        { id: "m3", from: "db", to: "api", label: "结果", kind: "reply" },
        { id: "m4", from: "api", to: "web", label: "推送", kind: "async" },
      ],
      notes: [{ id: "n1", over: ["api"], after: "m3", text: "校验" }],
      fragments: [{ id: "f1", kind: "loop", label: "重试", from: "m2", to: "m3" }],
      numbered: true,
    });
    expect(sequenceSource(data)).toBe(
      [
        "sequenceDiagram",
        "  autonumber",
        "  actor web as 浏览器",
        "  participant api as 服务",
        "  database db as 数据库",
        "  web->>api: 登录",
        "  loop 重试",
        "  api->>db: 查询",
        "  db-->>api: 结果",
        "  Note over api: 校验",
        "  end",
        "  api-)web: 推送",
        "",
      ].join("\n"),
    );
    // Read again from text written for it, a message keeps its id and what Mermaid does not
    // say of it, by its place.
    const was = { ...data, messages: data.messages.map((m) => (m.id === "m1" ? { ...m, id: "first", accent: true } : m)) };
    expect(sequenceFrom(read, was).messages[0]).toEqual({ id: "first", accent: true, from: "web", to: "api", label: "登录" });
    // Deleting autonumber turns the numbering off, as a change of the data.
    const unnumbered = sequenceFrom({ ...read, numbered: false }, data);
    expect(unnumbered.numbered).toBe(false);
    expect(dataPatch({ numbered: data.numbered }, { numbered: unnumbered.numbered })).toEqual({ numbered: false });
    expect(sequenceSource(unnumbered)).not.toContain("autonumber");
    expect("numbered" in sequenceFrom({ ...read, numbered: false })).toBe(false);
    // With the first message gone the rest keep m2 and m3; one added in a new loop after them
    // takes an id none had, and the loop refers to it by that id.
    const after = { ...data, messages: data.messages.slice(1, 3), notes: [], fragments: [] };
    const looped = sequenceFrom(
      {
        ...read,
        messages: [
          { from: "api", to: "db", text: "查询", type: 0 },
          { from: "db", to: "api", text: "结果", type: 1 },
          { text: "重试", type: 10 },
          { from: "api", to: "web", text: "推送", type: 24 },
          { text: "", type: 11 },
        ],
      },
      after,
    );
    expect(looped.messages.map((m) => m.id)).toEqual(["m2", "m3", "m4"]);
    // A note beside a lifeline stays beside it, written back so.
    const beside = sequenceFrom({
      ...read,
      messages: [
        { from: "web", to: "web", text: "左", type: 2, placement: 0 },
        { from: "db", to: "db", text: "右", type: 2, placement: 1 },
      ],
    });
    expect(beside.notes).toEqual([
      { id: "n1", over: ["web"], placement: "left", text: "左" },
      { id: "n2", over: ["db"], placement: "right", text: "右" },
    ]);
    expect(sequenceSource(beside)).toContain("  Note left of web: 左\n  Note right of db: 右");
    expect(looped.fragments).toEqual([{ id: "f1", kind: "loop", label: "重试", from: "m4", to: "m4" }]);
  });
});

describe("sections of a fragment", () => {
  const read = {
    actors: [
      { key: "web", name: "浏览器", type: "participant" },
      { key: "api", name: "服务", type: "participant" },
    ],
    messages: [
      { text: "密码正确", type: 12 },
      { from: "web", to: "api", text: "登录", type: 0 },
      { from: "api", to: "web", text: "成功", type: 1 },
      { text: "密码错误", type: 13 },
      { from: "api", to: "web", text: "失败", type: 1 },
      { text: "", type: 14 },
      { text: "同时", type: 19 },
      { from: "web", to: "api", text: "心跳", type: 24 },
      { text: "然后", type: 20 },
      { from: "web", to: "api", text: "上报", type: 24 },
      { text: "", type: 21 },
    ],
    numbered: false,
  };
  it("reads an alt's else and a par's and as sections, and writes them back", () => {
    const data = sequenceFrom(read);
    expect(data.fragments).toEqual([
      { id: "f1", kind: "alt", label: "密码正确", from: "m1", to: "m3", sections: [{ id: "s1", from: "m3", label: "密码错误" }] },
      { id: "f2", kind: "par", label: "同时", from: "m4", to: "m5", sections: [{ id: "s1", from: "m5", label: "然后" }] },
    ]);
    const source = sequenceSource(data);
    expect(source).toContain(["  alt 密码正确", "  web->>api: 登录", "  api-->>web: 成功", "  else 密码错误", "  api-->>web: 失败", "  end"].join("\n"));
    expect(source).toContain(["  par 同时", "  web-)api: 心跳", "  and 然后", "  web-)api: 上报", "  end"].join("\n"));
    expect(unexpressed(read)).toEqual([]);
    // What the drawing cannot say is named, for the diagram to be kept as Mermaid draws it.
    expect(unexpressed({ ...read, messages: [...read.messages, { from: "api", to: "api", text: "", type: 17 }, { text: "x", type: 30 }] })).toEqual(["activate", "break"]);
    // A message's arrow the drawing has no kind for is named the way Mermaid writes it.
    const arrows = [3, 4, 5, 6, 25, 33, 34, 41].map((type) => ({ from: "web", to: "api", text: "", type }));
    expect(unexpressed({ ...read, messages: arrows })).toEqual(["-x", "--x", "->", "-->", "--)", "<<->>", "<<-->>", "half arrows"]);
    // The three it has are read as their kinds: a call, a reply, an asynchronous message.
    const kinds = sequenceFrom({ ...read, messages: [0, 1, 24].map((type) => ({ from: "web", to: "api", text: "", type })) }).messages;
    expect(kinds.map((m) => m.kind ?? "sync")).toEqual(["sync", "reply", "async"]);
  });
  it("keeps a block round the same messages as another inside it, written back so", () => {
    const nested = sequenceFrom({
      ...read,
      messages: [
        { text: "retry", type: 10 },
        { text: "ok", type: 12 },
        { from: "web", to: "api", text: "登录", type: 0 },
        { text: "failed", type: 13 },
        { from: "api", to: "web", text: "失败", type: 1 },
        { text: "", type: 14 },
        { text: "", type: 11 },
      ],
    });
    expect(nested.fragments.map((f) => [f.id, f.kind])).toEqual([["f1", "loop"], ["f2", "alt"]]);
    expect(sequenceSource(nested)).toContain(
      ["  loop retry", "  alt ok", "  web->>api: 登录", "  else failed", "  api-->>web: 失败", "  end", "  end"].join("\n"),
    );
  });
  it("takes a section out with the message it starts from, and checks what it refers to", () => {
    const work = sequenceWork();
    const m = work.scenes.root.modules[0];
    const read2 = sequenceFrom(read);
    // The other branch from the second message, which is not one of the block's ends.
    (read2.fragments[0].sections as { from: string }[])[0].from = "m2";
    m.data = read2 as unknown as Record<string, unknown>;
    const gone = applied(work, removeItem(work, "root", "seq", "messages", "m2").edit);
    expect(data(gone).fragments[0]).toEqual({ id: "f1", kind: "alt", label: "密码正确", from: "m1", to: "m3", sections: [] });
    const wrong = applied(work, setAt(work, "root", "seq", "fragments.#f1.sections.#s1.from", "nobody")!);
    const fields = (wrong.materials.sequence as { params: Fields }).params;
    const problems: DataProblem[] = [];
    validateData(fields, wrong.scenes.root.modules[0].data, "data", problems);
    expect(problems.map((p) => p.problem).join()).toMatch(/nobody/);
  });
});

describe("going back and forth over hand edits", () => {
  it("finds the edit back to how a work was before each kind of step, and forward again", () => {
    const strip = (w: Work) => {
      const { revision: _r, updatedAt: _u, materials: _m, ...rest } = structuredClone(w);
      return rest;
    };
    const start = sequenceWork();
    start.materials.label = curated("label").material;
    start.materials.arrow = curated("arrow").material;
    start.scenes.root.modules.push(box("a", { x: 0, y: 500, width: 160, height: 60 }), box("b", { x: 400, y: 500, width: 160, height: 60 }));
    const linked = applied(start, connect(start, "root", { moduleId: "a" }, { moduleId: "b" }, { drawingId: "arrow", data: {} }).edit);
    const steps = [
      setAt(linked, "root", "seq", "participants.#server.label", "网关")!,
      removeItem(linked, "root", "seq", "participants", "db").edit,
      moveItem(linked, "root", "seq", "messages", "m1", 3)!,
      moveParts(linked, "root", [{ id: "a", bounds: { x: 40, y: 540, width: 160, height: 60 } }]),
      { remove: { modules: ["a"] } },
      { scenes: [{ id: "root", order: ["b", "a", "seq"] }] },
      { modules: [{ id: "c", bounds: [0, 0, 10, 10], drawingId: "label", data: { text: "新" } }], style: { accent: "#123456", ink: null } },
    ];
    for (const step of steps) {
      const after = applied(linked, step);
      expect(strip(applied(after, revert(after, linked))), JSON.stringify(step)).toEqual(strip(linked));
      expect(strip(applied(linked, revert(linked, after))), JSON.stringify(step)).toEqual(strip(after));
    }
    expect(isEmptyEdit(revert(linked, linked))).toBe(true);
  });
});
