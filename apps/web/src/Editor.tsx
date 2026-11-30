import { boundIfKnown } from "../../../modules/editing/bindings.ts";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowRight,
  ArrowRightLeft,
  BringToFront,
  ChevronRight,
  Copy,
  CornerDownRight,
  Group,
  Lock,
  SendToBack,
  MessageSquareQuote,
  Spline,
  StretchHorizontal,
  StretchVertical,
  Trash2,
  Ungroup,
  Unlock,
} from "lucide-react";
import type { Canvas, Pointed } from "../../../modules/canvas/index.ts";
import {
  addScene,
  carried,
  composed,
  shownName,
  moveParts,
  reattach,
  removeParts,
  rename,
  restyle,
  reverse,
  scaled,
  setDetail,
  setTarget,
  quickFields,
  sharedFields,
  sides,
  sideOf,
  trailOf,
  useDrawing,
  type Alignment,
  type SharedField,
} from "../../../modules/editing/index.ts";
import { union } from "../../../modules/contracts/geometry.ts";
import { endModule } from "../../../modules/contracts/index.ts";
import type { PartPick } from "../../../modules/canvas/index.ts";
import { drawingLabel, endName } from "./workPage.ts";
import { Content, ItemForm } from "./EditContent.tsx";
import { useDevMode } from "./EditView.tsx";
import type {
  Bounds,
  Instance,
  Link,
  Target,
  Work,
  WorkEdit,
} from "../../../modules/contracts/index.ts";
import type {
  DrawingMaterial,
  Material,
  PictureMaterial,
} from "@drawy/materials/schema";
import { Dialog } from "./ui/dialogs.tsx";
import { Switch } from "./ui/primitives.tsx";
import { useLocale } from "./ui/locale.tsx";
import { DrawingPanel, ModuleRecord } from "./EditCode.tsx";
import {
  Amount,
  Colors,
  nameOf,
  optionOf,
  valuesOf,
  Section,
  type PickPicture,
} from "./EditControls.tsx";
import { keys } from "./EditMenu.tsx";
import { Details, Layers, Look, SceneScript, SceneSettings } from "./EditWork.tsx";
import type { Change } from "./session/work.ts";
import type { EditOps } from "./desktop/editing.ts";
import { cx } from "./cx.ts";
import { useT } from "./i18n.tsx";
import { store, stored } from "./storage.ts";


/** Two edits of the same revision as one, so a change that makes a scene or a detail and
 * points a module at it is one step. */
const both = (a: WorkEdit, b: WorkEdit) => composed(a, b) as WorkEdit;
const TAB = "drawy.edit.tab";
type Pick = (kind: "picture" | "drawing", chosen: (m: Material) => void) => void;

/** The editing panel beside the canvas, in three pages, by what a person means to do.
 * Design is how the selection sits and looks: place and size, alignment, its look and its
 * links; for a link its ends and drawing; with nothing selected, the work's look. Content is
 * what it says and shows, laid out by its drawing's schema (a part selected inside a module
 * shows that item alone), and where a click on it leads; with nothing selected, the scene
 * and its subscenes. Layers lists the scene's modules in stacking order, and its links.
 * Code (drawing code and schema, records as JSON, scripts, detail pages) shows only in
 * developer mode. */
export function EditPanel({
  work,
  sceneId,
  selected,
  links,
  part,
  canvas,
  busy,
  change,
  ops,
  pick,
  ask,
  openScene,
}: {
  work: Work;
  sceneId: string;
  selected: string[];
  /** The links selected, with the modules or alone. */
  links: string[];
  /** The part selected inside the one module selected. */
  part?: PartPick | null;
  canvas?: Canvas;
  /** Why the work cannot be edited right now, if it cannot. */
  busy?: string;
  change: Change;
  ops: EditOps;
  pick: Pick;
  ask: () => void;
  openScene: (id: string) => void;
}) {
  const t = useT();
  const [dev] = useDevMode();
  const [tab, setTab] = useState<"design" | "content" | "layers">(() => {
    const kept = stored(TAB);
    return kept === "design" || kept === "layers" ? kept : "content";
  });
  const choose = (next: typeof tab) => {
    setTab(next);
    store(TAB, next);
  };
  const scene = work.scenes[sceneId];
  const top = useRef<HTMLDivElement>(null);
  // Something else selected is read from the top.
  const showing = tab + ":" + selected.join() + ":" + links.join();
  useLayoutEffect(() => {
    top.current?.parentElement?.scrollTo({ top: 0 });
  }, [showing]);
  if (busy || !scene) return <p className={cx("edit-note")}>{busy}</p>;
  const pickPicture: PickPicture = (chosen) =>
    pick("picture", (m) => chosen(m as PictureMaterial));
  const modules = selected.flatMap((id) => {
    const m = scene.modules.find((x) => x.id === id);
    return m ? [m] : [];
  });
  const chosenLinks = scene.links.filter((l) => links.includes(l.id));
  return (
    <div ref={top} className={cx("edit")}>
      <span className={cx("field-choice", "edit-tabs")} role="tablist">
        <button role="tab" aria-pressed={tab === "design"} onClick={() => choose("design")}>
          {t.edit.tabs.design}
        </button>
        <button role="tab" aria-pressed={tab === "content"} onClick={() => choose("content")}>
          {t.edit.tabs.content}
        </button>
        <button role="tab" aria-pressed={tab === "layers"} onClick={() => choose("layers")}>
          {t.edit.tabs.layers}
          <small>{scene.modules.length + scene.links.length}</small>
        </button>
      </span>
      {tab === "layers" ? (
        <Layers
          work={work}
          sceneId={sceneId}
          selected={selected}
          links={links}
          canvas={canvas}
          change={change}
        />
      ) : modules.length ? (
        <Selected
          page={tab}
          dev={dev}
          part={part && modules.length === 1 && part.moduleId === modules[0].id ? part.path : undefined}
          work={work}
          sceneId={sceneId}
          modules={modules}
          links={chosenLinks}
          canvas={canvas}
          change={change}
          ops={ops}
          pick={pick}
          pickPicture={pickPicture}
          ask={ask}
          openScene={openScene}
        />
      ) : chosenLinks.length === 1 ? (
        <LinkPanel
          key={chosenLinks[0].id}
          page={tab}
          work={work}
          sceneId={sceneId}
          link={chosenLinks[0]}
          canvas={canvas}
          change={change}
          ops={ops}
          pick={pick}
          pickPicture={pickPicture}
          ask={ask}
        />
      ) : chosenLinks.length ? (
        <Links page={tab} work={work} sceneId={sceneId} links={chosenLinks} canvas={canvas} change={change} ops={ops} ask={ask} />
      ) : tab === "design" ? (
        <Section id="look" title={t.edit.look}>
          <Look work={work} change={change} />
        </Section>
      ) : (
        <>
          <Section id="scene" title={sceneId === work.rootSceneId ? t.edit.scene.rootHeading : t.edit.scene.heading}>
            <SceneSettings work={work} sceneId={sceneId} change={change} openScene={openScene} />
          </Section>
          {dev && (
            <Section id="script" title={t.edit.scene.script} open={false}>
              <SceneScript work={work} sceneId={sceneId} change={change} />
            </Section>
          )}
          {dev && (
            <Section id="details" title={t.edit.details.heading} open={false}>
              <Details work={work} change={change} />
            </Section>
          )}
        </>
      )}
    </div>
  );
}

/** A row of small actions with their names in tooltips. */
function Actions({ children }: { children: ReactNode }) {
  return <nav className={cx("edit-actions")}>{children}</nav>;
}
function Act({
  label,
  tip,
  danger,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tip?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      data-tip={tip ?? label}
      data-tone={danger ? "danger" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** What can be changed about the selected modules, and the links selected with them, on
 * the page shown. */
function Selected({
  page,
  dev,
  part,
  work,
  sceneId,
  modules,
  links: chosenLinks,
  canvas,
  change,
  ops,
  pick,
  pickPicture,
  ask,
  openScene,
}: {
  work: Work;
  sceneId: string;
  modules: Instance[];
  links: Link[];
  canvas?: Canvas;
  change: Change;
  ops: EditOps;
  pick: Pick;
  pickPicture: PickPicture;
  ask: () => void;
  openScene: (id: string) => void;
  page: "design" | "content";
  dev: boolean;
  /** The path of the part selected inside the one module selected. */
  part?: string;
}) {
  const t = useT(),
    locale = useLocale();
  const scene = work.scenes[sceneId];
  const one = modules.length === 1 && !chosenLinks.length ? modules[0] : undefined;
  const grouped = modules.some((m) => m.group);
  const links = one
    ? scene.links.filter((l) => endModule(l.from) === one.id || endModule(l.to) === one.id)
    : [];
  const drawing = one && (work.drawings[one.drawingId] || work.materials[one.drawingId] ? drawingLabel(work, one.drawingId, locale) : undefined);
  return (
    <>
      <header className={cx("edit-head")}>
        <div className={cx("edit-title")}>
          {one ? (
            <input
              key={one.id + ":" + shownName(work, one)}
              className={cx("edit-name")}
              aria-label={t.edit.name}
              placeholder={t.edit.untitled}
              defaultValue={shownName(work, one)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.currentTarget.value = shownName(work, one);
                  e.currentTarget.blur();
                }
              }}
              onBlur={(e) =>
                e.target.value !== shownName(work, one) &&
                void change((w) => rename(w, sceneId, one.id, e.target.value))
              }
            />
          ) : (
            <h3>{t.edit.many(modules.length + chosenLinks.length)}</h3>
          )}
          {drawing && <small>{drawing}</small>}
        </div>
        <Actions>
          <Act label={t.edit.actions.duplicate} tip={keys(t.edit.duplicate)} onClick={ops.duplicate}>
            <Copy size={16} />
          </Act>
          {grouped && (modules.length === 1 || modules.every((m) => m.group === modules[0].group)) ? (
            <Act label={t.edit.actions.ungroup} tip={keys(t.edit.ungroupTip)} onClick={ops.ungroup}>
              <Ungroup size={16} />
            </Act>
          ) : (
            <Act
              label={t.edit.actions.group}
              tip={keys(t.edit.groupTip)}
              disabled={modules.length < 2}
              onClick={ops.group}
            >
              <Group size={16} />
            </Act>
          )}
          <Act label={t.edit.actions.front} tip={keys(t.edit.front)} onClick={() => ops.stack("front")}>
            <BringToFront size={16} />
          </Act>
          <Act label={t.edit.actions.back} tip={keys(t.edit.back)} onClick={() => ops.stack("back")}>
            <SendToBack size={16} />
          </Act>
          <i />
          <Act label={t.edit.actions.ask} onClick={ask}>
            <MessageSquareQuote size={16} />
          </Act>
          <Act label={t.edit.actions.remove} tip={t.edit.remove} danger onClick={ops.remove}>
            <Trash2 size={16} />
          </Act>
        </Actions>
        {one?.group && (
          <button
            className={cx("edit-link")}
            onClick={() =>
              canvas?.select(scene.modules.filter((m) => m.group === one.group).map((m) => m.id))
            }
          >
            <Group size={13} />
            {t.edit.selectGroup}
          </button>
        )}
      </header>
      {page === "design" ? (
        <>
          <Section id="place" title={t.edit.place.heading}>
            <Place sceneId={sceneId} scene={scene.modules} modules={modules} canvas={canvas} change={change} />
            <Arrange count={modules.length} ops={ops} />
          </Section>
          <Shared work={work} sceneId={sceneId} parts={[...modules, ...chosenLinks]} canvas={canvas} change={change} />
          {one && !!links.length && (
            <Section id="links" title={t.edit.links} count={links.length}>
              <ul className={cx("link-rows")}>
                {links.map((l) => (
                  <Connection key={l.id} work={work} sceneId={sceneId} link={l} from={one.id} canvas={canvas} change={change} />
                ))}
              </ul>
            </Section>
          )}
        </>
      ) : (
        <>
          {one && part ? (
            <Section id="part" title={partTitle(t, work, one, part)}>
              <ItemForm key={one.id + ":" + part} ctx={{ work, sceneId, part: one, canvas, change, pickPicture }} path={part} />
            </Section>
          ) : (
            one && (
              <div className={cx("edit-content")}>
                <Content key={one.id} work={work} sceneId={sceneId} part={one} canvas={canvas} change={change} pickPicture={pickPicture} />
              </div>
            )
          )}
          {!part && <Leads work={work} sceneId={sceneId} modules={modules} change={change} openScene={openScene} />}
          {one && dev && (
            <Section id="advanced" title={t.edit.code.heading} open={false}>
              <DrawingPanel key={one.id} work={work} sceneId={sceneId} module={one} change={change} pick={pick} />
              <div className={cx("field")}>
                <span className={cx("field-name")}>{t.edit.code.record}</span>
                <ModuleRecord key={one.id} sceneId={sceneId} module={one} change={change} />
              </div>
            </Section>
          )}
        </>
      )}
    </>
  );
}

/** What the part selected inside a module is called: the list it is in and its place, or a
 * node of a tree by its words. */
function partTitle(t: ReturnType<typeof useT>, work: Work, module: Instance, path: string) {
  const steps = trailOf(work, module, path).filter((s) => s.place !== undefined);
  return steps.map((s) => s.named ?? `${s.label?.[t.locale] ?? s.key} ${s.place}`).join(" › ") || t.edit.content;
}

const round = (n: number) => Math.round(n * 10) / 10;
/** Where the selection is and how large, in scene units: typed in, or dragged sideways on
 * a field's letter to scrub it (Shift ten times as fast). Several modules are placed and
 * sized as one, each keeping its share. */
function Place({
  sceneId,
  scene,
  modules,
  canvas,
  change,
}: {
  sceneId: string;
  /** The scene's modules in stacking order, for what the selection holds. */
  scene: Instance[];
  modules: Instance[];
  canvas?: Canvas;
  change: Change;
}) {
  const t = useT();
  const [locked, setLocked] = useState(false);
  const frame = union(modules.map((m) => m.bounds));
  /** Where the selection goes, and moved (not resized) what it holds with it. */
  const movesFor = (key: keyof Bounds, value: number) => {
    const next = { ...frame, [key]: value };
    if (locked && key === "width") next.height = (value * frame.height) / frame.width;
    if (locked && key === "height") next.width = (value * frame.width) / frame.height;
    const dx = next.x - frame.x,
      dy = next.y - frame.y;
    const held = dx || dy ? carried(scene, modules.map((m) => m.id)) : [];
    return [
      ...modules.map((m) => ({
        id: m.id,
        bounds: modules.length === 1 ? next : scaled(m.bounds, frame, next),
      })),
      ...scene
        .filter((m) => held.includes(m.id))
        .map((m) => ({ id: m.id, bounds: { ...m.bounds, x: m.bounds.x + dx, y: m.bounds.y + dy } })),
    ];
  };
  const valid = (key: keyof Bounds, value: number) =>
    Number.isFinite(value) &&
    round(frame[key]) !== round(value) &&
    !((key === "width" || key === "height") && value < 1);
  const commit = (key: keyof Bounds, value: number) => {
    if (!valid(key, value)) return;
    const moves = movesFor(key, value);
    void change((w) => moveParts(w, sceneId, moves));
  };
  const box = (key: keyof Bounds, label: string) => (
    <label className={cx("place-field")}>
      <span
        data-tip={t.edit.place.scrub}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          const el = e.currentTarget,
            input = el.nextElementSibling as HTMLInputElement,
            start = e.clientX,
            from = frame[key];
          el.setPointerCapture(e.pointerId);
          let value = from;
          const move = (m: PointerEvent) => {
            const step = (m.shiftKey ? 10 : 1) / Math.max(0.25, canvas?.scale ?? 1);
            value = Math.round(from + (m.clientX - start) * step);
            if ((key === "width" || key === "height") && value < 1) value = 1;
            input.value = String(value);
            canvas?.reshape(movesFor(key, value));
          };
          const up = () => {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", up);
            el.removeEventListener("pointercancel", up);
            if (valid(key, value)) commit(key, value);
            else canvas?.reshape(movesFor(key, frame[key]));
          };
          el.addEventListener("pointermove", move);
          el.addEventListener("pointerup", up);
          el.addEventListener("pointercancel", up);
        }}
      >
        {label}
      </span>
      <input
        key={frame[key]}
        type="number"
        step="1"
        defaultValue={round(frame[key])}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            e.currentTarget.value = String(round(frame[key]));
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => commit(key, Number(e.target.value))}
      />
    </label>
  );
  return (
    <div className={cx("place")}>
      {box("x", "X")}
      {box("y", "Y")}
      {box("width", t.edit.place.width)}
      {box("height", t.edit.place.height)}
      <button
        className={cx("place-lock")}
        aria-pressed={locked}
        aria-label={t.edit.place.lock}
        data-tip={t.edit.place.lock}
        onClick={() => setLocked(!locked)}
      >
        {locked ? <Lock size={14} /> : <Unlock size={14} />}
      </button>
    </div>
  );
}
/** Lining the selection up, and spacing three or more evenly. One module lines up with
 * the rest of the scene. */
function Arrange({ count, ops }: { count: number; ops: EditOps }) {
  const t = useT();
  const a = t.edit.align;
  const items: [Alignment, typeof AlignStartVertical, string, string][] = [
    ["left", AlignStartVertical, a.left, "Alt+A"],
    ["center", AlignCenterVertical, a.center, "Alt+H"],
    ["right", AlignEndVertical, a.right, "Alt+D"],
    ["top", AlignStartHorizontal, a.top, "Alt+W"],
    ["middle", AlignCenterHorizontal, a.middle, "Alt+V"],
    ["bottom", AlignEndHorizontal, a.bottom, "Alt+S"],
  ];
  return (
    <div className={cx("arrange")} role="group" aria-label={a.label}>
      {items.map(([to, Icon, label, key]) => (
        <button key={to} aria-label={label} data-tip={`${label} · ${keys(key)}`} onClick={() => ops.align(to)}>
          <Icon size={15} />
        </button>
      ))}
      <i />
      <button
        aria-label={a.spreadX}
        data-tip={`${a.spreadX} · ${keys("Alt+Shift+H")}`}
        disabled={count < 3}
        onClick={() => ops.distribute("x")}
      >
        <AlignHorizontalDistributeCenter size={15} />
      </button>
      <button
        aria-label={a.spreadY}
        data-tip={`${a.spreadY} · ${keys("Alt+Shift+V")}`}
        disabled={count < 3}
        onClick={() => ops.distribute("y")}
      >
        <AlignVerticalDistributeCenter size={15} />
      </button>
      <i />
      <button
        aria-label={t.edit.match.width}
        data-tip={t.edit.match.width}
        disabled={count < 2}
        onClick={() => ops.matchSize("width")}
      >
        <StretchHorizontal size={15} />
      </button>
      <button
        aria-label={t.edit.match.height}
        data-tip={t.edit.match.height}
        disabled={count < 2}
        onClick={() => ops.matchSize("height")}
      >
        <StretchVertical size={15} />
      </button>
    </div>
  );
}

const NEW_SCENE = "\u0000scene",
  NEW_DETAIL = "\u0000detail";
const keyOf = (t?: Target) => (t ? `${t.kind}:${t.id}` : "");
/** Where a click on the selected modules leads: nowhere, into a scene below or another
 * scene, or to a detail; a new scene or detail can be made for it at once. */
function Leads({
  work,
  sceneId,
  modules,
  change,
  openScene,
}: {
  work: Work;
  sceneId: string;
  modules: Instance[];
  change: Change;
  openScene: (id: string) => void;
}) {
  const t = useT();
  const ids = modules.map((m) => m.id);
  const keysNow = new Set(modules.map((m) => keyOf(m.target)));
  const current = keysNow.size === 1 ? [...keysNow][0] : "\u0000mixed";
  const target = modules[0].target;
  const name = shownName(work, modules[0]);
  const set = (value: string) => {
    if (value === NEW_SCENE)
      return void change((w) => {
        const s = addScene(w, sceneId, name);
        return both(s.edit, setTarget(w, sceneId, ids, { kind: "scene", id: s.id }));
      });
    if (value === NEW_DETAIL)
      return void change((w) => {
        const d = setDetail(w, { title: name, html: `<h2>${name.replace(/[&<>]/g, "")}</h2>\n<p></p>` });
        return both(d.edit, setTarget(w, sceneId, ids, { kind: "detail", id: d.id }));
      });
    const [kind, ...rest] = value.split(":");
    void change((w) =>
      setTarget(w, sceneId, ids, value ? { kind: kind as Target["kind"], id: rest.join(":") } : null),
    );
  };
  // Where a click leads, last on the content page, in a row of its own.
  return (
    <div className={cx("fields", "edit-leads")}>
      <label className={cx("field")} data-inline>
        <span className={cx("field-name")}>{t.edit.target.heading}</span>
      <select className={cx("edit-select")} data-short value={current} onChange={(e) => set(e.target.value)}>
        {current === "\u0000mixed" && <option value="\u0000mixed">{t.edit.target.mixed}</option>}
        <option value="">{t.edit.target.none}</option>
        <optgroup label={t.edit.target.scenes}>
          {Object.values(work.scenes)
            .filter((s) => s.id !== sceneId)
            .map((s) => (
              <option key={s.id} value={`scene:${s.id}`}>
                {s.id === work.rootSceneId ? work.title : s.title}
              </option>
            ))}
          <option value={NEW_SCENE}>{t.edit.target.newScene}</option>
        </optgroup>
        <optgroup label={t.edit.target.details}>
          {Object.values(work.details).map((d) => (
            <option key={d.id} value={`detail:${d.id}`}>
              {d.title}
            </option>
          ))}
          <option value={NEW_DETAIL}>{t.edit.target.newDetail}</option>
        </optgroup>
      </select>
      </label>
      {keysNow.size === 1 && target?.kind === "scene" && work.scenes[target.id] && (
        <button className={cx("edit-link")} onClick={() => openScene(target.id)}>
          <CornerDownRight size={13} />
          {t.edit.target.open(work.scenes[target.id].title)}
        </button>
      )}
    </div>
  );
}


/** A link of the selected module, as a row: a press selects the link to change it; it can
 * be turned round or taken out where it is. */
function Connection({
  work,
  sceneId,
  link,
  from,
  canvas,
  change,
}: {
  work: Work;
  sceneId: string;
  link: Link;
  from: string;
  canvas?: Canvas;
  change: Change;
}) {
  const t = useT();
  const out = endModule(link.from) === from;
  const other = endName(work, sceneId, out ? link.to : link.from, t);
  const words = ["label", "text", "title"]
    .map((k) => link.data[k])
    .find((v): v is string => typeof v === "string" && !!v);
  return (
    <li className={cx("link-row")}>
      <button className={cx("link-row-main")} onClick={() => canvas?.select([], [link.id])} data-tip={t.edit.linkPanel.select}>
        <Spline size={14} />
        <span>{out ? t.edit.to(other) : t.edit.from(other)}</span>
        {words && <small>{words}</small>}
        <ChevronRight size={14} />
      </button>
      <button
        aria-label={t.edit.linkEnds.reverse}
        data-tip={t.edit.linkEnds.reverse}
        onClick={() => void change((w) => reverse(w, sceneId, [link.id]))}
      >
        <ArrowRightLeft size={14} />
      </button>
      <button
        aria-label={t.edit.removeLink}
        data-tip={t.edit.removeLink}
        data-tone="danger"
        onClick={() => void change((w) => removeParts(w, sceneId, [link.id]))}
      >
        <Trash2 size={14} />
      </button>
    </li>
  );
}

const FROM_LIBRARY = "\u0000library";
/** What can be changed about the selected link: the modules and sides its ends meet, its
 * direction, its values and data, and the drawing it is drawn with. */
function LinkPanel({
  page,
  work,
  sceneId,
  link,
  canvas,
  change,
  ops,
  pick,
  pickPicture,
  ask,
}: {
  work: Work;
  sceneId: string;
  link: Link;
  canvas?: Canvas;
  change: Change;
  ops: EditOps;
  pick: Pick;
  pickPicture: PickPicture;
  ask: () => void;
  page: "design" | "content";
}) {
  const t = useT(),
    locale = useLocale(),
    l = t.edit.linkPanel;
  const scene = work.scenes[sceneId];
  const modules = scene.modules;
  const end = (which: "from" | "to") => {
    const here = link[which];
    const other = endModule(link[which === "from" ? "to" : "from"]);
    const on = endModule(here);
    const at = "moduleId" in here ? here.at : undefined;
    const side = Array.isArray(at) ? sideOf({ x: at[0], y: at[1] }) : typeof at === "string" ? at : null;
    // A new module is met on the side facing the other end, following it as things move.
    const moveTo = (moduleId: string, s?: (typeof sides)[number]) =>
      void change((w) => reattach(w, sceneId, link.id, which, s ? { moduleId, at: s } : { moduleId }));
    return (
      <div className={cx("link-end")}>
        <span className={cx("field-name")}>{which === "from" ? t.edit.linkEnds.from : t.edit.linkEnds.to}</span>
        <select className={cx("edit-select")} value={on ?? ""} onChange={(e) => moveTo(e.target.value)}>
          {/* An end along a link or at a point shows what it is on until a module is chosen. */}
          {!on && <option value="">{endName(work, sceneId, here, t)}</option>}
          {modules
            .filter((x) => x.id !== other)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {shownName(work, x)}
              </option>
            ))}
        </select>
        {on && (
          // The side it meets, or following the other end; a point found on the outline
          // shows as such until a side is chosen.
          <select
            className={cx("edit-select")}
            data-side
            aria-label={l.side}
            value={at === undefined ? "" : side ?? "\u0000point"}
            onChange={(e) => (e.target.value ? moveTo(on, e.target.value as (typeof sides)[number]) : moveTo(on))}
          >
            <option value="">{t.edit.linkEnds.auto}</option>
            {at !== undefined && !side && <option value={"\u0000point"}>{t.edit.linkEnds.point}</option>}
            {sides.map((s) => (
              <option key={s} value={s}>
                {t.edit.linkEnds.sides[s]}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  };
  // The drawings links in this work are drawn with, and the library's drawing for links.
  const linkLocale = useLocale();
  const drawings = new Map<string, string>();
  for (const s of Object.values(work.scenes))
    for (const x of s.links)
      drawings.set(x.drawingId, drawingLabel(work, x.drawingId, linkLocale));
  const bound = boundIfKnown()?.link;
  if (bound && !drawings.has(bound) && !work.drawings[bound])
    drawings.set(bound, drawingLabel(work, bound, linkLocale, l.arrow));
  return (
    <>
      <header className={cx("edit-head")}>
        <div className={cx("edit-title")}>
          <span className={cx("edit-kind")}>
            <Spline size={13} />
            {l.heading}
          </span>
          <h3>
            {endName(work, sceneId, link.from, t)}
            <ArrowRight size={15} />
            {endName(work, sceneId, link.to, t)}
          </h3>
        </div>
        <Actions>
          <Act label={t.edit.linkEnds.reverse} tip={`${t.edit.linkEnds.reverse} · R`} onClick={() => ops.reverse([link.id])}>
            <ArrowRightLeft size={16} />
          </Act>
          <Act label={l.selectEnds} onClick={() => canvas?.select([endModule(link.from), endModule(link.to)].filter((x): x is string => !!x))}>
            <Group size={16} />
          </Act>
          <i />
          <Act label={t.edit.actions.ask} onClick={ask}>
            <MessageSquareQuote size={16} />
          </Act>
          <Act label={t.edit.removeLink} tip={t.edit.remove} danger onClick={ops.remove}>
            <Trash2 size={16} />
          </Act>
        </Actions>
      </header>
      {page === "content" ? (
        <div className={cx("edit-content")}>
          <Content key={link.id} work={work} sceneId={sceneId} part={link} canvas={canvas} change={change} pickPicture={pickPicture} />
        </div>
      ) : (
        <>
          <Section id="link-ends" title={l.ends}>
            {end("from")}
            {end("to")}
          </Section>
          <Shared work={work} sceneId={sceneId} parts={[link]} canvas={canvas} change={change} />
          <Section id="link-drawing" title={l.drawing} open={false}>
        <select
          className={cx("edit-select")}
          value={link.drawingId}
          onChange={(e) => {
            const id = e.target.value;
            if (id === FROM_LIBRARY)
              return pick("drawing", (m) => {
                if ((m as DrawingMaterial).use !== "link") throw Error(l.notLink(m.name[locale]));
                void change((w) => useDrawing(w, sceneId, [link.id], m.id));
              });
            void change((w) => useDrawing(w, sceneId, [link.id], id));
          }}
        >
          {[...drawings].map(([id, n]) => (
            <option key={id} value={id}>
              {n}
            </option>
          ))}
          <option value={FROM_LIBRARY}>{t.edit.code.fromLibrary}</option>
        </select>
          </Section>
        </>
      )}
    </>
  );
}

/** What can be changed about several links selected alone: their direction, their look,
 * the modules they join, and taking them out. */
function Links({
  page,
  work,
  sceneId,
  links,
  canvas,
  change,
  ops,
  ask,
}: {
  work: Work;
  sceneId: string;
  links: Link[];
  canvas?: Canvas;
  change: Change;
  ops: EditOps;
  ask: () => void;
  page: "design" | "content";
}) {
  const t = useT(),
    l = t.edit.linkPanel;
  return (
    <>
      <header className={cx("edit-head")}>
        <div className={cx("edit-title")}>
          <span className={cx("edit-kind")}>
            <Spline size={13} />
            {l.heading}
          </span>
          <h3>{t.edit.manyLinks(links.length)}</h3>
        </div>
        <Actions>
          <Act label={t.edit.linkEnds.reverse} tip={`${t.edit.linkEnds.reverse} · R`} onClick={() => ops.reverse()}>
            <ArrowRightLeft size={16} />
          </Act>
          <Act
            label={l.selectEnds}
            onClick={() => canvas?.select(links.flatMap((x) => [endModule(x.from), endModule(x.to)].filter((y): y is string => !!y)))}
          >
            <Group size={16} />
          </Act>
          <i />
          <Act label={t.edit.actions.ask} onClick={ask}>
            <MessageSquareQuote size={16} />
          </Act>
          <Act label={t.edit.removeLinks} tip={t.edit.remove} danger onClick={ops.remove}>
            <Trash2 size={16} />
          </Act>
        </Actions>
      </header>
      {page === "design" && <Shared work={work} sceneId={sceneId} parts={links} canvas={canvas} change={change} />}
    </>
  );
}

/** How several selected parts (modules and links) look, as the values they can all be
 * given at once: a choice, a colour, a number or a switch every one of them has. Each
 * change goes to them all; a value they differ in shows as none chosen until one is. */
function Shared({
  work,
  sceneId,
  parts,
  canvas,
  change,
}: {
  work: Work;
  sceneId: string;
  parts: (Instance | Link)[];
  canvas?: Canvas;
  change: Change;
}) {
  const t = useT();
  const fields = sharedFields(work, parts);
  if (!fields.length) return null;
  const ids = parts.map((m) => m.id);
  const keep = (f: SharedField, value: unknown) =>
    void change((w) => restyle(w, sceneId, ids, { [f.key]: value }));
  const show = (f: SharedField, value: unknown) => {
    for (const m of parts) canvas?.preview(m.id, { ...m.data, [f.key]: value });
  };
  // Each value in a row of its own; the few most reached for first, the rest folded away.
  const control = (f: SharedField) => {
    const head = <span className={cx("field-name")}>{nameOf(t, f)}</span>;
    const v = f.mixed ? undefined : f.value;
    switch (f.type) {
      case "choice":
        return (
          <label key={f.key} className={cx("field")} data-inline>
            {head}
            {valuesOf(f).length > 3 ? (
              <select className={cx("edit-select")} data-short value={String(v ?? "")} onChange={(e) => keep(f, e.target.value)}>
                {!valuesOf(f).includes(String(v)) && <option value="">{t.edit.target.mixed}</option>}
                {valuesOf(f).map((o) => (
                  <option key={o} value={o}>
                    {optionOf(t, o, f)}
                  </option>
                ))}
              </select>
            ) : (
              <span className={cx("field-choice")} data-short role="group">
                {valuesOf(f).map((o) => (
                  <button key={o} aria-pressed={v === o} onClick={() => v !== o && keep(f, o)}>
                    {optionOf(t, o, f)}
                  </button>
                ))}
              </span>
            )}
          </label>
        );
      case "color":
        return (
          <div key={f.key} className={cx("field")} data-inline data-wrap>
            {head}
            <Colors work={work} value={typeof v === "string" ? v : undefined} auto={f.optional} onChange={(c) => show(f, c)} onDone={(c) => keep(f, c)} />
          </div>
        );
      case "number":
        return (
          <label key={f.key} className={cx("field")} data-inline>
            {head}
            <Amount field={f} value={typeof v === "number" ? v : undefined} onChange={(n) => show(f, n)} onDone={(n) => keep(f, n)} />
          </label>
        );
      case "boolean":
        return (
          <div key={f.key} className={cx("field")} data-inline>
            {head}
            <Switch checked={!!v} onChange={(on) => keep(f, on)} />
          </div>
        );
      default:
        return null;
    }
  };
  const first = new Set(quickFields(fields, 6).map((f) => f.key));
  for (const f of fields) if (f.type === "color" && first.size < 7) first.add(f.key);
  const rest = fields.filter((f) => !first.has(f.key) && f.type !== "effect");
  return (
    <>
      <Section id="shared" title={t.edit.shared}>
        <div className={cx("fields")} data-compact key={ids.join()}>
          {fields.filter((f) => first.has(f.key)).map(control)}
        </div>
      </Section>
      {!!rest.length && (
        <Section id="shared-more" title={t.edit.moreLook} open={false}>
          <div className={cx("fields")} data-compact key={ids.join()}>
            {rest.map(control)}
          </div>
        </Section>
      )}
    </>
  );
}

/** The gestures and the keyboard while editing, on a sheet of their own. */
export function ShortcutSheet({ close }: { close: () => void }) {
  const t = useT(),
    s = t.edit.shortcuts;
  const groups = ["tools", "selection", "items", "arrange", "view"] as const;
  return (
    <Dialog title={s.heading} wide onClose={close}>
      <div className={cx("keys-sheet")}>
        <div className={cx("keys-columns")}>
          {groups.map((g) => (
            <section key={g}>
              <h4>{s.groups[g]}</h4>
              <dl>
                {s.list[g].map(([key, what]) => (
                  <div key={key}>
                    <dt>{what}</dt>
                    <dd>
                      {keys(key)
                        .split(" / ")
                        .map((k, i) => (
                          <kbd key={i}>{k}</kbd>
                        ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <ul className={cx("gestures")}>
          {s.gestures.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/** Words being changed where they are drawn: a field laid over them at their size. Enter
 * or leaving keeps the change, Escape takes it back. */
/** Words to change where they are drawn: those pointed at, or a new item's, with the keys
 * typed for it before its field was there. */
export type Retyped = Extract<Pointed, { kind: "text" }> & { typed?: () => string };
export function Retype({
  pointed,
  stage,
  done,
}: {
  pointed: Retyped;
  stage: HTMLElement;
  done: (text: string | null) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [typed] = useState(() => pointed.typed?.() ?? "");
  const [text, setText] = useState(typed || pointed.text);
  const finished = useRef(false);
  // Done, the field lets go of the keyboard at once, so keys pressed straight after go to
  // the canvas (Enter for the next item) instead of to a field on its way out.
  const finish = (value: string | null) => {
    if (finished.current) return;
    finished.current = true;
    done(value);
    ref.current?.blur();
  };
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    // Words typed already go on; words not yet typed are typed over.
    if (typed) el.setSelectionRange(el.value.length, el.value.length);
    else el.select();
  }, []);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [text]);
  // The field stays over the words as the view moves under it.
  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      const el = ref.current!,
        area = stage.getBoundingClientRect(),
        { rect: r, size: s, align } = pointed.place(),
        size = Math.min(48, Math.max(13, s));
      // Over the words from the side they are written from, growing the way they grow as
      // they are typed: words written from their start never cover what comes before them.
      const pad = 7;
      Object.assign(el.style, {
        left: r.left - area.left + (align === "start" ? -pad : align === "end" ? r.width + pad : r.width / 2) + "px",
        top: r.top - area.top + r.height / 2 - size * 0.75 - 4 + "px",
        minWidth: Math.max(align === "middle" ? 96 : 64, r.width + pad * 2) + "px",
        fontSize: size + "px",
        translate: align === "start" ? "0 0" : align === "end" ? "-100% 0" : "-50% 0",
        textAlign: align === "start" ? "left" : align === "end" ? "right" : "center",
      });
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [pointed, stage]);
  return (
    <textarea
      ref={ref}
      className={cx("retype")}
      rows={1}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") finish(null);
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(text);
        }
        // Words of an item end with Tab as in a mind map: kept, and Tab then goes to the item,
        // which makes one under it.
        if (e.key === "Tab" && pointed.path && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(text);
          dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", shiftKey: e.shiftKey }));
        }
      }}
      onBlur={() => finish(text)}
    />
  );
}
