# Spider Farmer Bridge for Home Assistant

[![Wiki](https://img.shields.io/badge/Wiki-Read%20the%20Docs-2ea44f.svg)](https://github.com/cobragt2000/spider_farmer_bridge/wiki)
[![Validate](https://github.com/cobragt2000/spider_farmer_bridge/actions/workflows/validate.yml/badge.svg)](https://github.com/cobragt2000/spider_farmer_bridge/actions/workflows/validate.yml)
[![Marketplace](https://img.shields.io/badge/Marketplace-Default-41BDF5.svg)](https://github.com/hacs/default)
[![Discord](https://img.shields.io/badge/Discord-Join%20our%20chat-5865F2.svg?logo=discord&logoColor=white)](https://discord.gg/YZCcdwXTCp)
![Discord Online](https://img.shields.io/discord/1527435346420175042)
[![Integration usage](https://img.shields.io/badge/dynamic/json?color=41BDF5&logo=home-assistant&label=integration%20usage&suffix=%20installs&cacheSeconds=15600&url=https://analytics.home-assistant.io/custom_integrations.json&query=$.sf.total)](https://analytics.home-assistant.io/)

[![Integration release](https://img.shields.io/github/v/release/cobragt2000/spider_farmer_bridge?color=2ea44f&label=Production%20release&display_name=tag)](https://github.com/cobragt2000/spider_farmer_bridge/releases/latest)
[![Integration in development](https://img.shields.io/badge/dynamic/json?color=e3b341&label=In%20development&prefix=v&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fcobragt2000%2Fspider_farmer_bridge%2Fmain%2Fcustom_components%2Fsf%2Fmanifest.json)](https://github.com/cobragt2000/spider_farmer_bridge/releases)
[![Dashboard card version](https://img.shields.io/badge/dynamic/json?color=1f6feb&label=dashboard%20card&prefix=v&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fcobragt2000%2Fspider_farmer_bridge%2Fmain%2Fcustom_components%2Fsf%2Fcards%2Fcard-version.json)](https://github.com/cobragt2000/spider_farmer_bridge)
[![Hotspot add-on version](https://img.shields.io/badge/dynamic/yaml?color=8250df&label=hotspot%20add--on&prefix=v&query=%24.version&url=https%3A%2F%2Fraw.githubusercontent.com%2Fcobragt2000%2Fspider_farmer_bridge%2Fmain%2Fspider_farmer_hotspot%2Fconfig.yaml)](https://github.com/cobragt2000/spider_farmer_bridge)
[![Downloads](https://img.shields.io/github/downloads/cobragt2000/spider_farmer_bridge/total?color=orange&label=downloads)](https://github.com/cobragt2000/spider_farmer_bridge/releases)

[![Star this repo](https://img.shields.io/github/stars/cobragt2000/spider_farmer_bridge?style=flat&label=Star%20this%20repo&color=FFCA28&logo=data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHBhdGggZD0iTTEyIC41ODdsMy42NjggNy40MzEgOC4yIDEuMTkyLTUuOTM0IDUuNzgzIDEuNDAxIDguMTcyTDEyIDE4Ljg5NmwtNy4zMzUgMy44NjggMS40MDEtOC4xNzJMLjEzMiA5LjIxbDguMi0xLjE5MnoiIGZpbGw9IiNGRkQ3MDAiIHN0cm9rZT0iIzAwMCIgc3Ryb2tlLXdpZHRoPSIxLjQiLz48L3N2Zz4=)](https://github.com/cobragt2000/spider_farmer_bridge)

<a href="https://my.home-assistant.io/redirect/hacs_repository/?owner=cobragt2000&repository=spider_farmer_bridge&category=integration"><img src="https://my.home-assistant.io/badges/hacs_repository.svg" alt="Open this repository inside the Home Assistant Community Store." height="30"></a>

Local control and monitoring for **Spider Farmer GGS (Genius Grow System)**
devices — Display Panels, AC5/AC10 power strips, the S-Station single-outlet
metered plug, light controllers, grow lights, climate gear, and 3-in-1 soil
probes — as **native Home Assistant entities**. Core control and monitoring
are fully local — no account, no MQTT broker, no polling the app. An optional
Spider Farmer account adds cloud extras (app outlet names, firmware-update
checks, and planting-profile import) if you want them.

It works by transparently proxying each device's own TLS connection to the
Spider Farmer cloud: devices keep working in the SF app exactly as before,
while every status frame passing through becomes live HA state and (optionally)
HA can inject commands back.

The integration and every dashboard card are available in **English, German,
Spanish, French, Italian, and Polish**, following your Home Assistant language.

> [!TIP]
> **📖 New here? The [Wiki](https://github.com/cobragt2000/spider_farmer_bridge/wiki) is the best place to start.**
> It is an illustrated, guided tour of what the integration does — feature overviews, the
> dashboard cards, the connection options, and step-by-step setup — far easier to skim than
> this README. Keep this README as the complete technical reference.

> **📶 Connecting via Wi-Fi (no router config)?** This repo also ships a second,
> optional component — the **Spider Farmer Hotspot** add-on — which turns your HA
> host into a Wi-Fi access point the controllers join directly, so you don't need
> a router that can NAT-redirect traffic. It installs from this same repository
> via the **Add-on Store** (separately from this Marketplace integration). If your router
> already redirects the devices, you can ignore it. See
> [Connecting the devices](#connecting-the-devices).

---

## Dashboard card

The integration ships bundled Lovelace cards and installs them automatically —
it serves and auto-registers them, so there's no Marketplace install and no manual
Lovelace resource entry. The served URLs carry the integration version, so
browsers refetch the cards on each release automatically. Six cards are
bundled:

- **`custom:spider-farmer-card`** — the main tent card (below).
- **`custom:spider-light-card`** — a control card for an SE-series light
  (below).
- **`custom:spider-timelapse-card`** — turns any `camera.*` into a grow
  time-lapse with an optional live/burned env overlay and MP4 export (below).
- **`custom:ppfd-3d-card`** — a 3D PPFD visualizer for the full Spider Farmer
  grow-light lineup, with plant placement and meter calibration (below).
- **`custom:spider-tent-3d-card`** — your **whole tent in 3D, live**: lights, fans,
  climate gear, watering, probes and strips (below). Also available as a tab of the
  main card. View only; it never switches anything.
- **`custom:spider-ai-card`** — the **AI Climate Stats** card: the adaptive-climate
  learning view (below). Opt-in; observe-only.

The main card (`custom:spider-farmer-card`) is a single tabbed card:

- **Overview** — environment parameter tiles (Air Temp, Humidity, VPD, CO2,
  PPFD, Soil Temp/Moisture/EC) plus light / fan / blower / climate controls.
  The Soil Temp / Moisture / EC tiles are the panel-wide averages — click one
  to expand a per-probe breakdown of that reading.
- **Environment** — day/night targets and dead zones for Temp, Humidity, and
  CO2, plus the day-cycle start/stop times.
- **Outlets** — per-outlet mode configuration for the strips nested under this
  panel. An outlet in **Time Slot** mode gets a full multi-slot, weekday-aware
  schedule editor (add/remove up to 12 slots, per-day picker, start/stop times).
- **Calibration** — editable sensor calibration mirroring the SF app: air
  offsets (Air Temp, Humidity, PPFD, CO2) and per-probe soil offsets (Temp,
  Moisture, EC) plus a substrate-type picker on Pro probes. Editing a value
  writes it straight back to the controller.
- **Alerts** — editable alarm thresholds, mirroring the app's Alarm Settings:
  Climate (Air Temp, Humidity, VPD, CO2, PPFD), Substrate (Soil Temp, WC, Soil
  EC), and Other Device flags. Each has an enable toggle and Max/Min limits;
  edits are staged and written together with Save.
- **Log** — the app's Notification screen: decoded alarm history with raised
  (red) / restored (green) markers, Device and Type filters, and a date picker
  that defaults to the current day. Shows that day's entries, newest first
  (capped at ten rows, scroll for the rest). Appears once the controller's
  Alarms sensor has data.

On the device tiles, mode-dependent settings (schedules, cycles, speeds) are
staged as you edit and committed as one atomic write when you press **Save** —
under the hood the card calls the `sf.apply_bundle` service.

Add a *Spider Farmer Card* and set it up in its **visual editor** (no YAML): pick the
**panel** it shows, tick the **outlet strips** to list on the Outlets tab, and optionally
set a **title** and the **default tab**.

Prefer YAML? Here's the equivalent:

```yaml
type: custom:spider-farmer-card
panel: dp1                   # the display panel's slot (sf_dp1_*)
outlets: [dp1, ac5, ac10]    # slots whose outlet modes to show on the Outlets tab (optional)
title: Grow Tent             # optional
default_tab: overview        # optional: "overview" (default), "environment", "outlets", "calibration", "alerts", "log", or "3d"
```

Entities render only when they exist, so partial setups display cleanly: each
of the Environment, Outlets, and Calibration tabs appears only when that
panel actually has the matching entities. The card element is loaded globally
by the integration, but has no effect until you add it to a dashboard.

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_01.png" width="245" alt="Spider Farmer card — Overview tab" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_02.png" width="245" alt="Spider Farmer card — Environment tab" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_05.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_05.png" width="245" alt="Spider Farmer card — Outlets tab" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_03.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_03.png" width="245" alt="Spider Farmer card — Calibration tab" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_04.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_04.png" width="245" alt="Spider Farmer card — Alerts tab" /></a>
</p>

The Overview flags problems at a glance: readings colour against their alarm
limits (**red above max, blue below min**), an offline soil probe and the **All
Soil Stats** tile turn red, and a climate fault shows on its tile (**TANK EMPTY**
/ **TANK FULL** / heater alarm). Tile-tint or value-text highlighting, a header
**online + Wi-Fi signal** badge, per-parameter targets, and trend arrows are all
toggles in the **Settings** tab — the Overview shot above has them all on. When a
panel has two or more soil probes, the Soil tiles and All Soil Stats tile expand
to a per-probe table.

Power strips add outlet-focused perks: a **quick-toggle row** for fast on/off, a
**Copy to…** button that clones one outlet's mode + config to others across any
strip, and an **Outlets Log** tab with a 24h/7d on-off timeline per outlet. The outlet
types of the newer firmware are there too: **Substrate Heating** on AC5 / AC10 (3.23), and
**Heating Pad** and **Fan** on the S-Station (1.13).

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_06.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_06.png" width="245" alt="Overview — climate device controls (blower, heater, humidifier, dehumidifier)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_07.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_07.png" width="245" alt="Outlets Log tab — per-outlet on/off timeline" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_08.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_08.png" width="330" alt="Copy an outlet's mode + config to other outlets across strips" /></a>
</p>

The **Settings** tab groups every option into alphabetized, collapsible sections — all saved to the controller so they follow you across your devices and survive upgrades:

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_01.png" width="260" alt="Settings tab — alphabetized, collapsible sections" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_02.png" width="245" alt="Settings — Colours & Tile Appearance (per-mode outlet/device colours, corner radius, border)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_03.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_03.png" width="245" alt="Settings — Devices (Device Log tab, quick-toggle row, remember on toggle)" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_04.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_04.png" width="245" alt="Settings — Header Connection Info (online + Wi-Fi signal, custom signal source)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_05.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_05.png" width="245" alt="Settings — Layout (resize the card, tiles per row)" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_06.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_06.png" width="245" alt="Settings — Layout expanded (scale slider + tiles per row)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_07.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_07.png" width="245" alt="Settings — Outlets (custom names, Outlets Log, quick-toggle row, remember on toggle)" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_08.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_08.png" width="245" alt="Settings — Overview (outlets on Overview, quick-toggle row, hide Energy tile)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_09.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_09.png" width="245" alt="Settings — Temperature Source (borrow a 3rd-party sensor for a sensorless strip)" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_10.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_10.png" width="245" alt="Settings — Tile Extras (target/range line, trend arrows, dead-zone band, device mode summary, 12h time)" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_11.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_Card_Settings_11.png" width="245" alt="Settings — VPD Graph (Leaf VPD tile, VPD graph, Leaf VPD overlay)" /></a>
</p>

### PPFD 3D visualizer card

The `custom:ppfd-3d-card` covers the **full current Spider Farmer grow-light lineup**
— 22 fixtures across the SF, G and SE series (see
[**docs/supported_lights.md**](docs/supported_lights.md) for the full list). Set it up entirely from the
UI — add the card and use its **visual editor** (no YAML): pick the light model, entities,
unit system (`auto` follows your Home Assistant unit system, or force `metric` / `imperial`)
and the brightness source. Choose how plants sit in the tent — **Row, Grid (rows × columns),
Perimeter or Custom** (drag each plant on a top-down map) — and the canopy PPFD is estimated
at each plant's real position (centre-bright, dimmer at the edges). If you own a PPFD/quantum
meter, enter one centre reading to **calibrate** the card to your room. Add as **many PPFD
cards as you like** — each gets its own id, so multiple cards never conflict. The editor's
brightness controls include an **Auto-read brightness** toggle and a **Light source** picker
— point it at a Spider Farmer light (live) or a Schedule Brightness (target) and the card's
brightness tracks it live.

Prefer YAML? Here's the equivalent:

```yaml
type: custom:ppfd-3d-card
light_model: SE4500      # fixture model — see Supported lights
panel: dp1               # panel to read live brightness from (optional)
unit_system: auto        # auto | metric | imperial
title: PPFD Visualizer   # optional
```

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/PPFD_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/PPFD_02.png" width="330" alt="PPFD 3D visualizer — SE4500" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/PPFD_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/PPFD_01.png" width="330" alt="PPFD 3D visualizer — SF2000" /></a>
</p>

### Tent in 3D

`custom:spider-tent-3d-card` draws your own tent in 3D and keeps it live: lights, fans, climate
gear, CO₂, soil probes, strips, pumps and watering, soil or hydroponics. It finds your devices by
itself, and you can drag everything to where it really stands. It only shows; it **never switches
anything**.

Turn it on as a tab of the main card under **Settings → Devices → Show 3D tab**, or add the
*Spider Tent 3D Card* as a card of its own.

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Tent_3D_02.jpg" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Tent_3D_02.jpg" width="600" alt="Tent in 3D — two lights, climate devices, an AC10 strip and an S-Station" /></a>
</p>

**More in the wiki:** [Tent in 3D](https://github.com/cobragt2000/spider_farmer_bridge/wiki/Tent-in-3D) (setup, growing systems, plants, holiday
decorations) and [all accessories in pictures](https://github.com/cobragt2000/spider_farmer_bridge/wiki/Tent-in-3D-Accessories), about a hundred models of
40 kinds of devices.

*The 3D tent is the work of [peterwiki13](https://github.com/peterwiki13) (PRs #46 and #49).*

### SE-series light card

`custom:spider-light-card` mirrors the SF app's light screen for an SE-series
light: a circular brightness dial with an on/off toggle, a brightness slider, a
Manual / Automatic / Linked mode selector, and — in Automatic — a full multi-period,
weekday-aware **schedule editor**. Add or remove time periods; each has a per-day
picker, start/stop times, brightness, and sunrise/sunset fade. Changes are staged
and written together with **Save** (or **Discard**).

Add the card and set it up in its **visual editor** (no YAML): pick the **SE light** (or
leave it on **Auto** for the first one found), set an optional **title**, and choose an
**accent colour**.

Prefer YAML? Here's the equivalent:

```yaml
type: custom:spider-light-card
light: se1          # SE light slot (sf_se1_*); omit or "" = Auto (first found)
title: Grow Light   # optional
accent: "#ff8800"   # optional accent colour
```

The schedule is exposed on `sensor.sf_se1_schedule` (period count as state, the
decoded `periods` list as an attribute) and written back with the
`sf.set_se_schedule` service, so you can also drive it from automations.

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Light_Card_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Light_Card_01.png" width="300" alt="Spider Light card — dial, mode, and schedule editor" /></a>
</p>

### AI Climate Stats card

`custom:spider-ai-card` is the dashboard view for the integration's **adaptive-climate
learning**. Learning is opt-in (Settings → *Adaptive climate (AI)*) and **observe-only** —
it never switches anything; it watches your sensors and each device's on/off to learn how
the room responds. Add the card and pick the panel in its **visual editor** (no YAML).

Prefer YAML? Here's the equivalent:

```yaml
type: custom:spider-ai-card
panel: dp1               # which panel's learning to show (optional)
title: AI Climate Stats  # optional
```

<table align="center">
  <tr>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_01.png" width="250" alt="AI Climate Stats — learning confidence, stats & intake-vs-tent" /></a></td>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_02.png" width="250" alt="AI Climate Stats — per-metric response models & switch-on response" /></a></td>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_03.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_03.png" width="250" alt="AI Climate Stats — cross-coupling grid" /></a></td>
  </tr>
  <tr>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_04.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_04.png" width="250" alt="AI Climate Stats — Day regime (lights-on learning)" /></a></td>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_05.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_05.png" width="250" alt="AI Climate Stats — Night regime (lights-off learning)" /></a></td>
    <td align="center" width="33%"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_06.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_AI_06.png" width="250" alt="AI Climate Stats — Settings: durable store, capture rate, learning speed" /></a></td>
  </tr>
</table>

What it shows:

- **Learning confidence** (0–100 %) — how much the model has to go on (data volume × fit
  quality), with a live capture read-out and the span of history learned from.
- **Per-metric response models** for temperature, humidity and VPD: the idle drift plus
  each device's learned effect (gain), with day and night fit separately when grow lights
  are present.
- **Forecast self-test** — the model replays the most recent data 15 minutes ahead and
  compares with assuming no change; each metric shows passed / failed / pending, and a
  failing model's confidence is halved until it can predict.
- **Switch-on response** per device — how far the reading moves after a device turns on,
  how long before it starts, and when it reaches 63 % of the change.

  > **Why 63%?** It’s the standard engineering marker for response speed. Systems like this
  > approach their final value on an exponential curve, and the 63% point (technically
  > 1 − 1/e ≈ 63.2%) is the one clean, repeatable spot to measure “how quick” — reach it fast
  > and the device is snappy, reach it slowly and it’s sluggish. Together these three numbers
  > (strength, delay, speed) are a standard way to describe any piece of climate gear, and
  > they’re the groundwork for the future control layer knowing how hard and how early to
  > nudge each device.
  >
  > So in plain terms: *“when this device turns on, it moves the reading by X, it takes Y
  > minutes to start, and it’s most of the way there by Z minutes.”*
- **Cross-coupling grid** and an **intake-air vs. tent** comparison (the learned
  ventilation term from the blower).
- **Learning profiles** — save and reload named datasets, kept in a durable per-panel
  store that survives recorder purges.

The learning model is documented per entity in [`docs/ENTITIES.md`](docs/ENTITIES.md#adaptive-climate-ai-learning).

## Time-lapse

Turn any Home Assistant `camera.*` into a grow time-lapse. The integration captures a
frame on a schedule, stores the frames in a **secure, private folder** (never a
web-served `/www` path), and the **Spider Time-lapse Card** scrubs/plays them and
exports a shareable `.mp4` with ffmpeg. An optional env overlay stamps each frame with
live readings — grouped, placed in a row, or dragged reading-by-reading anywhere on the
image:

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_01.png" width="260" alt="Time-lapse card — grouped overlay in a single top row" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_02.png" width="260" alt="Time-lapse card — coloured overlay stacked in a corner" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_03.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_03.png" width="260" alt="Time-lapse card — readings placed independently in the corners" /></a>
</p>

> The plant image above is a placeholder — your cards show your own camera's frames.

**Set up and run entirely from the card:**

Prefer YAML? Here's the equivalent:

```yaml
type: custom:spider-timelapse-card
camera: camera.grow_tent   # any camera.* entity
interval: 1800             # seconds between frames (1800 = 30 min)
title: Grow Diary          # optional (blank = named after the camera)
storage_dir: /media/sf_timelapse/grow   # optional
```

- **One card = one time-lapse.** Add a *Spider Time-lapse Card* and open its editor
  (⋮ → Edit): give it a **Title** (optional — blank = named after the camera), pick its
  **Camera**, choose the **storage folder**, and set the capture **Interval** — all from
  pickers at setup. Intervals: **5, 10, 15, 20, 30 minutes, 1 hour, or 1 day.**
- **Multiple cameras / multiple time-lapses.** Add another card with a different Title
  and camera — each is its own independent time-lapse with its own capture, storage
  folder, status sensor and overlay. Two cards with the *same* Title + camera + interval
  point at the *same* time-lapse. Each instance defaults its storage to
  `/media/sf_timelapse/<Title_camera_interval>` (a `/media` path also surfaces the
  finished video in Home Assistant's media browser).
- **Captures land on the clock.** Frames are taken on the interval's wall-clock
  boundary, not relative to when you pressed Start — a 5-minute time-lapse fires at
  :00/:05/:10…, 15-minute at :00/:15/:30/:45, hourly on the hour, daily at midnight. For
  a **1-day** interval the card shows the exact next capture time (e.g. *First frame at
  12:00 PM*).
- **Env overlay, your way.** Optionally stamp live readings onto each frame — Timestamp,
  Day, Temp, Humidity, VPD, CO2, PPFD. From the card's ⚙ settings you pick which
  readings, **group them** or **place each one independently by dragging it** anywhere on
  the image (it keeps the point you grabbed under the cursor and snaps to the nearer side
  so long readings never run off the edge), set the **text size** and **colour**,
  show/hide labels, lay them out **stacked or in a single horizontal row**, and choose
  which panel to read env from. The overlay can be drawn **live on the card** or **burned
  into the exported video**. A bundled font renders units like **µmol** and **°F**
  identically on every host.

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_04.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_04.png" width="300" alt="Time-lapse overlay settings — fields, text size, colour, labels, placement" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_05.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Spider_TimeLapse_05.png" width="300" alt="Daily time-lapse showing the scheduled first-capture time" /></a>
</p>

- **Secure by design:** frames and videos are served only through an authenticated
  endpoint using short-lived **signed URLs** — nothing time-lapse-related ever sits on
  an unauthenticated URL, and the storage picker refuses `/www`.
- **Survives restarts & hiccups:** each capture **resumes its own session** after a Home
  Assistant reboot, so every time-lapse stays continuous instead of fragmenting. If a
  camera briefly goes unavailable, the capture **retries quickly** (gentle backoff) and
  the loop can never die, so a blip doesn't cost you the interval.
- **Card controls:** the live latest frame, frame count + total size, a scrub/play bar,
  Start/Stop, and **Export MP4** / **Download MP4**.

See [docs/ENTITIES.md](docs/ENTITIES.md#time-lapse) for the per-instance
`sensor.sf_timelapse_<name>` attributes and the `sf.timelapse_*` services.

## Alerts blueprint

A ready-made automation blueprint, **Spider Farmer - Grow Alerts**, turns the bridge's
sensors into grow-room alerts without writing any YAML. One blueprint covers every common
alert — enable a check simply by giving it a threshold; anything left at its default stays
off:

- **Air** — temperature, humidity and VPD, each with a high *and* low threshold, and
  **optional separate day / night limits** that switch on a lights-on sensor (a night limit
  left empty uses the day one; a settle window after the lights flip holds alerts back so a
  still-cooling tent doesn't false-alert, and alerts then if it's still out of range).
- **Soil** — moisture, temperature and EC (high & low) across **any number of probes** at
  once; the alert names whichever probe crossed.
- **Device can't keep up** — the humidifier / dehumidifier / heater has run for X minutes
  and its metric is *still* out of range (undersized, blocked, or an empty tank).
- **Water leak** — any wet/leak `binary_sensor`, **any brand** (not just Spider Farmer);
  alerts the moment one reads wet.
- **Controller & device alarms** — relays each new entry of the controller's own alarm log
  (`sensor.sf_<panel>_alarms`): dehumidifier tank full, humidifier tank empty, a device
  going offline, "light temperature too high", heater faults, and so on — naming the device
  and the condition. **Tick the exact alarm types** to relay (tank/water, offline,
  light-temp, above/below threshold, other faults); defaults to the hardware faults. A
  "returns to normal" message counts as the type of the alarm it clears.

Every alert waits a sustained time before firing (minutes **and** seconds, so a door
opening or a mister pulse doesn't trip it), can re-notify on an interval while still out of
range (re-reading the value each time, and stopping as soon as it's back in range), and
sends by any mix of a **persistent notification**, a **device** (picked from a dropdown of
your Companion-app devices), a **browser / other notify service** (HTML5 push, browser_mod,
Telegram, …) or any **notify entities**, a **spoken TTS announcement** on a media player,
plus an **Extra actions** slot for anything else (a second phone, a siren, a webhook). A reading
that is already out of range when Home Assistant starts or the automation is (re)loaded
alerts too, after the same sustained time.

**It installs itself.** The integration copies the blueprint into
`config/blueprints/automation/spider_farmer/` on startup, so after installing (or updating)
the integration and restarting Home Assistant it's already there under **Settings →
Automations & scenes → Blueprints** — no import step. (It writes the file only when it's
missing or still exactly the copy the integration installed, so your automations and any
edits are never clobbered. Once you've edited it, newer versions aren't installed over it —
the log says so; delete the file and restart to get the bundled one again.)

If you'd rather import it by hand, use **Blueprints → Import blueprint** and paste:

```
https://github.com/cobragt2000/spider_farmer_bridge/blob/main/custom_components/sf/blueprints/grow_alerts.yaml
```

An imported copy (in `config/blueprints/automation/cobragt2000/`) is kept up to date too, unless you edit it.

Then **Create automation → Use blueprint → Spider Farmer - Grow Alerts**, pick the sensors
for the checks you want (all optional), set the thresholds, and choose how to be notified.
Create one automation per tent if you run several.

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Grow_Alert_BP_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Grow_Alert_BP_01.png" width="380" alt="Grow Alerts blueprint — General: zone, sustained-for, re-notify, day sensor, settle" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Grow_Alert_BP_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Grow_Alert_BP_02.png" width="380" alt="Grow Alerts blueprint — alert groups and How to notify" /></a>
</p>

## Irrigation blueprint

A second ready-made blueprint, **Spider Farmer - Smart Irrigation**, waters one pot from its
own soil-moisture probe — the way a grower waters by hand, and only when the pot is really
dry. A pot is watered once its probe has stayed **below the start level for a confirmation
time** (a short spike — the plant drinking, or a noisy reading — doesn't reset the count), and
only inside the **watering window** you choose:

- **Any time**, **between fixed hours**, **only while a light / switch is on**, or **relative
  to the lights** — e.g. from 1 h before lights-on until 30 min before lights-off, read from
  the Spider Farmer light schedule so it follows any photoperiod (12/12, 20/4, 24/0, or a 13/13
  "super cycle" whose times move every day). Optionally give it the light's mode entity and its
  PPFD start / stop too, and it follows whichever schedule (Time Slot or PPFD) the light runs.

It waters in one of two modes:

- **Pulse to target (smart)** — short pulses with a soak time between them until the probe
  reaches a target moisture %, optionally making the first pulses longer (they wet the dry
  substrate on the way to the probe).
- **Fixed run time, then settle** — run the pump once for a set time, then hold for a settle
  delay so it doesn't re-water while a slow probe catches up. Use this when the probe **lags
  the watering** (in organic soil the reading can take an hour or more to move), where
  pulse-to-target would overshoot or stall.

Optional **tank recirculation** runs a stirring / recirc pump before each pulse (stopping a
few seconds before the watering pump draws). **Safety first:** a pulse cap, a "no response"
stop (empty tank, a blocked line, or a probe outside the wet zone), a cool-down after a stop,
no watering on an unavailable / stale / out-of-range probe (checked again right before the
first pulse), a **stuck-pump guard** that switches the pump off if it ever runs for longer than a
pulse (e.g. switched on by hand and forgotten, or the automation was reloaded or edited mid-pulse), and
every pump forced **off** when Home Assistant starts. A switch-off that gets lost (the strip is still
connecting after a restart, or its connection drops mid-pulse) is repeated until the pump reports that it
is off, and you are told if that takes over an hour. Notify on **start**, **finished** and **problems** by
the same channels as the Alerts blueprint.

**It installs itself**, the same way — the integration copies it into
`config/blueprints/automation/spider_farmer/` on startup (never clobbering your edits). Or
import it by hand with **Blueprints → Import blueprint** and:

```
https://github.com/cobragt2000/spider_farmer_bridge/blob/main/custom_components/sf/blueprints/smart_irrigation.yaml
```

An imported copy is kept up to date too, unless you edit it.

Then **Create automation → Use blueprint → Spider Farmer - Smart Irrigation**, pick the pot's
probe (e.g. `sensor.sf_<panel>_soil1_moisture`) and its pump (an outlet of the Spider Farmer
strip, e.g. `switch.sf_<strip>_outlet_2`), and set the window, mode and safety limits. One
automation per pot.

*Based on [peterwiki13](https://github.com/peterwiki13)'s Smart Irrigation contribution (PR
#35), with a "fixed run time, then settle" mode added for probes that lag the watering.*

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Irrigation_BP_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Irrigation_BP_01.png" width="380" alt="Smart Irrigation blueprint — Pot: probe, pump, moisture start level" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Irrigation_BP_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Irrigation_BP_02.png" width="380" alt="Smart Irrigation blueprint — pulsing, pulse cap, longer first pulses, watering mode" /></a>
</p>

## Screenshots

**Devices & entities** — everything modeled from live device evidence:

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_01.png" width="660" alt="Integration entries" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_02.png" width="440" alt="Power Strip device page" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_03.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_03.png" width="235" alt="Sensor list" /></a>
</p>

**Controls** — environment targets, climate/fan, and per-outlet modes:

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_04.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_04.png" width="270" alt="Environment controls" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_05.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_05.png" width="250" alt="Climate & fan controls" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_06.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_06.png" width="245" alt="Outlet controls" /></a>
</p>

**Editable sensor calibration** — air + per-probe soil offsets and substrate type, written straight back to the controller:

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_07.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_07.png" width="330" alt="Calibration and substrate entities" /></a>
</p>

**Configure → Settings, mappings, migration & probe replacement:**

<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_08.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_08.png" width="330" alt="Configure menu" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_09.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_09.png" width="330" alt="Settings options" /></a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_10.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_10.png" width="300" alt="Device slot mappings" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_11.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_11.png" width="330" alt="Migrate device" /></a>
  <a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_12.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Integration_12.png" width="300" alt="Replace soil probe" /></a>
</p>

## What you get

**Devices, modeled truthfully.** Every entity is created from *evidence* —
the data blocks a device actually reports — never from assumptions about the
device type. A Display Panel with two lights and nothing else gets exactly two
lights. Plug a humidifier in tomorrow and its entities appear on the next
status frame; unplug the CO2 probe and its sensor is pruned. The AC5/AC10
power strips support the full accessory set (lights, fans, blowers, heaters,
humidifiers, dehumidifiers, air sensors, soil probes) and are modeled
accordingly.

**Entity types** (per device, as reported):

| Group | Entities |
|---|---|
| Air sensors | Temperature, Humidity, CO2, VPD, PPFD (per-field, 2-decimal display); **Leaf VPD** calculated from a day/night leaf offset, with a target range |
| Planting plan | The controller's running plan, and a switch to turn it on or off |
| Outlets | Switch per reported outlet (power strips only) |
| Lights | Light 1 / Light 2 with brightness + brightness sensors |
| Fan | Fan (10 gears, working oscillation), **Fan Speed** slider (0–100 %, 10 % steps) + speed sensor, Oscillation slider, Natural Wind, Mode |
| Blower | Blower (on/off + speed, 25 % floor), **Blower Speed** slider (0 = Off, 25–100 %) + speed sensor, Mode |
| SE Lights | Standalone SE-series (SE4500 etc.): dimmable light, Manual/Automatic/Linked mode, schedule start/end, schedule brightness, sunrise/sunset fade (0-30 min, one setting drives both ends of the schedule), plus Brightness/Mode/Active sensors |
| Climate | Humidifier / Dehumidifier / Heater: manual On/Off switch, Level control (heater 1-10, humidifier 1-4, dehumidifier Low/High), Active, Level, Mode, Tank / Status |
| Power | Power (W), Voltage (V), Current (A), Energy (kWh) — on metered plugs (the S-Station), matching the SF app's Energy Usage |
| Controls | **Reboot** button (Diagnostic) per controller; **Display Off** auto-screen-off timer (minutes, 0 = off) on devices with a screen |
| Diagnostics | **Firmware Version** + **Hardware Version** per controller (including the AC5 / AC10 power strips); Uptime, Wi-Fi / Ethernet link on controllers that report it; **Firmware** update entity while signed in to a Spider Farmer account |
| Soil probes | Temperature, Moisture, EC per probe (auto-discovered), plus per-device **Soil Avg** Temperature / Moisture / EC across a controller's probes |
| AI learning | **AI Confidence** (0–100 %) per panel that reports humidity — opt-in, observe-only adaptive-climate learning that powers the AI Climate Stats card |

📋 **Full entity reference:** every entity the integration creates — grouped by
function with `entity_id` suffixes and descriptions — is documented in
**[docs/ENTITIES.md](docs/ENTITIES.md)**.

**Logical slot entity IDs.** Display names stay physical
(`SF Display Panel A1B2`); entity IDs are role-based:
`sensor.sf_dp1_temperature`, `switch.sf_ac10_outlet_3`,
`sensor.sf_dp1_soil2_moisture`. Slots are assigned first-seen, persisted, and
fully editable in **Configure → Device mappings** (soil probes included,
scoped per host device — `dp1_soil1` and `dp2_soil1` are different probes).
Swaps and renames apply instantly via a collision-safe two-phase reconcile.

**Hardware replacement without breakage.**
*Devices:* Configure → Migrate device — pick old and new (same type
enforced); entity IDs, history, automations, and the logical slot transfer to
the replacement; the old device is removed.
*Soil probes:* Configure → Replace soil probe — the new probe takes over the old
one's slot, entity IDs and history.

**Deleting devices.** Delete works from HA's device page. A connected device
is *reset* (session severed, entities rebuilt fresh on reconnect); power a
device off first for permanent removal. Devices are never auto-removed — a
tent packed away for months is dormant, not gone.

**Customization preservation.** "Preserve on removal" (default on) snapshots
entity renames, icons, areas, and hidden/disabled flags to
`config/sf/preserved_registry.json` — outside the integration folder, so it
survives a full reinstall and restores automatically. Uncheck it for a clean
removal that also purges the integration's recorder history and statistics.

**Diagnostic log.** Options-toggled, a new file at each restart and each day
(1–30 day retention) in `config/sf/logs/`,
written off the event loop, separate from HA's log. Includes a
**novel-field detector**: any field the controllers send that the integration
doesn't consume is flagged once — a literal to-do list for feature additions
— plus full capture of app commands, config responses, detection decisions,
and contained errors.

> **Sharing diagnostic logs?** They contain your devices' MAC addresses,
> account UID, and timezone/locale. Redact those before posting a log to a
> public GitHub issue (search-and-replace the MACs with e.g. `aabbccddeeff`).

**Device control** (HA → device) is gated behind an options checkbox,
**default off**, toggleable live. With control off the integration is
read-only and commands raise a visible error. The command layer (outlets,
lights with brightness, fan gears/oscillation, blower with its 25 % floor)
is tested end-to-end against real injected payloads.

**Reboot a controller.** Each GGS controller exposes a **Reboot** button (in its
Diagnostic section) that restarts it via the firmware's own `setDevRestart`
command — handy to recover a controller that's wedged (for example stuck
mid-firmware-update) without power-cycling it by hand. It's gated by the same
**Allow device control** switch and only works while the controller is online;
the device reconnects on its own once it's back up. The `sf.reboot_device`
service does the same from automations. Only the safe restart is exposed — the
firmware's factory reset/restore commands are deliberately not.

**Available in six languages.** The integration's interface — config and options
flows, entity names, and services — and all of its dashboard cards follow your
Home Assistant language, in **English, German, Spanish, French, Italian, and
Polish**. English is the fallback for any untranslated string.

---

## How it works

```
GGS device ──TLS──► MITM proxy (this integration, listen port)
                       │            └──TLS──► Spider Farmer cloud (unchanged)
                       ▼
                  state bus ──► native HA entities
                       ▲
                  commands (optional, gated)
```

Your network redirects the devices' cloud traffic
(`sf.mqtt.spider-farmer.com:8883`) to the machine running HA. The
integration terminates TLS with bundled certificates, relays everything to
the real cloud (the SF app keeps working), and mirrors the decoded traffic
into HA. Set the proxy's **listen port to something other than 8883** (e.g.
`8000`) — the Mosquitto/MQTT broker add-on binds `8883` on the HA host, so the
proxy must listen elsewhere; your redirect (or the hotspot) forwards the
devices' `8883` traffic to that port. Device types are detected from evidence on the wire — outlets mean
power strip; accessory blocks without outlets mean Display Panel; lights only
means light controller — with automatic correction if later evidence
disagrees.

### What the bridge does and doesn't see

The bridge only sees what the controllers put on the wire. A few things live in
the Spider Farmer app's cloud (not on the device) and therefore don't appear in
Home Assistant:

- **SF app outlet names** can be pulled in by signing in to your Spider Farmer
  account (⚙ Configure → *Spider Farmer account*), or named directly in the
  dashboard card (Outlets tab → custom names), which stores them with the
  integration.
  > **Cloud sign-in is for Spider Farmer accounts only** (the ones that log in
  > with an email address and a password or a one-time login code). Accounts that use **"Sign in
  > with Google"** (or other social logins) are **not supported** — that sign-in
  > is tied to the Spider Farmer app itself and can't be performed from Home
  > Assistant. The cloud features (outlet-name pull and firmware-update checks)
  > need a Spider Farmer account; if you use a Google account, move your devices
  > to an email/password Spider Farmer account to use them.
- **Planting templates saved in your Spider Farmer account** show in the card's plan
  template picker once you sign in to that account (administrators only). **Use** opens one in
  the editor; the controller's plan changes only when you save it.
- **Planting-plan templates saved from the card are stored in Home Assistant.** **Save to
  account** in the template picker copies one to your Spider Farmer account, so the app can use
  it too. The app's templates hold one stage, so a template with several stages is saved as
  several; templates already in the account are never replaced.

## Requirements

- Home Assistant 2025.1 or newer
- **One way to get the devices' cloud traffic to the HA host** (see
  [Connecting the devices](#connecting-the-devices)) — either a router/firewall
  that can NAT-redirect the devices' outbound `TCP 8883` (pfSense, OPNsense,
  OpenWrt, etc.), **or** the companion **Spider Farmer Hotspot** add-on (no
  router config)
- The HA host reachable from the devices on the integration's **listen port**.
  Set the proxy to a port **other than 8883** (e.g. `8000`): the Mosquitto/MQTT
  broker add-on already binds `8883` on the HA host, so the proxy can't share it.
  Your redirect (or the hotspot) forwards the devices' `8883` traffic to that
  port — the devices still dial `8883`, only the HA-side listener differs.

### Firmware compatibility

The bridge speaks the devices' own cloud protocol, so it isn't tied to one firmware
build — but these are the firmware versions it has been **verified against** — the current
build each device runs, plus any older build it was also verified on (where known). Each
device reports its firmware in the Spider Farmer app under the device's **Device info /
About** screen.

| Device | Hardware rev | Current firmware | Older known firmware |
| --- | :---: | :---: | :---: |
| Display controller (DP-series, e.g. the panel controllers) | 2.x | **3.23** | 3.20, 3.14 |
| Power Strip **AC5** | S-ZC5 | **3.23** | 3.14, 3.12 |
| Power Strip **AC10** | S-ZC10 | **3.23** | 3.14, 3.12 |
| **SE-series** light (SE 4500) | S-TG-A | **1.7** | — |
| **S-Station** (single outlet) | US-110 | **1.13** | 1.12, 1.9 |
| **GGS Pro** controller | ICB | Not tested ([testers wanted](#ggs-pro-testers-wanted)) | — |

> ⚠️ **Be cautious about updating firmware.** The bridge is validated against the
> versions in the table above. Device firmware updates can change the protocol in ways
> that break tile state, hide accessories, or stop a device from being controlled — and
> the device firmware generally can't be rolled back. **Before you let a device update
> its firmware, check this table for the known-working version.** If a device is offering
> a **newer** firmware that isn't listed here as verified, hold off and first
> [open a GitHub request](https://github.com/cobragt2000/spider_farmer_bridge/issues)
> with the device model and the new firmware version, so support can be confirmed (or
> added) before you commit to the upgrade. (The hotspot add-on's **`block_updates`**
> option can hold your controllers on their current firmware — see
> [Connecting the devices](#connecting-the-devices).)

If a device on a firmware **not** in the table misbehaves, please
[open an issue](https://github.com/cobragt2000/spider_farmer_bridge/issues) with the
device model and its firmware version so the list can be kept current.

#### GGS Pro: testers wanted

The GGS Pro is a different controller from the GGS and isn't supported yet: it connects
to the bridge and sends data, but no entities are created for it. Adding it needs help
from people who own one. If that's you, please share:

- **Screen recordings of the Spider Farmer app** (much better than screenshots).
  Ideally, go through every menu and change and save each setting in it, one at a time,
  while recording. Keep the phone's clock visible, and set things back afterwards.
- **The Spider Farmer Bridge diagnostic log from the same time.** Before you record,
  turn on **Create diagnostic log** under **Configure → Settings** and restart Home
  Assistant. Each saved change can then be matched to what the controller sent, which is
  what it takes to map the Pro fully.
- **Your setup:** firmware version, number of zones and what is connected.

Post in [issue #39](https://github.com/cobragt2000/spider_farmer_bridge/issues/39), or
on [Discord](https://discord.gg/YZCcdwXTCp), which is easier for large files. Logs
contain your devices' MAC addresses, account ID and time zone, so remove those before
posting publicly.

#### Update notices

While a Spider Farmer account is signed in, a notice appears on Home
Assistant's **Settings** page when a device has newer firmware, with no automation needed,
and goes away once the device is updated. The update itself is done in the Spider Farmer app.

Another notice appears there when the account is no longer signed in, for example because the same
account signed in somewhere else. Firmware checks and loading your cloud templates wait until you sign
in again; your devices and their control are not affected.

## Installation

### Marketplace (recommended)

> **Marketplace** is the community store built into Home Assistant (**Settings →
> Marketplace**). It replaced the separate **HACS** add-on in Home Assistant **2026.11**
> — on 2026.11+ it's already there; on older versions it's **HACS** and the steps are the
> same, just under that name.

Spider Farmer Bridge is in the **default store**, so you can install it straight from
Marketplace search:

1. **Settings → Marketplace** → search **Spider Farmer Bridge**
2. Open it → **Download**, then **restart Home Assistant**

**One click** — or open it directly in your Marketplace and select **Download**:

[![Open your Home Assistant instance and open this repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=cobragt2000&repository=spider_farmer_bridge&category=integration)

<details>
<summary><b>Fallback — add as a custom repository</b> (if it isn't in search yet)</summary>

1. **Settings → Marketplace** → three-dot menu → **Custom repositories** → add
   `https://github.com/cobragt2000/spider_farmer_bridge`, category **Integration**
2. Install **Spider Farmer Bridge**, restart Home Assistant

</details>

After restarting, add the integration — one click:

[![Open your Home Assistant instance and start setting up a new integration.](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=sf)

…or go to Settings → Devices & Services → **Add integration** → Spider Farmer Bridge.

### Manual
Copy `custom_components/sf/` into your `config/custom_components/` and
restart.

The dashboard cards are bundled and register themselves automatically — no
separate card install or Lovelace resource step. See
[Dashboard card](#dashboard-card).

## Connecting the devices

The integration is a local proxy: the GGS controllers must reach it instead of
the Spider Farmer cloud. Pick **one** of these — you do not need both.

### Option A — Wi-Fi hotspot add-on (no router config)

The **Spider Farmer Hotspot** add-on — shipped from **this same repository** —
turns your HA host into a small Wi-Fi access point that the controllers join
directly. It runs a local DNS override so `sf.mqtt.spider-farmer.com` resolves
to this host's proxy; the integration still relays to the real cloud, so the
phone app keeps working. Nothing changes on your router.

Requires Home Assistant OS/Supervised, a wired uplink, and a **dedicated 2.4 GHz
Wi-Fi radio** for the AP (a Pi's built-in Wi-Fi or a USB dongle). On HAOS it
uses NetworkManager for the AP by default (`ap_backend: auto`) so it coexists
with the OS's own Wi-Fi handling; a raw-`hostapd` backend is also available.

Install it once you've added this repo to the **Add-on Store** (Settings →
Add-ons → Add-on Store → ⋮ → Repositories → the same repo URL you added in
Marketplace). Set an SSID/password, then pair each controller to the hotspot with the
Spider Farmer app (hold the controller's mode button ~5 s to enter pairing).
Full steps in [`spider_farmer_hotspot/DOCS.md`](spider_farmer_hotspot/DOCS.md).

The add-on's status page lists every connected controller with its signal, link
speed, and lease — so you can confirm the gear joined the AP at a glance. Devices
that have dropped off are listed below it, with when they were last there.

**Firmware updates on the hotspot.** Controllers can download their own firmware
updates while joined to the AP — the add-on gives them a normal path to the
internet, so you don't have to move gear back to your main network to update. If
you'd rather hold your controllers on a known-good firmware, turn on the add-on's
**`block_updates`** option: it blackholes only the firmware-download host, so OTA
updates can't start, while MQTT/control and time sync keep working normally. Turn
it back off to let an update through.

<p align="center"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Hotspot_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Hotspot_01.png" width="900" alt="Spider Farmer Hotspot add-on status page — connected controllers with signal, link speed, IP, and lease"></a></p>

> One repo, two stores: HA installs *integrations* (Marketplace) and *add-ons*
> (Supervisor) separately, so you add this repository's URL in both places —
> but it's the same URL and the same repo.

### Option B — Router NAT redirect (pfSense example)

Port-forward rule on the devices' interface: source = the GGS devices,
destination `any:8883` → redirect target = HA host on the integration's
**listen port** (e.g. `8000` — not `8883`, which the MQTT broker add-on binds
on the HA host). Devices connect within seconds of the rule going live; no
device-side changes. Needs a router that supports NAT/DNS overrides — most
consumer routers do not, which is what Option A is for.

Rule checklist:

- **Destination port `8883`** is what the rule must *match* (that's what the
  devices dial); the **translated/redirect port** is the integration's listen
  port (e.g. `8000`). Don't put `8000` in the destination-port field — the
  devices never send anything there, so the rule would match nothing.
- **Source port stays Any** (clients use random ephemeral ports).
- **Same subnet? Enable Masquerade/SNAT on the rule.** If the GGS devices and
  the HA host sit on the same subnet, a destination-NAT-only redirect breaks:
  the HA host replies *directly* to the device from its own IP instead of the
  cloud IP the device dialed, and the device drops the reply — the TCP
  handshake never completes and the proxy log stays silent even though the
  rule's hit counter climbs. Turning on the rule's **Masquerade / SNAT /
  NAT reflection** option forces replies back through the router, which
  un-NATs them. (pfSense: enable NAT reflection + associated outbound NAT for
  the rule; UniFi/others: tick Masquerade on the NAT rule.) Putting the
  devices on their own VLAN also avoids this, as does Option A.

> **A DNS override by itself is not enough — this is the most common setup
> mistake.** Pointing `sf.mqtt.spider-farmer.com` at the HA host (e.g. a dnsmasq
> `address=/sf.mqtt.spider-farmer.com/<HA_IP>`) only changes *where* the device
> connects, not *which port*. The device still dials **`8883`**, and the proxy
> listens on **`8000`** (the MQTT broker add-on owns `8883` on the HA host), so
> the connection lands on a port nothing is proxying and the device stays
> offline. You also need a **port redirect `8883 → 8000`**, and the DNS record
> should point at **the router that performs that redirect**, not straight at HA
> — otherwise, on a flat LAN, the device talks to HA directly and the router
> never sees the traffic to redirect it.

### Option C — OpenWrt / GL.iNet travel router (dnsmasq + firewall redirect)

A small travel router (e.g. a **GL.iNet GL-MT300N-V2**, OpenWrt) makes a tidy,
isolated "device network." Put the SF controllers on the router's Wi-Fi and
connect the router's **WAN** to your main network where HA lives (so HA is
upstream — this sidesteps the same-subnet hairpin problem above).

1. **DNS → the router itself** (not HA). LuCI → *Network → DHCP and DNS →
   Addresses*, or in `/etc/config/dhcp`:
   `address=/sf.mqtt.spider-farmer.com/<ROUTER_LAN_IP>` (e.g. the GL.iNet's
   default `192.168.8.1`).
2. **Redirect the MQTT port to the HA proxy.** In `/etc/config/firewall`:

   ```
   config redirect
       option name 'SF-MQTT'
       option src 'lan'
       option proto 'tcp'
       option src_dport '8883'       # what the controllers dial
       option dest_ip '<HA_IP>'
       option dest_port '8000'       # the integration's listen port
       option target 'DNAT'
   ```

3. **Keep masquerade on so replies get rewritten back (this is the #1 cause of a
   silent failure).** A redirect that only rewrites the *destination* (DNAT) isn't
   enough: the controller validates the endpoint and dialed the cloud IP, so if HA
   replies straight from its own address the controller **RSTs the connection right
   after the TCP handshake and never starts TLS**. With HA upstream of the GL.iNet
   (the layout above), the default **lan → wan masquerade** already fixes this. If
   instead HA sits on the **same subnet** as the controllers, enable
   masquerade/SNAT (NAT reflection) on the redirect so the return path goes back
   through the router — or put the controllers on their own subnet/VLAN as above.
4. Apply and power-cycle a controller:
   `/etc/init.d/dnsmasq restart && /etc/init.d/firewall restart`.
5. **Verify:** from a client on the router, `nslookup sf.mqtt.spider-farmer.com`
   should return the **router** IP (not HA); `logread | grep 8883` and the
   firewall rule's hit counter confirm the redirect is firing; the integration's
   log / proxy should then show the device connecting on `:8000`. If DNS returns
   the HA IP, or there's no redirect, you'll hit the "offline" mistake above.

> **Symptom decoder.** A `tcpdump -i any -n port 8883 or port 8000` on the HA host
> while the controller retries tells you where it's stuck:
> - **SYN → SYN/ACK → RST, no TLS** = the masquerade/return-path problem in step 3
>   (DNAT without SNAT). Add masquerade.
> - **No `:8883` at all, only connections to `:1883`** = the controller is reaching
>   HA's MQTT broker directly (usually a leftover/retry when the 8883 path never
>   completes). Fix the 8883 redirect + masquerade first; the `:1883` noise stops
>   once the controller establishes its real TLS session to the proxy.
> - **Nothing reaches HA** = DNS still points at HA on a flat LAN (device talks to
>   HA directly, router never sees it) or the firewall rule/interface is wrong.

### Option D — AdGuard Home DNS rewrite (HA add-on, no extra hardware)

If your router can't do NAT redirects or per-host DNS overrides (many ISP-supplied
routers) but *can* hand out a custom DNS server over DHCP, you can let the
**AdGuard Home** add-on running on HA do the hostname rewrite and point your LAN's
DNS at HA. No dongle, no travel router, no config-file editing — all in the AdGuard
GUI. This is the software equivalent of Option C's dnsmasq rewrite, using an
HA-native add-on many people already run.

> **Precondition — the proxy must listen on `8883`.** This method rewrites DNS
> *only*; it does not redirect ports. The controllers dial
> `sf.mqtt.spider-farmer.com:8883`, so they must land on the integration's proxy
> directly. Set the integration's **listen port to `8883`** (gear → Configure →
> Settings). That only works if nothing else on the HA host owns `8883` — in
> particular you **cannot also run the Mosquitto / MQTT broker add-on**, which
> binds `8883`. If you need Mosquitto on `8883`, use Option A/B/C instead (they
> redirect `8883 → 8000`).

1. **Install the AdGuard Home add-on** (Settings → Add-ons → Add-on Store →
   AdGuard Home) and start it.
2. **Add a DNS rewrite.** AdGuard → *Filters → DNS rewrites → Add*: domain
   `sf.mqtt.spider-farmer.com`, answer = **your HA host's IP**. (A single-host
   rewrite is enough; no wildcard needed.)
3. **Set the integration's listen port to `8883`** (gear → Configure → Settings),
   per the precondition above.
4. **Point your LAN's DNS at HA.** In your router's DHCP settings, set the DNS
   server it hands out to **your HA host's IP**. Give HA a static IP / DHCP
   reservation first so the address can't change. If the router allows a secondary
   DNS, add a public resolver (e.g. `1.1.1.1`) as a fallback — otherwise *all* LAN
   DNS stops if HA is ever down.
5. **Reboot / power-cycle a controller** so it drops its old lease, picks up HA as
   its DNS, and re-resolves `sf.mqtt.spider-farmer.com`.
6. **Verify:** from any LAN client, `nslookup sf.mqtt.spider-farmer.com` should
   return the **HA** IP; the integration's log / proxy should then show the
   controller connecting on `:8883`.

> **Trade-offs.** This routes *all* LAN DNS through HA/AdGuard, so (a) DNS depends
> on HA being up — set that secondary resolver; (b) AdGuard's filtering now applies
> to every device on the LAN; and (c) a device that hardcodes its own DNS (some IoT
> gear dials `8.8.8.8` directly and ignores DHCP) won't be caught — the GGS
> controllers honor DHCP DNS, so they're fine. Because it needs the proxy on
> `8883`, it suits setups **without** the Mosquitto broker add-on; if you run
> Mosquitto, prefer Option A (hotspot) or a port-redirect option.

### Option E — Bluetooth only (no Wi-Fi)

Home Assistant can use a controller over Bluetooth alone, like the Spider Farmer app does: no Wi-Fi, no
router changes, no internet. Press **Add** on the controller under **Discovered** (or open **Configure →
Add a device over Bluetooth**) and switch on **Bluetooth only, without Wi-Fi**. Good to know:

- An adapter or a Bluetooth proxy that allows connections has to stay within range of the device.
- One adapter or proxy can only hold a few devices at a time, so prefer Wi-Fi for a larger setup.
- The Spider Farmer app cannot use Bluetooth with the device while Home Assistant is connected to it.
- To change to Wi-Fi later, open the same form again and enter the Wi-Fi.

What you need and how to set it up: [Bluetooth in the wiki](https://github.com/cobragt2000/spider_farmer_bridge/wiki/Bluetooth).

## Bluetooth (optional)

The controllers also speak Bluetooth, and Home Assistant can use it in three ways. All need Home
Assistant's **Bluetooth** integration with something that can connect to devices, within range of your
gear: a built-in or USB adapter, or a Bluetooth proxy that allows active connections. The bridge shares it
with everything else in Home Assistant. Without Bluetooth, nothing changes.

**Backup connection.** Turn on **Configure → Settings → Use Bluetooth when Wi-Fi is down** (off by
default). A device that has been without its Wi-Fi connection for a minute (after a restart of Home Assistant: about
four minutes) is connected over Bluetooth and
keeps reporting and taking commands. When its Wi-Fi is back, it changes over by itself. Meanwhile the cards
show a blue Bluetooth sign in their header; with the connection info on, the tent card also shows blue signal bars.

**The only connection.** A device can also be used without any Wi-Fi, see
[Option E](#option-e--bluetooth-only-no-wi-fi).

**Add a device without the app.** Open **Configure → Add a device over Bluetooth**, pick the controller,
and enter the name and password of the Wi-Fi that leads to the bridge (2.4 GHz). The form tells you
whether the device joined and reached the bridge. The password goes to the device only and is not saved. If
a device does not join although the details are right, restart it and try again.

A controller that is new to Home Assistant and has no Wi-Fi also shows up by itself under **Discovered** on
**Settings → Devices & services**, within a minute or two. **Add** opens the same form; **Ignore** hides a
device that is not yours. Devices that are online on another Wi-Fi are not shown there.

<div align="center">

<table>
<tr>
<td align="center" valign="top"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Bluetooth_01.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Bluetooth_01.png" width="250"></a><br><sub><b>Discovered</b> — a controller that is new to Home Assistant</sub></td>
<td align="center" valign="top"><a href="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Bluetooth_02.png" target="_blank" rel="noopener"><img src="https://raw.githubusercontent.com/cobragt2000/spider_farmer_bridge/main/docs/images/Bluetooth_02.png" width="330"></a><br><sub><b>Add</b> — enter your Wi-Fi, or choose Bluetooth only</sub></td>
</tr>
</table>

</div>

Every step in pictures: [Bluetooth in the wiki](https://github.com/cobragt2000/spider_farmer_bridge/wiki/Bluetooth).

- A device accepts **one Bluetooth connection at a time**: close the Spider Farmer app if a device is not
  found, and expect the app not to reach a device over Bluetooth while the backup connection is in use.
- **⚠️ Home Assistant in a virtual machine with a USB Bluetooth stick?** On one VMware system the stick shared a
  virtual USB 1.1 controller with a Zigbee stick and a UPS. It stopped responding each time a device was
  connected: all Zigbee devices dropped out, and once the whole virtual machine crashed. Use a **Bluetooth
  proxy** there instead of the stick, or leave Bluetooth connections off. Adding a device and Bluetooth only
  use the stick as well, not just the backup connection.
- Tried on real devices so far: the display panel (firmware 3.23) was added this way, and moved to the backup
  connection and back to Wi-Fi by itself. Reports from other devices, and from brand-new ones that were never in the Spider Farmer app, are welcome.

## Configuration (gear icon → Configure)

- **Settings** — listen port, upstream host/port, Bluetooth when Wi-Fi is down,
  **Allow device control** (live toggle), **Preserve customizations & history on
  removal**, diagnostic log toggle/path/retention
- **Add a device over Bluetooth** — give a controller its Wi-Fi without the
  Spider Farmer app (see [Bluetooth](#bluetooth-optional))
- **Device mappings** — view/edit every device's and soil probe's logical
  slot; entity IDs re-align on submit
- **Device accessories** — hide a Light 1, Light 2 or Fan that isn't really there
- **Migrate device** — hardware replacement with identity transfer
- **Replace soil probe** — the new probe takes over the old one's slot, entity IDs and history
- **Spider Farmer account** — sign in, create an account, change or reset the password
- **Adaptive climate panels** — pick **which panels** learn (leave it empty and
  every controller that reports humidity is learned). Learning itself is switched
  on under **Settings**. Observe-only — it never actuates anything.
- **Adaptive climate zones** — group a panel with devices of **other controllers**
  and with **external Home Assistant devices** (third-party smart plugs running a heater, humidifier, dehumidifier, cooler,
  fan or light) and give each one a **role**, so the adaptive-climate model can
  learn from climate gear outside the Spider Farmer ecosystem.

## Troubleshooting the dashboard card

**"Custom element doesn't exist: spider-farmer-card"** means the browser
couldn't load the card's JavaScript. In order of likelihood:

1. **Hard-refresh the browser** (Ctrl/Cmd-Shift-R; in the companion app:
   Settings → Companion app → Reset frontend cache; on Android, if that is not
   enough, clear the app's cache in the phone's settings). The card is served with a
   `?v=` version query, and a stale cached page can still reference an old one.
   After an update the cards reload such a page by themselves; only a page that was
   left open with version 4.5.0 or older still needs this once.
2. **Check the integration actually loaded.** The cards are served by the
   integration, so if setup failed the URL 404s and the element never
   registers. The usual cause is the proxy's **listen port being taken** (port
   `8883` is the Mosquitto add-on's — use e.g. `8000`); look for
   `cannot bind port` in Settings → System → Logs. Since 3.19.45 the card is
   registered before the port is bound, so this no longer breaks the card.
3. **Confirm the integration folder is `custom_components/sf`.** HA derives the
   folder from the integration's domain — a folder named after the *repository*
   (`spider_farmer_bridge`) won't load at all. Rename it to `sf` and restart.
4. **Check for duplicate/stale resources.** Settings → Dashboards → ⋮ →
   Resources: there should be exactly one `/sf_bridge_frontend/spider-farmer-card.js`
   entry. Delete extras (older `?v=` copies), then reload.
5. **YAML-mode dashboards** don't read the storage resource list; when the
   integration detects YAML resource mode it registers the card as a frontend
   extra-module URL instead (in storage mode it uses only the Lovelace resource,
   so each card loads once) — but a manual `lovelace: resources:` entry pointing
   at `/sf_bridge_frontend/spider-farmer-card.js` works too.

You do **not** need to symlink or copy the cards into `config/www/` — if that's
the only thing that makes the card load, something above is the real cause and
worth reporting with your log.

### Building the dashboard card from source

The bundled `custom_components/sf/cards/spider-farmer-card.js` is a minified build
of the TypeScript source in [`card-src/`](card-src/). To rebuild it:

```sh
cd card-src
npm install        # pinned versions from package-lock.json
npm run build      # also copies the card into custom_components/sf/cards/
```

A clean install + build from the committed lock file reproduces the shipped file
byte-for-byte. See [`card-src/README.md`](card-src/README.md) for details.

## Entity ID scheme

```
sensor.sf_dp1_temperature          Display Panel 1 air temperature
switch.sf_ac10_outlet_3            AC10 strip, outlet 3
light.sf_dp2_light_1               Display Panel 2, light port 1
switch.sf_st1_outlet_1             S-Station
light.sf_se1_light                 SE-series light
fan.sf_dp1_blower                  exhaust blower
sensor.sf_dp1_soil2_ec             probe 2 on Display Panel 1
sensor.sf_ac5_soil1_moisture       probe 1 on the AC5 strip
sensor.sf_dp1_soil_avg_moisture    per-device soil average (all probes on dp1)
```

Unique IDs are MAC/serial-based underneath, so editing slots never touches
identity or history.

## Upgrading / removal notes

- Entity IDs from any earlier version rename in place automatically on first
  boot (history follows the rename)
- Diagnostic logs and preserved customizations live in `config/sf/`,
  outside the integration folder, so replacing `custom_components/sf/` keeps them

## Credits

Development assistance — integration refactoring, test suite, the bundled
dashboard cards, and packaging — by **Claude (Anthropic)**.

## License

Released under the MIT License — see [`LICENSE.md`](LICENSE.md).

## Disclaimer

Not affiliated with Spider Farmer. This intercepts your own devices' traffic
on your own network; devices remain fully functional in the
