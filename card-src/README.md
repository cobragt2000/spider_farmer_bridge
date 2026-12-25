# Spider Farmer cards (rewrite)

Lovelace cards of the Spider Farmer Bridge integration, rebuilt as a drop-in
replacement of the baseline card bundle (card 0.21.146, `baseline/card-src/`).
Same tags, YAML keys, `card_options` keys/encodings, service calls, look and
behaviour; inside: small typed modules with tests. Analysis of the baseline:
`analyse/4-karten.md`. Behaviour changes: `CHANGES.md` (one row per fix).

```
npm install
npm test            # vitest + happy-dom (unit, component, golden)
npx tsc --noEmit    # strict TypeScript
npm run build       # -> ../custom_components/sf/cards/spider-farmer-card.js (+ three.min.js)
```

## Layout

```
src/
  index.ts              defines the 12 elements (guarded), customCards entries, self-heal
  self-heal.ts          cold-load "Configuration error" recovery (baseline behaviour)
  stay-current.ts       reloads a page that still runs the cards of an older version
  core/                 no UI
    hass.ts             typed hass, HassReader (tracked reads -> render skipping)
    ids.ts              THE ONLY place that builds entity ids (sfId, ids.*)
    discovery.ts        EntityIndex: slots, panels, nested strips, probes … (cached per states)
    services.ts         ServiceClient: awaited calls, error toast, rollback
    optimistic.ts       Optimistic<V>: optimistic overlays with timeout/confirm/rollback
    history.ts          HistoryClient: one cache for all graphs (incremental refresh)
    settings/           codecs + OptionsStore (declarative card_options registry)
    i18n.ts             loc() / setLanguage(); tables in src/i18n/<lang>/
    variant.ts          names a parallel-test variant build changes (tags, service
                        domain, entity prefix, URLs); defaults = the contract
    constants.ts, util.ts
  ui/                   commit-bar, toggle (role=switch), tabs (tablist + arrow keys),
                        section header, slider (+bubble), confirm (in-card), visibility,
                        a11y (onKeyActivate), i18n-html (locHtml), editor helpers
  cards/
    tent/               <spider-farmer-card>: card.ts (shell), context.ts, model.ts,
                        options.ts (registry), staging.ts, controls.ts, header.ts,
                        devices/, tabs/<tab>/ (one module per tab), styles/, editor.ts
    light/ ppfd/ timelapse/ ai/   four more cards + editors
    tent3d/             <spider-tent-3d-card>: the whole tent in 3D (also a tab of the tent card)
test/
  harness/              fake hass, DOM driver, fixtures, golden helpers
  unit/ component/      vitest
  golden/               scenarios run against the BASELINE bundle (records
                        __golden__/<name>.json) and the rewrite (must match)
```

## Architecture of the tent card

`card.ts` is a thin router. Each tab is a plain class (not a custom element)
that renders into the card's shadow root, so the baseline CSS applies
unchanged. Modules get the `TentContext` (see the header comment of
`context.ts`) and implement `TabModule` / `TentModule` (`api.ts`): `render()`,
optional `willUpdate(hassChanged)`, `updated()`, `onTabLeave()`, `onConfig()`,
`connected()`, `disconnected()`. Module state is plain fields; after changing
it call `ctx.requestUpdate()`. Cross-module calls only through the APIs in
`api.ts` (`ctx.overview`, `ctx.devices`, `ctx.outlets`).

Render skipping: every entity read goes through `ctx.r.get(id)` (or helpers
built on it); a hass update that touched none of the read entities is skipped
(the baseline's `_used` logic, without the 147-field allowlist).

Settings: `options.ts` lists every `card_options` key once (key, codec,
default, legacy localStorage field). The store derives the committed value
(pending write > server > session-local > localStorage cache > default), the
draft, the dirty check and the Apply batch (in registry order = the baseline's
order). "Server" is the live attribute, else the last `card_options` seen
(the sensor is unavailable while the controller is offline); when none was
seen yet, `store.known()` is false and every write is refused with a toast
(`store.writable()` for callers that write several values). Dynamic keys (`outlet_name_*`, `oletdir_*`, `olq_*`, `dlq_*`,
`plan_templates`, `ppfd:<id>`) use `store.raw/rawEntries/setRaw`.

Entity ids: only `core/ids.ts` builds them (`sfId(domain, slot, suffix)`,
`ids.*`); `test/unit/ids-guard.test.ts` fails on any other `"<domain>.sf_…"`
literal. The display registry (`hass.entities`) has no `unique_id`, and the
baseline decides "exists" from `hass.states`, so discovery stays on entity ids
(cached per states object); the registry is used for device nesting/names as
in the baseline. Switching to registry lookups later only touches ids.ts and
discovery.ts.

Service calls: always `ctx.services.call(domain, service, data, { rollback })`
(never `hass.callService`). The call starts synchronously (order and payloads
are compared with the baseline); on failure it runs the rollback of the
optimistic state the caller set. The error toast is HA's own (`hass.callService`
notifies by default), so the client adds none; `{ silent: true }` passes
`notifyOnError = false` for errors the card shows itself.

## PPFD card (`cards/ppfd/`)

`card.ts` is the element (settings, persistence, render); the numbers come from
`model.ts` (`ppfdAt`, `radialPpfd`, `plantPpfds`) and are the baseline's. The 3D
view, all on demand (a frame only after a change, none on the Settings tab or
while hidden; three.js r128 loaded lazily from `three.min.js`, see `three.ts`):

```
camera.ts      pure: orbit state, presets (3d / top / side) framed for tent and
               viewport, projection + picking (three's conventions), gestures
controls.ts    DOM input -> camera: activation (click / focus; Esc, click outside,
               focus leaving), wheel only when active, drag / pan, hover + tap probe,
               one finger = page scroll, two fingers = rotate + pinch, double tap, keys
lightmap.ts    pure: the canopy field (radialPpfd x cal), colour scale (zone hues),
               contour levels, the baked RGBA texture, label placement, value grid
mesh-kit.ts    pure: primitives merged into one buffer per material
scene-parts.ts pure: tent walls / frame / floor, fixture, light cone, plants, textures
scene-build.ts three.js groups from the parts + the HTML label specs
scene.ts       renderer, frames, camera transitions, constant-size text sprites,
               which parts show per view, overlay layout, probe, GPU clean-up
overlay.ts     HTML labels (plant values, contours, sizes, value grid, probe tooltip)
viewport.ts    markup: stage, toolbar, hint, legend;  fullscreen.ts: API + fallback
```

Rules: every number on screen comes from `lightmap.ts`/`model.ts` (the probe at a
plant equals its per-plant value); the scene's own text sprites are the baseline's
centre value and light-to-canopy distance (the golden scenarios compare them; the
baseline's two canopy "average" pins became the legend's "Area avg", recorded as an
intended deviation in `test/golden/deviations.ts`), every other label is HTML; the
view state (camera, preset, value grid, full screen) is not persisted. Tests: `test/unit/ppfd/` (camera, light map,
overlay, parts), `test/component/ppfd/` (lifecycle, interaction).

Visual check in a real browser (headless Chrome, WebGL via SwiftShader; the
owner's settings: SE3000, 1 x 1 x 1.8 m, light 42 cm, plant 5 cm, 1 plant, 25 %):

```
npm run build
node test/visual/shoot.mjs             # after-<theme>-<width>-<view>[-probe|-grid].png
node test/visual/shoot.mjs baseline    # the baseline card, same settings
node test/visual/shoot.mjs one dark 500 top probe   # one screen while iterating
```

Screenshots land in `test/visual/screens/` (500 px = desktop column, 374 px = phone).

## 3D tent card (`cards/tent3d/`)

One direction, pure up to the engine; only `engine.ts`, `kit.ts` and `models/` touch three.js:

```
hass ─ equipment.ts ─┐
                     ├─ layout.ts ── Spec ── engine.ts ── models/
settings.ts ─────────┘   (items, places, links)
```

```
config.ts        YAML; editor.ts the visual editor
settings.ts      what the user chose. sanitize(): everything read back is clamped or dropped
persist.ts       card_options "tent3d:<card_id>" + localStorage; first start from the PPFD card's tent
equipment.ts     which devices exist, their state, alerts and rows (states only, one indexed pass);
                 `absent`: the controller has the port but nothing hangs on it
guess.ts         what an outlet feeds, from its name (six languages)
catalog.ts       pure: every kind of device, the looks it comes in, the floor each takes, where it goes by
                 itself (on the floor, by the tank, on its rim, on a wall, hung …) and where hoses join it
names.ts         what kinds, looks and plants are called, and the menus they stand in
layout.ts        pure: Spec = every item with its place, size and links; free floor, light and filter size
duct.ts          pure: the way of the exhaust duct from its fan to the end the user placed, and its tube
routes.ts        pure: the way of every hose, pipe and cable: right angles, in lanes, along walls and aisles
decor.ts         pure: holidays, which one a date and a country call for, size of their floor pieces
orbit.ts         framing; the camera maths, gestures and full screen are the PPFD card's modules
engine.ts        renderer, frames on demand, live values, picking, dragging, lights and shadows,
                 detail steps for slow devices, lost contexts, clean-up
kit.ts           shared materials + textures, primitives merged into one mesh per material (plants also with
                 a colour per vertex: the light each leaf gets); greens.ts paints leaves and husks
part.ts          the contract of a model: group, set(devices), tick(frame), busy()
labels.ts        pure placement (never overlapping) + leader lines + the HTML layer
settings-tab.ts  the Settings tab;  card.ts the element (tabs, details, arranging, saving)
models/          shapes (turned parts, wires, guards, propellers, louvres: what the others are made of), tent,
                 plants (the flowering one; foliage: its leaves, limbs and flowers; species: all others), pots,
                 light, fans, air (exhaust, duct), devices (the usual looks; climate, gear, garden: all others;
                 cabinet: what their cases have in common), co2, control (panel, strips, sensors),
                 water (tank, all lines), hydro (buckets, cups, channels, flood table, raft, mist box),
                 flow (the shader of running water), decor + festive (holiday decorations)
```

The end of a duct is an item of its own (`duct:<fan>`, or `duct:<machine>:in` / `:out` for the collars a look
has in the catalog; `Item.of`, `tied` while it still goes along with its machine); its part gets `follow(place)`
whenever that moves. Clip fans look for the nearest pole
(`poleNear`) and lights for the bars above them (`hooksOn`) each time they are placed.

Every plant is drawn twice from the same random numbers (`Kit.far`): simply, with every part in its place but
made of a few faces, and in full. The full drawing is made and shown when the camera is so close that the
difference can be seen (`engine.focus()`, `Part.close`); the shadow is always that of the simple one, which then
lies in a layer that only the sun looks at (`SHADE_LAYER`).

To add a look of a device: its entry in `CATALOG` (`catalog.ts`), its drawing in `models/climate.ts`, `gear.ts`
or `garden.ts` (a `Draw`: what is built with the kit, plus its lamp, rotors, mist, bubbles, cords …), its name in
`names.ts` and the languages. The tests then check it by themselves. A new kind also goes into `LOAD_KINDS`
(`settings.ts`), `loadGroups()` and, if its name gives it away, `guess.ts`. A plant: `PLANT_KINDS`, `SPECIES`
(`models/species.ts`), `plantName()` and `plantGroups()`.

Growing systems (`plants.system`): `pots` and `valve` stand on their own, `dwc` / `rdwc` are buckets,
`nft`, `flood`, `raft` and `aero` add one item "bed" that the plants share. `layout.ts` decides the
plumbing as `Link`s (hose, pipe, air); a link runs with its `device`, or with any pump (`PUMPS`).

Holiday decorations (`decor`: none, auto or a holiday): the pieces on the floor are ordinary items
(`decor:<holiday>:<n>`), so they can be moved and hidden; `engine.decorate()` adds the garlands and what
plants and tank wear. To add a holiday: `HOLIDAYS`, `PIECES` and `seasons()` in `decor.ts`, its entries in
the tables of `models/decor.ts` and `models/festive.ts`, its name in `settings-tab.ts` and the languages.
Lunar New Year, Eid and Diwali are listed until 2038; browsers do not compute those calendars reliably.

Rules: the card calls no service except `sf.set_card_option`. A change of values never rebuilds a
model (`Item.build` decides). Geometry is centimetres (`root` scales to metres), hex colours are sRGB
and converted once (`srgb()`). Everything built is disposed; each attach gets a new canvas because a
given-back WebGL context cannot be used again.

Tests: `test/unit/tent3d/` (settings, discovery, layout, routes, duct, names, and `fans` / `models`: every look
of every device and every plant is finite, faces outwards, keeps to its floor and is not too heavy),
`test/component/tent3d/` with the real
three.min.js and a renderer that draws nothing (`test/harness/real-three.ts` counts what is not
disposed): `card` (life cycle, saving, arranging), `choose` (models, plants, CO₂, ducts, a finger on the sliders),
`close` (the two drawings of a plant), `tab` (inside the tent card), `hostile` (damaged
states, older Home Assistant), `decor` (every holiday on every installation) and `drift` (after a
random life of changes the picture must equal a freshly opened one;
`LIVES=400 npx vitest run test/component/tent3d/drift.test.ts` for more).

## Conventions (all modules)

- No source file above ~800 lines; split by concern inside the module folder.
- Keep the baseline's markup and class names (the CSS in `styles/` is the
  baseline's, verbatim). Additive accessibility only: `role="button"` +
  `tabindex="0"` + `@keydown=${onKeyActivate(fn)}` on clickable non-buttons,
  `toggle()` for switches, `aria-label` on icon-only controls,
  `aria-expanded` on expanders.
- `loc()` output is display text only — never an option value, comparison,
  service payload or stored setting. Entity friendly names are not passed
  through `loc()`. Every new `loc("…")` text needs a German entry in
  `src/i18n/de/<area>.ts` (test/unit/i18n.test.ts checks coverage and
  placeholders). Where the baseline built a sentence from fragments around
  inline markup, use `locHtml("Full sentence with {part}.", { part })`.
- Timers and polling stop in `disconnected()`; pause work while the card is
  not visible (`VisibilityController`).
- `confirm()` is never used; use the in-card `ConfirmController`.
- Every behaviour change is a row in `CHANGES.md` (Baseline | New | Reason), in the section of its area.

## Tests

- Unit tests compare pure helpers with the baseline's own functions:
  `import * as B from "virtual:baseline-card"` gives every module-level
  declaration of `baseline/card-src/src/spider-farmer-card.ts`.
- Golden scenarios (`test/golden/scenarios/<area>.ts`) drive a card through the
  DOM only (class names + English text, see `harness/driver.ts`) so the same
  steps run on the baseline bundle and on the rewrite.
  `npx vitest run test/golden/baseline.golden.test.ts` records missing goldens
  from the baseline (UPDATE_GOLDEN=1 re-records); the rewrite run must match.
- Intended differences from a recording (each a CHANGES.md row) live in
  `test/golden/deviations.ts`; `check()` applies them on the rewrite side only.
- `test/golden/bundle.golden.test.ts` runs the same scenarios against the
  BUILT bundle in `custom_components/sf/cards/` (skipped until `npm run build`),
  so the shipped, minified file is checked too.
- `test/variant/bundle.variant.test.ts` runs the golden scenarios against a
  VARIANT bundle (scripts/build_variant.py, ../docs/PARALLEL-TEST.md) under its
  own names; skipped unless `SF_VARIANT_BUNDLE` is set (tests/parallel does).
- Fake timers: every golden scenario starts at 2026-11-20T12:00:00Z (TZ=UTC);
  `d.settle(ms)` advances exactly `ms`.
- hass over time: `d.unavailable(id)` publishes an entity as HA does when its
  device drops (state "unavailable", attributes gone; for an alarm_settings
  sensor = controller offline), `d.available(id)` brings it back,
  `d.echoCardOptions()` lets HA echo the `set_card_option` writes so far, and
  `d.reattach(ms)` detaches and re-attaches the card (HA view switch and back).
  A failing fake `callService` raises HA's own toast on the document.
- happy-dom quirks: `<option .selected>` bindings can read back one off, and
  `toLocaleDateString` follows the machine locale — compare service payloads,
  not rendered select values or localised dates.
