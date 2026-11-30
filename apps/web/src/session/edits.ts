import type { Bounds, Work, WorkEdit } from "../../../../modules/contracts/index.ts";
import { applied, grown, moveParts, showable } from "../../../../modules/editing/index.ts";
import { api } from "../api.ts";
import type { Context } from "./types.ts";

/** Hand edits on their way: they go one after another, each made from the work the last
 * one left, and each shows at once, laid as a draft on what the edits before it will
 * leave, unless it takes in a material the work does not hold yet. The saved work
 * replaces the draft when the last edit is saved, and a failed edit takes back what was
 * shown. */
export class Edits {
  /** The draft shown, and a count telling one showing of it from the next. */
  draft?: { work: Work; n: number };
  private drafted?: Work;
  private queued = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private ctx: Context) {}

  /** Whether a draft is shown, so what the canvas is given next is the person's own. */
  get drafting() {
    return !!this.drafted;
  }
  /** Whether edits are still on their way. */
  get pending() {
    return this.queued > 0;
  }
  /** Settles once every edit sent so far has been saved or has failed. */
  settled() {
    return this.chain;
  }

  /** Commits a hand edit; resolves to the work it saved, or nothing when `make` had no
   * edit to make. `make` may run twice (for the draft and for real), so it must not do
   * anything that can only happen once. `back` is the revision the edit lays the work back
   * or forth to, when it undoes or redoes a step; `joins` makes it part of the step before
   * it rather than a step of its own. */
  commit(make: (work: Work) => WorkEdit | null, { back, joins }: { back?: number; joins?: boolean } = {}): Promise<Work | undefined> {
    const { revisions } = this.ctx;
    if (this.ctx.id === "_blank" && this.ctx.host.materialize) {
      const w = revisions.work;
      if (!w || !make(w)) return Promise.resolve(undefined);
      return this.ctx.host.materialize().then(async (next) => {
        if (!next) return undefined;
        return (await next.change(make)) ? next.get().work : undefined;
      });
    }
    const base = this.drafted ?? revisions.work;
    if (base) {
      try {
        const guess = make(base);
        if (guess && showable(base, guess)) {
          this.drafted = applied(base, guess);
          this.draft = { work: this.drafted, n: (this.draft?.n ?? 0) + 1 };
          this.ctx.changed();
        }
      } catch {
        // The edit says why when it is made for real.
      }
    }
    this.queued++;
    const settle = (failed: boolean) => {
      this.queued--;
      if (failed || !this.queued) {
        this.drafted = undefined;
        this.draft = undefined;
      }
    };
    const job = this.chain.then(async () => {
      try {
        const w = revisions.work;
        const edit = w && make(w);
        if (!w || !edit) {
          settle(false);
          this.ctx.changed();
          return undefined;
        }
        const saved = await revisions.mine(() =>
          api<Work>("/works/" + w.id + "/edits", "POST", { baseRevision: w.revision, edit, ...(back !== undefined ? { back } : {}) }),
        );
        settle(false);
        revisions.edited(saved);
        // Each edit is a step to go back over, unless it is a step being undone or redone.
        this.ctx.history.record(w, saved, joins);
        this.ctx.changed();
        if (!this.ctx.history.replaying && !joins) void this.room(edit, saved);
        return saved;
      } catch (e) {
        settle(true);
        this.ctx.changed();
        throw e;
      }
    });
    this.chain = job.catch(() => {});
    return job;
  }

  change = (make: (work: Work) => WorkEdit | null) => this.commit(make).then((w) => !!w);

  /** Gives the modules whose data a hand edit changed the room their drawings say they need,
   * once they are drawn with it, as part of the same step: a mind map a person adds topics
   * to grows around its middle instead of crowding them, or away from a module beside it
   * rather than over it. A module never shrinks by itself. */
  private async room(edit: WorkEdit, saved: Work) {
    const view = this.ctx.view;
    const changed = (edit.modules ?? []).filter((m) => m.data);
    if (!view?.needs || !changed.length) return;
    if ((await view.drawn(changed.map((m) => m.id), saved.revision)) !== "drawn") return;
    const scenes = new Map<string, { id: string; bounds: Bounds }[]>();
    for (const { id, scene } of changed) {
      const sceneId = scene ?? this.ctx.revisions.work?.rootSceneId;
      const m = sceneId ? this.ctx.revisions.work?.scenes[sceneId]?.modules.find((x) => x.id === id) : undefined;
      const needs = view.needs(id);
      if (!m || !sceneId || !needs || (needs.width <= m.bounds.width && needs.height <= m.bounds.height)) continue;
      const b = m.bounds,
        others = this.ctx.revisions.work!.scenes[sceneId].modules.filter((x) => x.id !== id).map((x) => x.bounds);
      const moves = scenes.get(sceneId) ?? [];
      moves.push({ id, bounds: grown(b, Math.max(b.width, needs.width), Math.max(b.height, needs.height), others) });
      scenes.set(sceneId, moves);
    }
    for (const [sceneId, moves] of scenes) await this.commit((w) => moveParts(w, sceneId, moves), { joins: true }).catch(() => {});
  }
}
