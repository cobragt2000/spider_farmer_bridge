// State and actions of the Planting Plan view (
// 5363-5530, 5556-5606, 5754-5759, 6483-6495): the editor draft, the stage being
// edited, the template picker, "My templates" and the Start/Stop "Please Wait".
//
// Every service call goes through ctx.services; a failed call rolls back what
// the action showed optimistically (pending label, mode picks, cleared draft).

import { ids } from "../../../../core/ids";
import { errorText } from "../../../../core/services";
import type { TentContext } from "../../context";
import {
  LEGACY_TEMPLATES_KEY, TEMPLATES_KEY, blankStage, cloneStages, cloudNames, cloudPresetLabel, defaultPlanLight,
  draftFromStages, parseTemplates, presetDraftStage, stagesForSave, type DraftStage, type PlanCaps, type PlanPreset, type PlanTemplate,
} from "./plan-codec";

export type SubView = "env" | "plan";
export type TemplateMode = "new" | "append";
export type PlanBase = "temp" | "humi" | "co2";
export type PlanLightKey = "light1" | "light2";

/** A cloud planting profile row for the template picker (admin only). */
export interface CloudProfile { id: number; name: string; source: "preset" | "saved"; }

/** Safety cap for "Starting/Stopping — Please Wait…" when the sensor never flips. */
const PENDING_MS = 15000;
/** How long "“name” saved to My templates" stays. */
const SAVED_MSG_MS = 3000;

export class PlanState {
  /** null = follow the plan (Planting Plan while one runs, else Environment). */
  subView: SubView | null = null;
  /** Editor working copy, one entry per stage, display units (null = not editing). */
  draft: DraftStage[] | null = null;
  /** Stage open in the single-stage editor (null = read view). */
  editStage: number | null = null;
  /** Read view: every stage instead of only the current one. */
  showAll = false;
  /** Template picker: new plan / add a stage (null = closed). */
  templateMode: TemplateMode | null = null;
  /** Name typed for "Save as template". */
  templateName = "";
  /** Name of the template just saved (confirmation shown for 3 s). */
  savedName = "";
  /** Two-step delete of the edited stage. */
  delArm = false;
  /** Start/Stop sent, waiting for the plan sensor to follow. */
  pending: "" | "start" | "stop" = "";
  private pendingTimer?: ReturnType<typeof setTimeout>;
  private savedTimer?: ReturnType<typeof setTimeout>;
  /** Cloud profiles: null until first load; [] = none / no account / not admin. */
  private cloudProfiles: CloudProfile[] | null = null;
  private cloudLoading = false;
  /** What is being fetched ("use:<id>") or saved ("save:<name>") in the account. */
  cloudBusy = "";
  private legacy?: PlanTemplate[];

  constructor(private readonly ctx: TentContext) {}

  private update(): void {
    this.ctx.requestUpdate();
  }

  isF(): boolean {
    return this.ctx.targets.tempIsF();
  }
  /** The controller reports this metric (its sensor exists), as the Overview tiles do. */
  envHas(base: PlanBase): boolean {
    const suffix = base === "temp" ? "temperature" : base === "humi" ? "humidity" : "co2";
    return !!this.ctx.r.get(this.ctx.model.eid("sensor", suffix));
  }
  /** The controller has this light. */
  lightHas(which: PlanLightKey): boolean {
    return !!this.ctx.r.get(this.ctx.model.eid("light", which === "light1" ? "light_1" : "light_2"));
  }
  caps(): PlanCaps {
    return {
      temp: this.envHas("temp"), humi: this.envHas("humi"), co2: this.envHas("co2"),
      light1: this.lightHas("light1"), light2: this.lightHas("light2"),
    };
  }
  active(): boolean {
    return this.ctx.model.planInfo().active;
  }

 // ── lifecycle ──
  /** Leaving the tab: drop the sub-view pick, the draft and the picker. */
  leave(): void {
    this.subView = null;
    this.draft = null;
    this.editStage = null;
    this.showAll = false;
    this.delArm = false;
    this.templateMode = null;
  }

  /** Clear "Please Wait" once the plan sensor shows the requested state. */
  checkPending(): void {
    if (!this.pending) return;
    const active = this.active();
    if ((this.pending === "start" && active) || (this.pending === "stop" && !active)) this.clearPending();
  }

  private clearPending(): void {
    this.pending = "";
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = undefined;
  }

  dispose(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.pendingTimer = undefined;
    this.savedTimer = undefined;
    this.pending = "";
    this.savedName = "";
  }

 // ── view ──
  setSubView(v: SubView): void {
    this.subView = v;
    this.update();
  }
  toggleShowAll(): void {
    this.showAll = !this.showAll;
    this.update();
  }
  openTemplates(mode: TemplateMode | null): void {
    this.templateMode = mode;
    if (mode !== null) void this.loadCloudProfiles();
    this.update();
  }

  /** Admin-only: the account section is hidden for everyone else. */
  isAdmin(): boolean {
    return !!this.ctx.hass?.user?.is_admin;
  }

  /** Cloud profiles for the picker (rows, and whether a load is in flight). */
  cloud(): { rows: CloudProfile[]; loading: boolean } {
    return { rows: this.cloudProfiles ?? [], loading: this.cloudLoading };
  }

  /** Fetch the account's profiles each time the picker opens (admin only); failure => section stays hidden. */
  async loadCloudProfiles(): Promise<void> {
    if (this.cloudLoading || !this.isAdmin()) return;
    this.cloudLoading = true;
    this.update();
    try {
      const resp = (await this.ctx.services.callWithResponse("sf", "list_cloud_profiles", {})) as
        { saved?: { id: number; name: string }[]; presets?: { id: number; name: string }[] } | null;
      const rows: CloudProfile[] = [];
      for (const p of resp?.presets ?? []) rows.push({ id: p.id, name: cloudPresetLabel(p.name), source: "preset" });
      for (const p of resp?.saved ?? []) rows.push({ id: p.id, name: p.name, source: "saved" });
      this.cloudProfiles = rows;
    } catch {
      this.cloudProfiles = [];
    } finally {
      this.cloudLoading = false;
      this.update();
    }
  }

  /** Open a cloud profile in the editor, like every other template; nothing is written yet. */
  async useCloudProfile(p: CloudProfile, append: boolean): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = `use:${p.id}`;
    this.update();
    try {
      const resp = (await this.ctx.services.callWithResponse("sf", "get_cloud_profile", { template_id: p.id })) as
        { stage?: Record<string, unknown> } | null;
      // The picker was closed meanwhile: leave whatever is open now alone.
      if (resp?.stage && this.templateMode !== null) {
        this.openInEditor({ ...draftFromStages([resp.stage], this.isF())[0], stageId: null, label: p.name }, append);
      }
    } catch (e) {
      this.ctx.services.toast(errorText(e));
    } finally {
      this.cloudBusy = "";
      this.update();
    }
  }

  /** Is this "My template" in the account already? Null while the account isn't there to ask. */
  inCloud(t: PlanTemplate): boolean | null {
    if (!this.isAdmin() || !this.cloudProfiles?.length) return null;
    const saved = new Set(this.cloudProfiles.filter((p) => p.source === "saved").map((p) => p.name));
    return cloudNames(t).every((n) => saved.has(n));
  }

  /** Save a "My template" to the Spider Farmer account, one account template per stage. */
  async saveToCloud(t: PlanTemplate): Promise<void> {
    if (this.cloudBusy) return;
    this.cloudBusy = `save:${t.name}`;
    this.update();
    const saved = new Set((this.cloudProfiles ?? []).filter((p) => p.source === "saved").map((p) => p.name));
    const names = cloudNames(t);
    // The account serves any controller, and the app's templates know no "off": a light this
    // controller lacks gets the other one's settings (a plan writes it as Manual, off).
    const caps = this.caps();
    const both = t.stages.map((s) => ({
      ...s, light1: caps.light1 ? s.light1 : (s.light2 ?? s.light1), light2: caps.light2 ? s.light2 : (s.light1 ?? s.light2),
    }));
    const stages = stagesForSave(both, this.isF(), { ...caps, light1: true, light2: true });
    try {
      for (let i = 0; i < names.length; i++) {
        if (saved.has(names[i])) continue;
        await this.ctx.services.callWithResponse("sf", "save_cloud_profile", { name: names[i], stage: stages[i] });
      }
    } catch (e) {
      this.ctx.services.toast(errorText(e));
    } finally {
      this.cloudBusy = "";
      await this.loadCloudProfiles();
    }
  }
  setDelArm(on: boolean): void {
    this.delArm = on;
    this.update();
  }
  /** Back arrow: leave the stage editor, keep the draft. */
  closeStage(): void {
    this.editStage = null;
    this.delArm = false;
    this.update();
  }
  /** Cancel: drop the draft. */
  cancelEdit(): void {
    this.draft = null;
    this.editStage = null;
    this.delArm = false;
    this.update();
  }
  setTemplateName(v: string): void {
    this.templateName = v;
    this.update();
  }

 // ── draft ──
  /** Seed the draft from the plan's stages, or one blank stage ("Custom"). */
  startEdit(fresh = false): void {
    if (fresh) {
      this.draft = [blankStage(defaultPlanLight())];
      this.editStage = 0;
    } else {
      this.draft = draftFromStages(this.ctx.model.planInfo().stages, this.isF());
    }
    this.update();
  }

  /** Open the single-stage editor on stage i (draft built once). */
  openStage(i: number): void {
    if (!this.draft) this.startEdit();
    this.editStage = i;
    this.delArm = false;
    this.update();
  }

  setField(i: number, key: string, val: unknown): void {
    if (!this.draft) return;
    this.draft = this.draft.map((s, idx) => (idx === i ? ({ ...s, [key]: val } as DraftStage) : s));
    this.update();
  }

  addStage(): void {
    if (!this.draft) this.startEdit();
    const base = this.draft ?? [];
    this.draft = [...base, blankStage(null)];
    this.editStage = base.length;
    this.update();
  }

  removeStage(i: number): void {
    if (!this.draft) return;
    this.draft = this.draft.filter((_, idx) => idx !== i);
    this.editStage = null;
    this.save(this.active());
  }

  /** Write the draft with sf.set_plan; a running plan also drives the lights. */
  save(enabled: boolean): void {
    const draft = this.draft;
    if (!draft) return;
    const editStage = this.editStage;
    const stages = stagesForSave(draft, this.isF(), this.caps());
    void this.ctx.services.call("sf", "set_plan", { entity_id: ids.plan(this.ctx.panel), stages, enabled }, {
 // Keep the user's edits when the controller rejects the plan.
      rollback: () => {
        if (this.draft === null && this.ctx.tab === "env") {
          this.draft = draft;
          this.editStage = editStage;
          this.update();
        }
      },
    });
    if (enabled) this.setPlanLights(true);
    this.draft = null;
    this.editStage = null;
    this.update();
  }

  /**
 * A running plan puts the lights in "PPFD - Plan" and turns them on; stopping
 * returns them to Manual and turns them off (as the SF app does).
 */
  setPlanLights(on: boolean): void {
    const mode = on ? "PPFD - Plan" : "Manual";
    const { services, staging, model } = this.ctx;
    for (const suf of ["light_1", "light_2"]) {
      const sel = model.eid("select", `${suf}_mode`);
      if (!this.ctx.r.get(sel)) continue;
      void services.call("select", "select_option", { entity_id: sel, option: mode }, {
        rollback: () => { if (staging.modePick.get(sel) === mode) staging.modePick.delete(sel); },
      });
      staging.modePick.set(sel, mode);
      const lightId = model.eid("light", suf);
      if (this.ctx.r.get(lightId)) void services.call("light", on ? "turn_on" : "turn_off", { entity_id: lightId });
    }
  }

  /** Start / Stop Plan: switch the plan, show "Please Wait" until the sensor follows. */
  startStop(running: boolean): void {
 // Pin the plan view so stopping doesn't flip the tab back to Environment.
    this.subView = "plan";
    this.pending = running ? "stop" : "start";
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = undefined;
      this.pending = "";
      this.update();
    }, PENDING_MS);
    void this.ctx.services.call("switch", running ? "turn_off" : "turn_on", { entity_id: ids.planEnabled(this.ctx.panel) }, {
      rollback: () => { this.clearPending(); this.update(); },
    });
    this.setPlanLights(!running);
    this.update();
  }

 // ── templates ──
  /** "My templates": card_options plan_templates, else the legacy localStorage list (read once). */
  templates(): PlanTemplate[] {
    this.ctx.r.get(ids.alarmSettings(this.ctx.panel)); // re-render when card_options change
    return parseTemplates(this.ctx.options.raw(TEMPLATES_KEY)) ?? this.legacyTemplates();
  }

  private legacyTemplates(): PlanTemplate[] {
    if (this.legacy === undefined) {
      try {
        const a = JSON.parse(localStorage.getItem(LEGACY_TEMPLATES_KEY) || "[]") as unknown;
        this.legacy = Array.isArray(a) ? (a as PlanTemplate[]) : [];
      } catch {
        this.legacy = [];
      }
    }
    return this.legacy;
  }

  private writeTemplates(list: PlanTemplate[]): void {
    void this.ctx.options.setRaw(TEMPLATES_KEY, JSON.stringify(list));
  }

  /** Store the whole draft under `name` (replacing a template of that name). */
  saveTemplate(name: string): void {
    const nm = (name || "").trim();
    if (!this.draft || !nm) return;
    const list = this.templates().filter((t) => t.name !== nm);
    list.push({ name: nm, stages: cloneStages(this.draft) });
    this.writeTemplates(list);
    this.templateName = "";
    this.savedName = nm;
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.savedTimer = setTimeout(() => {
      this.savedTimer = undefined;
      this.savedName = "";
      this.update();
    }, SAVED_MSG_MS);
    this.update();
  }

  deleteTemplate(name: string): void {
    this.writeTemplates(this.templates().filter((t) => t.name !== name));
    this.update();
  }

  /** Adding to the plan without a draft starts from the plan's own stages. */
  private appendBase(append: boolean): DraftStage[] | null {
    if (append && !this.draft) this.startEdit();
    return append ? this.draft : null;
  }

  usePreset(p: PlanPreset, append: boolean): void {
    this.openInEditor(presetDraftStage(p, this.isF()), append);
  }

  /** One stage into the editor: added to the plan, or as a new plan. */
  private openInEditor(stage: DraftStage, append: boolean): void {
    const base = this.appendBase(append);
    if (base) {
      this.draft = [...base, stage];
      this.editStage = this.draft.length - 1;
    } else {
      this.draft = [stage];
      this.editStage = 0;
    }
    this.templateMode = null;
    this.update();
  }

  useTemplate(name: string, append: boolean): void {
    const t = this.templates().find((x) => x.name === name);
    if (!t) return;
    const clone = cloneStages(t.stages);
    const base = this.appendBase(append);
    this.draft = base ? [...base, ...clone] : clone;
    this.editStage = 0;
    this.templateMode = null;
    this.update();
  }
}
