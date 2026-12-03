// Time-lapse installations for <spider-timelapse-card>: status sensors
// (sensor.sf_timelapse_<slug>, attributes = the backend's status()), cameras,
// panel sensors for the overlay, and websocket replies for
// sf/timelapse/{sessions,frames,export_url,list}.
import type { HassEntity } from "../../src/core/hass";
import { makeHass, st, type FakeHass } from "./fake-hass";

/** tlIdFor("Grow", "camera.tent_cam", 300) */
export const TL_ID = "grow_tent_cam_5m";
export const TL_SENSOR = "sensor.sf_timelapse_grow_tent_cam_5m";
export const SESSION = "20261118-060000";

export const TL_CFG = { type: "custom:spider-timelapse-card", camera: "camera.tent_cam", title: "Grow", interval: 300 };

export function tlFrames(n = 3): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < n; i++) {
    const stamp = `202611${18 + i}-0${6 + i}0000`;
    out.push({
      name: `${stamp}.jpg`, stamp,
      url: `/api/sf_timelapse/entry1/${TL_ID}/${SESSION}/${stamp}.jpg?authSig=s${i}`,
      data: { temp: `${24 + i}.1°C`, humidity: `${57 + i}%`, vpd: "1.2kPa", ppfd: `${600 + i * 10} µmol/m²/s` },
    });
  }
  return out;
}

export interface TlOpts {
  /** status attributes merged over the defaults */
  attrs?: Record<string, unknown>;
  /** no status sensor for this card's instance */
  noStatus?: boolean;
  /** add the bare legacy sensor.sf_timelapse (tl_id-less) */
  legacy?: boolean;
  /** frames returned by sf/timelapse/frames */
  frames?: number;
  /** sessions returned by sf/timelapse/sessions ([] = none) */
  sessions?: { session: string; bytes?: number }[];
  /** status.session in the sessions reply */
  statusSession?: string;
}

export function tlStates(o: TlOpts = {}): HassEntity[] {
  const out: HassEntity[] = [
    st("camera.tent_cam", "idle", { friendly_name: "Tent Cam" }),
    st("camera.side_cam", "idle", { friendly_name: "Side Cam" }),
    st("sensor.sf_dp1_temperature", "24.6", { unit_of_measurement: "°C" }),
    st("sensor.sf_dp1_humidity", "58.2", { unit_of_measurement: "%" }),
    st("sensor.sf_dp1_vpd", "1.28", { unit_of_measurement: "kPa" }),
    st("sensor.sf_dp1_co2", "unavailable", { unit_of_measurement: "ppm" }),
    st("sensor.sf_dp1_ppfd", "640", { unit_of_measurement: "µmol/m²/s" }),
    st("sensor.sf_dp2_temperature", "22.0", { unit_of_measurement: "°C" }),
    st("sensor.sf_dp2_humidity", "61", { unit_of_measurement: "%" }),
    st("sensor.sf_timelapse_veg_side_cam_1d", "idle", {
      tl_id: "veg_side_cam_1d", name: "Veg_side_cam_1d", label: "Veg", camera: "camera.side_cam",
      capturing: false, interval_s: 86400, frame_count: 12,
    }),
  ];
  if (!o.noStatus) {
    out.push(st(TL_SENSOR, "capturing", {
      tl_id: TL_ID, name: "Grow_tent_cam_5m", label: "", camera: "camera.tent_cam",
      capturing: true, interval_s: 300, frame_count: 3, session: SESSION, retention_days: 7,
      overlay: false, overlay_burn: false, overlay_panel: "dp1",
      overlay_fields: ["temp", "humidity", "vpd", "timestamp"], overlay_color: "#ffffff", overlay_font: 12,
      overlay_grouped: true, overlay_pos: {}, overlay_orient: "v", overlay_labels: true, align: true,
      daily_at: "00:00", export_running: false, last_export: null, last_export_error: null, next_capture: null,
      ...(o.attrs ?? {}),
    }));
  }
  if (o.legacy) {
    out.push(st("sensor.sf_timelapse", "idle", {
      name: "Legacy lapse", camera: "camera.side_cam", capturing: false, interval_s: 600, frame_count: 5,
    }));
  }
  return out;
}

export function tlReply(o: TlOpts = {}): (msg: Record<string, unknown>) => unknown {
  return (msg) => {
    switch (msg.type) {
      case "sf/timelapse/sessions":
        return {
          sessions: o.sessions ?? [{ session: SESSION, bytes: 3145728 }, { session: "20261101-060000", bytes: 1000 }],
          status: { session: o.statusSession ?? SESSION },
        };
      case "sf/timelapse/frames":
        return { frames: tlFrames(o.frames ?? 3) };
      case "sf/timelapse/export_url":
        return { url: `/api/sf_timelapse/entry1/${String(msg.tl_id)}/${String(msg.session)}/timelapse.mp4?authSig=x` };
      case "sf/timelapse/list":
        return {
          instances: [
            { tl_id: TL_ID, label: "", camera: "camera.tent_cam", name: "Grow_tent_cam_5m", status: { frame_count: 3 } },
            { tl_id: "veg_side_cam_1d", label: "Veg", camera: "camera.side_cam", name: "Veg_side_cam_1d", status: { frame_count: 12 } },
            { tl_id: "orphan_5m", camera: undefined, name: "Orphan_5m", status: {} },
          ],
        };
      default:
        return {};
    }
  };
}

export function tlHass(o: TlOpts = {}, language = "en"): FakeHass {
  return makeHass({ states: tlStates(o), wsReply: tlReply(o), language });
}
