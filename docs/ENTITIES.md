# Spider Farmer Bridge — Entity reference

Every entity the integration can create, grouped by function. **Everything is
evidence-based:** an entity appears only when the controller actually reports the
matching block or field, so a partial setup shows exactly what it has and nothing
more (plug a humidifier in tomorrow and its entities appear on the next status
frame; unplug the CO2 probe and its sensor is pruned).

> **Maintainers:** keep this file in sync — when an entity is added or removed in
> `custom_components/sf/ha/descriptions/`, update the matching section here.
> `tests/test_entity_docs.py` fails when the two differ.

## Naming

Entity IDs are **role-based and slot-stable**:

```
<domain>.sf_<slot>_<field>
```

- `<slot>` — the logical slot assigned first-seen and persisted: `dp1`, `dp2`, …
  for Display Panels / controllers; `ac5`, `ac10` for AC5 / AC10 power strips; `st1`
  for the S-Station;
  `soil1`, `soil2`, … for soil probes (scoped per controller, e.g.
  `sf_dp1_soil1_*`); `se1` for the SE-series light.
- `<field>` — the role suffix listed in each table below.

Examples: `sensor.sf_dp1_temperature`, `switch.sf_ac10_outlet_3`,
`sensor.sf_dp1_soil2_moisture`, `number.sf_dp1_env_temp_day`.

Display **names** stay physical (e.g. `SF Display Panel A1B2`) and use
`has_entity_name`, so the full friendly name is `<device name> <entity>`.
Slots (including soil probes) are editable in **Configure → Device mappings**;
history follows the slot.

Where an accessory has both a **read-only value sensor** and a **settable
control** for the same quantity (Blower Speed, Fan Speed, Fan Oscillation,
Fan Natural Wind, Heater / Humidifier / Dehumidifier Level, and Mode),
the sensor keeps the plain
name and the control is suffixed **"(set)"** (e.g. `number` *Blower Speed (set)*
beside `sensor` *Blower Speed*) so the two are distinguishable in the entity and
automation pickers. Both share the same `<field>` slug and differ only in their domain
(`sensor.` / `number.`). The Mode controls are the exception: their IDs end in
`_mode_set`, e.g. `select.sf_dp1_blower_mode_set`.

---

## Air sensors

Per display panel / any controller with an ambient probe. Created per-field, so a
panel with no CO2 probe simply has no CO2 sensor. Two decimals on display.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Temperature | `temperature` | sensor | Air temperature (shown in your HA unit; °C native). |
| Humidity | `humidity` | sensor | Relative humidity (%). |
| CO2 | `co2` | sensor | CO2 concentration (ppm). |
| VPD Air | `vpd` | sensor | Vapour pressure deficit of the air (kPa). |
| PPFD | `ppfd` | sensor | Photosynthetic photon flux density (µmol/m²/s). |

### Leaf VPD

Calculated by the integration from the air readings; needs both temperature and humidity.
The numbers are kept in Home Assistant, not on the controller.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| VPD Leaf | `leaf_vpd` | sensor | Vapour pressure deficit at the leaf (kPa), using the leaf offset. |
| Leaf Offset (Day) / (Night) | `leaf_offset`, `leaf_offset_night` | number | How much warmer (+) or cooler (−) the leaf is than the air. |
| Leaf VPD Min / Max | `leaf_vpd_min`, `leaf_vpd_max` | number | Your target range (0–4 kPa). |

### Sensor cleaning

The heat cycle that cleans the air temperature / humidity sensor (the app's "Sensor
cleaning"), started from the card's Calibration tab or with `sf.set_sensor_heating`.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Sensor Cleaning | `sensor_cleaning` | binary_sensor | A cleaning cycle is running. |
| Sensor Cleaning Time | `sensor_cleaning_time` | sensor | Time left (s). |
| Sensor Cleaning Phase | `sensor_cleaning_phase` | sensor | Where the cycle is. Diagnostic. |

## Day / night status

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Daytime (Light Sensor) | `daytime_light_sensor` | binary_sensor | Day as seen by the light sensor (`isDaySensor`). |
| Daytime (Schedule) | `daytime_schedule` | binary_sensor | Inside the environment day-cycle window (`isDayEnvTarget`). |

## System / diagnostics

Grouped under Diagnostic. Firmware Version and Hardware Version are created for
every controller (display panels, the AC5 / AC10 power strips, and the S-Station);
uptime and the link sensors appear for controllers that report the `sys` block.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Firmware Version | `firmware_version` | sensor | Controller firmware (`sys.ver`). |
| Hardware Version | `hardware_version` | sensor | Controller hardware revision (`sys.hwver`). |
| Uptime | `uptime` | sensor | Time since the controller last booted. |
| WiFi Signal | `wifi_signal` | sensor | Wi-Fi RSSI (dBm). |
| WiFi Connected | `wifi_connected` | binary_sensor | Wi-Fi link up. |
| Ethernet Connected | `ethernet_connected` | binary_sensor | Ethernet link up. |
| Firmware | `firmware` | update | Reports newer firmware offered by Spider Farmer. Only while signed in to a Spider Farmer account. It never installs anything; update in the app. |

## Power

On metered devices (the S-Station).

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Power | `power` | sensor | Current draw (W). |
| Voltage | `voltage` | sensor | Mains voltage (V). |
| Current | `current` | sensor | Current (A). |
| Energy | `energy` | sensor | Total energy (kWh), usable in the Energy dashboard. |

## Device controls

Per-controller controls, created for the controller itself (not tied to a sensor
block).

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Reboot | `reboot` | button | Reboots the controller (firmware `setDevRestart`). One per controller — display panels, AC5 / AC10 power strips, and the S-Station. Diagnostic category; only acts when *Allow device control* is on and the controller is online. |
| Display Off | `display_off` | number | Auto screen-off delay in minutes (`0` = off, range `0`–`10`), shown as a compact box, for controllers with a built-in screen (display panels, S-Station). Config category. |
| Indicator Light | `indicator_light` | switch | The physical status LED on the AC5 / AC10 power strips. |
| Operating Mode | `operating_mode` | select | *(AC5 / AC10)* Standalone / Smart. Diagnostic category. |

## Alarm & event feed

One set per controller once it has alarm/notification data. See the card's Log and
Alerts tabs. New alarm entries also fire an `sf_alarm` HA event. Operations (a climate
device switching on or off, or dropping off) have no entity; each fires an `sf_oplog` event.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Alarms | `alarms` | sensor | Decoded alarm history; state = latest alarm time, `events` attribute = the list. |
| Alarm Settings | `alarm_settings` | sensor | The controller's alarm thresholds, decoded for the card's Alerts tab (`settings` attribute). Also carries a `card_options` attribute — per-panel card display prefs (e.g. the out-of-range `colors` mode) persisted server-side via the `sf.set_card_option` service, so the Settings-tab choice survives upgrades and syncs across devices. `bluetooth_online` is true while the device is connected over Bluetooth instead of Wi-Fi (on an SE light: attribute of its light), `bluetooth_rssi` its signal when it connected. |

## Planting plan

Per display panel. The plan is edited in the card's Environment tab.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Planting Plan | `plan` | sensor | The plan on the controller and where it is now (attributes). |
| Planting Plan Enabled | `plan_enabled` | switch | Runs the plan, or the controller's own settings. |

## Panel lights (Light 1 / Light 2)

Display-panel light channels. Light 2 appears only when present. The tent card's
Light tile surfaces the settings.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Light 1 / Light 2 | `light_1`, `light_2` | light | On/off + brightness. |
| Light N Brightness | `light_1_brightness`, `light_2_brightness` | sensor | Reported brightness (%). |
| Light N Mode | `light_1_mode`, `light_2_mode` | select | Manual / Time Slot / PPFD, and the planting plan's modes while a plan runs. |
| Light N Schedule Start / Stop | `light_1_schedule_start` / `_schedule_stop` | text | Time-Slot schedule window (HH:MM). |
| Light N Schedule Brightness | `light_1_schedule_brightness` | number | Scheduled brightness (11–100 %). |
| Light N Fade | `light_1_fade` | number | Sunrise/sunset fade (0–60 min). |
| Light N Go Dark | `light_1_go_dark` | number | Dim if light over-temp (°F; 0 = off). |
| Light N Turn Off | `light_1_turn_off` | number | Cut power if light over-temp (°F; 0 = off). |
| Light N PPFD Target | `light_1_ppfd_target` | number | Auto-dim PPFD target (20–2000 µmol). |
| Light N PPFD Start / Stop | `light_1_ppfd_start` / `_ppfd_stop` | text | PPFD schedule window. |
| Light N PPFD Fade | `light_1_ppfd_fade` | number | PPFD fade (0–30 min). |
| Light N Dimming Range Min / Max | `light_1_dimming_range_min` / `_dimming_range_max` | number | PPFD auto-dim brightness bounds (11–100 %). |

## Fan

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Fan | `fan` | fan | On/off + speed (10 gears). |
| Fan Speed | `fan_speed` | sensor / number | Gear read-back (sensor, *Fan Speed*) and setter (number, *Fan Speed (set)*, 0–100 %). |
| Fan Oscillation | `fan_oscillation` | sensor / number | Oscillation level read-back (*Fan Oscillation*) and setter (*Fan Oscillation (set)*). |
| Fan Natural Wind | `fan_natural_wind` | binary_sensor / switch | Natural-wind mode state (*Fan Natural Wind*) and toggle (*Fan Natural Wind (set)*). |
| Fan Mode | `fan_mode` / `fan_mode_set` | sensor / select | Mode read-back (sensor, *Fan Mode*) and setter (select, *Fan Mode (set)*): Manual / Time Slot / Cycle / Environment. |
| Fan Run Mode | `fan_run_mode` | select | What Environment mode follows: temperature, humidity or both, and which comes first. |
| Fan Schedule Start / Stop | `fan_schedule_start` / `_stop` | text | Time-Slot schedule window. |
| Fan Schedule Gear | `fan_schedule_gear` | number | Scheduled speed. |
| Fan Standby Speed | `fan_standby_speed` | number | Off-window speed. |
| Fan Cycle Start / Run / Off | `fan_cycle_start` / `_run` / `_off` | text | Cycle timing (HH:MM:SS). |
| Fan Cycle Times | `fan_cycle_times` | number | Cycle repeat count. |

## Blower

Same shape as the fan, plus a CO2 toggle.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Blower | `blower` | fan | On/off + speed (25 % floor). |
| Blower Speed | `blower_speed` | sensor / number | Speed read-back (sensor, *Blower Speed*) and setter (number, *Blower Speed (set)*, 0 = off, 25–100 %). |
| Blower Mode | `blower_mode` / `blower_mode_set` | sensor / select | Mode read-back (sensor, *Blower Mode*) and setter (select, *Blower Mode (set)*): Manual / Time Slot / Cycle / Environment. |
| Blower Run Mode | `blower_run_mode` | select | What Environment mode follows: temperature, humidity or both, and which comes first. |
| Blower Schedule Start / Stop | `blower_schedule_start` / `_stop` | text | Schedule window. |
| Blower Running / Standby Speed | `blower_running_speed` / `blower_standby_speed` | number | In-window / off-window speed. |
| Blower Cycle Start / Run / Off | `blower_cycle_start` / `_run` / `_off` | text | Cycle timing. |
| Blower Cycle Times | `blower_cycle_times` | number | Cycle repeat count. |
| Blower Close CO2 | `blower_close_co2` | switch | Pause blower to let CO2 build. |

## Climate — Heater / Humidifier / Dehumidifier

Each appears when the accessory is reported. All share On/Off, Level, Active, Mode
and schedule/cycle; they differ in the **Level** control and the **fault** sensor.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Heater / Humidifier / Dehumidifier | `heater`, `humidifier`, `dehumidifier` | switch | Manual on/off. |
| Active | `<dev>_active` | binary_sensor | Currently running. |
| Level (read) | `<dev>_level` | sensor | Current gear/level. |
| Heater Level (set) | `heater_level` | number | Heater gear (1–10). |
| Humidifier Level (set) | `humidifier_level` | number | Humidifier gear (1–4). |
| Dehumidifier Level (set) | `dehumidifier_level` | select | Low / High. |
| Heater / Humidifier Gear | `heater_gear`, `humidifier_gear` | select | Gear in the automatic modes: Automatic, or a fixed gear (heater 1–10, humidifier 1–4). |
| Mode | `<dev>_mode` / `<dev>_mode_set` | sensor / select | Mode read-back (sensor, *<Device> Mode*) and setter (select, *<Device> Mode (set)*): Manual / Time Slot / Cycle / Temperature (heater) or Humidity. |
| Heater Status | `heater_status` | sensor | `OK` / `Alarm` (per-device heater fault). |
| Humidifier Tank | `humidifier_tank` | sensor | `Full` / `Empty` (empty = out of water). |
| Dehumidifier Tank | `dehumidifier_tank` | sensor | `Empty` / `Full` (full = collection tank full). |
| Schedule Start / Stop | `<dev>_schedule_start` / `_stop` | text | Time-Slot schedule window. |
| Cycle Start / Run / Off | `<dev>_cycle_start` / `_run` / `_off` | text | Cycle timing. |
| Cycle Times | `<dev>_cycle_times` | number | Cycle repeat count. |

## Adaptive climate (AI learning)

Opt-in (Settings → *Adaptive climate (AI)*). Observe-only — it never actuates a device;
it watches your sensors and the devices' on/off to learn how each one moves temperature,
humidity and VPD. One sensor per panel that reports humidity (i.e. has an environment to
learn). Powers the **AI Climate Stats** dashboard card.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| AI Confidence | `ai_confidence` | sensor | Learning confidence 0–100 % (volume × fit quality). Diagnostic. The state is the overall %; the detail lives in attributes. |

The `ai_confidence` sensor's attributes carry the full learned model (read live by the card;
they are kept out of the recorder, so history holds only the confidence %):

| Attribute | Description |
|---|---|
| `models` | Per-metric response model (`temperature`, `humidity`, `vpd`): `drift` (idle rate/min), `gains` (per-device effect), `n`, `r2`, `confidence`, and a `forecast` self-test result. |
| `day` / `night` | The same models fit separately for the light-on and light-off regimes, when grow lights are present. |
| `steps` | Measured switch-on response per device per metric: change, time-to-start, 63 %-settling and the number of switch-ons observed. |
| `device_meta` | Per-device display info (role, external/outlet, current mode). |
| `samples`, `days` | Captured-sample count and span of history learned from. |

Learning data is kept in a durable per-panel store independent of the HA recorder, so it
survives recorder purges; the card can save and reload named learning profiles.

## SE-series standalone light (SE4500 etc.)

A standalone SE light gets its own device, e.g. `light.sf_se1_light`.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Light | `light` | light | On/off + brightness. |
| Mode | `mode` | sensor / select | Manual / Automatic / Linked. Sensor is *Mode*; the setter is *Mode (set)*. |
| Brightness | `brightness` | sensor | Reported brightness. |
| Active | `active` | binary_sensor | Currently on. |
| Schedule Start / Stop | `schedule_start` / `schedule_stop` | text | Schedule window. |
| Schedule Brightness | `schedule_brightness` | number | Scheduled brightness. |
| Sunrise/Sunset Fade | `sunrise_sunset_fade` | number | Fade minutes (drives both ends). |
| Schedule | `schedule` | sensor | Decoded schedule (period count + `periods` attribute). |

## Power-strip outlets (AC5 / AC10)

One switch + mode selector per reported outlet, plus mode-specific config that
appears **only** while the outlet is in that mode.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Outlet N | `outlet_1` … `outlet_10` | switch | Outlet on/off. |
| Outlet N Mode | `outlet_1_mode` … | select | Manual / Time Slot / Cycle / Temperature / Humidity / CO2 / Drip Irrigation / Substrate Heating / Auto Refill. An S-Station also has the Blower and Fan modes. Substrate Heating, Auto Refill and Fan need firmware 3.23 (AC5 / AC10) or 1.13 (S-Station) and are left out on older firmware. Auto Refill is only listed on an outlet the Spider Farmer app has set up for it. *Light Env* means the integration runs the outlet from a Home Assistant sensor (`sf.set_outlet_env`). |
| Outlet N Week | `outlet_N_ts_type` | select | *(Time Slot)* Daily / Custom. |
| Outlet N Start / Stop | `outlet_N_ts_start` / `_ts_stop` | text | *(Time Slot)* window. |
| Outlet N Schedule | `outlet_N_ts_schedule` | sensor | *(Time Slot)* full multi-slot schedule (`periods` attribute; edited via `sf.set_outlet_schedule`). |
| Outlet N Start | `outlet_N_cycle_start` | text | *(Cycle)* start time. |
| Outlet N Run / Off Duration Min | `outlet_N_cycle_run` / `_cycle_off` | number | *(Cycle)* on/off minutes. |
| Outlet N Execution Times | `outlet_N_cycle_times` | number | *(Cycle)* repeat count. |
| Outlet N Device Type | `outlet_N_temp_device` / `_humidity_device` / `_co2_device` | select | *(Temperature/Humidity/CO2)* Cooling/Heating, Dehumidifying/Humidifying, Aeration/Exhaust. |
| Outlet N Sensor / Average Target | `outlet_N_drip_soil` / `_drip_avg` | select / number | *(Drip Irrigation)* soil-probe source and moisture target. |
| Outlet N Heating Target / Trigger | `outlet_N_heat_target` / `_heat_trigger` | number | *(Substrate Heating)* turns off at the target, on below the trigger (36 to 109 °F). |
| Outlet N Refill Max Duration | `outlet_N_refill_max` | number | *(Auto Refill)* longest run in minutes (1 to 60). |

## Soil probes

Three sensors per detected 3-in-1 probe. IDs are controller-scoped
(`sf_dp1_soil1_*`). Pro probes add a substrate picker (see Calibration).

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| {Probe} Temperature | `soilN_temperature` | sensor | Soil temperature. |
| {Probe} Moisture | `soilN_moisture` | sensor | Soil moisture / water content (%). |
| {Probe} EC | `soilN_ec` | sensor | Soil EC (mS/cm). |

An unplugged probe's three sensors go **unavailable** after ~90 s (per-probe).

## Soil averages

Per-controller aggregate across its probes (the app's `avg` reading). Created when
a controller has soil probes.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Soil Avg Temperature | `soil_avg_temperature` | sensor | Average soil temperature. |
| Soil Avg Moisture | `soil_avg_moisture` | sensor | Average soil moisture. |
| Soil Avg EC | `soil_avg_ec` | sensor | Average soil EC. |

## Environment targets

One block per display panel, grouped on its own **Environment** device
(`SF Display Panel <last4> Environment`). Temps in °F.

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Day Cycle Start / Stop | `env_day_start` / `env_day_end` | text | Day-cycle window. |
| Temp Target Day / Night | `env_temp_day` / `env_temp_night` | number | Temperature targets (°F). |
| Temp Dead Zone | `env_temp_deadband` | number | Temperature dead band (°F). |
| Humidity Target Day / Night | `env_humi_day` / `env_humi_night` | number | Humidity targets (%). |
| Humidity Dead Zone | `env_humi_deadband` | number | Humidity dead band (%). |
| CO2 Target Day / Night | `env_co2_day` / `env_co2_night` | number | CO2 targets (ppm). |
| CO2 Dead Zone | `env_co2_deadband` | number | CO2 dead band (ppm). |

## Calibration

Editable offsets mirroring the SF app; edits write straight back to the controller.

**Air** (per controller with an air sensor):

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| Air Temp Calibration | `cal_air_temp` | number | Air-temperature offset (°F). |
| Air Humidity Calibration | `cal_air_humidity` | number | Humidity offset (%). |
| PPFD Calibration | `cal_ppfd` | number | PPFD offset. |
| CO2 Calibration | `cal_co2` | number | CO2 offset (ppm). |

**Per soil probe:**

| Entity | Suffix | Domain | Description |
|---|---|---|---|
| {Probe} Temp Calibration | `soilN_cal_temp` | number | Soil-temp offset (°F). |
| {Probe} Moisture Calibration | `soilN_cal_moisture` | number | Soil-moisture offset (%). |
| {Probe} EC Calibration | `soilN_cal_ec` | number | Soil-EC offset (mS/cm). |
| {Probe} Substrate | `soilN_substrate` | select | Clay soil / Coco coir / Peat soil (**Pro probes only**). |

## Time-lapse

**Multi-instance (v3.19.362).** Each camera is its own independent time-lapse
*instance*, identified by a slug `tl_id` (a slug of the card's name, or of the camera
when the name is blank). Everything is configured **from the Spider Time-lapse Card**,
not the integration options — add a card, name it (optional), and pick its camera; drop
another card with a different name for a second camera. Each instance captures a
`camera.*` entity on an interval into its own secure, user-chosen folder (default
`/media/sf_timelapse/<tl_id>`; a web-served `/www` path is refused), and the card
scrubs/plays its frames and exports an `.mp4`. Frames and the exported video are served
only through an authenticated endpoint via short-lived **signed URLs** (never a public
path). Each instance resumes its **own session** after a Home Assistant restart.

| Entity | Suffix | Domain | Description |
| --- | --- | --- | --- |
| SF Timelapse {name} | `timelapse_<tl_id>` | sensor | One per instance. Capture status; state = `capturing` / `idle`. Attributes: `tl_id`, `name`, `label`, `camera`, `storage_dir`, `session`, `interval_s`, `retention_days`, `frame_count`, `last_capture`, `last_error`, `export_running`, `last_export`, `last_export_error`, `overlay`, `overlay_burn`, `overlay_panel`, `overlay_fields`, `overlay_color`, `overlay_grouped`, `overlay_pos`, `overlay_orient`, `overlay_labels`, `align`, `daily_at`, `next_capture`. Removed when its card/instance is deleted. |

**Services** — all take an optional `tl_id` to pick the instance (omit it to target the
first/only one).

| Service | Fields | Description |
| --- | --- | --- |
| `sf.timelapse_configure` | `tl_id?`, `name?`, `label?`, `camera?`, `storage_dir?`, `interval?`, `retention?`, `enabled?`, `overlay?`, `overlay_burn?`, `overlay_panel?`, `overlay_fields?`, `overlay_color?`, `overlay_grouped?`, `overlay_orient?`, `overlay_labels?`, `overlay_font?`, `overlay_pos?`, `align?`, `daily_at?`, `capture_window?` | Create or update one instance (a new `tl_id` creates it). Storage is validated; `/www` is refused. `label` is an optional short display name shown in the card header; blank falls back to the camera's friendly name (it never changes the `tl_id`). `overlay_color` is a hex string; `overlay_grouped` stacks all readings in one box (in selection order) vs. per-field placement; `overlay_pos` is `{field|"group": [xPct, yPct]}` anchor positions; `overlay_orient` is `"v"` (stacked) or `"h"` (one row) for the grouped box; `overlay_labels` false shows values only; `align` false captures immediately vs. on the clock mark; `daily_at` (`"HH:MM"`) sets the time-of-day for a 1-day interval; `capture_window` limits capturing to day or night. Overlay fields include `temp, humidity, vpd, co2, ppfd, timestamp, day` (grow-day counter). This is what the card's editor + ⚙ settings call. |
| `sf.timelapse_remove` | `tl_id`, `delete_images?` | Delete an instance (stops capture, drops its status sensor and clears its registry entry). With `delete_images` true, its captured frames/sessions/exports folder is deleted too. (The card's 🗑 instead calls `timelapse_clear` then `timelapse_remove` for compatibility with older backends.) |
| `sf.timelapse_start` | `tl_id?`, `session?`, `interval?` | Start/resume capture (new session, or continue a named one). |
| `sf.timelapse_stop` | `tl_id?` | Stop capture (clears that instance's resume intent). |
| `sf.timelapse_set_interval` | `tl_id?`, `interval` | Change the capture interval (seconds). |
| `sf.timelapse_export` | `tl_id?`, `session?`, `fps?`, `name?` | Render a session's frames to an `.mp4` (ffmpeg) in that instance's folder. |
| `sf.timelapse_clear` | `tl_id?` | Delete **all** images, sessions and exports for the instance (keeps the instance; resumes into a fresh session if it was capturing). The card's **Delete all images** button calls this. |

## Services

Besides the time-lapse services above. All of them are described under **Developer tools →
Actions**; the cards use them, and you can call them from automations. The ones that change a
device need **Allow device control**.

| Service | What it does |
|---|---|
| `sf.reboot_device` | Restart a controller. |
| `sf.apply_bundle` | Write several settings of one accessory (fan, blower, heater, humidifier, dehumidifier, light) at once. |
| `sf.set_outlet_config` | Set an outlet's mode and its settings in one write. |
| `sf.set_outlet_schedule` | Write an outlet's Time Slot schedule (up to 12 slots). |
| `sf.set_se_schedule` | Write the schedule of an SE-series light. |
| `sf.set_alarm_settings` | Write the alarm thresholds. |
| `sf.set_sensor_heating` | Start or stop the sensor cleaning cycle. |
| `sf.set_strip_sensor` | Choose where a power strip gets its temperature and humidity: its own sensor or Home Assistant entities. |
| `sf.set_outlet_env` | Let the integration run one outlet from a temperature, on a strip without its own air sensor. |
| `sf.set_smart_control` | Let the integration control the humidity with the dehumidifier. This overrides the controller's own automation. |
| `sf.set_card_option` | Store a display option of the card. Not usually called by hand. |
| `sf.ai_learn` / `sf.ai_reseed` | Run a learning pass now / delete the learned data and start over. |
| `sf.ai_save_profile` / `sf.ai_load_profile` / `sf.ai_delete_profile` | Save, load or delete a named learning profile. |

## Internal / hidden

The integration uses hidden per-device write-channel (`*_apply`) text entities to
carry staged, atomic config writes (the `sf.apply_bundle` path). They are
`entity_registry_visible_default = False` and swept from the registry, so you
won't normally see them.
