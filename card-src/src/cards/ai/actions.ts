// Settings-tab actions with a result line: clean the learning data and the saved
// learning profiles. Destructive steps ask through the
// in-card ConfirmController.
import { errorText, ServiceClient, notifyFrom, type ServiceData } from "../../core/services";
import { loc } from "../../core/i18n";
import type { AiContext } from "./context";
import { modelDevices, type AiProfile } from "./model";

/**
 * One sf.* call whose rejection is shown in the card's status line ("Failed:
 * <message>"), so the toast is suppressed.
 */
async function callKeepingError(ctx: AiContext, service: string, data: ServiceData): Promise<string | null> {
  let error: unknown;
  const client = new ServiceClient(() => ctx.hass, notifyFrom(ctx.host));
  const ok = await client.call("sf", service, data, { silent: true, onError: (e) => { error = e; } });
  return ok ? null : errorText(error);
}

const failed = (err: string) => `${loc("Failed:")} ${err}`;

const panelData = (ctx: AiContext): { panel?: string } => {
  const panel = ctx.activePanel();
  return panel ? { panel } : {};
};

/** Wipe ALL captured learning data (all panels) and start over; profiles stay. */
export async function reseed(ctx: AiContext): Promise<void> {
  const s = ctx.status;
  if (s.busy) return;
  const ok = await ctx.confirm.ask(loc("Clean learning data — start over?\n\nWipes ALL captured learning data and begins fresh from live capture. Saved learning profiles are kept and can be reloaded. This cannot be undone."));
  if (!ok || s.busy) return;
  s.busy = true;
  s.show(loc("Wiping — starting over (profiles kept)…"));
  const err = await callKeepingError(ctx, "ai_reseed", {});
  s.busy = false;
  s.show(err === null ? loc("Wiped — learning fresh from live capture. Saved profiles kept.") : failed(err));
  s.clearAfter(9000);
}

/** Save this grow's learned data under the typed name. */
export async function saveProfile(ctx: AiContext): Promise<void> {
  const s = ctx.status;
  const name = ctx.profName.trim();
  if (!name || !ctx.hass || s.busy) return;
  s.busy = true;
  s.show(loc("Saving profile…"));
  const err = await callKeepingError(ctx, "ai_save_profile", { name, ...panelData(ctx) });
  if (err === null) ctx.profName = "";
  s.busy = false;
  s.show(err === null ? loc('Saved "{name}".', { name }) : failed(err));
  s.clearAfter(7000);
}

/** Merge a saved profile into this panel's learning (warns when the device sets differ). */
export async function loadProfile(ctx: AiContext, p: AiProfile): Promise<void> {
  const s = ctx.status;
  if (!ctx.hass || s.busy) return;
  const cur = modelDevices(ctx.regimeData().models);
  const pd = Array.isArray(p.meta?.devices) ? [...p.meta.devices].sort() : [];
  const mismatch = JSON.stringify(cur) !== JSON.stringify(pd);
  const base = loc('Load "{name}"? Its saved data merges with your current learning.', { name: p.name });
  const warn = `⚠ ${loc("This profile's device set differs from this grow — the saved model may not apply.")}\n\n`
    + `${loc("Profile")}: ${pd.join(", ") || "—"}\n${loc("Now")}: ${cur.join(", ") || "—"}\n\n${loc("Load anyway?")}`;
  const ok = await ctx.confirm.ask(mismatch ? warn : base, { ok: loc("Load"), danger: mismatch });
  if (!ok || s.busy) return;
  s.busy = true;
  s.show(loc('Loading "{name}"…', { name: p.name }));
  const err = await callKeepingError(ctx, "ai_load_profile", { id: p.id, ...panelData(ctx) });
  s.busy = false;
  s.show(err === null ? loc('Loaded "{name}" — models re-fit on the combined data.', { name: p.name }) : failed(err));
  s.clearAfter(7000);
}

/** Delete a saved profile (an error raises HA's toast). */
export async function deleteProfile(ctx: AiContext, p: AiProfile): Promise<void> {
  if (!ctx.hass) return;
  const ok = await ctx.confirm.ask(loc('Delete profile "{name}"?', { name: p.name }), { ok: loc("Delete") });
  if (!ok) return;
  await ctx.services.call("sf", "ai_delete_profile", { id: p.id });
}
