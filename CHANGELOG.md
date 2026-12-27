# Changelog

All notable changes to the Spider Farmer Bridge integration.
Each section below is ready to paste into the matching GitHub release.

## 4.6.1 — Safer watering, and units that follow Home Assistant

### Fixed
- **Smart Irrigation: a pump could stay on when its switch-off got lost.** The blueprint now repeats the
  switch-off every 2 seconds until the pump reports that it is off, and waits for a strip that is out of
  reach.
  - **After a Home Assistant restart** the strip needs a few seconds to connect, and the switch-off sent at
    start was refused. A pump that was on stayed on for about 2 minutes, until the stuck-pump guard; for the
    whole confirmation time (about 16 minutes with the defaults) if the pot was dry and a watering started
    first; and for good with the guard switched off.
  - **When the connection dropped during a pulse** the pump went on for the whole soak time (15 minutes with
    the defaults), even if the strip was back within seconds. Nothing can switch it off while the strip is out
    of reach: after an hour you get a **problem** notification that the pump may still be on.
  - Until a strip reports, Home Assistant shows the last state it knew. An "off" that may be out of date
    (after a restart, or when the connection was lost right at the switch-on) is no longer taken for granted.
  - A watering no longer starts while its pump is already on.
- **Smart Irrigation: the stuck-pump guard now works all the time.** It was off duty while the automation
  itself was busy: confirming that the pot is dry, waiting for the watering window, between pulses and
  during the cool-down. A pump switched on by hand and forgotten could then run for 2 hours, or all night
  until the window opened. Now it is switched off as at any other time: after the longest pulse plus the
  guard's margin.
  - If you water by hand for longer than that, raise the **Stuck-pump guard — margin** (0 = guard off).
  - Its notification no longer says that the pump has been switched off when the pump does not confirm it.
  - **After the update, reload your automations once** (**Developer tools → YAML → Automations**, with no
    watering running) to be sure they use the new blueprint. A copy you edited yourself is left as it is.
    Normal waterings are the same as before.
- **Blueprints you imported by hand get updates too.** An import has its own folder, which the integration never
  looked at, and Home Assistant rewrites the file, so it looked like an edited one. Both blueprints now
  follow each release wherever they are, this pump fix included. A copy you really edited is still never touched.
- **Temperatures follow Home Assistant's unit everywhere.**
  - **Climate AI, Live state:** the text below the suggestions said "not reachable at 20.5C" and "1.0 short"
    (also °C, without saying so) to °F users as well.
  - **Changing Home Assistant's unit system** now takes effect at once. Until a restart, the integration kept
    the old unit while the cards already used the new one, so a target set in between was read in the wrong unit.
  - **A temperature sensor with its own unit** (set in its settings in Home Assistant): the Overview tile
    compared it with targets and alarm limits in the other unit, and the leaf calibration mixed the two.
  - **Planting plan without environment targets:** it showed °C in a °F Home Assistant.
  - **PPFD card:** a height entity in cm, mm, m or ft was read as inches.
  - Dashboard card **1.4.1**.

### Changed
- **Ready for Home Assistant 2027.** Tested with the development version of Home Assistant 2027.1. Three calls
  that Home Assistant removes between August 2027 and February 2028 are replaced: two behind **Migrate
  device**, one behind the lights' brightness. Nothing changes for you.

## 4.6.0 — Bluetooth as a second connection

### Added
- **Bluetooth as a second connection.** A device that loses its Wi-Fi is connected over Bluetooth after a
  minute and keeps reporting and taking commands; when its Wi-Fi is back, it changes over by itself. Off by
  default: **Settings → Devices & services → Spider Farmer Bridge → Configure → Settings → Use Bluetooth
  when Wi-Fi is down**.
  - It uses Home Assistant's own Bluetooth, shared with everything else there: a built-in or USB adapter,
    or a Bluetooth proxy that allows connections. Without one the switch cannot be turned on and nothing
    else changes.
  - A device takes one Bluetooth connection at a time, so the Spider Farmer app cannot use Bluetooth with
    it meanwhile.
  - **Virtual machines:** on one VMware system a USB Bluetooth stick stopped responding while a device was
    connected. It took the Zigbee stick on the same virtual USB controller with it, and once crashed the
    whole virtual machine. Use a Bluetooth proxy there instead of a stick.
  - The cards show a blue Bluetooth sign in their header while a device is connected this way: the tent
    card, the 3D tent, the AI card and the SE light card. With the connection info switched on, the tent
    card says Online and also shows blue bars: the Bluetooth signal when the device connected.
- **Bluetooth only, without Wi-Fi.** A controller can be used over Bluetooth alone, new ones included: no
  Wi-Fi, no router changes, no internet. Switch on **Bluetooth only, without Wi-Fi** when you add it. It
  is connected again by itself after a restart, and can get a Wi-Fi later in the same form.
- **Add a device without the Spider Farmer app.** **Configure → Add a device over Bluetooth** finds the
  controllers nearby, gives the chosen one the name and password of your Wi-Fi, and tells you whether it
  joined and reached the bridge. The password goes to the device only and is not saved.
- **New devices under "Discovered".** A controller nearby that is not in Home Assistant yet and has no Wi-Fi
  shows up on the integrations page like any other new device: **Add** opens the same form, **Ignore** hides
  it for good. Devices that already work on another Wi-Fi, such as a neighbour's, are left alone.
- **Hotspot add-on 0.8.13: offline devices at a glance.** Its status page lists the devices that have
  dropped off below the connected ones, with when they were last there and their last signal.

### Changed
- **The security policy is up to date.** `SECURITY.md` now names the supported versions, what is stored when
  you sign in to a Spider Farmer account, and what to know about Bluetooth.
- **The documentation matches the integration again.** The [entity reference](docs/ENTITIES.md) lists every
  entity with its real ID, adds the ones that were missing (leaf VPD, planting plan, sensor cleaning, power,
  firmware updates) and describes every service; a test now keeps it that way. The README, the add-on's
  documentation and the contributor notes were corrected too, including the minimum Home Assistant version (2025.1).

### Fixed
- **Wi-Fi names and passwords no longer appear in the diagnostic log.** When the app changed a device's
  Wi-Fi through the bridge, the log recorded both as they were. Logs written by earlier versions can still
  contain them: check before you share one.

## 4.5.1 — Dashboards pick up new cards by themselves

### Fixed
- **"Custom element not found" and missing settings after an update.** A dashboard that had stayed open,
  or that the companion app had kept, went on with the cards of the old version, and it took clearing the
  app's cache to get rid of them. Now the cards notice that another version is installed and reload the
  page by themselves, once, as soon as Home Assistant serves the new ones.
  - They wait while you are at it: changes you have not applied yet, an open dialog, a text field you are
    in, the dashboard editor, full screen.
  - Nothing runs in between: one short question to Home Assistant when a page opens and when its
    connection comes back, no timers and no polling.
  - A page that was left open with version 4.5.0 or older cannot do this yet. Refresh it one last time.

The fix is the work of @peterwiki13 (#51), after a report by mr2mk15 on Discord. Thank you both!

## 4.5.0 — Your whole tent in 3D

### Added
- **Tent in 3D.** A new card, `custom:spider-tent-3d-card`, draws your own installation live in 3D:
  the tent, every light, fan, exhaust, heater, humidifier and dehumidifier, the soil probes in their
  pots, the sensors, the panel, strips and S-Stations, and whatever is plugged into the outlets —
  with the pumps, hoses and tank of your watering. Fans turn, lights shine at their brightness and
  water runs while the pump does.
  - **Also as a tab of the main card:** **Settings → Devices → Show 3D tab** (off by default). It can be
    the tab the card opens on.
  - **Finds your devices by itself**, for any mix of display panels, light controllers, SE lights,
    AC5 / AC10 strips and S-Stations; ports with nothing plugged in are left out, and what an outlet feeds is
    read from its name and mode. Both can be changed.
  - **Soil, coco or hydroponics:** pots, self-filling pots, bubble buckets (DWC), connected buckets (RDWC),
    channels (NFT), flood table, floating raft and mist box (aeroponics), with roots, pipes and air lines.
    Bubbles rise while the air pump runs and water flows while the water pump does. The pH, EC, temperature
    and level of your water can come from any Home Assistant sensor; chillers and dosing pumps are drawn too.
  - **Laid like an installer would:** hoses side by side along the wall and between the rows to their plant,
    cables round the back of the tent or up its corners.
  - **Your fans, your duct, your pots:** nine kinds of fans (clip fans hold on to the nearest pole by themselves),
    an exhaust duct in black, soundproof or silver that reaches to wherever you put its end, and fabric pots in
    black, beige or white.
  - **About a hundred models of 40 kinds of devices** for outlets and for what you add by hand: heaters,
    humidifiers, dehumidifiers, air conditioners (portable, split, window), purifiers, exhaust fans, pumps,
    chillers, water heaters, dosing pumps, reverse osmosis, filters, fish tanks and their filters, worm bins,
    compost tea, propagators, thermostats, a UPS, smoke detectors, drying nets and more. A dehumidifier with
    two ducts stands beside the tent, and the end of each duct is dragged to where it really goes.
  - **CO₂ supply:** cylinders, regulator, valve, flow meter and the ring over the plants. It shows whether the
    valve is open, works out how long the gas lasts, and warns when the reading of the tent is too high.
  - **23 plants:** six varieties of the flowering plant and seventeen vegetables, herbs and house plants, with
    leaves, flowers and fruit of their own; single pots can hold another plant than the rest. They are drawn in
    full only when you come close, so they cost no more than simpler ones.
  - **Yours to arrange:** tent size, plants, pots, table or tray, net, light model and height, water tank,
    devices of other brands, and **Arrange** to drag every item to its real place. Settings are stored per
    panel and shared by all your screens.
  - **Holiday decorations** (off by default): New Year, Lunar New Year, Valentine's Day, St. Patrick's Day,
    Easter, Eid al-Fitr, Halloween, Day of the Dead, Diwali and Christmas, chosen by hand or automatically
    by the date and your country.
  - **View only.** The card never switches anything; a tap shows the values and opens the entity in Home
    Assistant.
  - Draws only while visible and moving, and lowers its detail on slow devices.
  - In all six languages; metric and imperial.
- **The new outlet types of firmware 3.23 (AC5 / AC10) and 1.13 (S-Station).**
  - **Substrate Heating** (*Heating Pad* on the S-Station): turns on below one temperature and off at
    another, following your soil sensor.
  - **Fan** on the S-Station: temperature or humidity priority, temperature only, humidity only, or both.
  - **Auto Refill** set up in the Spider Farmer app is shown, and its time limit can be changed. Home
    Assistant never starts it itself, because it needs the water-level sensor chosen in the app.
  - Set them on the card's **Outlets** tab or with the outlet's own entities.
  - Devices on older firmware keep working; the types they don't know are just not offered.
- **A countdown when a login code is e-mailed.** The code works for 60 seconds; the form shows how many
  are left.
- **A notice under Settings when your Spider Farmer account is signed out.** It appears within about an
  hour, or right after a restart, and goes away once you sign in again. Before, only the log said so, and
  firmware checks stopped unnoticed.
- **Save a planting template to your Spider Farmer account.** *Save to account* in the card's template
  picker copies one of *My templates* there, so the app can use it too. A template with several stages
  becomes several templates in the account; existing ones are never replaced.

### Changed
- **A template from your Spider Farmer account opens in the editor first**, like the other templates, and
  can be added as a stage. Before, *Use* replaced the controller's whole plan at once and turned it off.
- Spider Farmer's own templates are listed in your language instead of Chinese, and the list is refreshed
  every time the picker opens.
- **The dashboard card catches up with the adaptive-climate updates since 4.4.5.** The Control tab shows
  the temperature and humidity range it follows from your panel, and Live state says what each suggested
  device is for, for example *Lower humidity* or *Hold temperature*. Still observe-only.

### Fixed
- A command from Home Assistant no longer undoes what was changed on the controller's own screen or in
  the SF app shortly before (level, on/off, mode and the schedule that came with it).
- A light that was taken out of a running plan and switched off comes on again at the same brightness.
- A PPFD dimming maximum below the minimum no longer means 100 %.
- Smart Control's Low and High now set the gear the dehumidifier really runs at.
- A dehumidifier on Low stays on Low when the gear of its Humidity mode is changed.
- After Apply, the S-Station's Device Type picker on the card could show the old choice although the new
  one was saved.
- A login code the Spider Farmer account refuses is reported as wrong or expired, instead of as a
  connection problem.

The 3D tent and these fixes are the work of @peterwiki13 (#46, #47, #49). Thank you!

## 4.4.10 - Firmware updates show up under Settings

### Added
- **A notice on Home Assistant's Settings page when a device has newer firmware**, no automation needed.
  It names the device and both versions, links to the list of tested firmware, and goes away by itself
  once the device is updated. Ignoring it hides that version only. The update itself is still done in the
  Spider Farmer app. Needs a Spider Farmer account signed in under the integration options, like the
  firmware update entity it is based on.

### Documentation
- Firmware **3.23** (display controllers, AC5 and AC10) and **1.13** (S-Station) are now listed as tested,
  and 3.12 as an older known version for the AC5 and AC10.
- The **GGS Pro** is listed as not tested, with what owners can share to help add support (#39).

## 4.4.9 - Adaptive climate: suggestions back off at the target

Still observe-only: nothing here switches a device.

### Fixed
- **The plan kept suggesting a drying blower when the air was already dry enough**, and even more of it
  the drier the air got. The model had learned a strong "humidity always rises" from a tent whose blower
  hardly ever stops, and that outweighed the distance from the target. A device is now suggested only on
  the side of the target where it helps: nothing at the target, then more the further away it is, and the
  next device joins when the first is at its limit. This applies to every device and to temperature too.

## 4.4.8 - Adaptive climate: far less CPU, follows your Environment settings

Still observe-only: nothing here switches a device.

### Fixed
- **High CPU after a restart and at every hourly refit.** The heat model's many small calculations
  were spread over all CPU cores without getting any faster, which could keep a small machine near
  100% for minutes. A learning pass now stays on one core, and between full fits the heat model is
  refreshed from the last one instead of being worked out from scratch.
- **The Live state no longer shows old values for minutes after a restart.** The models and the live
  plan are shown first, the heat model follows.
- **Locked gains now work before the model is confident**, as the card says. Below the confidence
  limit the plan uses only the gains you locked.

### Changed
- **The Control tab follows your panel instead of keeping its own numbers.** The humidity range and
  the temperature range come from the running grow plan stage, or from the Environment targets and
  deadbands, by day and night. The separate humidity limits are used only on a panel without a
  humidity target.
- **A blank leaf offset uses the leaf offset of the Calibration tab** (day and night), so the measured
  VPD is the leaf VPD. An offset can point either way: warmer or cooler than the air.
- **The heat model follows the learning speed again**, as before 4.4.6.

## 4.4.7 - Adaptive climate: devices work as a team

Still observe-only: nothing here switches a device.

### Added
- **Devices share a job.** The shadow plan used to name one device per reading. Now the strongest
  device goes first, and when it is at its limit the next one joins (for example the blower at 100%
  plus the dehumidifier on low). If all of them together are not enough, the plan says so.
- **One plan for temperature and humidity.** What a device does on the side counts: a blower that
  dries the tent also cools it, so the plan can add the heater to hold the temperature. The heat of
  the lights is taken into account as well.

### Fixed
- **A blank temperature target now really follows the grow plan.** It took the present temperature
  as the target, so temperature never needed anything. It now uses the running plan stage's day or
  night target and dead zone, or the panel's Environment target when no plan is running. A
  temperature typed on the Control tab still wins.

## 4.4.6 - Adaptive climate: steadier heat model, gain overrides for outlets

Still observe-only: nothing here switches a device.

### Fixed
- **Gain overrides on power-strip outlets were ignored.** An override saved for an outlet
  (for example AC10 outlet 3) was read under the wrong name and never reached the controller.
  Built-in devices were not affected.
- **The heat model shrank to one day on "I want it now".** It followed the learning speed, and a
  day is too short to tell the devices and the heat loss apart. It now always uses the last 10
  days. It is refitted hourly and reused in between, so the 5-minute refits do not get heavier.
- **The heat model could show the blower warming the tent while the intake air was cooler.**
  Ventilation cannot do that. When the data gives that answer the blower now shows no value
  instead of a wrong one. The forecasts are unchanged.
- **The `sf.ai_learn` action did nothing within an hour of the last pass** (since 4.4.3). It
  refits right away again.
- **A changed learning speed now takes effect within about 5 minutes** instead of waiting for the
  next hourly pass.
- **The blower suggestion reads in whole percent** ("38%", not "37.7651%").

## 4.4.5 - Adaptive climate: real-time Live state

Still observe-only - the controller never actuates a device; it only shows what it would do.

### Added
- **The adaptive-climate Live state now updates in real time.** Until now the measured VPD,
  setpoint and "would run" plan only refreshed on a model refit (every ~5 min on "I want it
  now", hourly otherwise). The shadow plan is now recomputed from the current tent readings
  (plus the latest learned model and live intake) on a fast ~2 s tick, independent of the model
  refit, so the Control tab tracks conditions live. Your tent reports a fresh reading about every
  5 s, so the plan now keeps pace with it instead of lagging minutes behind. The refit itself is
  unchanged, and the live refresh writes nothing extra to the recorder (the control attributes
  are already excluded from it).
- **The VPD error (measured minus target) is shown in the Live state** as a Delta next to the
  measured/target VPD - no extra sensor, since VPD is already a measured sensor.
- **The "would run" commands now read in each device's own units on the card** - the dehumidifier
  as low/high, the humidifier and heater as their level, the blower as a percent - matching the
  native shadow output added in 4.4.3 (the card previously still showed a bare percent).

## 4.4.4 - Fix: adaptive-climate temperature lever scaling for Fahrenheit users

Still observe-only - the controller never actuates a device; it only shows what it would do.

### Fixed
- **The recommended heater / cooler / blower output was mis-scaled for Fahrenheit users.** The
  temperature control math mixed units: it compared the tent temperature in Celsius (the wire
  unit) against a learned response whose gains were in the display unit (Fahrenheit), so the
  suggested output came out a factor of 1.8 off. The controller now does the temperature-lever
  math entirely in Celsius - the same canonical unit already used for the measured VPD, the
  setpoint and the heat model - so the recommended output is correct whichever unit you display.
  Celsius users were unaffected, and humidity (always a percentage) was never involved. This is
  observe-only, so only the shown recommendation changes, but it had to be right before active
  control is ever enabled.

## 4.4.3 - Adaptive climate: ambient-aware blower + faster adaptation

Still observe-only - the controller never actuates a device; it only shows what it would do.

### Added
- **The exhaust/intake blower is now a control lever.** Unlike the humidifier or heater, the
  blower is not a fixed role: by coupling the tent to the lung room it can raise OR lower both
  temperature and humidity, depending on the intake conditions. The controller now learns this
  from your data (the ventilation gains) and reads your ambient temperature/humidity sensors, so
  each tick it works out which way the blower would move the tent right now and uses it only when
  that helps. If the lung room is cooler than the tent it is treated as a way to cool; if warmer,
  it is not. The blower is one fan, so it is assigned to whichever metric is furthest out of band,
  and its knock-on effect on the other metric is flagged as a pre-trigger note. Its command
  respects the 25% minimum running speed (off, or 25-100%, never in between).
- **Shadow commands now read in each device's own units.** The dehumidifier shows low/high, the
  humidifier and heater show their native level (0-4 / 0-10), and the blower stays a percentage,
  instead of every device reporting a bare percent.

### Changed
- **The "I want it now" learn level now refits every ~5 minutes.** On that level the model keeps
  up with fast changes instead of waiting for the hourly pass; every other learn level (fast,
  medium, slow) still refits hourly, which is cheaper and steadier. The sensor's `refit_s` now
  reflects each panel's active cadence.

## 4.4.2 - Fix: adaptive-climate VPD readings and built-in actuators

### Fixed
- **Measured VPD and the setpoint temperature were wrong for Fahrenheit users.** The observe-only
  controller treated the sensor's wire Celsius reading as if it were Fahrenheit and converted it a
  second time, so the Live state showed a bogus low VPD (0.2 instead of ~1.2 kPa) and an impossible
  setpoint (24.9F). The controller now reads temperature in its native unit; the Live state shows
  the correct VPD and setpoint.
- **The built-in humidifier, dehumidifier and heater are now recognised as control levers.** The
  controller previously only planned with outlets you had assigned a role to, so a built-in
  dehumidifier was ignored and the Live state reported "no usable actuator to lower it." The
  built-in accessories (the typical Spider Farmer setup) now count.

## 4.4.1 - Fix: adaptive-climate Live state never appeared

### Fixed
- **The VPD control plan now shows up on the adaptive-climate sensor (and the card Control tab).**
  The observe-only controller was computing the plan correctly and publishing it, but the AI
  Confidence sensor built its attributes from a fixed list that left the control block out - so
  the plan was produced but never exposed, and the Control tab always read "No live state yet."
  The sensor now carries the control block; with a VPD mode set, the Live state populates on the
  next learning pass.

## 4.4.0 — Adaptive VPD climate control (observe-only backend)

### Added
- **VPD-based adaptive climate control — the engine.** On every learning pass the integration
  now works out what it *would* do to hold a target vapour-pressure deficit (VPD): it resolves
  your VPD target into temperature and humidity setpoints and the device moves that would get
  there, then publishes that plan on the adaptive-climate sensor. It is **observe-only** — a
  shadow plan that is never sent to a device — so you can watch what the controller intends
  before anything is ever allowed to act.
  - **Two modes:** *temperature-priority* (hold your temperature, trim humidity to reach the
    VPD target) and *joint* (move both together).
  - **Tunable per panel:** target VPD, leaf-temperature offset, relative-humidity bounds, a
    confidence gate (it holds and falls back when the model isn't sure), and per-device gain
    overrides you can set and lock.
  - **Safe:** nothing actuates — allow-to-act stays off.

  The dashboard controls for this arrive in a following card update; this release lands the
  backend so the engine is running and observable.

### Fixed
- **The adaptive-climate sensor now refreshes the moment the control plan changes.** Enabling or
  disabling VPD control, or a change in what the controller would dispatch, now republishes the
  sensor immediately instead of waiting for an unrelated model change — so the control readout
  appears as soon as you turn it on. Live VPD/setpoint telemetry is still debounced, so routine
  readings don't churn the sensor.

## 4.3.1 — Soil-calibration preview double-count fix

### Fixed
- **The calibration tab no longer counts your offset twice.** The controller already applies a
  stored calibration offset to the value it reports, so the live reading in the Calibration tab
  already includes it. The preview was then adding the offset again (e.g. a 73° reading with a +1
  offset showed 74 + 1 = 75). The preview now strips the applied offset first and shows
  `raw + offset = result`, so a +1 calibration on a 73° probe correctly previews 73 + 1 = 74. This
  is a display-only fix — the offset written to the controller was always correct. Affects the air
  and soil calibration rows (dashboard card **1.2.1**).

## 4.3.0 — Manage your Spider Farmer account from Home Assistant

### Added
- **Sign in with your account password.** The **Spider Farmer account** sign-in now has an optional
  **Password** field — enter it to sign in straight away, or leave it blank to get a one-time code by
  email as before.
- **Create a Spider Farmer account.** A new option creates an account with an email and password
  (Spider Farmer emails a verification code), the same sign-up the app does. The new account starts
  with no devices — you still add devices in the Spider Farmer app.
- **Change your account password.** Enter the account email, its current password, and a new one.
- **Reset a forgotten password.** Enter the account email, get a reset code by email, and set a new
  password.

All four live under **Settings → Devices & services → Spider Farmer Bridge → Configure**, are limited
to Home Assistant administrators, and your password is only ever used for that single request — it is
never stored in Home Assistant or written to the log.

### Changed
- **Minimum Home Assistant is now 2025.1.** That's the oldest version the integration is tested
  against, so HACS will offer updates only on Home Assistant 2025.1 or newer.

## 4.2.0 — Import planting profiles from your Spider Farmer account

### Added
- **Import your Spider Farmer planting profiles.** While signed in to your Spider Farmer account,
  you can pull the planting profiles saved in the Spider Farmer app — your own saved profiles and
  Spider Farmer's built-in presets — and apply one to a controller as a grow plan.
  - In the dashboard card, open a controller's **Planting Plan → From template**: a new
    **"From your Spider Farmer account"** section lists your profiles, and **Use** writes the chosen
    profile to the controller. The section is shown only to Home Assistant administrators with an
    account signed in.
  - Two services back it: **`sf.list_cloud_profiles`** (your saved profiles plus the presets) and
    **`sf.import_cloud_profile`** (writes a chosen profile to a controller). Both are admin-only.
  - Imported plans are written **stopped**, so nothing starts running unexpectedly — review and
    start them from the card as usual.

### Changed
- The firmware **Update** entity is now created only while a Spider Farmer account is signed in (it
  previously always existed and sat empty). It appears on sign-in and is removed on sign-out, so
  setups without a cloud account get no unused entity.

### Security
- Spider Farmer account credentials stay in the integration's protected config entry, are never
  logged, and are redacted from diagnostics. Both configuring the account and using the cloud
  services are restricted to Home Assistant administrators.

Requires a Spider Farmer account that signs in with email + one-time code. Accounts that use
"Sign in with Google" cannot be used (that sign-in is tied to the Spider Farmer app).

## 4.1.1 — Firmware update checks

### Added
- **Firmware update checks for your controllers.** While signed in to your Spider Farmer account,
  the integration asks the cloud whether newer firmware is available for each controller and
  exposes it as a standard Home Assistant **Update** entity (shown under Settings → Updates and on
  the device page). The installed version is read from the controller itself; the latest version
  comes from the cloud. It is report-only — it tells you an update exists but never downloads or
  flashes it; use the Spider Farmer app to install. Without an account signed in, the entity simply
  stays unknown. Built from the app's own update endpoint (dua/getDeviceUpInfo).

### Security
- Diagnostics now redact all stored cloud-account credentials (token, MQTT user/password, account
  id and nickname), so a diagnostics download no longer exposes them.

## 4.1.0 — Spider Farmer account: pull your app outlet names

### Added
- **Sign in to your Spider Farmer account (Options → Spider Farmer account) to pull your app's
  outlet names into Home Assistant.** Enter your account email, Spider Farmer emails a one-time
  code, and once you're signed in the integration reads the custom outlet names you set in the app
  and applies them to your outlet switches. A name you've set yourself in Home Assistant always
  wins — the cloud only names an outlet you haven't named, only updates a name it set itself
  before, and reverts its own names if you sign out. Works across the AC-strip controllers
  (AC5 / AC10 / single-outlet): the per-model type is taken from the model's outlet count, and
  names are only applied where your account actually returns them. Adapted from @meltzow's cloud
  prototype. **Cloud sign-in supports Spider Farmer accounts only (email + one-time login code);
  accounts that use "Sign in with Google" are not supported** — that sign-in is bound to the
  Spider Farmer app and can't be done from Home Assistant.

## 4.0.5 — Grow-plan night-flash fix

### Fixed
- **Grow plans no longer flash the lights at night.** While a plan was running, every light
  config edit (mode, schedule, brightness) was written as the *whole* plan, and the controller
  re-applied the plan on each write — both lights restarted from their 11% dimming minimum for
  ~40 s and a light that should have been dark switched on for a moment. Because the mode reads
  "PPFD - Plan" while a plan runs, an automation that keeps a light in "Time Slot" never saw its
  value stick and re-sent it every minute, firing this repeatedly (one real DP1-in-flower setup
  logged ~12 night-time flashes over ten days). A plan light edit whose result equals the running
  plan is now a no-op instead of a plan write, so real changes still apply but redundant resends
  stop. Thanks to @peterwiki13 (#40).

### Documentation
- **New connection method — Option D: AdGuard Home DNS rewrite.** Documents using the AdGuard
  Home add-on's DNS rewrite plus the router's DHCP DNS to point controllers at the local proxy —
  for ISP routers that can't do NAT or per-host DNS overrides. Requires the proxy on `8883` (no
  Mosquitto broker add-on). Thanks to @zdaddy612 (#42).

## 4.0.4 — Hotspot add-on: DOCKER-USER watchdog storm fixed

### Fixed
- **Bundled Spider Farmer Hotspot add-on updated to 0.8.12.** The add-on's nftables watchdog
  tested whether its rules were still present with `nft list chain ... | grep -q`. Under
  `set -o pipefail`, `grep -q` exiting on its first match closes the pipe, `nft` takes SIGPIPE,
  and the pipeline returns 141 — which the add-on read as "rule missing". Because the
  forward-ACCEPT rules are inserted at the **head** of `DOCKER-USER`, the match was always the
  first line, so the check misfired on nearly every ~20 s pass: the rules were re-inserted
  continuously and the `DOCKER-USER` chain grew without bound (one report reached 2044 rules in
  ~10 h). The checks now capture the chain listing and substring-match it (a `chain_has` helper),
  so they are reliable at any chain length — the rules are inserted once and the watchdog stays
  quiet while they are present. The spurious `/proc/sys/net/ipv4/ip_forward: Read-only file
  system` log line is gone too. Update the add-on from the Supervisor (Add-on → Changelog).
  Thanks to @Le-NooNz (#41).

## 4.0.3 — Blueprints install from the integration only (no GitHub re-import)

### Fixed
- **Bundled blueprints no longer advertise a GitHub `source_url`.** Both *Smart Irrigation*
  and *Grow Alerts* carried a `source_url` pointing at the file on GitHub `main`, so Home
  Assistant (and Spook's "blueprint update available") offered to re-import them from
  GitHub — even reporting an "update" when the copy you had installed was actually *newer*
  than `main`. The integration is the only source: it installs and updates these blueprints
  itself (an edited copy is still left untouched), so the `source_url` is dropped and the
  GitHub update prompt goes away.

## 4.0.2 — Time-lapse capture-window card control & Smart Irrigation safety fixes

### Added
- **Capture window control on the time-lapse card.** The **All / Daytime only / Night only**
  choice (added in 4.0.1 as the `capture_window` field of `sf.timelapse_configure`) is now in the
  card's ⚙ settings, translated in all six languages, so it can be set from the dashboard without
  calling the action.

### Fixed
- **A pump could be left running.** If the irrigation automation was reloaded, edited or
  switched off while a pulse was running, the run was cancelled with the pump ON, and nothing
  switched it off until Home Assistant restarted. A stuck-pump guard (checked every minute,
  new *Safety → Stuck-pump guard — margin*, default 1 min, 0 = off) now switches it off and
  notifies a problem when the pump has been ON longer than the longest pulse / fixed run time
  plus the margin while no watering is running. It never cuts a pulse of its own (`mode: single`
  drops the check while a watering runs).
- **"Relative to the lights" with long photoperiods.** The window was computed in a fixed
  \[-6 h, +18 h) range around lights-on, so with lights on more than 18 h (20/4, 23/1) the
  window closed early, and with the same start and stop time (24/0) it never opened. It now
  works for any photoperiod; the same start and stop time is read as lights on all day.

### Changed
- **Last check right before the first pulse.** After the confirmation (and any wait for the
  window) the probe is checked again: unavailable / out of range / stale → no watering and a
  problem notification; above the start level right then (a spike) → it waits up to the spike
  tolerance (min. 1 min) and only waters if it drops back below.
- **Light mode aware window (optional).** New inputs *Lights — mode entity* and *PPFD start /
  stop entity*: when the light's mode reads "PPFD" the window follows the PPFD schedule,
  otherwise the Time Slot one — so it keeps working if the mode changes (e.g. by itself after a
  power cut).
- **Blueprint installer:** each bundled blueprint is now checked only against its own list of
  shipped versions (`SHIPPED_IRRIGATION` for Smart Irrigation, starting with 4.0.0), so an
  unedited 4.0.0 copy is still updated when `.installed.json` is lost.

## 4.0.1 — Time-lapse day/night capture window

### Added
- **Time-lapse day/night capture window.** Each time-lapse can now capture **all** the time
  (around the clock, the default and unchanged behaviour), **daytime only** (while the lights are
  on), or **night only** (while the lights are off). Day vs. night follows the daytime schedule of
  the panel chosen for the env overlay (*Read env from panel*); with no panel set it keeps
  capturing around the clock, so an existing time-lapse is never affected. Set it with the
  `capture_window` field of the `sf.timelapse_configure` action, and the time-lapse status sensor
  reports the current `capture_window` and whether the `window_open`.

## 4.0.0 — Modular rewrite: new architecture, multilingual cards, and fixes

The integration has been rebuilt from the ground up on a modular architecture. It is a
drop-in update — same entities, same cards, same configuration — and the Marketplace / HACS
updates it in place; no reconfiguration is needed. This release also folds in the calibration,
plan-light, card and time-display work that followed the rewrite.

### Added
- **Full translations for Spanish, French, Italian and Polish**, alongside the existing English
  and German, across the integration and all of its cards.
- **Live calibration preview.** Soil and air calibration now show the live value as
  `base + calibration = actual` — each input shows the sensor's current raw reading, your
  offset, and the resulting (alarm-coloured) value, so you can see an offset's effect before
  saving. Covers air (temperature, humidity, PPFD, CO₂) and each soil probe (temperature,
  moisture, EC).
- **12-hour (AM/PM) time option.** A toggle in the AI card's settings; AI and time-lapse
  timestamps and the "first frame at …" countdown follow it (the tent card drives it when the
  card is shown as an embedded tab).
- **Manual control can opt a light out of a running plan.** Switching a plan-controlled light to
  Manual — or changing its brightness from an automation or a card tile — releases it from the
  plan (its PPFD settings are kept), so manual control sticks until you put it back on the plan.
- **Smart Irrigation blueprint.** A second self-installing automation blueprint, **Spider
  Farmer - Smart Irrigation**, waters one pot from its soil-moisture probe when it is confirmed
  dry and inside a watering window (any time, fixed hours, while a light is on, or relative to
  the Spider Farmer light schedule). Two modes — **pulse to a target %** or a **fixed run time,
  then settle** (for probes that lag the actual watering) — with optional tank recirculation and
  safety guards (pulse cap, no-response stop, cool-down, stale-probe guard, pumps off on
  restart). Based on peterwiki13's PR #35, with the fixed-run-time mode added.

### Changed
- **Re-architected into a modular layout** (`core/`, `features/` and `ha/` packages, and a
  modular card source) replacing the flat pre-4.x monolith — a cleaner, better-tested foundation
  with no change to behaviour.
- **One-time cleanup of the pre-4.x layout.** Because the Marketplace / HACS updates in place and
  does not delete files removed between versions, setup sweeps the old flat monolith modules and
  the `proxy/` package the modular layout replaced (best-effort; a no-op on a fresh install).
- Calibration rows head each soil probe by its renamed sensor's friendly name (e.g. "Soil-BR"),
  with a smaller live-reading font.

### Fixed
- **Plan light: no more empty "no light adaptor" box.** Moving a Manual light into the plan left
  it at modeType 12 with its PPFD period disabled (no active period); the plan now maps
  "PPFD - Plan" / "Planting Plan" to PPFD and re-asserts the "only the matching period is
  enabled" invariant.
- **AI heat-model header** now drops its n / R² / drift line to its own full-width second line
  (left-aligned, chevron pinned top-right) when expanded, instead of drifting and clipping.
- **Run Mode dropdown** (Fan/Blower panel) no longer clips "Temperature & Humidity" — it sizes
  to the full label and shrinks gracefully on a narrow card.

## 3.20.53.2 — Fix: the heat model now reaches the AI card

### Fixed
- **The adaptive-climate heat model (`thermal`) and the per-metric confidence breakdown
  (`confidence_parts`) now appear on `sensor.sf_<panel>_ai_confidence`.** They were computed
  and published, but the sensor rebuilt its attributes from an allowlist that didn't include
  the two new keys, so they were silently dropped and the AI card's Heat-model section never
  showed. Both are now exposed (and, like the model summary, kept out of the recorder and
  restored across a restart).

## 3.20.53.1 — Adaptive climate: two-store heat model + capture/store data-quality fixes

### Added
- **Physics heat model for temperature (adaptive climate).** A two-store (air + mass)
  thermal model of the whole tent is learned from the durable store and published on
  `sensor.sf_<panel>_ai_confidence` as a new **`thermal`** attribute: envelope heat
  loss, fast/slow response time constants, each input's steady-state temperature effect,
  a short-horizon forecast with a skill score, and the projected end-of-dark-period
  temperature with vs. without the heater. Observe-only — it never actuates anything,
  and it refits at most hourly, off the event loop.
- The learning confidence now takes the **better of the rate model and the heat model
  for temperature** (best predictor wins), aggregated with the existing weakest-link
  blend, so a trained heat model can raise temperature confidence. The per-metric
  sources are published as a new **`confidence_parts`** attribute. Other metrics, and
  panels without the durable store, are unaffected.

### Fixed — adaptive climate data quality
- **Display-unit scaling no longer compounds across refits.** The cached step-response
  change was aliased and re-scaled every pass (a °F runaway); it is now copied before
  scaling.
- **Unknown / unavailable devices pause capture instead of reading as "off".** An
  offline accessory is held — not forced to 0 — for up to ~65 min, then dropped, so a
  brief dropout can't teach the model a false "device off".
- **Stale on-disk model files are removed on startup** (superseded `sf_ai_model_*`).
- **Reloaded learning profiles are re-timed into the recent window**, so an old
  profile's timestamps can't fall outside the analysis window after a load.

## 3.20.53 — Grow Alerts: "Device to notify" + browser / notify-entity targets

### Added
- **Two more notify channels on the Grow Alerts blueprint.** A free-text
  **"Browser / other notify service"** (point it at `notify.html5`, browser_mod, Telegram,
  Alexa, or any `notify.*` service) and a dropdown of **notify entities** to also message.
  Both run in the blueprint's isolated notify run (with `continue_on_error`), so a missing
  or mistyped service can't stop the other channels or the repeats.

### Changed
- The mobile notify picker reads **"Device to notify"** (any Companion-app device), not
  "Phone". Re-applied on top of the 3.20.52 review fixes.

## 3.20.52 — Review fixes: Grow Alerts, adaptive climate, cards, German

A review of everything since 3.19.425 before the 3.20 release. Every fix has a
regression test that fails on 3.20.51 and passes now (suite: 480 → 556 tests).

### Fixed — Grow Alerts blueprint
- **No alert was ever sent with the default settings.** `renotify_after.days | int(0)`
  raised on the duration selector's value (it has no `days`), so every run stopped at
  "Error rendering variables". Durations now also accept "HH:MM:SS" or plain seconds.
- **The day/night settle time dropped alerts instead of delaying them.** A crossing inside
  the settle window is now held until it ends and alerts if still out of range.
- **Readings already out of range now alert:** on Home Assistant start, when this
  automation is created or edited, when a day/night change moves the limit past the
  reading, and for a leak sensor that is already wet.
- **Repeats re-read the value and the day/night limit** and stop as soon as the reading is
  back in range, so flapping readings can't stack repeat loops (`max` 100, overflow logged).
- **Night limits fall back to the day limits** when left unset — setting a day sensor no
  longer removes all night protection.
- **Controller alarms are relayed from the integration's `sf_alarm` event** (once per new
  log entry): no fake "Device: alarm" when the sensor goes unavailable, no re-sent old
  alarms after a reload or backfill, and two alarms in one frame are both relayed. A clear
  ("Restoring normal") is sorted under the type of the alarm it clears.
- **Notification channels are independent:** a deleted phone or a missing notify service
  no longer stops TTS, the extra actions or the repeats. The phone's notify service is
  named exactly as Home Assistant names it.
- **Temperature, humidity and VPD sensors are optional**, so leak-, soil- or alarm-only
  automations work.
- "Device can't keep up" uses the day or night limit, needs the switch still on and names it.
- Soil EC limits step in 0.01 mS/cm; `source_url` points at the blueprint file, so
  "Re-import blueprint" works.

### Fixed — blueprint installer
- **An edited blueprint is no longer overwritten on every start.** The installer records
  the checksum of what it wrote and only replaces an unchanged copy (unedited 3.20.49–51
  copies are recognised); an edited one is kept and logged once. Writes are atomic.

### Fixed — adaptive climate (AI)
- **Store off: each 15-s pass re-read 10 days of recorder history and rebuilt it in
  quadratic time** (2–22 s of CPU per pass, blocking the event loop). The history is now
  forward-filled in linear time and only new rows are read each pass: 0.04–0.06 s.
- **Store on: cost grew with the store.** The fit now works on additive statistics — on
  "Slow" the settled part is folded in once, so a pass takes ~1 ms instead of 4 s for a
  year of data (618 → 20 MB peak memory), with identical results. The store table is
  keyed (WITHOUT ROWID), ~40 % smaller; existing stores are migrated once on open.
- **Event-driven capture biased the learned gains towards zero** when the sensor is noisy:
  each interval is now weighted by its duration (blower gain at 0.05° noise: −0.00058 →
  −0.00097 against a true −0.00100). Evenly spaced data gives exactly the old result.
- **With device control off, every options write (card settings, PPFD auto-save) reloaded
  the whole integration** and dropped the controller connections. Setup and the options
  listener now use the same AI settings; saving a zone reloads once, not twice; a store
  that fails to open no longer causes a reload loop.
- **The AI sensor wrote ~3 KB to the recorder every 15 s (~17 MB/day).** It now publishes
  only real changes and keeps the model attributes out of the recorder. The unused
  `.storage/sf_ai_model_*` files are no longer written. After a restart the sensor comes
  back with its value instead of unknown.
- **The SQLite store is thread-safe** (one lock, explicit transactions); profile save,
  load, clean and capture can no longer collide.
- **Learning profiles** are saved to/loaded into the panel shown on the card (before:
  the first slot, possibly a light); loading twice no longer duplicates rows, and the
  retention purge keeps profile data. The purge also runs shortly after setup.
- Forced passes (clean, profile actions) wait for a running pass instead of overlapping.
- Grow lights on outlets or external entities (role "light") get the day/night split.
- Temperatures are stored and learned in °C and shown in the display unit; `nan`/`inf`
  states count as missing; the "enough data" bar counts covered time, not rows.
- `numpy` is declared in the manifest requirements.

### Fixed — cards
- **S-Station "Device Type" could not be changed in German** (the translated label was sent
  as the value; a "Light Env" socket was left half-changed). Apply now resolves the type
  before writing anything.
- PPFD: dragging a plant enables Apply and Discard undoes it; calibration applies to the
  3D labels and heat map; the 3D view works again after a tab switch or HA view
  navigation; listeners and GPU objects are released; the plant map follows the pointer
  exactly; leaving Grid clamps to 12 plants.
- Climate AI: profiles and settings stay on the shown panel (no staged settings carried to
  another panel); a panel without a learning sensor says so instead of showing another
  panel's data; the cards follow the HA language.
- Performance: the Spider card no longer re-renders on every Home Assistant state change
  while the PPFD or Climate AI tab is open, and the AI card caches its sensor scan
  (~7.5 ms → 0.4 ms per unrelated update at 3,000 entities).

### Changed — translations
- All remaining raw English card texts are translatable; German is complete again, uses
  one term for the learning confidence ("Lernsicherheit"), and a few wordings are fixed.
- The calibration reference is stored neutrally (source + distance) instead of display text.
- New tests catch translated text used as a data value and dynamic labels without a
  translation.

### Notes
- Behaviour changes: Grow Alerts adds `homeassistant: min_version: 2024.10.0` (its trigger
  syntax already needed it) and uses two internal events (`sf_grow_alerts_recheck`,
  `sf_grow_alerts_phone`); a night limit left at its default now means "use the day limit".
- AI: learned gains/R² on event-driven stores change because of the weighting; the
  temperature capture threshold is 0.083 °C (0.15 °F) for everyone; stores are migrated
  once (°F → °C if HA displays °F).

## 3.20.51 — Grow Alerts blueprint: day/night air limits, phone picker, per-type alarms

### Added
- **Separate day & night limits for air (temp / humidity / VPD).** Each now has Day high/low
  and optional Night high/low, with a "day / lights-on sensor" input (e.g.
  `binary_sensor.sf_<panel>_daytime_schedule`) that switches which applies. Leave the day
  sensor empty and the day limits apply around the clock (unchanged behaviour). A
  "settle time after day↔night change" input pauses air alerts briefly after the lights flip,
  so a still-cooling tent doesn't throw a false "too hot at night" — and because alerts fire
  on threshold *crossings*, a reading that's merely still-high at lights-off won't re-alert.

### Changed
- **Phone is now a dropdown.** The mobile notify input is a device picker (your Companion-app
  phones/tablets) instead of a typed service name; the blueprint derives the notify service
  from the picked device. The rich high-priority payload is unchanged.
- **Controller alarms are now a per-type pick-list.** Instead of "Faults only / All", tick the
  exact alarm types to relay — Tank/water, Device offline, Light-temperature, Above/below
  threshold, Other faults — defaulting to the hardware faults.

## 3.20.50 — "Grow Alerts" blueprint now auto-installs

### Changed
- **The Grow Alerts blueprint installs itself.** Home Assistant doesn't read blueprints
  bundled inside a custom integration, so on startup the integration now copies the blueprint
  into `config/blueprints/automation/spider_farmer/grow_alerts.yaml` — after installing or
  updating the integration and restarting, it's already there under Settings → Automations →
  Blueprints, with no manual import. The copy is best-effort and runs in an executor (never
  blocks setup); it writes only when the file is missing or when its own managed copy changed,
  so your automations and any edits are never overwritten. The blueprint now ships inside the
  integration at `custom_components/sf/blueprints/grow_alerts.yaml` (manual-import URL updated
  in the README).

## 3.20.49 — "Grow Alerts" automation blueprint

### Added
- **A ready-made alerts blueprint — "Spider Farmer - Grow Alerts".** One blueprint turns the
  bridge's sensors into grow-room alerts with no YAML: air temperature / humidity / VPD
  (high & low), soil moisture / temperature / EC (high & low) across any number of probes,
  "device can't keep up" for the humidifier / dehumidifier / heater, third-party water-leak
  sensors (any brand), and a relay of the controller's own alarm log (tank full, tank empty,
  device offline, light-temp, heater faults). Each alert has a sustained-for delay (minutes
  and seconds), optional re-notify interval, and notifies by any mix of persistent
  notification, mobile-app service, spoken TTS, and an extra-actions slot. Ships at
  `blueprints/automation/spider_farmer/grow_alerts.yaml`; see the README for the import URL.

## 3.20.48 — CI: green, focused security scan + small lint cleanups

### Changed
- **The Python scan workflow is now a focused, passing gate.** CodeQL is left to GitHub's
  built-in default setup (a workflow-based CodeQL run can't upload alongside it), so the
  workflow's own CodeQL job was removed. Ruff is scoped to real-bug and security rules
  (`F`, `B`, `S`/Bandit, `ASYNC`) via a new `ruff.toml`; cosmetic line-length/style noise is
  not enforced here. Intentional patterns are documented, not silenced blindly: the MITM
  proxy binding `0.0.0.0` and the add-on's system `subprocess` calls are justified, and the
  async blocking-I/O rules stay fully enforced on the integration (only `tests/` is exempt,
  since tests don't run on the HA event loop).

### Fixed
- **Small lint cleanups surfaced by the scan.** Removed unused imports and dead locals;
  de-duplicated a truthy-value set (`{1, True, …}` → `{1, …}`); made a `zip()` explicit with
  `strict=False`; and moved a post-export file-exists check off the event loop into the
  executor, matching the rest of the time-lapse module. No behaviour change.

## 3.20.47 — Overview AI tile: Day/Night confidence + forecast at a glance

### Changed
- **The Overview "Learning" tile now shows the forecast test and the day/night split.** Expanding
  the tile lays each metric (Temperature / Humidity / VPD) out in a grid with its **Overall**,
  **Day** and **Night** confidence in centred columns, and a green **✓ forecast** / red
  **✕ forecast** chip in front of the Overall value so you can see at a glance whether each
  metric is beating "assume no change". A compact `forecast ✓✕✕` summary also appears on the
  collapsed tile face. No change to the underlying learning or confidence maths.

### Added
- **CI: weekly security scan.** A GitHub Actions workflow (`code-scan.yml`) runs CodeQL
  (`security-extended`) and Ruff with the Bandit (`S`) and async rule sets on pushes, PRs and a
  weekly schedule.

## 3.20.46 — AI card: physically-impossible gains drawn neutral

### Fixed
- **A device never shows an impossible effect as a direction.** When a device's learned gain
  points a way it physically can't (a light or heater "cooling", a dehumidifier "adding"
  moisture, a humidifier or heater "raising" humidity), the bar is now drawn neutral — the
  number is still printed, so nothing is hidden, but noise at low confidence can't look like a
  real effect. Devices whose direction genuinely depends on conditions (blower, fan) and VPD
  are left unconstrained. The underlying fit is unchanged.

## 3.20.45 — AI card: readable response-model rows; blower shows its real effect

### Fixed
- **Response-model rows line up.** The per-metric rows (Temperature / Humidity / VPD) now sit
  on one line with the expand chevron on the right, like each other — the longest name no
  longer wraps the chevron to its own line.
- **Negligible gains read as neutral.** A device whose learned effect rounds to 0.000 (and a
  cross-coupling cell that rounds to 0.00) now shows a plain centre line / no tint instead of
  a faint warm/cool bar, so noise-level values can't look like a real direction.
- **Blower shows its real effect.** The blower cools by pulling cooler/drier intake air, which
  the model stores as the ventilation term — so its per-device gain was ~0.000. The Blower row
  now shows its true effect (residual + ventilation at the current intake/tent gap, e.g. a
  cooling value), and the separate **Intake · blower** detail row stays.

### Changed
- README: AI Climate Stats section gains a 3-wide screenshot gallery and a note explaining the
  63 % settling point.

## 3.20.44 — VPD settings persist; AI "days" stat matches Settings

### Fixed
- **VPD-tab settings are now remembered.** The growth-stage pick (Propagation / Vegetative /
  Flowering / Custom), the Grid/Trend view, the Highlight toggle, the custom VPD range, and
  the target-source choice now persist server-side and come back after a reload (previously
  they reset to the defaults every time).
- **AI card "days" stat matches the Settings tab.** The Overview now shows the real captured
  span (e.g. 3.5 days) instead of a rounded whole number, and the label reads "days".

## 3.20.43 — PPFD & Climate AI as tabs in the main card; AI Overview tile

### Added
- **PPFD and Climate AI tabs in the main card.** Two new toggles in the card's Settings —
  **Show PPFD tab** and **Show Climate AI tab** — add the 3D PPFD visualizer and the
  adaptive-climate learning view as tabs on the panel's own card, each auto-bound to that
  panel (no separate card to configure). The standalone `custom:ppfd-3d-card` and
  `custom:spider-ai-card` are unchanged for anyone who wants separate cards.
- **Climate AI Overview tile.** A **Show Climate AI tile** toggle adds a learning-confidence
  tile to the Overview. Tap it to expand a quick per-metric summary (temperature, humidity,
  VPD — each with its confidence % and forecast-test result) inline, or open the full
  Climate AI view.
- **Calibrate the PPFD card from the panel's own PPFD sensor.** When the panel reports a
  PPFD sensor, the PPFD calibration section shows a **Calibrate from panel sensor** button
  (with the live reading) — one tap scales the visualizer to the real sensor at the current
  height and brightness, no handheld meter needed. The 12 in / 24 in meter entry remains as
  a fallback.

## 3.20.42 — PPFD plant placement + meter calibration; photoperiod follows the light's mode

### Added
- **PPFD card — plant placement.** Choose how plants sit in the tent: **Row**, **Grid**
  (rows × columns), **Perimeter**, or **Custom** (drag each plant on a top-down map). The
  3D view and the canopy numbers follow the real positions.
- **PPFD card — position-aware light.** The canopy PPFD is now estimated at each plant's
  distance from the centre (bright in the middle, dimmer toward the edges) using the
  fixture's published centre / average / edge values, so where you place plants changes the
  reported average and range.
- **PPFD card — meter calibration.** If you own a PPFD/quantum meter, take a reading at
  **12 in** and/or **24 in** at full brightness and the card rescales to match your room
  (keeping the fixture's falloff with height). One reading gives a single-point scale, two
  give a least-squares fit. Shows the factor and the distance(s) it was set at.

### Fixed
- **PPFD card photoperiod now follows the light's active mode.** It reads the Time-Slot
  schedule when the light is in Time Slot mode and the PPFD window when it's in PPFD mode
  (previously it always used the PPFD window, so changing the Time-Slot schedule didn't move
  the card).

### Changed
- Every PPFD card setting commits through the shared **Apply/Discard** bar; only the
  **Calibrate**/**Reset** actions apply immediately.
- Removed the redundant "refits continuously" subtitle under the AI card's "Updating live".
- README badges: the integration-main, dashboard-card and hotspot add-on badges now show a
  **v** prefix to match the release badge.

## 3.20.41 — Linked-device grouping removed; every device learned separately

### Changed
- **Devices are learned separately again — no grouping.** 3.20.39 started fitting devices
  that switch together (for example the small 1 L humidifier and the external one, or two
  light groups) as a single combined effect, which made both show the same value as if
  they did equal work. That wasn't right — the small humidifier contributes less than the
  external one, and the lights differ too. Each device now gets its own learned value in
  the response models, the switch-on response and the cross-coupling grid, as it did before
  3.20.39. The forecast self-test and switch-on response are unchanged.

## 3.20.40 — Linked devices shown separately on the card

### Changed
- **Linked devices now appear as separate rows on the AI card.** The learning still fits
  devices that always switch together (for example the humidifier and its outlet-driven
  partner) as one combined effect — their individual effects can't be told apart — but the
  card no longer merges them into a single "A + B" row. Each device is listed on its own
  row with that shared value and a small link icon, in the response models, the switch-on
  response and the cross-coupling grid. The underlying learning is unchanged.

## 3.20.39 — AI learning: linked devices, switch-on response, forecast test

### Added
- **Linked devices are learned as one.** Devices that almost always switch on and off
  together (for example a small humidifier and an outlet-driven humidifier run by the same
  automation) can't be told apart from the data, so the learning now detects them and
  fits their combined effect as one group. The card shows them as "Device A + Device B".
- **Switch-on response.** For each device the learning measures what actually happens
  after it switches on: how much the reading changes, how long before it starts to move,
  and when it reaches 63 % of the change. The card shows this under each response model.
- **Forecast test.** The learning now checks itself: it holds back the most recent data,
  replays it 15 minutes ahead with the learned model and compares the result with simply
  assuming nothing changes. Each model shows passed, failed or pending (under 6 hours of
  data). While a model fails, its learning % is halved, so the gauge only climbs when the
  model can really predict.
- The learning now also records each built-in accessory's current mode alongside its data,
  in preparation for climate control.
- The README now shows two integration badges: **integration release** (the latest
  published GitHub release, what HACS installs) and **integration main** (the version
  currently committed on `main`, in development).

### Notes
- Expect the learning % to drop after updating while the forecast test fails. That is the
  honest result: the long-term fit explains the averages well, but SF's own Environment
  modes react to the readings, which makes short-term prediction harder. It recovers as the
  model gets more varied data.

## 3.20.38 — AI Climate Stats card + always-live learning

### Added
- **AI Climate Stats card is now part of the dashboard cards.** The adaptive-climate card
  (learning confidence, day/night models, per-metric response models with the intake-air
  ventilation term, the cross-coupling grid, intake-vs-tent comparison, live capture
  stats, learning speed, device roles, intake sensors and saved learning profiles) ships
  in the main card bundle as **Spider AI Climate Stats** (`custom:spider-ai-card`), with a
  visual editor. It follows your Home Assistant language, German included. Settings you
  made on the test version of the card carry over automatically.

### Changed
- **Adaptive-climate learning is always live.** The models re-fit about every 15 seconds,
  so confidence, the response models and the capture stats track new data almost
  immediately. The **Re-fit cadence** setting has been removed (there's nothing to tune),
  and the card shows "Updating live" instead of a countdown.

### Fixed
- The **Adaptive climate (AI)** option in the integration settings no longer says it
  requires device control or learns from Home Assistant history. It doesn't need device
  control (it only observes), and it learns from live capture.

## 3.20.37

### Added
- **Translatable everywhere, German included.** Everything the integration and the
  cards show can now be translated; a new language is one file each. German is complete.
  - **Integration:** entity names, the Environment device name, the setup dialog, all
    options pages (including the options menu and the Light 1 / Light 2 / Fan accessory
    labels), the 18 services and their fields, and the error messages come from
    `translations/<lang>.json`. Entity names follow Home Assistant's language
    (Settings → System → General); **entity IDs, history and automations are unchanged**,
    and in English every name is exactly what it was (a test checks all 660+ possible
    entities). Names with numbers ("Outlet 3", "Light 1") need HA 2024.2+; older cores
    keep the English name.
  - **Cards:** every text in all four cards and their editors goes through a small
    translation helper keyed by the English text (`card-src/src/i18n.ts`); tables live in
    `card-src/src/translations/`. The cards follow the user's HA language. Device values
    (modes like "Manual" / "Time Slot") are translated only for display — what the card
    sends to the controller is unchanged.
  - **Time-lapse overlay:** the burned-in words (RH, Day) follow HA's language and match
    the card's live overlay.
  - **Adaptive climate:** the AI Confidence sensor, the five `ai_*` services, the AI
    options (learning, training store, retention, zones) and the zone list's labels are
    translatable too, German included.
  - New tests keep it complete: every translation has the English keys and placeholders,
    every card text has an entry in every card table, and English names stay identical.
- Card picker entries show their name and description in the frontend's language.

## 3.20.36 — Adaptive climate: intake-air (ventilation) term

### Added
- **The model now learns how the blower's effect scales with the intake air.** When an
  intake reference (lung-room / outside temp & humidity) is configured, the fit adds a
  ventilation term — `blower × (intake − tent)` — for temperature and humidity. So instead
  of one flat blower gain, it separates the blower's constant effect from its air-exchange
  effect, which is what actually matters in a small tent: pulling in cold, dry winter air
  cools and dries far faster than mild air. The learned exchange rate shows on the AI card
  under each metric ("Intake · blower"). It activates once enough aligned intake data has
  been captured; with no intake reference, nothing changes.

### Fixed
- **"Clean learning data" now updates the card immediately.** The wipe always took effect
  right away in the store, but with a throttled Re-fit cadence the card kept showing the old
  sample count and history span until the next scheduled fit (up to your cadence later) — so
  it looked like the reset hadn't worked or had re-imported history. Clean (and loading,
  saving or deleting a profile) now forces an immediate re-fit and re-publish, so the numbers
  update at once. No data behaviour changed: clean still only wipes, and the *only* thing that
  pre-populates the store is loading a saved profile — there is no history backfill on reset.

## 3.20.34 — Adaptive climate: live updates + clean = start over

### Changed
- **The models now update live.** The OLS fit is cheap, so adaptive climate re-fits
  continuously (~15 s) by default instead of on a 3-hour timer — confidence, the per-metric
  models and the capture-rate readout all track new data almost immediately. The AI card
  shows "Updating live". You can still throttle it to a fixed interval from the card's
  **Re-fit cadence** (now defaulting to **Live**) to cut Home Assistant recorder writes if
  you don't need it live.
- **"Clean learning data" now starts over.** It wipes all captured learning data and begins
  fresh from live capture, instead of only trimming imported history. **Saved learning
  profiles are kept** (stored separately) and can be reloaded afterwards. The confirmation
  spells out that it can't be undone.
- The capture-rate readout is now a live rolling rate (last 5 min, shown as rows/hr) rather
  than a lifetime average.

### Removed
- The **"Run learning now"** button on the AI card — redundant now that learning runs live.

### Notes
- Live re-fitting increases recorder write volume for the AI confidence sensors; pick a
  Re-fit cadence interval if you'd rather keep that down.

## 3.20.33 — Adaptive climate: live capture-rate readout

### Added
- **Capture rate** on the AI Stats card's store status — the number of snapshots stored in
  the last hour (rows/hr), so you can see event-driven capture working: it climbs while the
  tent is actively swinging and reads `0/hr (steady)` when nothing's moving and the store is
  idling. Confirms at a glance that the store is densifying during transients.

## 3.20.32 — Adaptive climate: event-driven capture (catches fast swings)

### Changed
- **Capture is now event-driven instead of fixed-interval.** A small tent swings in
  *seconds* (pulling cold, dry winter air into an 80 °F tent moves temperature and humidity
  fast), so a fixed 2-minute snapshot missed most of what a device actually did. Capture now
  stores a reading the moment a device switches on/off or the air actually moves — at the
  controller's own frame rate (~6 s, measured, the real sensor floor) — and goes quiet when
  the tent is steady. So fast transients are captured in full without piling up redundant
  rows, and there's **no capture-interval setting to tune** — it's automatic and the same for
  everyone. (The learning-speed levels still let you pick how much history the model fits.)
- Temperature denoising is now sized to the capture rate (a couple of frames) rather than a
  flat 5-minute window, so it removes sensor jitter **without** flattening the real
  seconds-scale swings in a small tent.

## 3.20.31 — Adaptive climate: 4 learning speeds + window-aware confidence

### Changed
- **Learning speed now has four levels** — Slow (all data, most stable), Medium (~7 days),
  Fast (~3 days), and **I Want It Now (~1 day)** for the quickest re-learn after a tent
  change. And the confidence gauge is now **window-aware**: each speed reaches full
  confidence when *its own* window fills (I Want It Now in ~a day, Slow in ~10 days),
  instead of a fast level being stuck low because it uses less data. So a faster level is a
  real "re-learn quickly" mode, not a permanently low gauge.

## 3.20.30 — Adaptive climate: no control needed + learning speed

### Changed
- **Adaptive climate no longer requires "device control" to turn on.** It's observe-only —
  it learns from your data and shows the models, it never actuates anything — so you can
  enable it on its own and watch the learned data without handing the integration control of
  your gear.

### Added
- **Learning speed (Slow / Medium / Fast)** on the AI Stats card. Slow (default) learns from
  all your data for the most stable model; Fast fits only recent data so the model re-learns
  quickly after a tent change (adding or removing a device) — switch to Fast after a change,
  then back to Slow once it settles. Keep the tent closed and unchanged while it learns.
- The AI Stats card's per-metric models are now collapsible, a learning-speed selector, and a
  note that a live intake reference is recommended for learning.

## 3.20.29 — Adaptive climate: saved learning profiles

### Added
- **Save and reuse learned data across grows.** You can now snapshot a grow's captured
  training data as a named "learning profile" and load it into a future grow with the same
  setup — so the new grow warm-starts from what the last one learned instead of starting from
  scratch. New services `sf.ai_save_profile`, `sf.ai_load_profile` (merge or replace), and
  `sf.ai_delete_profile`, plus a Learning Profiles section on the AI Stats card to save, list,
  load and delete them. Loading warns if the profile's device set differs from the current
  grow (so you don't apply a model that doesn't fit). Profiles are stored in the integration's
  own data folder (`/config/sf`), alongside the training store.

## 3.20.28 — Adaptive climate: clean keeps your captured data

### Changed
- **The learning-data cleanup now keeps the clean data you've already captured** instead of
  wiping everything. The action removes only the device-blind rows imported from Home
  Assistant history (the hourly, on/off-blind statistics backfill), identified by sample
  spacing, and leaves the dense, device-complete data the integration recorded live. So you
  don't lose the days you've already banked — confidence settles to the honest level of that
  clean data and climbs from there, rather than restarting from zero. The action is now
  "AI clean learning data (remove imported history)".

## 3.20.27 — Adaptive climate: learn from live capture only (no history import)

### Changed
- **Learning no longer imports any Home Assistant history — it trains only on the data the
  integration captures itself, live, from when adaptive climate was turned on.** HA history
  is a poor source for this: the recorder window is short (often only a couple of days), and
  on/off devices (heater, humidifier, dehumidifier, outlets) have no long-term statistics,
  so older imported samples are "device-blind" (the metric moves but every device reads off)
  and quietly bias the models. Seeding from the recorder/statistics is removed. Instead the
  durable store fills from the integration's own 2-minute capture of full device state, so
  every sample is clean and device-complete. Confidence starts near zero and climbs honestly
  as real data accumulates (~a week to a trustworthy number), rather than showing an inflated
  figure propped up by blind filler.
- The "Rebuild from HA history" action is now **"Reset AI learning (start fresh)"** — it
  clears the store so learning restarts cleanly from live capture. Run it once after updating
  to clear any blind data an earlier version imported.

## 3.20.26 — Adaptive climate: train on device-complete data only

### Changed
- **Learning no longer trains on "device-blind" history, which was quietly dragging the
  models down.** Seeding used to reach past the recorder's ~10-day window by importing
  older metric history from long-term statistics — but on/off devices (heater, humidifier,
  dehumidifier, outlets) have no statistics, so in that older stretch the metrics moved
  while every device read "off." The fit couldn't attribute those changes to anything and
  just soaked them into drift and noise, lowering R² (worst for humidity). Since ~10 days
  of 2-minute capture already maxes the confidence volume term, that older data added no
  benefit and only hurt. Seeding is now fine, device-complete history only; depth comes
  from the integration's own forward capture (which records full device state going
  forward). On a "Rebuild from HA history" the store also trims any device-blind rows an
  earlier seed left behind — keeping all device-complete data. Expect humidity R² (and the
  confidence gauge) to improve after a rebuild.

## 3.20.25 — Adaptive climate: temperature denoising

### Changed
- **Temperature learning is denoised, which roughly doubles its model quality.** The fit
  works on the rate of change, and the derivative of a slightly jittery sensor is mostly
  noise — which was capping the temperature model's R². It now runs the temperature signal
  and the device channels through the same short (±5 min) time-window average before
  fitting; smoothing both sides keeps the learned gains unbiased. Measured on live data,
  temperature R² went from ~0.14 to ~0.31. This lifts the temperature half of the learning
  confidence noticeably. Applied to temperature only: humidity responds in fast bursts, so
  the same smoothing would erase its signal — it (and VPD) are left untouched. The window
  is time-based, so it has no effect on the coarse hourly portion of the training store.

## 3.20.24 — Adaptive climate: confidence calibration + intake capture

### Changed
- **The "learning confidence" gauge is recalibrated so it reflects real progress.** It
  was pinned near the bottom because it scored fit quality against a perfect R² = 1.0 —
  which is physically impossible for a rate-of-change model of a noisy, living tent — and
  its data-volume half maxed out after just a few hours. It now scores volume against
  ~10 days of data and quality against an achievable good fit, so a well-trained model
  climbs toward 100% over roughly 7–12 days instead of sitting in the low teens. The
  gauge still needs both data and a real fit; it can't reach full on volume alone.

### Added
- **Optional intake-air capture.** When an intake (lung-room/outside) temp or humidity
  sensor is set on the AI Stats card, its readings are now recorded alongside each tent
  sample (as `ambient_*`). Current learning ignores them; this just accumulates aligned
  history so a future ventilation term can use it. No effect if no intake sensor is set.

## 3.20.23 — Adaptive climate: role-tagged Manual outlets

### Added
- **You can now teach the AI about a plug outlet that isn't in an SF environment mode** by
  tagging it with a role (Humidifier, Heater, Dehumidifier, Cooler, Light). This covers a
  grouped setup where the climate runs on AC power strips with no local temp/humidity
  sensor: SF's environment modes won't hold there, so the outlet runs in **Manual** (often
  driven by a Home Assistant automation). A tagged outlet joins the learning fit from its
  on/off switch, just like an environment-mode outlet, and shows on the card as e.g.
  "Outlet 3 · Humidifier". Outlets already in an SF environment mode are still detected
  automatically. Roles are assigned from the AI Stats card's Settings tab (Device roles),
  stored server-side so they persist across devices and reloads.

## 3.20.22 — Adaptive climate: reliable "next update" countdown

### Fixed
- **The AI Stats card's "Next update" countdown no longer sticks at "due now."** Each
  learning pass now stamps the AI confidence sensor with an explicit `last_fit` timestamp,
  and the card counts down from `last_fit + cadence` — so the timer resets right on the
  mark at every pass. Previously the card keyed off Home Assistant's `last_updated`, which
  HA only bumps when the state or attributes actually change; once a model settled, an
  identical re-fit left the timestamp stale and the countdown stuck at "due now" (most
  visible on the 5-minute cadence). The fresh `last_fit` each pass also guarantees the
  sensor's `last_updated` advances.

### Changed
- AI Stats card (dev preview): the "Next update" block is centered, and the "Per-Metric
  Response Models" heading is title-cased.

## 3.20.21 — Adaptive climate: re-fit cadence control

### Added
- **The AI Stats card's Settings tab has a "Re-fit cadence" dropdown** (5 / 15 / 30 / 60 min,
  2 h, 3 h) — how often the models recompute from stored data. A fixed 5-minute heartbeat
  only re-fits once the chosen interval has elapsed, so changing it takes effect without a
  reload. The Overview countdown reflects the chosen cadence. Faster just surfaces recent
  data sooner — accuracy still comes from data volume, and capture stays at 2 minutes.
- The zone composition line now sits above the "next update" line on the Overview.

## 3.20.20 — Adaptive climate: zone composition on the card

### Added
- **The AI Stats card's zone badge now shows which controllers a zone includes, with a
  learnable-device count each** (e.g. "Grow Tent · dp1 · sensor · 5 dev · ac10 · 1 dev ·
  1 external"). A controller listed with "0 dev" is in the zone but contributing nothing —
  the fastest way to spot an outlet that isn't in an environment mode, or a controller
  added by mistake. The sensor's `zone` attribute now carries the `panels` breakdown +
  `external` count.

## 3.20.19 — Adaptive climate: drop constant devices from a fit (cleaner models)

### Fixed
- **Devices that don't vary in a given regime no longer get a spurious learned gain.**
  In the night model the grow light is always off, so its coefficient was fitting pure
  noise (e.g. a fake light→temperature gain at night). Any device whose output has no
  real variance across the training rows is now dropped from that fit with its gain
  pinned to 0, which cleans up the day/night models and generally sharpens the fits.

## 3.20.18 — Fix AI card "days history" stuck at 10

### Fixed
- **The AI Stats card's "days history" tile showed the recorder window (10), not the
  real span.** The sensor exposed the fixed `days` setting instead of the durable
  store's actual coverage, so a 44-day store still read "10 days". It now reports the
  store span (and grows as capture extends it); falls back to the recorder window when
  the store is off.

## 3.20.17 — Fix integration failing to reload with the durable store on

### Fixed
- **The integration could go into an error state (red) on reload when the durable AI
  store was enabled** — e.g. right after adding a climate zone. The store's unload
  hook was a lambda that returned the executor Future; Home Assistant tried to turn
  that into a task (`TypeError: a coroutine was expected, got Future`), the unload
  failed, and the entry got stuck in `FAILED_UNLOAD` and couldn't reload. It's now a
  proper async unload callback. **If your integration is currently red, restart Home
  Assistant once after updating** to clear the stuck state.
- **Also really silenced the "Unable to remove unknown job listener" log noise.** The
  3.20.7 attempt wrapped the stale unsubscribe in try/except, but Home Assistant logs
  that removal internally, so the message still appeared. The start-event listeners now
  track whether they've fired and skip the stale unsubscribe entirely.

## 3.20.16 — Adaptive climate: separate day & night learning

### Added
- **Day and night are now learned as separate models.** They're genuinely different
  regimes — lights add heat and drive plant transpiration during the day, targets differ,
  and the idle drift isn't the same — so a single model let night data bias the daytime
  response and vice-versa. Each pass now also fits a **day** model set (lights on) and a
  **night** set (lights off), split by the grow lights' state, alongside the combined
  model. The AI Confidence sensor carries `day` and `night` ({models, samples, confidence}).
- The AI Stats card's Overview gains a **Combined / ☀ Day / ☾ Night** selector (shown when
  the panel/zone has grow lights) to view each regime's gains and confidence.

## 3.20.15 — Adaptive climate: fix rebuild wiping the recent window

### Fixed
- **The 3.20.14 rebuild could blank the recent window instead of filling it.** The
  recent-window grid wasn't anchored to the metrics, so a gear device whose first recent
  state was late truncated it to almost nothing — the rebuild deleted the recent hourly
  rows and re-added only a handful (store dropped, e.g. ~1,045 → ~806). The recent grid
  is now anchored to the metrics' start like the older path, so the rebuild fills the
  last ~10 days with the recorder's fine, dense detail as intended. Run **"Rebuild from
  HA history"** once on 3.20.15 to restore the detailed recent window.

## 3.20.14 — Adaptive climate: seed uses fine recorder detail for the recent window

### Fixed
- **The seed/rebuild now pulls the recorder's fine states for the recent ~10 days**, not
  hourly statistics. The seed had only ever used hourly long-term statistics for the
  metrics — so the detailed recent data in the store actually came from the 2-minute
  forward capture, and a rebuild left the recent window coarse (hourly) even though HA's
  recorder still held the fine data. Seeding/rebuild now uses **fine recorder states for
  the last ~10 days** and **hourly statistics only for older than that**, so the recent
  window is dense immediately.
- **"Rebuild from HA history"** (the former re-seed button) now refreshes the recent
  window to full detail and extends older history, while keeping fine data you've
  accumulated beyond the recorder's window. Run it once to restore a recent window that a
  previous rebuild had flattened to hourly.

## 3.20.13 — Adaptive climate: re-seed is now non-destructive

### Fixed
- **Re-seed no longer wipes your dense capture data.** The previous re-seed cleared the
  store and rebuilt it from hourly statistics, which replaced the fine 2-minute capture
  (e.g. ~7,500 samples over 10 days) with ~1 sample/hour (e.g. ~1,000 over 6 weeks) —
  more time span, far fewer samples. It now **only prepends older history** (hourly rows
  older than what you already have) and keeps all existing dense data intact. The card
  button is renamed **"Backfill older history"** to match. (If you already re-seeded, your
  recent dense window re-densifies on its own as the 2-minute capture runs.)

## 3.20.12 — Docs: networking / "device won't connect" guidance

### Changed
- **README networking help expanded.** Added an OpenWrt / GL.iNet travel-router walkthrough
  (dnsmasq + firewall redirect), an explicit "a DNS override alone isn't enough — you also
  need the 8883→listen-port redirect" callout, a note that **DNAT needs masquerade/SNAT**
  (the controller RSTs before TLS otherwise — the most common silent failure), and a
  tcpdump symptom decoder (SYN/ACK→RST = masquerade; only `:1883` = the 8883 path never
  completed; nothing at HA = DNS/redirect problem). Docs only — no code changes.

## 3.20.11 — Adaptive climate: multi-controller zones

### Added
- **Zones — learn one grow that spans several controllers (and external HA devices).**
  A single tent often isn't one SF unit: a DP may hold the environment sensor while a
  non-DP AC5/AC10 runs the outlets for that tent, and some devices (e.g. a second,
  non-smart humidifier) are plain Home Assistant switches toggled by automations. A
  **zone** groups one *sensor controller* with devices gathered from additional
  controllers **and** external HA entities, and learns them **jointly** against that
  sensor's readings — so cross-controller effects (an AC5 cooling outlet pulling down
  the DP's temperature) are finally visible to the model.
  - Define zones in the integration options → **Adaptive climate zones**: pick the
    sensor controller, add the other controllers, and add external HA switches.
  - A zone's result is published on its sensor controller's existing **AI Confidence**
    sensor; controllers added to a zone stop learning on their own. Controllers in no
    zone keep learning per-panel as before.
  - On the AI Stats card, grouped devices are labeled by source — "AC5 · Outlet 3",
    "Big Humidifier · Humidifier (external)" — and a zone badge shows on the Overview.
- External HA devices are treated as on/off actuators for now (dimmable %/numeric is a
  later enhancement).

## 3.20.10 — Adaptive climate: re-seed the durable store

### Added
- **New `sf.ai_reseed` service (and a "Re-seed from statistics" button on the AI Stats
  card).** Wipes the durable training store and rebuilds it from scratch, so a store that
  was first seeded on an older build (recorder states only, ~10 days) picks up the fuller
  long-term-statistics backfill (weeks). Only applies when the durable store is enabled;
  it does not control any device.

## 3.20.9 — Adaptive climate: learn plug-outlet devices + store size

### Added
- **Plug outlets set to an environment mode are now learned devices.** An AC5/AC10 is a
  full controller (same sensors + built-in accessories as a DP) plus plug outlets — so a
  device plugged into an outlet and set to **Temperature, Humidity, or CO2** mode is a real
  climate actuator. The learner now folds each such outlet in as an on/off (0/100) input,
  the same way it handles the heater/dehumidifier, and labels it with the outlet's number
  and configured direction (e.g. "Outlet 3 · Cooling") on the AI Stats card. Outlets in
  Manual / Time Slot / Cycle / Drip Irrigation / Light Env are left out. (This makes the
  learner work for AC5/AC10-only setups, where the climate devices live on outlets.)
- **The durable store reports its database size** (`store_bytes`), shown on the AI Stats card.

### Fixed
- **The store's sample count is now the real sample count.** It previously reported raw
  key-rows (each timestamp stores several metric/device rows), inflating the number ~8×;
  it now counts distinct timestamps — the samples the learner actually trains on.

## 3.20.8 — Adaptive climate: publish durable-store status

### Added
- **The AI Confidence sensor now reports the durable store's coverage** — `store_enabled`,
  `store_rows`, `store_days` (span), and `store_first`/`store_last` (range) — refreshed
  on each learning pass. The AI Stats card uses this to show the real training span
  ("N samples · M days") instead of a recorder-window input once the store is on. The
  Overview "days history" tile also reflects the store's true span rather than the
  requested window. When the store is off, the history-window input still applies as before.

### Notes
- Context: with the durable store on, the per-run "history window (days)" only affects the
  one-time seed (and only its gear-device fallback); ongoing learning trains from the whole
  store. Surfacing the store's actual coverage makes that clear instead of showing a knob
  that no longer does anything after seeding.

## 3.20.7 — Fix "unable to remove unknown job listener" on reload

### Fixed
- **Reloading the integration (or changing options) no longer logs a `ValueError:
  list.remove(x): x not in list` from HA core.** Two startup hooks — the Lovelace
  card re-check and the time-lapse auto-start — registered a one-time
  `homeassistant_started` listener and stored its unsubscribe via `async_on_unload`.
  A one-time listener removes itself when it fires, so that stored unsubscribe went
  stale, and the next unload/reload tried to remove an already-removed listener. Both
  now go through a single helper that runs the hook immediately if HA is already up,
  and otherwise registers the listener with an unsubscribe that's safe to call after
  it has fired. (Surfaced more often now that AI-store option changes trigger a
  reload.) No behavior change beyond removing the error.

## 3.20.6 — Adaptive climate: backfill from long-term statistics

### Changed
- **The durable store now seeds from Home Assistant's long-term statistics, not just
  the ~10-day states history.** HA keeps hourly history for numeric sensors far
  longer than the recorder's raw states window, so the one-shot backfill now reaches
  weeks back (whatever statistics exist) for the metrics and the continuous devices
  (blower, fan, lights) — instead of the ~10 days it saw before. The gear devices
  (heater / humidifier / dehumidifier on-off + level) are binary/enum and have **no**
  long-term statistics, so their older history genuinely isn't recoverable; they seed
  from the 10-day states window and build full history going forward via the capture
  tick. Net: with the store on, learning starts with weeks of real data for the
  dominant drivers instead of days.
- The learner's usable-interval cap widened from 15 min to 65 min so the hourly
  backfill rows count as training intervals, while multi-hour gaps (restarts, outages)
  are still dropped.

### Notes
- This is why the 30-day learn earlier only ever saw ~10 days: it read the recorder's
  short-term states history, which is purged on `purge_keep_days` (default ~10), not
  the long-term statistics the history chart draws from.

## 3.20.5 — Adaptive climate: optional durable training store

### Added
- **A dedicated, opt-in store for AI training data, independent of the recorder.**
  Home Assistant's recorder purges old history on a global schedule (default ~10 days),
  which caps how far back the AI can learn — so a 30-day learn only ever saw ~10 days.
  Turn on **"Keep a dedicated AI training store"** (under adaptive climate in the
  integration options) and the integration keeps its own compact SQLite copy of each
  tent's climate metrics + device efforts under `/config/sf/ai_store.db`, captured every
  2 minutes and seeded once from whatever the recorder still has. Learning then trains
  from this store, so it keeps growing past the recorder's window. A **retention** setting
  (days; **0 = keep everything**) controls how much is kept; at ~1–2 MB per month per tent,
  keeping it all is cheap.
- **This is a user choice and off by default.** If you already keep SF data in the recorder
  long-term, or have excluded SF from purge, you don't need it — leave it off and the AI
  reads the recorder as before. Only available when adaptive climate is enabled.

### Notes
- All store I/O runs off Home Assistant's event loop (executor jobs), consistent with the
  loop-safety rules — no blocking the loop, capture/purge/seed are isolated per panel.

## 3.20.4 — Adaptive climate: drop circulation fan, add lights as a driver

### Changed
- **The internal circulation fan is no longer a learned device**, and the **grow
  lights are now a learned input.** On live data the fan picked up by far the largest
  response coefficients — but the fan only circulates air inside the tent and doesn't
  actually move temperature or humidity. Its schedule merely *correlated* with the
  light day/night cycle (the tent's real heat source, which wasn't modelled), so the fit
  blamed the fan for the lights' heat. The fan is dropped; light brightness is added as a
  **disturbance input** (observed, never actuated) so the model attributes the day/night
  swing correctly. This should raise confidence and clean up the per-device gains. Re-run
  `sf.ai_learn` after updating.

## 3.20.3 — Adaptive climate: fix periodic-learn threading error

### Fixed
- **The periodic learning tick no longer logs a thread-safety error.** The timer
  callback was a plain sync function, so Home Assistant ran it in an executor thread
  where its `hass.async_create_task(...)` call is unsafe (`RuntimeError: ... calls
  hass.async_create_task from a thread other than the event loop`). It's now an async
  callback that runs on the event loop and awaits the learning pass directly. No change
  to what it does — this only removes the error.

## 3.20.2 — Adaptive climate: fix history backfill

### Fixed
- **The learning pass no longer fails reading recorder history.** It read each history
  row's timestamp assuming a datetime, but Home Assistant returns compressed rows with
  the time as an ISO-8601 string — so every panel's learn pass raised `ValueError` and
  the AI Confidence sensor stayed `unknown` / 0 samples. Timestamps are now parsed from
  datetime, epoch number, or ISO string. After updating, run **sf.ai_learn** (or wait for
  the periodic pass) and confidence + models populate. (Panels with no climate devices,
  e.g. a display panel with no heater/humidifier/etc., correctly stay at 0 — there's
  nothing to learn there.)

## 3.20.1 — Adaptive climate: opt-in + gated on device control

### Changed
- **Adaptive climate is now opt-in and off by default.** A new **"Enable adaptive
  climate (AI)"** checkbox sits directly under **Enable device control** in the
  integration options. It can only be turned on when device control is on (you'll get
  an error otherwise), and it switches off automatically if device control is turned
  off. When off, no learning runs and the **AI Confidence** sensor is not created (and
  an existing one is removed) — nothing runs in the background for users who don't want
  it. The option carries a warning about requiring a stable HA instance + network, and
  that control (future) depends on HA staying up and reachable. Still observe-only.
- **Renamed the "offline_timeout" option to "Device Offline Timeout"** with a clearer
  description.

## 3.20.0 — Adaptive climate control: foundation (observe-only)

Baseline for the new adaptive-climate (AI) layer. **This release observes and learns
only — it does NOT control any device.** Actuation comes in a later phase, after the
learning can be reviewed on the (upcoming) AI Stats card.

### Added
- **Per-panel learning engine.** For each controller that reports humidity, the
  integration learns from Home Assistant **recorder history** how each climate device
  (blower, fan, heater, humidifier, dehumidifier) moves temperature / humidity / VPD —
  including cross-effects (e.g. the blower drying the air, a dehumidifier warming it) —
  as a per-metric response model. Humidifier and dehumidifier gears map onto a 0–100
  "effort" scale alongside the continuous fan/blower speeds.
- **`AI Confidence` diagnostic sensor** (`sensor.sf_<panel>_ai_confidence`, 0–100 %):
  how trained the learner is for that panel, with the per-metric model summary (drift,
  per-device gains, confidence, sample count) in its attributes. Learning runs shortly
  after startup and every few hours.
- **`sf.ai_learn` service** to run an observe-only pass on demand — the one-shot
  **historical backfill** that warm-starts the models from existing (and prior-run)
  recorder history. Optional `days` window (default 10).

Learned models are cached per panel in `.storage`. No new device control, options, or
actuation ships here. Design + roadmap: internal `AI_CLIMATE_DESIGN.md`.

## 3.19.425 (card 0.21.133)

### Fixed
- **The Settings → Soil sensors section now opens instantly.** It had been left out
  of the card's render allowlist, so tapping its header didn't trigger a re-render —
  the section only expanded on the next unrelated update (a lag of up to a second).
  Added it to the allowlist; it now opens like every other Settings section
  (measured ~29 ms, matching the others).

## 3.19.424 (card 0.21.132)

### Added
- **Soil sensor tile layouts.** A new Settings → Soil sensors section lets each card
  choose how its soil probes appear on Overview:
  - **Averaged** (default, unchanged) — one tile per metric, averaged across probes.
  - **Per sensor** — one tile per probe showing Temp, Moisture and EC together; tap
    it for a history graph with a Temp / Moisture / EC picker.
  - **Split** — three tiles per probe (Temp, Moisture, EC), each with its own graph.
  In a split mode, an **Averaged tiles & stats** choice decides what happens to the
  averaged tiles and the All Soil Stats summary: **Replace** (per-sensor only),
  **Keep** (averages too), or **Stats only** (keep just the All Soil Stats tile). The
  choice persists server-side and commits through the card's Apply/Discard bar.

## 3.19.423 (card 0.21.131)

### Added
- **Hide the tab bar for a compact card.** A new Settings → Tile extras toggle,
  "Hide the tab bar", collapses the row of tabs. **Tap the card title** (its name in
  the header) to show or hide the tabs again at any time — handy since hiding the bar
  also hides the Settings tab. The setting persists server-side, so it resumes on
  every device. The Settings toggle commits through the card's Apply/Discard bar like
  every other setting; the title tap is an immediate quick-toggle.

### Fixed
- **PPFD card editor now respects the Units setting.** With Units set to Metric, the
  Defaults and Tent-size fields were still labelled and entered in inches/feet. They
  now follow the selected units — Light/Plant height in cm and the tent in metres when
  Metric is chosen, inches/feet when Imperial — matching the visualizer. Stored values
  are unchanged (kept internally in imperial), so existing cards are unaffected.

## 3.19.422

### Changed
- **Harmonized the Mode control names to the "(set)" convention.** The settable
  mode selects for Fan, Blower, Heater, Humidifier, and Dehumidifier were named
  "… Mode Set", while every other settable control uses "… (set)". They are now
  "Fan Mode (set)", "Blower Mode (set)", etc., matching the read-only "… Mode"
  sensor beside each. Entity IDs are unchanged — display name only.

## 3.19.421

### Changed
- **Disambiguated the duplicate-named accessory entities.** Each accessory had a
  read-only sensor and a settable control sharing the exact same name (two "Blower
  Speed", two "Dehumidifier Level", two "Heater Level", two "Humidifier Level", two
  "Fan Speed", two "Fan Oscillation", two "Fan Natural Wind", two "Mode"), which made them impossible to tell
  apart in the entity and automation pickers. The settable control in each pair is now
  suffixed "(set)" (e.g. "Blower Speed (set)"), while the read-only sensor keeps the
  plain name. Entity IDs are unchanged — only the display name moved — so dashboards,
  automations, and the card are unaffected.

### Docs
- Refreshed `docs/ENTITIES.md` and the README entity list to match recent changes:
  the "(set)" control naming, **Display Off** now a minutes number (0 = off) instead
  of a select, the new **Firmware Version** / **Hardware Version** diagnostic sensors
  (on every controller, including the AC5 / AC10 power strips), and the retired
  "Dehumidifier Gear" control.

## 3.19.420

### Fixed
- **The retired "Dehumidifier Gear" entity is now removed automatically.** In 3.19.419
  it stopped being created but lingered as a disabled "no longer provided" entity that
  couldn't be deleted from the UI. Setup now removes it from the entity registry (like
  the other retired entities), so it's gone after a restart — no manual cleanup.

## 3.19.419

### Changed
- **Removed the duplicate "Dehumidifier Gear" control.** The dehumidifier had both
  a "Dehumidifier Gear" and a "Dehumidifier Level" select, both just Low/High —
  confusing, since the dehumidifier has a single Low/High setting (unlike the heater,
  which has a real Automatic gear). "Dehumidifier Gear" is gone; the single
  "Dehumidifier Level" now drives every mode, and its write keeps the device's
  Humidity-mode gear field (`level`) in sync with the manual level (`mLevel`) so
  Humidity mode still responds. The card falls back to the Level control
  automatically — no card change.

## 3.19.418

### Changed
- **Trimmed the Display Off poll to the S-Station only** (no extra traffic to the
  display panels). The panels already report `system.scroff` in the `getConfigFile`
  the integration polls, so a dedicated read for them was redundant; only the
  S-Station — which omits `scroff` from its config file and answers only a targeted
  read — is polled for it.

## 3.19.417

### Fixed
- **"Display Off" now shows the controller's actual value instead of "unknown".**
  The screen-off (`scroff`) value was being published to a topic keyed on the raw
  CONNECT MAC, while the entity listens on the normalized (lowercase) MAC — so the
  value never reached the control. This had been the case since the feature was
  added, which is why Display Off was always blank. Now published on the normalized
  MAC, matching the firmware sensors and every other state, so it populates (0 = off,
  1–10 min) from the connect-time + periodic poll added in 3.19.415.

## 3.19.416

### Changed
- **"Display Off" is now a number (0–10 min; 0 = off) instead of a dropdown**, so on
  the device page it renders like the other Configuration rows — icon, "Display Off"
  label on the left, compact value box on the right — rather than a full-width
  dropdown. A stale select-domain entity from the previous version is cleaned up on
  setup.

## 3.19.415

### Fixed
- **"Display Off" is now actively polled, so it should never sit "unknown".** The
  integration now reads `system.scroff` from each screen device (display panels +
  S-Station) at connect and on its periodic config poll, instead of waiting for the
  SF app to read it. The S-Station answers only this targeted read (it has no
  `system` block in its full config), so it now populates like the panels do. The
  control stays a dropdown (Off / 1–10 min) so "Off" shows literally.

## 3.19.414

### Fixed
- **Firmware/Hardware Version sensors now appear on the AC5 and AC10 power strips.**
  A pure-outlet strip reports no air-sensor block, so the entity-detection pass that
  creates device-level diagnostics never runs for it — the new firmware/hardware
  sensors (3.19.411) were created for every other controller but not these. They're
  now created on the strip's first outlet report, the same way the Reboot button is.
- **S-Station "Display Off" more reliably leaves "unknown".** Its screen-off value
  decode is no longer gated behind device-type detection and fires on any config
  frame carrying the bare `scroff`, so the control reflects the value once it's read
  or set from the SF app or the card.

## 3.19.413

### Added
- **Time-lapse ⚙ settings now show an approximate storage estimate** next to Keep
  (days): "≈ <size> at full retention", computed from *this* time-lapse's own average
  frame size (folder bytes ÷ frame count) × frames-per-day at the chosen interval ×
  the retention days. Shows a hint until the first frames land. (Card 0.21.130.)

### Changed
- Time-lapse ⚙ settings: the Snapshot interval, Keep (days), and Capture daily at
  boxes are now a uniform width instead of each sizing to its own content.

### Fixed
- **S-Station "Display Off" now populates instead of showing "unknown"** (and the
  control is kept — 3.19.411 wrongly removed it). The S-Station does have a screen-off
  setting; it just delivers it differently from the display panels: it answers a
  targeted `getConfigField ["system","scroff"]` with a bare `data.scroff`, whereas the
  panels report `configFile.system.scroff`. The bare form is now decoded too, so once
  the value has been set (from the SF app or the card) the Display Off control reflects
  it. The diagnostic log no longer flags that bare `scroff` read as novel.

## 3.19.411

### Added
- **Firmware Version + Hardware Version diagnostic sensors** for every controller
  (display panels, AC5/AC10 strips, S-Station, SE light). Each device reports these
  in its `getSysSta` system block (e.g. firmware `1.9`, hardware `US-110-V1.5`), but
  that block never entered the entity-detection evidence, so no firmware sensor was
  ever created. They're now created per device type and populated from the live
  system frame. Find them under the device's **Diagnostic** section.

### Fixed
- **S-Station "Display Off" no longer shows a permanent "unknown".** The Display Off
  (auto screen-off) control was created for the S-Station, but that device reports no
  `system.scroff` value (it has no configurable screen-off), so the control sat
  unknown forever. It's no longer created for the S-Station; display panels, which do
  report it, are unchanged.

### Fixed
- **Diagnostic log no longer flags consumed data as "NOVEL … feature candidate".**
  The diagnostic log's novel-field detector reports wire-level field names the raw
  frame carries; several of those are in fact consumed downstream under renamed
  entities, so the "(not consumed by the integration — feature candidate)" note read
  as misleading unfinished work. The known-schema table now covers them: the day/night
  `target` setpoint block, `calibration` and `alarm` blocks, the full `configFile` /
  `senConfig` dumps, light `ppfdMin/MaxBrightness`, blower `closeCO2` / `cycleTime`,
  soil `type` / `mst_fw_ver` + the live `*Alarm` flags, the smart-outlet automation
  fields (`tempAdd` / `humiAdd` / `co2Add` / `addWater` / `timePeriod` / `cycleTime`),
  and soil readings folded into the main sensor block. Genuinely new fields are still
  flagged, so the log keeps its feature-hunting value. (Diagnostic log only — no
  change to device behavior or entities.)

## 3.19.409

### Added
- **Built-in Time-lapse tab on the main card.** A "Time-lapse" tab can now be enabled
  per panel from the card's **Settings** tab (Devices → "Show Time-lapse tab"). It
  embeds the Spider Time-lapse card bound to that panel, so you can set up and watch a
  grow time-lapse without adding a separate card. At setup you pick the camera and
  the snapshot interval right there; once it's capturing, those controls move out of
  the way. (Card 0.21.128.)
- **Snapshot interval is now changeable in the Time-lapse card's ⚙ settings.** The
  capture cadence (5 min … 1 day) used to be editable only at setup. It now lives in
  the gear panel alongside Keep (days) and — for a 1-day lapse — the "Capture daily at"
  time, all on one line, and applies to the running time-lapse in place.

### Changed
- Time-lapse ⚙ overlay settings: the "All together" / "Show labels" toggles and the
  placement hint now sit directly under the env-source and text-size row; dropdowns
  size to their selection instead of stretching full-width.
- Time-lapse env-overlay dragging: overlay boxes now treat each other as solid and
  slide flush instead of overlapping (axis-by-axis collision), positions store to
  0.1% precision so snapped boxes have no hairline seam, a tall box is clamped to the
  image bottom (height-aware, not a fixed 92%), and boxes are clipped to the image
  (square corners, `overflow: hidden`).
- README: added a **Firmware compatibility** table (device → hardware → verified
  firmware) covering the display controllers, AC5/AC10 power strips, SE light, and
  S-Station.

## 3.19.408

### Fixed
- **Couldn't set up a time-lapse again after deleting one.** Deleting a time-lapse
  and then creating a new one with the same name + camera (same `tl_id`) did nothing
  — the card's "Set up" button appeared dead. The status-sensor platform tracked the
  ids it had created in a set it never pruned on deletion, so a reused `tl_id` was
  skipped forever and never got its sensor back; the card then couldn't find the
  instance. It now forgets removed ids, so re-creating a previously-deleted time-lapse
  adds a fresh sensor and works immediately (no reload needed).

## 3.19.407

### Fixed
- **Time-lapse no longer intermittently skips frames when several lapses share one
  camera.** With multiple time-lapse instances on the same `camera.*` entity (e.g.
  5/10/15/20/30/60-minute lapses of one feed), their aligned capture boundaries
  coincide and they all pulled an image from the camera at the same instant. Most
  cameras answer only one `async_get_image` at a time, so all but one got
  "Unable to get image" and silently skipped that frame — which looked like the
  lapse randomly stopping. Captures from the same camera are now serialized through
  a per-camera lock, so siblings queue a second or two apart and every frame is
  taken; different cameras still capture fully in parallel.

### Changed
- README now documents the full SF / G / SE PPFD light lineup (22 fixtures).

## 3.19.406

### Added
- **Full Spider Farmer light lineup in the PPFD visualizer.** The light-model
  picker now covers the current SF, G, and SE series — 22 fixtures — grouped by
  series (SF / G / SE). New this release: SF300, SF600, SF1000, SF1000D,
  SF2000 Pro, SF4000, G1200W, G1500, G3000, G4500, G5000, G7000, G8600, SE1500,
  SE3000, SE7000, SE1000W (alongside the existing SE4500, SE5000, SF2000, SF7000,
  G1000W). Each fixture's PPFD-by-height table is read from Spider Farmer's
  published PPFD maps and interpolated across hang heights. SF300/SF600 publish
  only a single PAR-at-height figure, so their center values are exact and the
  average/edge spread is estimated. (card 0.21.122)

## 3.19.405

### Security
- **A controller connection dying with ETIMEDOUT could freeze Home Assistant
  (GHSA-h3xj-44pw-qmj9).** In local-only mode (`Block Cloud`, or the cloud being
  unreachable), if a controller's TCP socket died with `ETIMEDOUT` rather than a
  clean disconnect, `_serve_local` could spin without ever yielding — pinning a CPU
  core and leaking timers until HA froze and ran out of memory. The cause: since
  Python 3.11 the OS `TimeoutError` (what a dead socket raises) is the *same* class
  as `asyncio.TimeoutError`, so the dead-socket error was mistaken for the ordinary
  15-second idle timeout and the loop retried forever. `_serve_local` now checks the
  reader for a stored exception and ends local mode when the connection is truly gone;
  a genuinely idle-but-alive connection still waits as before. Thanks to
  **@clara-mostly-human** for the detailed private report and reproduction.

## 3.19.404

### Security
- **Time-lapse capture can't be pointed outside the storage root.** `timelapse_start`
  no longer accepts a caller-supplied `session`; capture always uses a fresh,
  timestamp-named folder. `async_start` also validates any `session` against the
  `YYYYMMDD-HHMMSS` format and ignores anything else, so an absolute path or traversal
  can't make the capture loop write frames to `/config/www` (served unauthenticated at
  `/local/`) or any other folder.
- **Retention cleanup only touches our own session folders.** `_sweep_retention` now
  skips anything that isn't one of our timestamp-named session folders, so a storage
  dir of `/media` no longer deletes a user's own older `.jpg` files in other `/media/*`
  folders on each capture. (Same scoping as `_clear_frames`.)

## 3.19.403

### Security
- **Fixed a ReDoS (polynomial regular expression) in the card** (CodeQL
  js/polynomial-redos, high). The time-lapse id slug trimmed leading/trailing
  underscores with `/^_+|_+$/g`, which is O(n²) on long `_` runs — a crafted title
  could pin the browser tab (measured ~7.8 s on 100k underscores). Replaced it with a
  plain linear scan (no backtracking), identical output, ~0.07 ms on the same input.
  Matches the backend's `str.strip("_")`. (card 0.21.121)

## 3.19.402

### Security
- **Updated the card's build-time dependencies to clear Dependabot advisories.**
  `card-src` now pins patched versions (`@rollup/plugin-terser` 1.x,
  `@rollup/plugin-node-resolve` 16.x, and a `serialize-javascript` override),
  resolving the high- and moderate-severity build-tool alerts. These are
  dev/build-only dependencies — nothing from them ships to users — and the built
  `spider-farmer-card.js` is byte-for-byte unchanged. (Two remaining low-severity
  `deepmerge` advisories are a disputed prototype-pollution report with no patched
  4.x release, in a build tool with no untrusted input.)

## 3.19.401

### Security
- **Time-lapse services are now admin-only.** `sf.timelapse_configure`,
  `sf.timelapse_clear` and `sf.timelapse_remove` are registered with
  `async_register_admin_service`, so only admins can point the integration at a
  storage folder or delete captured frames/exports.
- **Storage folder is validated against Home Assistant's allowed paths.** In
  addition to the existing `www` rejection, `storage_dir` must pass
  `hass.config.is_allowed_path` (`allowlist_external_dirs` / `media_dirs`), so it
  can't be set to `/config`, arbitrary host paths, etc. The default
  `/media/sf_timelapse` is allowed out of the box.
- **Clearing frames only removes the integration's own files.** `_clear_frames` no
  longer does a blanket `rmtree` of every subfolder/file under the storage root. It
  now touches only our timestamp-named session folders and, inside them, the `.jpg`
  frames, `_env.jsonl` sidecars and exported `.mp4` files; a session folder is
  removed only once it's empty. Any other file or folder a user keeps in that
  location is left untouched.

## 3.19.400

### Added
- **Dashboard card source + build setup in the repo.** The bundled
  `cards/spider-farmer-card.js` is a minified build; its TypeScript source and build
  config now live in `card-src/` (`src/spider-farmer-card.ts`, `rollup.config.js`,
  `package.json`, pinned `package-lock.json`, `tsconfig.json`) so the shipped file is
  reviewable and reproducible. A clean `npm install && npm run build` from the
  committed lock reproduces `spider-farmer-card.js` byte-for-byte. The built file
  still ships in `cards/`; nothing changes for users.

## 3.19.399

### Added
- **Preserved customizations are now restored on reinstall.** When the integration is
  removed with preservation on, your entity/device renames, icons and areas are saved;
  on the next install they're now applied back automatically — this was built and
  tested before but never wired in. The snapshot is read off the event loop (executor),
  then applied once at setup and again as devices reconnect and their entities appear,
  filling only EMPTY fields so it never clobbers a value you've since changed.

## 3.19.398

### Fixed
- **three.js is now bundled and served locally (no CDN).** The PPFD 3D card used to
  pull three.js r128 from cdnjs at runtime, which broke offline/local-only setups and
  ran third-party code from the internet in the user's session. three.js is now shipped
  in `cards/three.min.js`, served from the integration's own route, and loaded relative
  to the card bundle — the 3D view works fully offline. (card 0.21.120)
- **Removal no longer blocks the event loop.** `preserve.py`'s `handle_removal` read the
  customization snapshot with a blocking `open()`/`json.load()` directly on the event
  loop; it now runs in the executor (`async_add_executor_job`), so removing the
  integration can't stall Home Assistant.

## 3.19.397

### Fixed
- **SE light card showed "Linked" twice.** Once the backend added "Linked" to the mode
  select's options (3.19.395), the card rendered it from the options *and* appended its
  own, so the segmented control read Manual / Automatic / Linked / Linked. The card now
  shows the Linked option once — active and read-only while linked — and only falls back
  to appending its own Linked button on older backends that don't list it. (card 0.21.119)

## 3.19.396

### Added
- **SE light card: visual config editor.** The Spider Light card now has a picker UI
  like the other cards — Title, SE-light dropdown and accent colour — so you can set
  it up without editing YAML. (card 0.21.118)

### Changed
- **SE light card: Apply/Discard bar hidden while Linked.** In Linked mode the card
  is read-only (the controller drives the light), so the commit bar had nothing to
  do — it's now hidden while Linked and shown again in Manual/Automatic.

## 3.19.395

### Added
- **SE light "Linked" mode.** When a standalone SE light is driven by a controller
  (a display panel "cb" or power strip "ac") over the RJ12 cable, the device reports
  `isForceSlaveMode=1`. The light card now shows a third mode — **Linked** — alongside
  Manual and Automatic, with the dial, power toggle, brightness slider and mode
  switch read-only (the controller owns the output) and a short note explaining it.
  Linked is auto-detected from the RJ12 connection; it isn't settable (selecting it
  is a no-op). The backend surfaces the state from the authoritative slave-mode flag,
  and the card reads the mode sensor so it works even before this update reaches a
  given install. (card 0.21.117)

## 3.19.394

### Changed
- **Bundled Spider Farmer Hotspot add-on updated to 0.8.8** — it now coexists with a
  host DNS server (AdGuard Home, Pi-hole) that owns port 53. Previously such a service
  listening on `0.0.0.0:53` blocked the hotspot: dnsmasq couldn't bind the AP's `:53`
  ("Address in use"), so DHCP and the `sf.mqtt` DNS spoof never started. The add-on now
  runs its DNS on `:5353` and nft-redirects the hotspot interface's `:53` to it, so both
  coexist automatically — the host's own `:53` is untouched. No integration code change;
  update the add-on from the Supervisor (Add-on → Changelog) to get it.

## 3.19.393

### Fixed
- **Time-lapse burned overlay: stacked labels no longer overlap.** The burn draws each reading
  at its stored position, but the burned-in label boxes are taller (relative to the frame) than
  the on-card boxes, so a tight vertical stack that looked flush while positioning could overlap
  once burned — the translucent boxes then doubled into dark bands. The burn now groups labels
  into columns, stacks them flush so they never overlap, and shifts a column up if it would run
  past the bottom of the frame so nothing is clipped. Applies to newly captured frames.

## 3.19.392

### Changed
- **Removed the "Operations" diagnostic sensor.** Its state was only the last operation time
  and nothing consumed it (the card's Device Log uses recorder history; the climate on/off
  derivation uses the op-log data directly, not this entity). The sensor is no longer created,
  and a one-time migration removes any existing one so it doesn't linger as an "unavailable"
  ghost. (The "Alarms" sensor stays — its `events` attribute still feeds the card's Log tab;
  hide it in Home Assistant if you don't want it on the device page.)

## 3.19.391

### Fixed
- **"Heater/Humidifier/Dehumidifier Mode Set" spammed the logbook, flapping between its real
  mode and "Manual."** The mode-select subscribed to its read-only `_mode` sensor topic as a
  fallback, but that sensor uses a coarser mapping that emits a bare "Manual" for a heater in
  Temperature mode (and likewise for Humidity), while the authoritative `_mode_set` topic said
  "Temperature" — so the select bounced between the two every status frame (even with the
  accessory idle). The mode selects now read only from their dedicated `_mode_set` topic (which
  the normalizer publishes every live and config frame), so there's no flap. The SE-light mode
  select and the non-mode level selects keep their sensor fallback, unchanged.

## 3.19.390

### Fixed
- **Fan/Blower Speed dropdown showed the wrong gear.** The selector set its choice with only
  `?selected` on the options (an attribute, not the control's live value), so on a re-render it
  could snap to a stale/wrong gear. Now bound with Lit's `live()` to the selected gear (same fix
  the Light brightness dropdown got in 3.19.351/352).
- **Speed/Brightness bounced back to the old value during "Saving…".** After pressing Apply the
  dropdown/slider reverted to the previous value until the device reported in. It now holds the
  just-applied value optimistically through the save (8s backstop), like the power toggle already
  does, then settles on the confirmed value. Card → 0.21.116.

## 3.19.389

### Fixed
- **Device Log / Outlets Log time range now sticks across refreshes.** The 1h/6h/12h/24h/7d
  selector reset to 24h on every page reload. It's now saved server-side (like the tile-graph
  range), so it keeps your last choice across refreshes, devices, and sessions. (The selector is
  shared by both the Device Log and Outlets Log tabs.) Card → 0.21.115.

## 3.19.388

### Changed
- **Overlay placement is easier to use.**
  - Dragging a reading now keeps the exact point you grabbed under the cursor, instead of
    snapping the box's edge to the pointer — so you can place it precisely. It still clamps
    inside the frame and anchors to the nearer side for long readings, with no jump at the
    midline.
  - Newly enabled (un-positioned) readings now stack from the top-left and stay on the
    image, instead of defaulting below the bottom edge. Burned frames use the same default.
  - The overlay field buttons are reordered to Timestamp · Day · Temp · Humidity · VPD ·
    CO2 · PPFD.
- **The "first frame at" countdown shows AM/PM** (e.g. "First frame at 12:00 PM · in 2h")
  instead of 24-hour time.

Card → 0.21.114.

## 3.19.387

### Changed
- **Overlay now uses a bundled font (proper "µ" everywhere, live and burned).** The
  integration ships a small (~11 KB) font — "SF Overlay", a renamed subset of DejaVu Sans
  (Basic Latin + Latin-1), license included — so both the live card overlay and the
  server-side burned frames render the micro sign (µ), degree (°), etc. identically, no
  matter which fonts the host or browser has installed. Previously, hosts without a Unicode
  font fell back to ASCII in burned frames ("582umol", and the "°" dropped from "81.32°F");
  now they read "582µmol" / "81.32°F". The ASCII fallback remains only as a last resort if
  the bundled font ever fails to load.
  - Live overlay (card): the font is registered at the document level (so it reaches the
    card's shadow DOM) and `.tl-ov` uses it with a system-font fallback. Card → 0.21.113.
  - Burned frames (backend): the burn loads the bundled font first, then any system font.
  - Applies to new captures after updating and restarting; already-burned frames keep their
    baked-in text.

## 3.19.386

### Fixed
- **Burned-in PPFD no longer shows a box/"X" for the µ** — the overlay-burn path used
  Pillow's built-in bitmap font, which on some hosts lacks the micro sign (µ), so it drew
  a missing-glyph box. The burn now prefers a real Unicode TrueType font (DejaVu/FreeSans/
  Liberation) so it renders "586µmol" exactly like the live card overlay; when no such font
  is available it falls back to ASCII ("586umol", "80.6F") so a box can never appear.
  Applies to new captures after updating and restarting — already-burned frames keep their
  baked-in text.

## 3.19.385

### Changed
- **PPFD overlay drops the "/m²/s"** — it now reads e.g. "581µmol" instead of
  "581µmol/m²/s" (the ² rendered as a stray glyph in burned frames and was noise on the
  small overlay). Live card and old frames update immediately; burned frames on new captures.
- **Overlay Text size range is now 5–20 px** (was 10–40), with the backend minimum lowered
  to 5 so the smallest sizes save correctly.

## 3.19.384

### Added
- **Overlay text size is adjustable.** The ⚙ overlay settings have a Text size picker (10–40
  px) next to "Read env from". It sizes the live on-card overlay and the burned-in frames to
  match. New `overlay_font` option on `sf.timelapse_configure`.
- **Daily capture time is set at card setup.** Picking the 1-day interval in the card editor
  now shows a "Capture daily at (time of day)" field.

### Changed
- **45-minute interval removed** from the interval dropdown (existing 45-min time-lapses still
  display their label).
- **Overlay settings open below the image**, so the frame stays visible while you drag the
  readings to position them.

## 3.19.383

### Added
- **PPFD card now has a visual editor — no YAML needed.** The 3D grow-light card gets a
  proper config form: title, light model, units, a Brightness section (Auto-read + Light
  source, matching the card's Settings tab), default light/plant heights, plants, brightness,
  photoperiod, and tent size.
- **Multiple PPFD cards no longer share settings.** Each card gets a unique `card_id`, so two
  cards (even on the same light model) keep their own saved settings. The editor assigns one
  to existing cards automatically.
- **20-minute time-lapse interval** added to the interval dropdown.

### Changed
- **Burned-in overlay text is larger** (h/24 instead of h/28) so it reads about the same size
  as the live on-card overlay once the frame is scaled to the card. Applies to new frames.

## 3.19.382

### Fixed
- **Playback no longer flickers black between frames.** The viewer image was decoding
  asynchronously, so it briefly cleared while the next frame decoded. It now decodes
  synchronously, keeping the current frame on screen until the next is ready. (Card 0.21.109.)

## 3.19.381

### Fixed
- **Overlay readings no longer squish/wrap near the right edge.** A right-anchored item was
  getting width-constrained, so a reading like "Day 5" wrapped onto two lines. Overlay boxes
  now size to their content and don't wrap single lines (the grouped box's stacked layout
  still works). (Card 0.21.108.)

## 3.19.380

### Fixed
- **Time-lapse capture now recovers from a camera hiccup on its own.** If a snapshot
  failed (camera/stream briefly unavailable), the loop waited the whole interval before
  trying again — a full day for a 1-day lapse — and a hung image grab could stall it.
  Now a failed capture retries soon (30s, backing off, capped at the interval), the loop
  can never die (it always re-arms, even if a tick crashes), and the still-image grab has
  a hard timeout so a broken RTSP stream can't freeze it. The next good frame returns to
  the normal cadence.
- **Smoother time-lapse playback (no more mid-play hangs).** Frame URLs are re-signed on
  every refresh, which busted the browser cache and forced re-downloads during playback.
  The card now pauses that refresh while playing and pre-loads upcoming frames, so playback
  plays from cache; a stale frame URL auto-recovers.
- **Overlay readings snap to the nearer side, and can reach the right edge.** An overlay
  item on the right half of the image now anchors its right edge (text grows left) so long
  readings no longer run off the right edge; the left half anchors left as before. Items
  can be dragged flush to the right edge (the old drag limit stopped them short). Applies
  on the card and in burned/exported frames.

- Adds the missing **hotspot add-on 0.8.5** changelog note (version-string fix).

## 3.19.378

### Fixed
- **No more orphan folders while setting up a card.** The editor used to write to the
  backend on every change, so picking a camera created one folder and then adding a title
  created another (leaving the first behind). The editor now only configures the card; the
  time-lapse folder is created once, when you tap "Set up" on the card.

## 3.19.377

### Changed
- **Interval is now a card-setup choice, and the same camera can run on multiple cards.**
  Interval moves to the editor next to Camera/Title/Storage. Each time-lapse is named
  `Title_camera_interval` (e.g. `VegTent_<camera-id>_5m`), so you can point a 5-minute card
  and a 1-day card at the same camera and they're fully separate time-lapses with their own
  folders. Changing the interval later starts a fresh time-lapse (new folder).
- **Removed the Refresh button.** The card already polls every ~20s and shows the latest
  frame automatically (it keeps your position if you're scrubbing back through history).

## 3.19.376

### Fixed
- **Setting a time-lapse back up after a delete now works from the editor.** Re-opening
  the card editor with the same camera already selected fired no change event, so the
  instance never came back (the preview stayed "not set up"). The editor now re-creates
  the instance automatically when the card has a camera but none exists.
- Clearer empty-card wording: explains you can reuse the camera, or remove the card by
  editing the dashboard (a card can't delete itself). (Card 0.21.103.)

## 3.19.375

### Fixed
- **Delete works without reinstalling the integration.** The card's 🗑 now deletes images
  via the existing `timelapse_clear` + `timelapse_remove` services instead of a new
  `timelapse_remove` flag, so it no longer fails with "not a valid option at
  'delete_images'" when the installed backend predates that flag. (Card 0.21.102.)

## 3.19.374

### Fixed
- **Title field now shows in the time-lapse card editor.** The Title input relied on
  `ha-textfield`, which didn't render in the card-editor context (the field was missing).
  Switched to a plain styled input, matching the storage picker. (Card 0.21.101.)

## 3.19.373

### Changed
- **Time-lapse setup moved to the card editor.** Camera, Title and Storage folder are now
  set at card setup (⋮ → Edit) as pickers — the camera entity-picker, a Title that syncs
  across your devices (defaults to the camera's name), and a secure storage-folder picker.
  The ⚙ gear is now operational-only (interval, retention, enable, overlay, align).

### Fixed
- **Deleting a time-lapse now actually sticks, and cleans up.** The 🗑 in the manage list
  uses a reliable two-tap confirm (the old browser confirm was silently suppressed in some
  HA webviews, so deletes appeared to do nothing), and it now deletes the captured images
  on disk too — no more manually deleting the folder.
- **Re-adding the same camera after a delete.** When a card has no time-lapse yet but its
  camera is already set, it shows a one-tap "Set up" button, so you can recreate the same
  camera without re-picking it or clearing the folder by hand.

## 3.19.372

### Added
- **Custom display name for time-lapse cards.** Each time-lapse card's ⚙ settings now
  has a **Display name** field. Leave it blank and the header falls back to the
  camera's friendly name instead of the long auto-generated id (e.g. the full
  `camera.<make>_<model>_<stream>` entity id), cutting header clutter. The name
  persists server-side (via `sf.timelapse_configure`, new `label` field) so it resumes
  on every device, and it never changes the instance id. The "Time-lapses" manage list
  uses the same friendly name. (Card 0.21.99.)

## 3.19.371

### Fixed
- **Blower now shows "Offline" when unplugged.** Same failure mode as the humidifier
  fix: on an unplug the controller drops the blower block from the live frame entirely,
  so the live decoder couldn't flip the fan tile off and it sat stale "On". An op-log
  `opType 2` (OFFLINE) now forces the blower fan tile off (and sets its offline marker).
  Self-heals — the blower logs a recovery `opType 1` when it returns, so the live
  running state is restored. The Offline state also survives an HA restart: it is
  re-derived from the op log on reconnect (the offline publish runs on every backfill,
  not just fresh events), so a still-offline device comes back Offline rather than
  stale "On". Confirmed from a live blower unplug capture.

## 3.19.370

### Fixed
- **Humidifier (and heater) now show "Offline" when unplugged.** On an unplug the
  controller sends `"<accessory>": null` in the live frame plus an op-log `opType 2`
  (OFFLINE). With an Automatic gear the live `level` normally owns on/off, so the empty
  block left the tile stuck "On". Now an op-log OFFLINE forces the accessory off (and
  sets its offline marker) regardless of gear, so the tile flips to Offline. Confirmed
  from a live humidifier unplug capture.

## 3.19.369

### Added
- **Day counter overlay** — add a "Day" field to the env overlay to stamp each frame
  with the grow day (1-based, calendar days since the time-lapse started). Great for
  grow logs; burns into the video too.
- **"Start on the mark" toggle** — on (default) the first frame lands on the next
  5/10/15… clock mark; off starts capturing right away and runs every interval.
- **Pick the time for a daily time-lapse** — when the interval is **1 day**, a "Capture
  daily at" time picker sets the time of day for the daily frame (defaults to midnight).
- **"Show labels" toggle** — turn it off to show just the values (e.g. `72°F`) without
  the Temp/RH labels, for a cleaner overlay.
- **Live overlay preview while editing** — the overlay now shows the panel's live
  readings (and current time) as you set it up, before any frame is captured.
- **Capture rate + total size in the card header** (e.g. `5 min · 12 frames · 3.8 MB`),
  and a **countdown** on the "waiting for the first frame" message when aligned.

### Changed
- **Compact card settings** — Camera + Storage, and Interval + Keep (days), each share a
  row; Enable / Env overlay / Burn / Start-on-the-mark sit on one line; the Read-env and
  Layout dropdowns are narrower. The Time-lapses list (with 🗑 remove) always shows so
  orphaned instances are easy to clean up.

## 3.19.368

### Added
- **Remove orphaned time-lapses.** The card's ⚙ settings now list every time-lapse with
  a 🗑 button, so a leftover instance (e.g. from renaming a card) can be deleted. Removing
  one also clears its leftover status sensor from the entity registry instead of leaving
  an "unavailable" ghost.
- **Overlay layout when grouped: Vertical or Horizontal.** With *All together* on, choose
  stacked (one per line) or a single row.

### Fixed
- The timestamp placeholder in the overlay preview is capitalized ("Time").

## 3.19.367

### Added
- **Env overlay: colour + placement.** The time-lapse env overlay now has a **colour
  pinwheel** to pick the text colour, and you can **place the readings on the image**:
  tick **All together** to keep them in one box (stacked in the order you select the
  fields), or untick it to **drag each reading independently** onto the frame. Drag the
  group box (or each reading) right on the live preview while the ⚙ settings are open.
  Positions and colour apply to both the on-card overlay and the burned-in video.

## 3.19.366

### Fixed
- **Time-lapse card settings dropdowns no longer snap back.** Changing the storage
  folder, interval, camera or env panel stuck instead of reverting — the selects now
  bind their value with Lit's `live()` so a background re-render can't reset your pick
  (the same fix used for the brightness dropdown).

## 3.19.365

### Fixed
- **Time-lapse stopped "retaining" the old shared `/media/sf_timelapse` folder.** An
  instance migrated from the old single-time-lapse setup is now automatically moved into
  its own `/media/sf_timelapse/<name>` subfolder on update — but only when that shared
  folder holds no frames for it, so an in-progress time-lapse is never disturbed. This
  also stops two cameras ever pouring frames into one folder. The card's storage picker
  likewise defaults an empty instance to its own subfolder instead of the shared root.

## 3.19.364

### Changed
- **Time-lapse captures now land on the clock.** Instead of firing relative to when you
  pressed Start, each frame is taken on the interval's wall-clock boundary: a 5-minute
  time-lapse captures at :00/:05/:10…, 15-minute at :00/:15/:30/:45, hourly on the hour,
  daily at local midnight. Start a 5-minute one at 1:52 → first frame at 1:55; a
  15-minute at 2:12 → first frame at 2:15. Also survives restarts (it just re-aligns to
  the next boundary).

## 3.19.363

### Added
- **"Delete all images" button** on the Spider Time-lapse Card — wipes every captured
  image, session and exported video for that time-lapse (with a confirm), and keeps
  capturing into a fresh session if it was running. New service `sf.timelapse_clear`.

### Changed
- **Time-lapse card settings: storage folder is now a dropdown** of secure presets
  (this instance's own `/media/sf_timelapse/<name>` folder, plus `/media/sf_timelapse`,
  `/share/sf_timelapse`, `/config/sf_timelapse`) with a **Custom…** option that reveals
  a text field — the same convenience the old integration options had.
- **Capture interval is now a preset picker**: 5 min, 10, 15, 30, 45, 1 hour, 1 day
  (an existing non-standard interval is kept and shown as a "custom" entry).

## 3.19.362

### Added
- **Multiple time-lapses, one per camera.** You can now run a separate, independent
  time-lapse for each camera. Add a Spider Time-lapse Card, **name it** in the editor
  (leave the name blank and it's named after the camera — so there's no chance of a
  naming clash), and **pick its camera**; add another card with a different name for a
  second camera. Each card is its own time-lapse with its own capture, storage folder
  (default `/media/sf_timelapse/<name>`), status sensor `sensor.sf_timelapse_<name>`,
  overlay and MP4 export. Two cards with the *same* name share one time-lapse.
- New service `sf.timelapse_remove` (delete an instance — stops capture and drops its
  status sensor; frames on disk are kept). All `sf.timelapse_*` services now take an
  optional `tl_id` to target a specific instance.

### Changed
- **Time-lapse is now configured entirely from the card**, not the integration options.
  The integration *Configure → Time-lapse* step has been removed; the card's editor
  (name + camera) and ⚙ settings (storage, interval, retention, overlay, enable) are the
  one place to set everything up.
- Each time-lapse resumes **its own** session after a Home Assistant restart.

### Migration
- An existing single time-lapse is folded into one instance automatically on update,
  keeping its storage folder and its in-progress session (no lost frames, capture
  resumes). Point your existing Spider Time-lapse Card's editor at the same camera (or
  leave it — it falls back to the first instance) and it keeps working.

## 3.19.361

### Added
- **Configure the time-lapse from the card.** The Spider Time-lapse Card has a ⚙ settings
  panel to set the camera, storage folder, interval, retention and enable capture — no
  need to open the integration options. The card's config editor also has a **camera
  picker**, like the other cards. New service `sf.timelapse_configure`.
- **Phase 3 — env-data overlay.** Optionally overlay SF env readings (Temp, Humidity,
  VPD, CO2, PPFD, Timestamp — each selectable) on the time-lapse, reading from a chosen
  panel. A **"Burn into video"** toggle chooses between burning the readings into the
  frames at capture (so they're permanent and show in the exported .mp4, with each
  frame's own data) or a lighter card-only overlay. Per-frame readings are recorded to a
  sidecar so the card overlay is historically accurate when scrubbing.

## 3.19.360

### Fixed
- **Time-lapse capture stopped after a Home Assistant restart.** Capture now persists
  its intent + active session and **resumes the SAME session** on boot, so a reboot
  keeps one continuous time-lapse instead of stopping or starting a fresh session. (An
  explicit Stop clears the resume so it stays stopped.)

### Added
- **Time-lapse card shows the total capture size** next to the frame count in the header.

### Docs
- README gains a Time-lapse section; `docs/ENTITIES.md` documents `sensor.sf_timelapse`
  and the `sf.timelapse_*` services.

## 3.19.359

### Added
- **Time-lapse export (Phase 2).** Turn a captured session into a shareable `.mp4`.
  The new "Export MP4" button on the Spider Time-lapse Card runs ffmpeg over the
  session's frames and writes the video into the same secure folder; a "Download MP4"
  button then opens it through a short-lived signed URL. A video under `/media` also
  shows up in Home Assistant's media browser. New service `sf.timelapse_export`
  (session / fps / name); the `sensor.sf_timelapse` entity now reports `export_running`,
  `last_export`, and `last_export_error`. (card v0.21.89)

### Hotspot add-on (0.8.6)
- Cleared Supervisor deprecation warnings: switched the add-on to the
  `homeassistant_config` map (from the deprecated `config`) and dropped the deprecated
  `armv7`/`armhf` architectures. The HA config mount moved to `/homeassistant`; the
  status page reads controller names from either location so nothing breaks.

## 3.19.358

### Added
- **Time-lapse (Phase 1).** The integration can now capture a `camera.*` entity on an
  interval into a SECURE, user-chosen folder, and a new "Spider Time-lapse Card" plays
  the frames back with a scrubber.
  - Configure it in the integration's Options → "Time-lapse": pick the camera, a storage
    folder, capture interval, retention (days), and an enable toggle. The storage picker
    is a dropdown with secure defaults (`/media/sf_timelapse`, `/share/...`, `/config/...`)
    and accepts a custom path, but **refuses any web-served `/www` folder** — frames never
    sit on an unauthenticated URL.
  - Frames load in the card through short-lived **signed URLs** fetched over the HA
    websocket (no public path, no embedded token; path params are traversal-guarded).
  - A `sensor.sf_timelapse` entity reports capture status (capturing, frame count, last
    capture, session, errors). Services: `sf.timelapse_start`, `sf.timelapse_stop`,
    `sf.timelapse_set_interval`.
  - Retention sweeps old frames automatically. Phase 2 will add ffmpeg `.mp4` export.
  (card v0.21.88)

## 3.19.357

### Changed
- **Power history graph now fills from the 0 baseline up.** The power/voltage/current/
  energy graph drew a line only, so a high, noisy current draw looked like it hung
  from the top ("inverted"). It now fills the area from the line down to 0, so the
  signal reads as a level sitting above the 0 baseline at the bottom.
- **"Rearrange tiles" is now a titled section** in Settings → Layout, the button reads
  **"Rearrange / Hide Tiles"**, and its description mentions tapping a tile's eye icon
  to hide it. (card v0.21.87)

## 3.19.356

### Added
- **Hide tiles from the Overview.** In Rearrange mode (Settings → Layout → Rearrange
  Tiles) each tile now has an eye icon. Tapping it hides the tile and moves it to a
  "Hidden tiles" tray at the bottom of Rearrange, where the eye-off icon restores it.
  Hidden tiles are removed from the normal Overview and the choice is saved
  server-side, so it carries across devices and sessions. (card v0.21.86)

## 3.19.355

### Fixed
- **S-Station Manual Power toggle didn't arm Apply.** On the S-Station (single
  outlet) card, flipping the Power switch while the device type was "General device"
  (Manual) left the Apply button disabled and never committed, so the outlet couldn't
  be switched from the settings pop. The staged toggle now arms Apply and commits the
  switch (and a power-only change no longer re-sends the Manual config).

### Added
- **S-Station Power tile now has the history-graph icon** in its upper-right corner,
  matching the other tiles.
- **S-Station power graph metric picker.** The power history graph has a selector to
  plot Watts, Volts, Amps or kWh; the choice is remembered server-side.

## 3.19.354

### Fixed
- **Outlet tile flipped On/Off before Apply.** Toggling the Power switch inside an
  outlet's settings made the tile immediately show On/Off, even though the outlet only
  actually switches when you press Apply — so the tile looked like the device had
  already toggled. The tile now follows the real device state (plus the brief
  post-Apply optimistic paint) and ignores the staged, not-yet-applied Power toggle.
  The in-pop Power control and the staged mode sub-label still preview as before.
  (card v0.21.84)

## 3.19.353

### Fixed
- **Device history graph Y-axis exceeded 100% for percentage metrics.** A blower
  running at 100% showed a "108.0" axis top, because the graph adds 8% headroom above
  the data max — fine for open-ended metrics but wrong for a percentage that is capped
  at 100. The padded axis top is now clamped to 100 for `%` metrics (fan/blower speed,
  brightness, humidity, moisture) whose data stays within 0–100, so the top reads
  100, not 108. (card v0.21.83)

## 3.19.352

### Fixed
- **Brightness dropdown briefly showed 11% when a light tile was expanded.** Follow-up
  to 3.19.351: binding the select value with `live()` alone fixed the post-mode-switch
  case but introduced a flash — on expand the select's `.value` commits before its
  `<option>` children exist (Lit template part order), so the first render fell to the
  first option (11%) and only corrected on the next re-render. Restored `?selected` on
  the options (which selects the right option when they're first created) alongside
  `live()` (which keeps re-renders correct), so the dropdown shows the real brightness
  immediately with no flash. (card v0.21.82)

## 3.19.351

### Fixed
- **Light Brightness dropdown reset to 11% after switching PPFD → Manual.** The tile
  and the light stayed at the correct % (e.g. 70%), but the Manual-mode Brightness
  selector snapped to its first option (11%) — and an Apply would then have pushed
  11% to the light. Cause: the dropdown used Lit's `?selected` on each `<option>`,
  which only sets the option's *attribute*, not the `<select>`'s live selection. On
  the brief transition render the select defaulted to its first option and later
  re-renders never moved the actual selection off it. The selector now binds its
  value with Lit's `live()` directive, so it always reflects the light's real
  brightness. (card v0.21.81)

## 3.19.350

### Fixed
- **Dehumidifier tile turned "On" prematurely during the compressor cooldown.**
  After the unit shut off it entered the ~3-minute compressor lockout and the tile
  showed the cooldown countdown, but partway through (around 1:35 remaining) the tile
  flipped to "On" while the device was still physically off — the firmware logs the
  start *request* in the op log before the compressor can actually run. The card now
  (1) keeps the lockout counting from the witnessed off moment regardless of the
  switch/op-log state, (2) no longer clears the lockout when the switch flips back
  "on" mid-window, and (3) suppresses the tile's "On" state while a cooldown is
  active. The tile stays "Off" with the pill counting down until the unit can truly
  run. (card v0.21.80)

## 3.19.349

### Fixed
- **Dehumidifier Low/High was inverted on the tile.** In Humidity (auto) mode the
  gear tile showed the opposite of what the SF app showed (SF app Low → tile High).
  The controller reports the auto gear in its config `level` field, but the tile's
  level sensor was reading the unrelated `mLevel` field (which stays at 1 regardless
  of the gear), so it inverted. The tile now reads the same `level` field the gear
  selector uses, so it matches the app. Manual-mode level still reads `mLevel`
  (unchanged). This also completes the 3.19.348 flicker fix (the pulsing live field
  is no longer read for the gear).

## 3.19.348

### Fixed
- **Dehumidifier gear no longer flickers Low/High while running.** The tile's
  Low/High reading is the gear you set, which comes from the device's config — but
  while the dehumidifier was actually running, the live status frame's `level` field
  pulses 0↔1 with the compressor (it's not the gear), and that was being shown as the
  gear, so the tile flipped Low/High every few seconds during an on-cycle. The gear
  display now comes only from the stable configured value, so it stays put (e.g.
  "Low"). On/off and the compressor-cooldown pill are unchanged.

## 3.19.347

### Fixed
- **Heater / humidifier tile now updates instantly again.** In 3.19.346 their
  on/off was driven entirely by the operation log, which the controller pushes one
  status frame *behind* the live reading — so the tile lagged the level sensor by
  ~6 seconds on every on and off. Now, when the gear is **Automatic**, on/off comes
  straight from the live running level (0 when idle), so the tile flips the instant
  the device does. The operation log is still used **only** for a **fixed** gear,
  where the controller pins the live level to the gear value and the op log is the
  only way to tell running from idle (there the ~1-frame lag is unavoidable). The
  dehumidifier is unchanged (it has no usable live level, so it stays op-log driven).

## 3.19.346

### Fixed
- **Heater / humidifier tile no longer shows "On" when it's actually off with a
  fixed gear.** In Environment (auto) mode you can set the gear to Automatic or to
  a fixed level the unit powers on to. With a fixed gear the controller reports
  that gear value as the live "level" even while the unit is idle, so the tile read
  it as running and stuck "On". On/off for the heater and humidifier is now driven
  by the operation log (exactly like the dehumidifier) — the actual On/Off/Offline
  the controller records — so the tile is correct in every gear. The op log is
  pushed in every status frame, so this is just as responsive as before.

### Changed
- **Heater / humidifier tiles show the gear under the mode.** In Environment mode
  the tile now reads e.g. *Environment / Temperature / Auto* or *… / Auto - Lvl 4*,
  so you can see at a glance whether the unit is on automatic or pinned to a level —
  and it shows the gear even while off. (Card 0.21.79.)
- **Dehumidifier cooldown pill nudged down slightly** on the device tile for better
  centring. (Card 0.21.79.)

### Added
- **Blower "Offline" on its tile.** The blower now reports the operation log's
  Offline marker as an `offline` attribute, so its tile shows "Offline" (not a plain
  "Off") when the blower is unreachable while its controller is still online —
  matching the heater/humidifier/dehumidifier. On/off for the blower stays driven by
  its live reported speed (it reports standby/off accurately), so only the offline
  marker comes from the op log.

## 3.19.345

### Added
- **Device tiles now show "Offline" when a device is truly unreachable** — instead
  of a misleading "Off". Two cases are covered: the whole controller drops off the
  network (its entities go unavailable), or a single Environment accessory
  (heater / humidifier / dehumidifier) reports **Offline** in its operation log
  (opType 2) while the controller stays online — the same "Offline" the Spider
  Farmer app shows. An offline tile is highlighted in red, matching an offline soil
  probe. The marker is guarded by the live on-state, so a device that is actually
  running is never mis-shown as offline. Exposed as an `offline` attribute on the
  `switch.sf_<panel>_<heater|humidifier|dehumidifier>` entity (no new entities).
  (Card 0.21.78.)

## 3.19.344

### Fixed
- **Dehumidifier tile now tracks its real on/off.** It could get stuck "on" in
  Environment/Humidity mode. Root cause: the controller never reports the
  dehumidifier's run state in that mode except in its **operation log**, and that
  log uses its own encoding — **On = opType 1, Off = a bare mode entry (not
  opType 2), opType 2 = "Offline"**. The integration had deliberately excluded the
  dehumidifier from op-log driving and relied on the config `mOnOff` switch, which
  sits at 0 while the unit auto-cycles — so nothing ever turned the tile off. The
  dehumidifier is now driven directly from its op log (newest entry wins), and the
  config/live `mOnOff` no longer competes with it. The gear sensor (Low/High) is
  unchanged. (Heater/humidifier behaviour is unchanged.)

## 3.19.343

### Changed
- **Environment run-mode labels are title-cased.** The Blower/Fan "Run Mode" options now
  read **Prioritize Temperature, Prioritize Humidity, Temperature Only, Humidity Only,
  Temperature & Humidity** — consistently in the card dropdown, the Home Assistant device
  page, and the automations editor. On the device tile the Environment run mode shows
  **Temperature / Humidity / Temp+Humid** (the "only"/combined modes). The old lower-case
  values are still accepted by the command path, so existing automations keep working —
  but update any automation that matches the old text (e.g. `"Temperature only"`) to the
  new casing.

## 3.19.342

### Fixed
- **Reverted the 3.19.341 dehumidifier "active" change.** That change tried to self-heal
  the dehumidifier tile from a cached on/off value, but in Environment/Humidity mode the
  controller never reports the dehumidifier's real on/off (only its gear), so the cached
  value is stale and the change could force the tile ON. Reverted to the prior behavior,
  where the tile reflects the controller's on/off only when it's actually reported
  (Manual mode, or an explicit switch toggle).

### Changed
- **Cleaned up all build-time warnings (card).** Extended the entity type to include
  `last_changed`/`last_updated`, and removed dead code and unused locals. No behavior
  change — the card bundle now builds with zero TypeScript warnings.

## 3.19.341

### Added
- **Device level history graphs.** The Light, Fan, Blower, Heater and Humidifier tiles
  now have a chart icon that opens a single-line history graph of that device's output
  level (light brightness %, fan speed, blower %, heater level, humidifier level), with
  the same range picker and draggable cursor as the other graphs. Tapping the tile body
  still opens the controls. (The dehumidifier has no graph — its level is Low/High, not a
  number.) Gear-type graphs (fan/heater/humidifier levels) use whole-number axes.
- **"Environment" label on climate tiles.** Heater, Humidifier and Dehumidifier tiles now
  show "Environment" above the direction (Temperature/Humidity) when running in that auto
  mode, matching the fan/blower display.

### Fixed
- **Dehumidifier tile no longer stuck "on".** The dehumidifier's live frames carry only its
  Low/High gear — no running signal — so the tile couldn't self-correct and a leftover "on"
  from when it last ran could stay lit while the unit was off. The tile now reconciles to
  the controller's actual on/off (config `mOnOff`) on every update, so it turns off promptly.

## 3.19.340

### Added
- **Soil probe history graphs.** The Soil Temp, Moisture and Soil EC tiles now have a
  chart icon that opens a multi-line history graph — one coloured line per probe plus
  a thicker line for the average — with a legend of each probe's value and the same
  range picker and draggable cursor as the other graphs. Tapping the tile body still
  opens the numeric per-probe breakdown, so you keep both views.
- **More ranges on the Device Log and Outlets Log.** Both logs now offer 1h / 6h / 12h /
  24h / 7d (previously only 24h / 7d); the timeline axis and gridlines scale to the
  window you pick.

### Changed
- **Soil breakdown header matches the graph.** The per-probe breakdown header now reads
  in title case ("Soil Temp · By Probe") to match the new graph header, instead of the
  all-caps "SOIL TEMPERATURE · BY PROBE".

## 3.19.339

### Fixed
- **History-graph cursor can be dragged on mobile again.** On a phone, sliding the
  graph's cursor did nothing — the touch was treated as a page scroll, which
  cancelled the drag. The graph now sets `touch-action: none` and captures the
  pointer, so a finger drag scrubs the cursor to read values at a point in time.
  (PC was unaffected.)

## 3.19.338

### Fixed
- **Outlet tile expansions open under the tile again.** On the Outlets tab, tapping
  an outlet opened its settings at the bottom of the grid; it now opens as a
  full-width row directly under the tapped tile and reflows the rest — matching the
  device and sensor tiles.
- **VPD tab's leaf VPD value is correct.** The VPD tab computed leaf VPD with a fixed
  −2 °C leaf offset, so it disagreed with the Leaf VPD tile (which uses your
  configured day/night leaf offset). It now reads the integration's leaf VPD sensor,
  so both the number and the plotted leaf point match the tile.

## 3.19.337

### Fixed
- **Operating Mode pill is back on the card.** Renaming the entity to "Operating
  Mode" in 3.19.336 changed its entity id to `select.sf_<strip>_operating_mode`
  (the integration derives entity ids from the display name), but the card still
  looked for the old id, so the pill disappeared. The card now reads the correct
  entity.

### Changed
- The strip's status-LED pill is relabeled **"Status LED"** (was "Indicator Light").

## 3.19.336

### Changed
- **"Outlet Mode" renamed to "Operating Mode" and moved to Diagnostic.** The
  strip's Standalone/Smart control now shows under the device's Diagnostic section
  and is named Operating Mode. The entity id is unchanged (`select.sf_<strip>_outlet_mode`),
  so the card pill and any automations keep working.

## 3.19.335

### Fixed
- **Outlet Mode now shows its current value (was "unknown").** The strip's
  Standalone/Smart state (`psmode`) is reported only in the device's live status
  frame, at the outlet-block top level — not in its config — so it's decoded in the
  live-status path alongside voltage/power, where it was being missed. The
  `select.sf_<strip>_outlet_mode` entity (and the card pill) now reflect the real
  mode and switch it.

## 3.19.334

### Fixed
- **The Outlet Mode select now actually appears on AC5 / AC10.** The
  `select.sf_<strip>_outlet_mode` added in 3.19.333 was defined but never created
  on the strips: a pure-outlet strip reports no sensor blocks, so its device-level
  entities are built through a separate path (the same one that makes the Indicator
  Light and Reboot) that didn't yet know about the new select. It's now created
  there, so the entity — and the Standalone/Smart pill on the card — show up once
  installed.

## 3.19.333

### Added
- **Outlet Mode (Standalone / Smart) for AC5 / AC10 strips.** The SF app's
  "Standalone mode / Smart mode" strip setting is now a Home Assistant entity
  (`select.sf_<strip>_outlet_mode`) and a pill on the strip's name bar in the card.
  Smart = the strip is managed by the SF cloud/app (and this integration);
  Standalone = the strip runs on its own — it still reports outlet on/off states,
  but takes no cloud control. Read from the device's `outlet.psmode` and written
  with the `setOutlet` command (verified from the SF app's own traffic).

### Changed
- The strip's **Indicator Light** moved from a bar toggle to a quick-toggle-style
  pill on the name bar, next to the new Outlet Mode pill.

## 3.19.332

### Fixed
- **Outlet toggles no longer bounce.** Turning an outlet on or off — via the outlet
  tile's Apply/Save or the Quick Outlets row — briefly snapped back to the opposite
  state before the strip reported in. The outlet tile, the pop's Power control, and
  the Quick Outlets buttons now hold the state you chose until the device confirms it
  (optimistic, same treatment the device toggles got in 3.19.330). Covers both on and
  off, on every outlet.

## 3.19.331

### Changed
- **Cleaner tile history graphs.** Removed the shaded fill under the trend line, so
  the graph now shows just the line against the target/alarm bands. Applies to every
  tile's tap-to-open history graph (they share one renderer).

## 3.19.330

### Fixed
- **Blower turns on when you set a speed and switch it on in one Apply.** Setting a
  percentage sent the new speed but left the blower powered off, so it needed a second
  toggle to actually start. A percentage command now also powers the blower on,
  matching Home Assistant's fan behaviour (`set_percentage` > 0 turns a fan on).
  Confirmed against the device log (the card was sending `mOnOff:0` alongside the new
  level).
- **Dehumidifier keeps its Low/High gear on power-on.** Turning the dehumidifier on
  from the Quick Devices row or a plain power toggle reset the gear to Low, because the
  on/off command read the live level (which reads 0 while the unit is off) instead of
  the configured gear. It now preserves the Low/High you set. (Setting the gear and
  power together in the device pop already worked — this fixes the one-tap toggles.)
- **Device toggles no longer bounce.** Device tiles, the device pop's power toggle, and
  the Quick Devices row now paint the on/off state you chose immediately and hold it
  until the device reports back, instead of briefly snapping to the old state first.

### Changed
- **Dehumidifier cooldown timer is centered** on the device tile, matching where the
  outlet tiles show theirs (device tiles pin their icon and value to the bottom, so the
  timer now sits as a centered overlay rather than cramming at the bottom edge).

## 3.19.329

### Fixed
- **Card no longer lags on a busy Home Assistant** — device tiles respond quickly,
  dropdowns stay open, and Apply doesn't bounce. The card was re-rendering its whole
  view on *every* Home Assistant state change anywhere in HA (measured ~8 pointless
  full re-renders per second on a busy system), which saturated the phone and made
  the device pop's dropdowns and Apply button hard to use. It now re-renders only
  when an entity it actually displays changes — a ~95% cut in wasted renders — with
  no change to how quickly your own devices update.

## 3.19.328

### Added
- **Movable tiles (Custom layout → Rearrange).** With Custom layout on, Settings now
  has a **Rearrange tiles…** button: drag Overview tiles to reorder them and close
  gaps, then Apply. Order is saved per panel (server-side) and resumes on your other
  devices. Handles tiles that come and go (soil probes, VPD, PPFD, extra outlets) —
  a newly-appearing tile lands gracefully rather than disrupting your layout.
- **Free-move panel (unified layout).** A Settings toggle that merges every tile —
  sensors, energy, devices, outlets — into one grid with no section headings, so any
  tile can go anywhere (an outlet next to a sensor, etc.). Keeps its own order
  separate from the per-section one.
- **Quick-toggle rows in the free-move panel.** Optional full-width **device** and
  **outlet** quick-toggle bars that are themselves movable; each shown only when the
  card actually has those devices/outlets.
- **1-hour option** on the tile history-graph range (1h / 6h / 12h / 24h / 7d).

### Changed
- A tile's expansion (graph / details) now opens **directly under that tile** instead
  of at the bottom of the grid, and surrounding tiles reflow so there are no gaps.

## 3.19.327

### Fixed
- **PPFD light mode now actually turns the light on (completes 3.19.326).** The
  enabled PPFD period was written without a `weekmask`, which the controller reads as
  "runs on zero days" — so the light stayed off even though the mode, schedule,
  target and power were all correct (confirmed against the device's own PPFD periods,
  which always carry `weekmask 127`). Both the Time Slot and PPFD periods now always
  carry a weekmask (defaulting to every day, preserving any existing day mask).

## 3.19.326

### Fixed
- **PPFD light mode now actually turns the light on.** Selecting **PPFD** on a light
  outside a grow plan set the mode but left the PPFD schedule disabled, so the
  controller never ran the light (Power stayed off, 0 µmol). The standalone light
  path now enables the period that matches the chosen mode — Time Slot → time
  schedule, PPFD → PPFD schedule, Manual → neither — and floors a PPFD block's target
  and dimming range so it can't run "on but dark". This matches what the grow-plan
  light path already did, which is why PPFD worked inside a plan but not standalone.

## 3.19.325

### Fixed
- **No more "blocking call" warnings in the HA log on device connect.** The device
  clock/timezone sync read the tzdata file from disk on the event loop, which newer
  Home Assistant flags as a blocking operation. The read now runs in an executor
  thread and its result is cached per timezone, so it never blocks the loop and a
  device reconnect doesn't re-read the file. Clock sync behaviour is unchanged.

## 3.19.324

### Changed
- **Removed two deprecated Home Assistant device-registry calls** (both slated for
  removal in HA 2027.8.0), so the integration stays clean of deprecation warnings in
  the HA log. `device_registry.async_get_device(identifiers=…)` is now routed through
  a version-agnostic helper that uses the new `async_get_device_by_identifier(...)` on
  newer HA and falls back on older HA. Device nesting no longer relies on the
  deprecated `DeviceInfo.via_device`: power strips (already) and Environment
  sub-devices are now linked under their controller via the modern `via_device_id`.
  Device grouping is unchanged — strips still nest under their host panel and the
  Environment card still nests under its controller.

## 3.19.323

### Fixed
- **Tile history graphs now stay current for every metric, not just PPFD.** A graph
  ended at a metric's last *recorded change*, so a steady value (temperature,
  humidity, VPD, soil) looked frozen or, for a rock-steady one like soil moisture,
  refused to draw ("not enough history"). Graphs now extend to the present with the
  current value, refresh every ~10s while open, and re-fetch new points — so all of
  them behave like PPFD and reach "now".

## 3.19.322

### Fixed
- **Tile history graphs: the whole timeline is now hoverable, and held values read
  correctly.** Two issues: the graph drew a straight diagonal between recorded
  points (so a value that held steady — e.g. PPFD 0 overnight — looked like a ramp),
  and the scrubber snapped to the nearest recorded point (so the stretch before the
  first change couldn't be selected). The line now holds each value level until the
  next recorded change (a step), and the scrubber reports the value in effect at the
  exact cursor position — so you can hover anywhere, including the beginning, and
  read the true value.

## 3.19.321

### Fixed
- **Security (CodeQL): removed clear-text logging of an internal topic that
  carried a device MAC.** A debug-level fallback log for unrecognized publish
  topics printed the full topic (including the device identifier). It now logs a
  static message with no identifying data.

## 3.19.320

### Added
- **Configurable device offline timeout.** A new integration option (Settings →
  "Device offline timeout") flips a controller to **unavailable** when it hasn't
  reported for the set number of seconds — so a hard power or Wi-Fi loss (which
  never sends a clean disconnect) shows up quickly instead of waiting a minute or
  two for the connection keepalive to drop. Controllers self-report every ~6–10s;
  default is 30s, and 0 disables the check (availability then follows the
  connection only, as before). A returning frame brings the device back online.

### Changed
- **Outlet mode changes reflect instantly on the card.** The selected mode is now
  shown on the entity immediately instead of waiting for the controller's config
  echo (which the S-Station is slow to answer, ~5s), so a mode change no longer
  looks like it didn't take. The device echo still confirms/corrects it.

## 3.19.319

### Fixed
- **Stopping a plan now actually stops it.** Clicking Stop set the plan disabled
  and then, as part of returning the light to Manual, immediately re-wrote the plan
  from a cached copy that still had it enabled — so the plan popped back on. The
  light's Manual/Plan-mode changes on plan start and stop no longer rewrite the
  plan, and the cached plan's enabled flag is kept in sync, so Start and Stop both
  take effect.

## 3.19.318

### Fixed
- **Editing a running plan's light schedule from the plan editor now sticks.**
  "Save & activate" writes the plan and then flips the light into plan mode; that
  mode change was being rewritten into the plan from a stale copy and reverting the
  edit you just saved (e.g. a new light On time snapped back). The plan-mode
  activation no longer rewrites the plan, and the cached plan is refreshed the
  moment a plan is written, so light schedule/target edits from the plan editor
  save correctly. Genuine light edits (target, times, dimming) still apply.

## 3.19.317

### Fixed
- **A running plan's light schedule now shows correctly on the tile and entities.**
  The light's schedule/PPFD times were being overwritten every few seconds by the
  device's own (stale) standalone light block, so a plan set to e.g. 05:00–23:00
  showed as 05:30–00:00 on the tile while the plan view was correct. While a plan
  runs, the device block no longer drives the light's schedule/PPFD/threshold
  entities — the active plan stage is authoritative — so the plan, tile, and
  integration entities all agree.

## 3.19.316

### Added
- **You can now change a running plan's light settings from the integration
  entities.** While a grow plan is active, editing a light's PPFD target, dimming
  range, PPFD/schedule times, or mode now updates the **current plan stage** (the
  controller drives the light from the plan, so these edits previously did
  nothing). Other stages are left untouched; a light power on/off still applies
  live as before.

### Fixed
- **PPFD target + DLI are back on the light tile during a plan.** In "PPFD - Plan"
  mode the tile's µmol/DLI now read from the active plan stage, so they show even
  when the standalone entity is blank — and the plan, the tile, and the integration
  entities now report the same values.
- **A plan light's PPFD dimming range is floored** to a usable 11–100% (like the
  20 µmol target floor), so a stage can't be saved with dimming max 0, which kept
  the light dark even with a valid target.

## 3.19.315

### Fixed
- **A planting-plan light's PPFD target now reads consistently on the plan
  overview.** When a stage's PPFD target was left unset, the plan overview showed
  "PPFD 0" while the stage editor showed the 20 µmol floor (the lowest valid
  target — a light is turned off with its on/off toggle, not a 0 target). The
  overview now shows the same 20 µmol floor, and saving a PPFD-mode stage can no
  longer store a target below the floor, so a plan light can't run "on" but dark.

## 3.19.314

### Fixed
- **Leaf VPD now shows on a strip that uses a 3rd-party (external) sensor.** A
  strip borrowing an external temperature + humidity sensor (e.g. the S-Station on
  a 3rd-party probe) created its Air VPD but not its Leaf VPD. Leaf VPD is derived
  in Home Assistant from air temperature, humidity, and the day/night Leaf Offset,
  so the strip now gets the full Leaf-VPD family (Leaf VPD sensor, Leaf Offset
  Day/Night, and Leaf VPD Min/Max) and computes it from the mirrored readings,
  matching devices on their own Spider Farmer sensor.

## 3.19.313

### Fixed
- **Outlet modes on a strip that uses its own SF sensor now change and stick.**
  When a power strip (e.g. an AC5 with the 3-in-1 sensor plugged in) uses its own
  Spider Farmer sensor, its Temperature/Humidity outlet modes run natively on the
  device. If that strip had previously been on a 3rd-party (external) sensor, the
  integration kept driving and re-parking those outlets in Manual, so every mode
  change reverted after a few seconds. The integration now hands those outlets
  back the moment a strip is no longer on an external sensor, and never drives a
  strip's Temperature/Humidity outlets unless it's on an external sensor. Light
  Env (day/night switching, which needs no sensor) still works on any strip. You
  can switch a strip between its own SF sensor and a 3rd-party sensor freely.

## 3.19.312

### Fixed
- **Changing an outlet's mode away from an Environment mode now sticks on the
  card.** On an external-sensor strip, an outlet driven by the integration
  (Temperature/Humidity/Light Env) is shown with a "virtual" mode. When you
  switched it to a device mode (Cycle, CO2, Time Slot, …), the device changed
  correctly but the card kept showing the old Environment mode — the release was
  applied *after* the mode was published. The integration now releases the outlet
  *before* publishing its mode, and a periodic full config read re-syncs outlet
  modes, so the card reflects the real mode immediately and self-heals.

## 3.19.311

### Added
- **Planting-plan Start/Stop shows a "Please Wait" state.** Enabling or disabling
  a plan takes the controller a few seconds to apply, so the button now reads
  **"Starting — Please Wait…"** / **"Stopping — Please Wait…"** (disabled) until
  the plan actually flips.

### Fixed
- **Tile history graphs no longer show a negative axis floor** for quantities
  that can't go below zero (PPFD, humidity, CO2, VPD, soil) — the y-axis is
  clamped at 0, so a "-65 µmol" tick no longer appears. Temperature (which can be
  below zero) still auto-scales normally. This was only an axis label; the
  readings themselves were always correct.

## 3.19.310

### Changed
- **Temperature source setting now warns about the Spider Farmer app.** While a
  3rd-party (External) sensor is in use, a bold note makes clear you must control
  the device from Home Assistant only — the Spider Farmer app has no access to
  your 3rd-party sensor and will fight the integration's control.

### Docs
- Added a Card **Settings** tab walkthrough (screenshots of every section) to the
  README.

## 3.19.309

### Fixed
- **Removing a controller no longer leaves orphaned soil probes.** When a device
  is deleted (or pruned with "Keep offline devices" off), its soil-probe mappings
  are cleared too, so the Device mappings screen no longer lists stale "soil1 /
  soil2" entries for gone hardware. Probes on a still-present device (or merely
  offline) are untouched.

## 3.19.308

### Fixed
- **CO2 Environment targets now appear on any device with a CO2 sensor** —
  including an S-Station (or strip/panel) that borrows a 3rd-party
  temperature/humidity sensor but reports CO2 from its own 3-in-1. CO2 targets
  were previously dropped for every external-sensor device.
- **A light in Manual mode no longer shows a schedule on its tile.** The stored
  (inactive) schedule is hidden in Manual — so it no longer lingers after a
  planting plan stops. Time Slot / PPFD modes still show their schedule.

## 3.19.307

### Fixed
- **Reboot button now appears on the AC5 / AC10 power strips.** The per-controller
  Reboot button was only created for devices that report an air-sensor block, so
  pure-outlet / external-sensor strips (which report none) never got one. It's now
  created for every controller.
- **Cleaned up a stale "Display Off" entity** left on display panels adopted before
  Display Off became a dropdown — the old version showed as "unavailable" and is
  now removed on startup.

## 3.19.306

### Added
- **Ignore a device's own temp/humidity when it's using a 3rd-party sensor.** A
  device with its own SF probe (S-Station 3-in-1, a display panel) plus an external
  sensor no longer flip-flops between the two — its onboard temperature/humidity/VPD
  is suppressed so only the external sensor drives them. PPFD, CO2 and everything
  else are unaffected. Applies to any device type.

### Fixed
- **Removing a device now clears all of its traces.** Pruning (with "Keep offline
  devices" off) or deleting an offline device removes not just its entities but its
  stored slot mapping, accessory decisions and per-device settings, so it no longer
  lingers as "unknown device" in the Device mappings / accessories screens.

## 3.19.305

### Added
- **"Keep offline devices" off now removes whole gone controllers.** Previously,
  unchecking it only pruned phantom accessory blocks on a *reporting* device; a
  controller that was unplugged or removed lingered on the device page. It's now
  removed after a startup grace window (so a slow-reconnecting device is spared)
  and immediately when you toggle the option off. The default (on) still preserves
  dormant gear.

## 3.19.304

### Fixed
- **Dehumidifier cooldown pill no longer shows a phantom lockout after an HA
  restart.** The countdown was derived from the switch's last-changed time, which
  resets on restart — so a device that never ran looked like it had "just turned
  off." The card now tracks real on→off transitions, and falls back to the switch
  time only while dehumidification is actually demanded.

## 3.19.303

### Added
- **Planting-plan stage light on the stage card.** Each plan stage now shows its
  light schedule (photoperiod + brightness / PPFD target) on one line under
  Temp / Humidity / CO2.

### Fixed
- **Environment tiles follow the running plan stage.** While a planting plan runs,
  the temperature / humidity / CO2 target tiles show the *active stage's* targets
  and update when the plan advances a stage; they revert to your manual targets
  when the plan stops.

## 3.19.302

### Added
- **Two new card settings (Overview section):** "Show quick-toggle row on Overview"
  adds the outlet quick-toggle buttons to the Overview tab; "Hide Energy Usage
  tile" hides the S-Station / metered-plug power tile.

### Fixed
- **S-Station outlet rename now saves.** Entering a custom name in the S-Station's
  Device Type editor now arms the Apply bar and commits the name.

## 3.19.301

### Fixed
- **Env outlet modes now survive an HA restart.** On an external-sensor strip the
  integration parks the outlet in Manual to drive the socket, so there was no
  device evidence to re-adopt from on reboot — the Temperature/Humidity (Cooling/
  Heating/Humidify/Dehumidify) mode was lost and the tile fell back to Manual.
  Adopted env outlets are now persisted to the config entry and reloaded on
  startup. If you set a real non-env mode (Time Slot/Cycle/etc.) from the SF app,
  the entry is released automatically.
- **Dehumidifier cooldown pill reads "Cooldown" (not "Starts in") when it isn't
  being called for.** "Starts in" now shows only when RH is above the actual
  turn-on point (target + deadband) — i.e. it genuinely wants to run but is locked
  out. Also fixed the day/night target used for that check: with no is_day entity
  (external-sensor strips) it now falls back to the env day-cycle window instead of
  defaulting to the night target.

## 3.19.300

### Fixed
- **Env-driven outlets react to threshold changes in ~2–3s instead of up to a
  minute.** Two causes fixed: (1) the control loop now runs **event-driven** — it
  watches the input sensor and the env target/deadband entities and evaluates the
  moment one changes, instead of only on the 15s periodic tick (still kept as a
  backstop); (2) a **setpoint change** (editing a target/deadband, or a day↔night
  flip) now resets the anti-cycle dwell, so the outlet acts on the new threshold
  immediately instead of waiting out the up-to-120s min-on/min-off from the last
  toggle. Applies to Heating/Cooling and Humidify/Dehumidify outlets. The deadband
  still provides hysteresis, and the dehumidifier compressor cooldown is unchanged.

## 3.19.299

### Changed
- **Config/target edits reflect on the tiles ~1.2s sooner.** The post-write
  confirm poll delay was lowered from 2.0s to 0.8s. It's safe: the write is always
  sent before the confirm read and the controller processes messages in order, so
  the read still reflects the new value. (Environment targets, calibration, alarm
  thresholds, etc.) The controller's own reply time (~1–2.5s) still applies on top.

## 3.19.298

### Fixed
- **Outlet on/off now updates fast AND correctly.** The 3.19.296 approach
  (publishing the switch state from the config confirm) could stick a stale value
  on an integration-driven env outlet — that was reverted. Instead, after any
  outlet write (a manual toggle or the integration's env drive), the proxy now
  polls the live `getDevSta` ~2s later, so the tile flips from the authoritative
  live state in ~2s instead of waiting for the next ~10s self-report.
- **Outlet cooldown countdown is now an overlay** pinned to the tile's middle-
  right, so it no longer changes the tile's height (compact, smaller font).

## 3.19.297

### Changed
- **S-Station Device Type "Grow light" renamed to "Light Env"** to match the
  outlet mode label used on the AC5/AC10 strips.

## 3.19.296

### Changed
- **Outlet on/off reflects in ~2s instead of ~10s.** After a toggle (manual or
  integration-driven), the proxy's config confirm poll now also publishes the
  outlet's on/off state, so the tile flips at the ~2s confirm instead of waiting
  for the next live report. Scheduled/cycle outlets are unaffected (their live
  on/off still comes from the device report, so no flicker).

## 3.19.295

### Changed
- **Settings tab sections are now alphabetical** (Colours & tile appearance,
  Dehumidifier cooldown timer, Devices, Header connection info, Layout, Outlets,
  Overview, Smart control, Temperature source, Tile extras, VPD graph).
- **Outlet cooldown countdown moved to the middle of the tile** (right under the
  On/Off value) instead of the bottom.

## 3.19.294

### Added
- **Light Env on the S-Station.** The single-plug S-Station's Device Type picker
  now offers **Grow light**, with a Day/Night selector — the same environment
  day/night-cycle outlet as on the AC5/AC10 strips.

## 3.19.293

### Fixed
- **Light Env tile now colours as an environment mode** (green), instead of
  falling back to the Manual accent. Also reworded the mode note to "Follows the
  environment day/night cycle (from Environment/Planting Plan)".

## 3.19.292

### Added
- **New outlet mode: "Light Env".** An outlet set to Light Env follows the
  environment/planting-plan day-cycle window — ON during the **Day** phase by
  default (a grow light), or during **Night** (a Day/Night selector in the outlet
  editor). It works on any strip's outlets and needs no sensor: the integration
  reads the day-cycle start/stop times (which the plan advances stage to stage)
  and drives the socket, holding the device in Manual. Gated by **Allow device
  control**. The tile shows a Day/Night sub-label. (S-Station single-plug device-
  type UI entry to follow.)

## 3.19.291

### Fixed
- **Dehumidifier cooldown timer section now appears only where relevant.** It was
  gated on "the card has any outlets," so it showed on strips with no dehumidifying
  outlet and hid on cards that lacked outlets. It now shows only when the card
  actually controls a dehumidifier — a dehumidifier device, or an outlet set to
  Humidity/Dehumidifying.
- **Env-outlet direction sub-label shows instantly.** The Cooling/Heating and
  Humidifying/Dehumidifying line on an outlet tile used to appear only after the
  integration's config confirm-poll echoed the direction back (a few seconds'
  lag). The card now shows the chosen direction immediately on Apply; the live
  value takes over once it lands.

## 3.19.290

### Docs
- **README updated** for the recent additions: the per-controller Reboot button +
  `sf.reboot_device` service, the S-Station metered plug and its Power/Voltage/
  Current/Energy entities, and the hotspot add-on's `block_updates` option (block
  or allow firmware OTA updates over the AP).

## 3.19.289

### Changed
- **Reboot button moved to Diagnostic.** It now sits under the device's Diagnostic
  section instead of Configuration.

## 3.19.288

### Fixed
- **Reboot button now actually appears.** In 3.19.287 the button was hung on the
  `sys` block, which is decoded to cached header attributes and never reaches the
  entity-creation path — so no controller ever got the button. It's now created as
  a device-level control (like Display Off) from the first block a controller
  reports, so every panel/strip/S-Station gets a **Reboot** button once it's
  reporting. (No device was harmed by 3.19.287; the button was simply absent.)

## 3.19.287

### Added
- **Reboot a controller from Home Assistant.** Each controller now has a **Reboot**
  button (and an `sf.reboot_device` service for automations) that injects the
  firmware's `setDevRestart` command through the bridge — handy to un-wedge a
  controller (e.g. one stuck mid-OTA) without walking over to pull its plug. The
  controller reconnects on its own once it's back up. Gated by **Allow device
  control** and only active while the controller is online. Only the safe restart
  command is exposed — the firmware's reset/restore (factory-wipe) commands are not.

## 3.19.286

### Fixed
- **Hotspot add-on 0.8.5: correct version banner.** The add-on startup log printed a
  stale version string ("v0.6.7") while running the current code; it now reports its
  real version. No functional change — forwarding and block_updates behave as in 0.8.4.
  Both `block_updates` states are now verified on hardware: off = OTA downloads over
  the AP; on = firmware host resolves to 0.0.0.0 so the download can't start, while
  MQTT/control and NTP keep working.

## 3.19.285

### Added
- **Hotspot add-on 0.8.4: block_updates option.** New add-on toggle (off by default)
  to blackhole the firmware host so controllers can't pull OTA updates over the
  hotspot; control/MQTT and NTP keep working. Turn off to allow updates.

## 3.19.284

### Fixed
- **Hotspot add-on 0.8.3: firmware/OTA downloads work on the AP.** Docker/HAOS
  FORWARD default-drop was silently blocking hotspot clients from the internet, so
  firmware updates stalled at 0% (control/MQTT still worked via the local redirect,
  which masked it). The add-on now whitelists its subnet in DOCKER-USER and the
  watchdog keeps it there — devices can download updates on the hotspot without
  moving to the main network.

## 3.19.283

### Fixed
- **S-Station energy now reads in kWh.** The device reports the energy counter in
  Wh, but the tile published it as-is labelled kWh (e.g. raw 10 showed "10 kWh").
  Now scaled to kWh (raw ÷ 1000), matching the SF app's Energy Usage (e.g. 0.010
  kWh). Power (W) and voltage (V) were already correct.

## 3.19.282

### Fixed
- **Hotspot add-on 0.8.2: self-healing Wi-Fi NAT.** If the host rebuilt nftables and
  dropped the hotspot's masquerade/redirect rules, clients stayed on Wi-Fi but lost
  internet and got stuck on NTP (connected-but-offline until a reload). The add-on
  now re-asserts those rules automatically (~20s watchdog) and logs when it does.

## 3.19.281

### Added
- **S-Station power tile opens a history graph.** Tapping the Energy Usage (Power)
  tile now opens the same inline history graph as the other tiles (6h–7d range,
  tap-for-value), for the power reading.

## 3.19.280

### Added
- **Outlets on the Overview tab.** New Settings toggle (Settings → Overview → "Show
  outlets on Overview") appends the outlet tiles to the Overview tab, under Devices,
  for an all-in-one view. Off by default; saved server-side.

### Changed
- **Settings sections are collapsible.** Overview, Tile extras, Header connection
  info, VPD graph, Devices, Outlets and Layout are now collapsible and start
  collapsed, to cut the initial clutter of the Settings tab.

## 3.19.279

### Changed
- **Stopping a plan turns the light off.** Disabling a planting plan from the card
  now drops the light(s) back to Manual and switches them off, instead of leaving
  them on in Manual.

## 3.19.278

### Fixed
- **Selecting the plan light mode no longer lands on Manual.** The light-mode write
  path didn't recognise "PPFD - Plan" (or "Planting Plan"), so choosing it — or the
  card's auto-switch on plan start — wrote Manual (modeType 0) and the tile showed
  Manual with no PPFD targets. Both now map to mode 1, so the light enters the plan
  schedule and the tile shows the PPFD settings.

## 3.19.277

### Changed
- **Plan light mode shown as "PPFD - Plan".** While a plan runs the light tile now
  keeps the full PPFD view (target, lighting period, DLI, dimming range) and simply
  labels the mode "PPFD - Plan" instead of plain "PPFD", so it's clear the schedule
  comes from the plan. The mode dropdown offers Manual / PPFD - Plan while a plan is
  active.

## 3.19.276

### Fixed
- **Planting Plan light tile no longer goes basic.** With a plan running, a light
  now reads "Planting Plan" whether the controller stores mode 1 or 12, so the mode
  dropdown (Manual / Planting Plan) matches instead of falling back to "Manual", and
  the tile/pop show the full plan-driven schedule (PPFD target, lighting period, DLI,
  dimming range) read-only, with a pointer to edit it on the Planting Plan tab.

## 3.19.275

### Added
- **Plan-driven light schedule now populates the light entities.** While a plan
  runs, the light follows the active stage's light schedule (which lives in the
  plan, not the device light block), so the per-light PPFD/schedule fields — PPFD
  Start/Stop/Target/Fade, Dimming Range Min/Max, Time Slot schedule, Go Dark and
  Turn Off — previously sat on "unknown". The integration now publishes the active
  stage's light1/light2 schedule into those entities, so the card and integration
  show the real plan-driven light settings.

## 3.19.274

### Changed
- **Plan light control refined.** Starting a plan from the card now also turns the
  light(s) on (setting Planting Plan mode alone left them off, as on the SF app),
  and the light Mode dropdown shows only Manual / Planting Plan while a plan is
  running (Time Slot and PPFD return when it stops) — matching the app.

## 3.19.273

### Added
- **Planting Plan light mode.** When a grow plan is running, the controller runs
  the light in a "Planting Plan" mode (device modeType 1, relabelled from "Time
  Slot" while a plan is active — matching the SF app, which offers only Manual /
  Planting Plan for a light during a plan). The integration now decodes and labels
  this, adds it as a valid light-mode option, and maps it on writes. Starting a plan
  from the card puts the light(s) into Planting Plan mode automatically (and returns
  them to Manual when the plan stops), so the light follows the plan and the tile
  shows the correct mode. Previously the card only wrote the plan block, so the
  light stayed Manual/off and its PPFD fields never populated.

## 3.19.272

### Fixed
- **Env outlet direction now tracks changes (Humidify ↔ Dehumidify, Cool ↔ Heat).**
  An integration-driven outlet was auto-adopted on its FIRST env-mode sighting and
  never updated, so flipping an outlet's direction (e.g. O4 to Dehumidifying) left
  the engine running the old direction — a dehumidify outlet behaved like humidify.
  Auto-adopt now refreshes mode/direction from every env-mode device frame, so the
  device config is the single source of truth and Temperature/Humidity behave
  identically. Switching an outlet to a non-env mode hands control back immediately
  (no persistent block that could re-block a later re-selection).

## 3.19.271

### Added
- **Cooldown timer settings (card).** A collapsible "Dehumidifier cooldown timer"
  section in Settings: turn the countdown on/off, choose where it shows (device tile
  and/or outlet tiles), and set the cooldown length (0.5–15 min). Off by default;
  saved server-side. The outlet countdown appears on any outlet running as a
  dehumidifier. (Duration was fixed at 3 min in 3.19.270.)

## 3.19.270

### Added
- **Dehumidifier cooldown timer on the tile (card).** The unit enforces a ~3-min
  compressor lockout after it turns off — it can't restart until that elapses, even
  if SF or the integration commands it on. The dehumidifier device tile now shows a
  live countdown: "Cooldown m:ss" after it turns off, or "Starts in m:ss" when
  dehumidification is being demanded but the lockout is still blocking it, with a
  shrinking bar. Timed from the accessory's last-off, so it's right even if you open
  the dashboard mid-cooldown.

## 3.19.269

### Added
- **Humidity outlets on sensorless strips.** The env-outlet engine now also drives
  Humidity outlets (Humidify / Dehumidify) from the mirrored humidity reading and
  the strip's Environment humidity target — same hysteresis as Temperature.

### Changed
- **Env outlets adopt automatically.** An outlet already set to Temperature/Humidity
  on an external strip (set before updating, or from the SF app) is now picked up by
  the engine on its own — no need to re-open the card and re-apply. Turning the outlet
  to Manual/Time Slot/Cycle from the card hands control back.
- **Acts immediately.** The first decision after adoption/startup no longer waits out
  the min on/off dwell, so it responds right away instead of after ~2 minutes.

## 3.19.268

### Added
- **Temperature-driven outlets on sensorless strips.** An AC5/AC10 on an external
  temperature source has no on-board sensor, so the controller can't run its own
  Temperature-mode outlet control — the socket never switched. The integration now
  drives it: set an outlet to Temperature (Cooling/Heating) and it holds the strip's
  Environment target (day/night) from the mirrored reading, with min on/off dwell to
  stop rapid cycling. The controller is held in Manual under the hood so the socket
  actually switches; the card keeps showing the chosen Temperature/Cooling mode.
  Requires "Allow device control". New service `sf.set_outlet_env` (the card wires
  this automatically on external strips). S-Station Device Type UI shipped in 3.19.267.

## 3.19.266

### Fixed
- **External sensor in °F now reads correctly.** A Fahrenheit 3rd-party sensor
  was converted with the wrong formula (F/1.8), so the tile showed a bogus value
  (e.g. 106.7 for a 74.8°F sensor). Now uses (F−32)/1.8.

## 3.19.265

### Changed
- **Switching a strip back to SF cleans up.** When you set a strip's Temperature
  source back from External to SF, the mirrored temperature/humidity/VPD and the
  Environment targets are removed (with "Keep offline devices" off), so the card
  returns to outlet-only. (With it on, they're kept, per the offline-gear policy.)

## 3.19.264

### Fixed
- **External-sensor strips keep their temp/humidity tiles.** With "Keep offline
  devices" off, the phantom-block pruner was deleting an external strip's mirrored
  temperature/humidity right after they were created (the strip reports no SF air
  sensor of its own). They're now protected, so AC5's borrowed Govee readings show
  on Overview.

## 3.19.263

### Fixed
- **Energy Usage tile now finds the power sensors** (their entity ids are
  name-based: `..._power/voltage/current/energy`), and on an outlet-only device
  like the S-Station the tile shows on the **Outlets** tab (which has no
  Overview).

## 3.19.262

### Changed
- **Display Off is now a dropdown** (Off, 1–10 minutes) instead of an empty
  number box, matching the SF app's picker.

## 3.19.261

### Fixed
- **Overview tab restored on environment-capable strips.** An AC5/AC10 with
  Environment targets or a plan (even with nothing live reporting yet) is no
  longer treated as outlet-only, so its Overview + Environment tabs stay.
- **Phantom Indicator Light removed from the S-Station** reliably now — the prune
  checks the entity registry directly instead of relying on in-memory state, so
  it fires even right after a restart.

## 3.19.260

### Fixed
- **Planting Plan restored on external-sensor strips.** A strip using a 3rd-party
  temp/humidity sensor (e.g. AC5) now shows the Planting Plan under Environment
  again, so its stage targets can drive smart control. A truly sensorless
  outlet-only strip still has no plan.

## 3.19.259

### Added
- **Energy Usage tile on the card** for metered plugs (S-Station) — Power (W)
  with Voltage / Current / Energy beneath, like the SF app.
- **Display Off (Auto Screen Off) control** for controllers with a built-in
  screen (display panels + the S-Station): a 0–10 minute setting (0 = off),
  mapped to the device's `system.scroff`.

### Fixed
- **No phantom Indicator Light on the S-Station.** The single-plug S-Station has
  no status LED (its built-in display shows mode/on), so the Indicator Light is
  no longer created for it, and any one already created is removed.
- **Voltage and Current are now regular sensors**, not diagnostics.

## 3.19.258

### Added
- **Power monitoring for the S-Station (and any metered plug).** When a device
  reports power in its outlet block, four sensors are created: **Power** (W),
  **Voltage** (V), **Current** (A), and **Energy** (kWh, for the Energy dashboard).
  Voltage and Power match the SF app 1:1; Current is scaled from the device's
  centi-amp reading. (Current/Energy scaling is inferred from an idle sample —
  worth a sanity check under a real load.)

## 3.19.257

### Fixed
- **No CO2 targets on a sensor without CO2.** An external-sensor strip (3-in-1
  temp/humidity/VPD, no CO2) no longer shows CO2 Target Day/Night or CO2 Dead
  Zone on its Environment device; any leftover CO2 targets are removed.

## 3.19.256

### Added
- **Smart control (v1): closed-loop humidity → dehumidifier.** Enable it under the
  card's Settings → **Smart control** and the integration holds your humidity
  target itself — smarter than SF's coarse Humidity mode: turns the dehumidifier
  on at Low, escalates Low→High if humidity isn't falling, and eases back to Low
  as it nears target to avoid overshoot, with min on/off timers. Runs continuously
  in Home Assistant (no dashboard needed). A clear warning notes that, while on,
  the integration drives the gear (full Manual) and overrides SF's automation; on
  an HA restart the gear holds its last state. (New `sf.set_smart_control`
  service.)
- **Environment targets return on external-sensor strips.** Once a strip is on a
  3rd-party temp/humidity sensor, its Environment tab and target setpoints come
  back (for planting-plan targets) — still no air calibration (no SF probe).

## 3.19.255

### Changed
- **Temperature source is now a collapsible section** (like "Colours & tile
  appearance") and its controls reuse the card's standard styles — `.seg`
  buttons and a `.toggle-row` + capped `<select>` for each entity picker — so it
  matches the rest of Settings instead of the earlier inline/wrapping layout.

## 3.19.254

### Changed
- **Temperature source picker now uses the card's standard Apply/Discard bar**
  instead of its own button, and the SF sensor / External sensor buttons are
  compact — matching the rest of Settings.

## 3.19.253

### Added
- **External temperature source for outlet-only strips.** A power strip with no
  Spider Farmer air sensor can borrow a 3rd-party Home Assistant temperature/
  humidity sensor. Pick it under the card's Settings → **Temperature source**
  (SF sensor / External sensor); the readings then appear on the card and as
  `sensor.sf_<strip>_temperature` / `_humidity` (with a derived VPD), so you can
  drive the strip's outlets from your own automations. Also settable via the new
  `sf.set_strip_sensor` service. (Phase 1 — automatic outlet control from the
  external sensor comes next.)
- **PPFD target on the Current PPFD tile.** While a grow plan is running and a
  light is in PPFD mode, the tile shows that light's PPFD setpoint beneath the
  live reading.

## 3.19.252

### Fixed
- **Indicator Light no longer greyed out on outlet-only strips.** The strip's
  status-LED switch is now created alongside the outlets (it isn't tied to a
  sensor block), so a pure-outlet AC5/AC10 gets a live, toggleable Indicator
  Light instead of an "unavailable" leftover.

### Changed
- **Outlet-only strips no longer carry sensor-only entities.** A power strip with
  no air sensor won't create Leaf VPD, leaf offsets, the Planting Plan sensor/
  toggle, or the air-calibration numbers. Existing leftovers are removed
  automatically when "Keep offline devices" is unchecked (Settings → the
  integration's Configure). Leave it checked and they're preserved.

## 3.19.251

### Fixed
- **AC5/AC10 can be picked as a card again.** The card editor's Panel device
  dropdown was only offering display panels and single-plug S-Stations; power
  strips with only outlets are now selectable.
- **No more phantom "… Environment" device on sensorless strips.** A power strip
  (AC5/AC10/S-Station) only gets Environment target entities once an air sensor
  is actually attached. With "Keep offline devices" off, a leftover phantom
  Environment device on a sensorless strip is cleaned up automatically.

### Added
- **Outlet-only card mode.** A strip with just outlets (no air sensor, soil, or
  climate/light devices) now hides the Environment, VPD, Calibration, Alerts and
  Overview tabs and the settings that don't apply — a clean outlet-control card.
- **Tile appearance: reset now clears the border too**, and a new "Apply
  appearance to" control chooses whether the custom look applies to sensor,
  device, and/or outlet tiles.

## 3.19.250

### Fixed
- **"Keep offline devices" now takes effect immediately.** Unchecking it
  previously did nothing until a full restart; the option is now applied live,
  so phantom accessory blocks are cleaned up on the next device report. (Whole
  offline devices are still removed via each device page's Delete button.)

## 3.19.249

### Changed
- Tile-extras description updated — the tile history graph is now "6h–7d,
  selectable" (was fixed "6-hour").

## 3.19.248

### Changed
- **"Colours & tile appearance" is now a distinct collapsible bar** (boxed,
  tappable) instead of a plain label.
- Renamed the VPD-graph leaf toggle to **"Enable Leaf VPD."**

## 3.19.247

### Changed
- **Tile appearance moved into a collapsible "Colours & tile appearance" section**
  alongside the other tile colour options in Settings, and its border/background
  now use the same colour-picker (pinwheel) as the rest.
- **Tile graph gained x-axis tick marks + time/date labels** (clock times for the
  hour ranges, dates for 7d).

### Fixed
- **Graph point selection now sticks when you tap it** — a click pins the point
  (value + time stay shown) instead of clearing when your finger leaves; hovering
  still previews.
- **Leaf VPD, when disabled, no longer appears under the Calibration tab.**

## 3.19.246

### Added
- **Tile appearance customization (Settings).** New section to set the corner
  radius, border width, border color, and background for all tiles, with a live
  preview. Saved server-side.
- **Tile graph: time-range dropdown.** Pick 6h / 12h / 24h / 7d for the inline
  history graph; the choice is remembered server-side.
- **Tile graph: point details.** Tap or hover a point on the graph to read its
  value and time in the header; a marker + guide line follow your finger.
- **Leaf VPD show/hide toggle (Settings).** Turns the Leaf VPD tile and its target
  settings on or off.

## 3.19.245

### Fixed
- **Setting a Manual heater/humidifier/dehumidifier level applied the wrong value
  and could turn the accessory on by itself.** The gear and power were sent as two
  separate config writes that raced — the power write carried the *previous* level
  and overwrote the one you picked (so L9 became L8), and turning on used that stale
  level. The gear and power are now committed in a single config write (level +
  on/off together), so the level you choose is exactly what's applied, and changing
  the level no longer turns the device on on its own.

## 3.19.244

### Fixed
- **Blank device tile during a quick-toggle.** The mode-summary line was being
  hidden while the optimistic off window was active, leaving the tile looking
  blank. It now stays visible (the grey off-state already prevents the colour flash).
- **Quick-toggle now works regardless of mode.** A device idling in an auto mode
  (e.g. heater in Temperature, not currently heating) counts as "on" for the quick
  row, so you can quick-toggle it off — previously it could only be toggled while
  actively running. The quick button also lights when a device is enabled in an
  auto mode.
- **Apply/Saving waits for the value to actually change on every tab.** The
  "Saving…" now watches the entities being changed (Environment targets, device
  toggles, calibration, …) and clears once one of them updates — no longer showing
  "done" before the values move. Falls back to a longer grace, 12 s hard cap.

### Changed
- **Power toggle only shows in Manual mode** for the heater, humidifier,
  dehumidifier, fan, and blower — the other modes are driven by the mode itself,
  not the power toggle.
- **Switching a device to Manual defaults its power toggle to off**, so it doesn't
  silently stay on when you drop out of an auto mode.

## 3.19.243

### Fixed
- **Heater/humidifier tile flickered on/off (~every 6 s) while enabled but idle in
  an auto mode (e.g. Temperature).** The operation log kept replaying its last
  "on" every status frame while the live reading correctly said the accessory was
  idle, so the two fought and the tile flickered. The live status level is now the
  sole source of the running state (it reports the idle 0 correctly); the op log is
  used only to turn a tile off, never on. Confirmed live: a heater actively heating
  stays steadily on, and an idle-but-enabled heater no longer flickers.

### Changed
- **Apply/Save "Saving…" now holds until the toggle actually moves.** For a device
  Apply it waits for that device's own state to change (with a 12 s safety cap),
  instead of a short fixed delay — so it no longer shows "done" a few seconds before
  the switch flips.

## 3.19.242

### Fixed
- **Dehumidifier tile flashed a stale "Low" / on-state when applying a mode +
  power-off change.** Two causes: (1) the dehumidifier's level sensor never
  refreshed from live frames, so it stayed stuck (e.g. "Low") — it's now published
  authoritatively from the config as the Low/High gear (the dehumidifier has only
  Low/High levels; on/off is a separate state). (2) Applying a power-off drops the
  accessory to Manual first, which the controller briefly echoes as an enable
  before the off; the tile now renders off immediately through that window (like
  the quick-toggle off), so it no longer flashes on.

### Changed
- **Apply/Save now shows "Saving…" until the change has actually landed.** The
  spinner previously cleared after a fixed 1.5 s; it now stays up until the device
  reports back (with an 8 s safety cap), so it reflects the real write.

## 3.19.241

### Fixed
- **Fan/blower "Standby Speed" dropdown was empty until you toggled the gear off
  Automatic and back.** In Environment mode the Standby options are built to sit
  below the running gear/speed. When the Environment config hadn't been fetched yet
  the gear read blank (while the selector still showed "Automatic"), which collapsed
  the Standby range to nothing. A blank/unknown gear is now treated like Automatic —
  the full Standby range shows immediately, no gear round-trip needed.

## 3.19.240

### Fixed
- **Brief "Manual" flash on the tile when quick-toggling a scheduled device off.**
  Quick-off drops a scheduled device (Time Slot / Cycle / Environment) to Manual
  before powering it off, which momentarily painted the tile in the Manual-mode
  colour before it went off. The tile now shows OFF immediately when you quick-off
  (optimistic), so the Manual step never flashes; it falls back to the live state
  if the power-off doesn't take.

## 3.19.239

### Fixed
- **Climate tiles briefly flash "on" a few seconds after you switch them off
  (heater / humidifier, and the heater on power strips).** Turning a climate
  accessory off from the card is a config change, which the controller's operation
  log records as a mode change (no "off" entry) — so the op log keeps its last
  "on" entry. A getDevOpLog fetch 5–15 s later replayed that stale "on" and the
  bridge flashed the tile on until the next status frame corrected it, even though
  the device was off. The bridge now treats a config "switched off" (`mOnOff:0`)
  as authoritative: the op log can no longer turn a switched-off accessory on (a
  disabled unit can't be running). Verified against live logs where a heater
  turn-off was followed by a stale opType-1 op-log entry.

## 3.19.238

### Fixed
- **Dehumidifier stuck showing "on" after being switched off.** Follow-up to
  3.19.237. The dehumidifier's operation log can miss the turn-off entirely
  (switching it off via a mode change logs no "off" entry), leaving a stale
  "on" that the bridge kept republishing over the real state — so the tile stayed
  on after the unit was switched off. The dehumidifier's on/off is now owned
  solely by the config `mOnOff` (the actual switch state), which is always
  current; the op log no longer drives it (the heater and humidifier still use the
  op log, since their live `level` reports real running state). Verified against
  the live ac5 logs (config `mOnOff:0` after switch-off).

## 3.19.237

### Fixed
- **Dehumidifier stuck showing "off" while switched on.** A dehumidifier's live
  status frame reports only its `level`, which for a dehumidifier is the Low/High
  **gear** — not a running output (a unit running at Low reports `level:0`). The
  decoder treated `level:0` as "off" and, because status frames arrive every few
  seconds, kept forcing the tile off even though the unit was on. The dehumidifier's
  on/off now comes from its authoritative signals — the config `mOnOff` (switch
  state) and the operation log (opType 1 on / 2 off) — and the gear `level` is no
  longer misread as on/off. Heater and humidifier are unchanged (their live `level`
  really is a running output). Verified against the live ac5 logs (config
  `mOnOff:1`, op-log `opType 1`).

## 3.19.236

### Changed
- **Device tiles show the full auto-mode name.** A heater/humidifier/dehumidifier
  running in an auto mode now reads "Temperature" / "Humidity" in full on the tile
  instead of the abbreviated "Temp" / "Humid".

## 3.19.235

### Fixed
- **Climate accessories stuck showing "off" while running (heater / dehumidifier /
  humidifier).** The op log encodes on/off as `opType` 1 = on and 2 = off, but it
  also emits `opType: null` entries for mode/level/status changes. Those null
  heartbeats were being read as a turn-off, so a mode report arriving a second after
  an accessory turned on flipped its tile (and switch) back to off — and the switch
  could not be toggled because it already believed it was off. The bus now ignores
  null-`opType` entries and tracks the newest real on/off transition. Confirmed
  against live op logs for both heater (devType 25) and dehumidifier (devType 26).

### Added
- **Hourly tick marks on the log timelines.** Both the Outlets Log and the Device
  Log now draw subtle vertical gridlines over each timeline track — hourly on the
  24h range, daily on the 7d range — with matching time labels along the axis, so
  it's easier to read when a state change happened.

## 3.19.234

### Changed
- **Settings layout tidy-up.** The "Custom outlet names" description now sits below
  its toggle (was above). "Show outlet names on quick buttons" moved up to be the
  first sub-option directly under the "Quick-toggle outlets row" toggle (only shown
  when that row is on).

## 3.19.233

### Added
- **Settings toggle: "Show outlet names on quick buttons."** A sub-option under the
  quick-toggle outlets row. On → buttons show the outlet number + name (e.g.
  `4-Heater`, or just the number for an unnamed outlet). Off (default) → a status
  dot + number. Saved server-side with the other card settings.

## 3.19.231

### Added
- **"Copy from…" on outlets.** The outlet pop now has a "Copy from…" button next to
  "Copy to…". It lists every other outlet (grouped per strip); clicking one pulls
  that outlet's mode + config into the current outlet (and clears any remembered
  quick-toggle profile). "Copy to…" still pushes the current outlet's config out to
  others.

## 3.19.230

### Changed
- **Device quick-toggle buttons drop the status dot.** The device quick row now
  shows just the icon + name (the lit color states still convey on / saved-profile);
  the little dot is gone. The outlet quick row keeps its numbered dot.

## 3.19.229

### Changed
- **PPFD photoperiod ties to the auto-read light.** The View summary line now shows
  light duration (e.g. `… · 25% brightness · 18h light`). On the Settings tab, when
  "Auto-read brightness from a light" is on and the source is a Spider Farmer light,
  the Photoperiod box is auto-filled from that light's schedule (PPFD window
  preferred, else Time Slot) and greyed out; uncheck auto-read to set the hours
  manually. (Replaces the separate "Follow light schedule" checkbox from 3.19.228.)

## 3.19.228

### Changed
- **PPFD card: photoperiod moved to the Settings tab as a number box** (next to
  Number of plants, staged with Apply/Discard, saved server-side).

## 3.19.227

### Changed
- **Settings segmented buttons are more compact.** The choice buttons (colour
  source, highlight modes, etc.) now show a smaller icon inline to the left of the
  label instead of a large stacked icon, roughly halving their height.

## 3.19.226

### Fixed
- **Plan "My templates" now save reliably and show in the list.** They were stored
  only in the browser's localStorage, which on a busy HA frontend is often at quota
  — the write threw and the template silently never saved (empty list). They now
  persist server-side in the panel's card_options (`plan_templates`), so they save,
  appear in the picker, survive reloads, and sync across devices.

### Added
- **"Template saved" confirmation.** Saving a plan as a template shows a green
  "✓ <name> saved to My templates" message next to the button.

## 3.19.225

### Changed
- **Tile target ranges use cleaner decimals by unit.** Temperature (°F/°C),
  humidity/moisture (%) and CO₂/PPFD targets now show whole numbers (e.g.
  `target 68–80 °F`, `40–60 %`); Soil EC shows one decimal (`1.0–2.5 mS/cm`);
  VPD keeps two (`0.80–1.20 kPa`).

## 3.19.224

### Fixed
- **Device quick-toggle off now works for scheduled devices.** A device running a
  scheduled mode (Time Slot / Cycle / …) ignores a bare `turn_off` — the schedule
  immediately turns it back on — so quick-off appeared to do nothing and the
  "Quick Toggle Active" badge never showed. Quick-off now drops the device to
  Manual first, then powers it off (verified live), and remembers the prior mode;
  quick-on re-selects that mode to restore it. Manual devices still power off
  directly.

## 3.19.223

### Added
- **Device Log tab + device quick-toggle row (mirrors the outlet features).**
  - A new Settings → Devices section adds **Show Device Log tab** — a "Device Log"
    tab with a 24h/7d on-off timeline per device (lights, fan, blower, heater,
    humidifier, dehumidifier) from recorder history, tap a row for recent events.
    Selectable as the card's Default tab.
  - **Quick-toggle devices row** (gated) shows a compact row of icon+name buttons
    above the device tiles for fast on/off, with the same three lit states as the
    outlet row (off / on = green dot+name / saved profile = green box) and a
    "Quick Toggle Active" tile badge.
  - **Remember device settings** (sub-option): on quick-off the device's mode is
    saved (server-side in card_options, `dlq_<device>`, syncing across devices);
    on quick-on the mode is re-selected so the controller re-applies that mode's
    settings instead of dropping to a bare manual on. A manual change to the
    device clears the saved profile.

## 3.19.222

### Changed
- **Quick-toggle button states refined.** Off is neutral; an outlet that's simply
  on (no saved profile) shows a green dot + green number (no box highlight); an
  outlet with a saved profile to restore shows the full green box (border + tint)
  plus green dot + number.

## 3.19.221

### Changed
- **Quick-toggle button now shows two green states.** When an outlet is simply on
  with no saved profile, its quick-toggle button lights the dot AND the number
  green (a plain "it's on" indicator). When an outlet has an actual saved profile
  to restore, the button keeps the profile-active look (green dot). Off with no
  profile stays neutral.

## 3.19.220

### Changed
- **Quick-toggle buttons light up only when a profile is active.** The numbered
  quick-toggle buttons previously lit whenever the outlet was on; they now light
  only when that outlet has a saved quick-toggle profile to restore (matching the
  "Quick Toggle Active" tile badge), not merely because the outlet is powered.

## 3.19.219

### Added
- **"Quick Toggle Active" badge on outlet tiles.** When an outlet is off and has a
  saved quick-toggle profile to restore, a small two-line accent label appears in
  the lower-right of its tile. It reads the server-side profile, so it shows on any
  device.

### Changed
- **A manual change clears the saved quick-toggle profile.** Editing an outlet's
  mode/power and applying, or copying settings onto it, now invalidates its
  remembered profile (badge disappears, no stale restore). A successful quick-on
  also consumes the profile. So the remembered state only lives between a quick-off
  and the next action, and any manual intervention wins.

## 3.19.218

### Changed
- **Quick-toggle "remember settings" is now stored on the controller, not the
  browser.** The remembered outlet snapshot is persisted to the panel's
  `card_options` (via `sf.set_card_option`, key `olq_<slot>_<n>`), with the
  in-memory cache kept only as a same-session fast path. This means a scheduled
  outlet you switch off on one device can be restored to its prior mode from a
  different device (or after a page reload), and it no longer depends on the
  browser's localStorage (which can be at quota on a busy HA frontend).

## 3.19.217

### Fixed
- **Quick-toggle remember now works even when the browser's localStorage is
  full.** The remembered outlet snapshot was written only to localStorage, which
  on a busy Home Assistant frontend is frequently at quota — the write threw, the
  snapshot was silently dropped, and restore fell back to Manual. The snapshot is
  now held in memory (the source of truth for restore) with localStorage kept
  only as a best-effort backup, so quick off→on restores the outlet's prior mode
  regardless of storage pressure. (Diagnosed live: localStorage was at quota with
  948 keys; snapshot writes were throwing.)

## 3.19.216

### Fixed
- **Quick-toggle "remember settings" now restores the outlet's mode.** Toggling a
  scheduled outlet (Cycle/Time Slot/Temperature/…) off then back on with
  remember-settings enabled dropped it to Manual. The restore re-applied the
  saved mode but then also sent a bare `switch.turn_on`, which forces Manual and
  clobbered it. Restore now applies the saved mode/config (and Time Slot periods)
  without the extra turn-on, so the outlet resumes its previous mode; a plain
  manual-on is only used when there's no remembered mode.

## 3.19.215

### Fixed
- **VPD stage buttons auto-stack on mobile.** The Propagation/Vegetative/
  Flowering/Custom row was forced onto one line and clipped "Custom" on narrow
  phone widths; it now wraps (centered) so the buttons stack when they don't fit
  and stay on one line where they do.

## 3.19.214

### Fixed
- **VPD graph no longer bleeds into the Environment tab.** The new VPD-tab
  renderer shared the method name `renderVpd()` with the Environment tab's
  existing "VPD kPa" day/night range summary, so since 3.19.207 the full VPD
  grid was overriding that summary and rendering at the bottom of Environment.
  The tab renderer is now `renderVpdTab()`; the Environment tab shows its compact
  VPD-range summary again, and the grid only appears on the VPD tab.

## 3.19.213

### Fixed
- **"Save as template" button no longer clips its label.** The button was
  inheriting the full-width, zero-horizontal-padding plan-button style inside the
  editor's input row; it now sizes to its text with proper padding.

## 3.19.212

### Added
- **Planting-plan templates.** Starting a plan now offers **From template** or
  **Custom**. The template picker lists five built-in **System templates**
  (Seedling cultivation, Cloning and seedling, Vegetative growth, Flowering
  period, Dry — Vegetative & Flowering use the exact values from the controller,
  the rest are sensible editable defaults) plus your own **My templates**.
  Picking one seeds the plan editor (dates are set by you on apply), where you
  can edit every target/light and then **Save & activate** to the controller
  and/or **Save as template** to store your edited version. Per-parameter
  deadbands show inline. You can also add a template as a stage to an existing
  plan via **+ From template**. My templates are saved on this device
  (browser localStorage) and are not pushed to the SF cloud.

## 3.19.211

### Changed
- **VPD "use planting plan" source is greyed out when no plan is active.** The
  target-source link only lets you switch to the planting plan when a plan is
  actually running for the device; otherwise it's shown greyed and
  non-clickable (with a "No active planting plan" tooltip).

## 3.19.210

### Changed
- **VPD markers are now labeled circles.** The air point is a white circle and
  the leaf point a green circle (was a triangle + hollow circle). The on-graph
  "air"/"leaf" text is gone; instead a second centered legend row under the phase
  colors keys the markers (● air / ● leaf, leaf shown only when leaf VPD is on).

## 3.19.209

### Changed
- **VPD tab header rows are now centered.** The growth-stage buttons, the target-
  source line, the air/leaf VPD readout + status chip, and the Air/RH line are all
  centered above the chart for a tidier, symmetric layout. (The hollow white
  circle on the grid is the leaf-VPD point; the triangle is the air point.)

## 3.19.208

### Changed
- **VPD grid orientation now matches the ha-vpd-chart layout.** Humidity runs
  along the top of the chart, high on the left → low on the right, and
  temperature is inverted (low at the top → high at the bottom) — so the moist,
  low-VPD blue zone sits top-left and the hot/dry red zone bottom-right. The
  phase legend is centered under the chart, and the stage buttons
  (Propagation / Vegetative / Flowering / Custom) now fit on a single row.

## 3.19.207

### Added
- **VPD graph tab.** A new optional "VPD" tab renders a vibrant temperature ×
  humidity phase chart in the ha-vpd-chart style — distinct bright bands
  (blue → teal → green → yellow → orange → red) with smooth anti-aliased edges,
  a live air-VPD marker + crosshair, and axis labels in the panel's own unit
  (°C/°F). A **Grid / Trend** switch flips to a 24h VPD line (from recorder
  history); growth-stage buttons (Propagation / Vegetative / Flowering / Custom)
  set the target band, with an optional **Highlight** mode that dims everything
  outside the active band and a "use planting plan" source that reads the stage
  from an active plan. Uses the panel's existing air temp + humidity — no new
  entities.
- **Two Settings toggles** under a new "VPD graph" section: **Enable VPD graph**
  (adds the tab, gated) and, once enabled, **Show leaf VPD too** (adds the leaf
  VPD reading and a hollow leaf marker alongside air VPD). VPD is also selectable
  as the card's **Default tab**. Both toggles persist per-panel via
  `sf.set_card_option` (`vpd_graph` / `vpd_leaf`), so they survive upgrades and
  sync across your devices.

## 3.19.206

### Changed
- **Copy-outlet-config now spans every strip, grouped in columns.** The "Copy
  to…" list previously only showed the source strip's outlets; it now enumerates
  all outlet strips in the instance, one column per strip, with the source
  outlet's strip first and tagged "current" (columns stack on narrow screens).

## 3.19.205

### Fixed
- **Environment / Calibration / Alerts / Settings tabs were unclickable in
  3.19.204.** A find-replace while adding the Apply "saving…" state made the
  new `saveBar` helper call itself, so any tab that renders an Apply bar hit
  infinite recursion (`Maximum call stack size exceeded`). Fixed the helper.

## 3.19.204

### Added
- **Copy an outlet's config to other outlets.** Open an outlet and use the new
  "Copy to…" button to pick other outlets (across any strip) and apply this
  outlet's mode + config (schedule / device type / cycle timings) to them in one
  go. On/off state isn't copied.
- **Quick-toggle outlets row.** A new Settings toggle ("Quick-toggle outlets row",
  outlets only) shows a compact row of numbered on/off buttons above the outlet
  tiles. A sub-option, **"Remember outlet settings on toggle"** (default off),
  makes quick-on restore the outlet's last mode/config (saved when you quick-off
  it) instead of a bare on/off that reverts the outlet to Manual.

### Changed
- **Apply buttons show a brief "Saving…" state.** After pressing Apply, the bar
  shows a spinner + "Saving…" and disables for ~1.5s so you don't double-submit.

## 3.19.203

### Fixed
- **Default-tab list wrongly hid Outlets for AC strips.** The 3.19.202 gating
  used nested-strip detection, which is empty for a standalone AC5/AC10/
  S-Station panel, so "Outlets" (and "Outlets Log") disappeared from the Default
  tab dropdown for those. Now AC / S-Station strips always list Outlets (they're
  outlet devices by type); only CB / display panels (dp) gate on actual nested
  outlet strips.

## 3.19.202

### Added
- **"Outlets Log" is selectable as the card's Default tab** (visual editor), when
  outlets exist and the Outlets Log tab is enabled.

### Changed
- The **"Outlets" Default-tab choice now only appears when the panel has
  outlets**, instead of always.

## 3.19.201

### Added
- **Outlets Log tab.** A new Settings toggle ("Show Outlets Log tab", shown only
  when the panel has outlets) adds a tab with a per-outlet on/off timeline — a
  24h/7d strip where green = on — so you can see at a glance what each outlet has
  done. Tap a row to expand its last 10 switch events (time + on-duration). Data
  comes from Home Assistant's recorder history of each outlet switch; custom
  outlet names are respected.

## 3.19.200

### Added
- **Optional connection info in the card header.** A new Settings toggle ("Show
  connection info") puts the controller's online status + Wi-Fi signal bars in
  the top-right of the header, on the name row. Signal colour follows strength
  (green ≥ -67 dBm, yellow -67…-75, red < -75). When the controller is
  hard-wired (Ethernet), it shows a network icon instead of the Wi-Fi bars.
- **Custom signal source.** When the controller isn't on the bundled Wi-Fi AP
  (another AP or hard-wired), a second toggle lets you point the signal bars at
  any `signal_strength` entity (e.g. from your router/AP integration).

### Changed
- **`getSysSta` is now decoded** for its `sys` block (firmware, uptime, Wi-Fi
  rssi/connected), which was previously ignored. The Wi-Fi values are cached and
  exposed as `wifi_rssi` / `wifi_online` **attributes on the existing
  `alarm_settings` sensor** — no new diagnostic entities are created.

## 3.19.199

### Added
- **Outlet tiles show the full current mode on a second line.** Temperature
  outlets read Heating/Cooling, Humidity read Humidifying/Dehumidifying, and CO2
  read Aeration/Exhaust (colour-coded), pulled from the outlet's device-type
  setting. Time Slot shows the on-window (e.g. `05:00–23:00`, with `+N` when
  there are extra slots) and Cycle shows the run/off timing plus execution count
  and start (e.g. `15m on · 45m off · ×3 @ 12:00`). Manual shows no extra line.

## 3.19.198

### Changed
- **PPFD Settings tab is now Apply/Discard-gated, like the other cards.** Changes
  to the auto-read brightness source, number of plants, and tent dimensions
  preview live but only persist when you press Apply; Discard reverts them to the
  last saved values. The View tab (model, light/plant height, brightness,
  photoperiod) still saves automatically as you drag.

## 3.19.197

### Fixed
- **hassfest/validation error in services.yaml.** The `set_sensor_heating`
  service's `on` field key was parsed by YAML as a boolean, failing the services
  schema ("expected str … Got {…}"). Quoted the key so it's a string.

Note: if upgrading a manual install, delete the now-unused
`custom_components/sf/cards/ppfd-3d-card.js` — it was folded into
`spider-farmer-card.js` in 3.19.193 and unzipping an update won't remove it.

## 3.19.196

### Fixed
- **PPFD auto-read light source is now remembered across reloads.** The card was
  choosing where to store its settings based on the selected light, so picking a
  source saved it to that light's panel while a fresh load read a different panel
  and never saw the choice. Storage is now pinned to an explicit `panel:` (or a
  deterministic default), independent of the selected source.

### Changed
- **Enabling "Auto-read brightness" now auto-selects the first available light**
  so the feature does something immediately, and the manual Brightness slider
  only locks when a source is actually being read.

## 3.19.195

### Fixed
- **PPFD View tab no longer goes black after visiting Settings.** The 3D canvas
  now stays mounted (just hidden) when switching tabs, so the WebGL context
  survives instead of being torn down and rebuilt empty.
- **The auto-read light-source dropdown is remembered.** The select is now bound
  to the saved source, so it shows (and keeps) your choice on reload.
- **Light and plant orientation follow the tent.** When the tent is wider than it
  is deep, the fixture, its cone, and the plant row rotate 90° to line up with
  the long axis — fixes the light appearing rotated for e.g. a 4×2 tent.

### Changed
- **PPFD default view is zoomed out to frame the whole tent** on load (auto-fit
  to tent size; your wheel-zoom is respected afterward).
- **Number of plants moved to the Settings tab** (from the View slider).

## 3.19.194

### Changed
- **PPFD tent dimensions now adjust in 0.1 steps** (both feet and metres),
  instead of the old 0.5 ft increments, so tent size can be dialed in exactly.

### Fixed
- **PPFD localStorage cache self-heals when the browser's storage quota is
  full.** On HA origins packed with custom cards, the card's instant-paint cache
  could hit `QuotaExceededError` and silently skip; it now prunes its own stale
  `ppfd3d:*` keys and retries. (Server-side settings were always saved regardless
  — this only restores the faster first paint on reload.)

## 3.19.193

### Changed
- **PPFD card rebuilt on the same Lit engine as the Spider Farmer card.** The
  hand-written vanilla `ppfd-3d-card.js` is retired and the PPFD visualizer is
  now a Lit element built into the one `spider-farmer-card.js` bundle (card
  v0.20.56), sharing the spider cards' proven registration, cold-load self-heal,
  and card-picker code. This resolves the long tail of PPFD reliability issues:
  the card no longer freezes while dragging sliders (the 3D scene now rebuilds at
  most once per animation frame instead of on every input event), settings save
  and reload correctly, tent size and the light-source dropdown persist, the card
  reliably appears in the "Add card" picker, and the intermittent
  "Configuration error" on refresh is gone.
- **Settings persistence simplified and made deterministic.** Like the spider
  card, the PPFD card keys its saved settings off an explicit `panel:` (with a
  deterministic fallback) and a stable key derived from `card_id` (or the
  configured `light_model`, else `main`). Settings write straight through to the
  server `card_options` blob and a local cache — no more Apply/Discard staging,
  no auto-incrementing keys, no card duplication after a restart. Two PPFD cards
  for different lights get separate saved settings automatically; give two cards
  the same model a distinct `card_id` to keep them independent.

### Fixed
- Only one card file is served now (`spider-farmer-card.js`), and the old
  standalone `ppfd-3d-card.js` resource left behind by earlier installs is
  automatically un-registered on upgrade, removing the dual-file loading race
  that caused "custom element doesn't exist" / needing several refreshes.

## 3.19.192

### Changed
- **PPFD card auto-keys its saved settings — no manual title/card_id needed** (card
  v4.7). When neither `card_id` nor a custom title is set, the card derives a stable
  key from its own config, so two differently-configured PPFD cards never collide,
  and two byte-identical cards get an auto-incremented suffix (`.0`, `.1`). Explicit
  `card_id` or a custom title still take precedence.

## 3.19.191

### Fixed
- **PPFD card "loading / locked-up 3D" on slider moves.** The options-update listener
  was re-registering the dashboard cards on *every* config-entry change — including
  each PPFD auto-save (a `card_options` write) — which made the frontend reload the
  cards mid-slider. Card registration now happens only at setup, so saves no longer
  reload the cards.
- **PPFD card settings no longer collide/duplicate across cards.** Two cards with the
  same title shared one saved blob, and the panel they saved under was picked
  non-deterministically (so they'd swap on reload). Persistence now keys by
  `card_id` (new, optional) or title, and resolves the storage panel deterministically
  (card v4.6). Give each PPFD card a distinct `title`/`card_id` so each saves
  independently.

## 3.19.190

### Fixed
- **Cleaning entities now created even when a controller is mid-clean at startup.**
  The sensor-cleaning entities were gated on the air temp/humidity evidence, which
  the controller withholds during a clean — so a panel that was cleaning when the
  integration (re)started never got them (and its card showed no cleaning
  status/section). `sensorHeating` is now its own evidence token, so the entities are
  created whether the sensor is reporting or mid-clean.
- **Cleaning time-left now shows on the card.** The card read the wrong entity id
  (`…_remaining`); it now reads `sensor.sf_<slot>_sensor_cleaning_time`.

## 3.19.189

### Added
- **Start/stop sensor cleaning from the card.** New `sf.set_sensor_heating` service
  (captured wire command `setSensorHeating {on:0|1}`, gated by Allow device control)
  and a **Sensor Cleaning** section at the bottom of the tent card's **Calibration**
  tab (card 0.20.54): a ~2 h/cooldown note, live time-left, and **Start** / **Stop**
  buttons that grey out by state (Start greys while running, Stop greys while idle).
  Cooling (phase 2) is distinguished from cleaning (phase 1) via a new
  `sensor.sf_<slot>_sensor_cleaning_phase`, and the tile badge now reads
  "Cooling · Xm" during the cooldown.

## 3.19.188

### Added
- **Sensor self-clean status.** The air temp/humidity probe's "Sensor cleaning" heat
  cycle is now surfaced from the controller's `sensorHeating` block: a
  `binary_sensor.sf_<slot>_sensor_cleaning` (on while it runs) and a
  `sensor.sf_<slot>_sensor_cleaning_remaining` (seconds left). During the cycle the
  controller stops reporting air temp/humidity/VPD, so the **Spider Farmer card now
  badges the Air Temp / Air Humi / VPD (and Leaf VPD) tiles with a brush icon and
  shows `--` plus a `Cleaning · Xh Ym` countdown** (card 0.20.53), mirroring the SF
  app — instead of those tiles looking like a dead sensor.

## 3.19.187

### Added
- **PPFD 3D card: settings persist server-side + Apply/Discard** (card v4.5). Every
  card setting (light model, tent size, light/plant height, plants, photoperiod,
  brightness source) now saves into the integration's config entry via
  `sf.set_card_option`, so it **survives a refresh and syncs across all devices** —
  not just the browser that set it. View-tab controls save automatically as you
  adjust them; the Settings tab (brightness source + tent size) stages changes behind
  **Apply** / **Discard** buttons. The card ties its saved settings to a Spider Farmer
  panel (auto-detected, or from the chosen brightness light, or an optional `panel:`
  config) and keys them by card title; it falls back to local storage when no panel
  is present.

### Fixed
- **PPFD card stat tiles** now center the value with the unit (μmol/m²/s) on its own
  line beneath it, and the Light & plants slider labels no longer wrap at 100 %.

## 3.19.186

### Changed
- **PPFD 3D card: Tent dimensions moved to the Settings tab** (card v4.4). The View
  tab keeps the 3D view, stats and the Light & plants sliders; tent width/length/
  height now live under Settings alongside the brightness options.

## 3.19.185

### Added
- **PPFD 3D card: Settings tab + auto-read brightness** (card v4.3). New **Settings**
  tab with a light-source dropdown and an **Auto-read brightness** toggle. The
  dropdown lists Spider Farmer **light** entities (live actual brightness) and their
  **Schedule Brightness** targets, so you can drive the PPFD from either the live or
  the target value; the redundant `*_brightness` sensor is omitted. The card's
  Brightness value tracks the chosen source live (`brightness` 0–255 → %; off,
  unknown or unavailable → 0 %).
  The choice persists locally per card. The manual **Dimmer** control is renamed
  **Brightness**.

## 3.19.184

### Changed
- **Device accessories step: collapsed per-device tree + compact checklist.** Each
  controller now starts **collapsed** (just its name) — expand it to toggle its
  accessories. The accessories are a single dense multi-select checklist (Light 1 /
  Light 2 / Fan) instead of one spaced-out toggle row each, so the whole fleet fits
  without scrolling. (HA form fields can't be laid out horizontally, so this is the
  most compact the dialog allows.)

## 3.19.183

### Fixed
- **PPFD 3D card intermittently showed "Configuration error" on refresh** (card
  v4.2). Diagnosed live: on some hard refreshes the card's element registration was
  silently skipped by a `customElements.get()` guard that mis-reported the tag as
  already-registered (the tag was actually free), so the element never defined and
  Lovelace rendered a config error until the next refresh. The card now registers
  **unconditionally** (define-and-catch, plus a short self-heal retry), so it always
  comes up. Also removed a stale `getConfigElement` that referenced a non-existent
  `ppfd-3d-card-editor` (which broke the card's visual Edit pane) — it now uses HA's
  YAML editor.

## 3.19.182

### Changed
- **Device accessories options step is now a per-device tree.** Configure →
  Device accessories lists each controller as its own collapsible section with a
  checkbox for every accessory it actually reports — Light 1, Light 2, Fan.
  Accessories a device never reports are omitted (a fan-only strip shows Light 1
  + Fan; a full panel shows all three; an accessory you've turned off stays
  listed so you can turn it back on). Replaces the earlier single flat
  "device — accessory" checklist. Toggling still tears entities down / brings
  them back exactly as before.

## 3.19.181

### Added
- **PPFD 3D card: three new light presets — SE5000, SF7000, G1000W** (card v4.1),
  alongside the existing SE4500 / SF2000. Each preset's center/avg/edge PPFD-by-
  height curve is derived from Spider Farmer's published PPFD maps (SE5000 10"/12",
  SF7000 12"/18"/24", G1000W 12"/16"), with center/avg modeled inverse-square and
  edge as a height-dependent fraction of the canopy average between/beyond the
  measured heights.
- **PPFD 3D card follows the HA unit system.** New `unit_system` option
  (`auto` | `metric` | `imperial`, default `auto`). In `auto` the card reads the
  Home Assistant instance's unit system and shows light/plant heights in cm and
  tent dimensions in metres for metric users (inches/feet for imperial).

## 3.19.180

### Fixed
- **Cards not loading on mobile.** Reverted the card-registration change from
  3.19.177: the integration again registers each card **both** as a Lovelace
  resource *and* as a frontend extra-module URL (the app shell / mobile relies on
  the extra-module URL). 3.19.177 dropped the extra-module URL whenever the
  resource path succeeded, which left the cards unavailable in the mobile app.
  The earlier duplicate-picker / non-loading reports were caused by downgrading
  without first removing the newer version's Lovelace resource entry (a stale
  `?v=`), not by the dual-path registration.

## 3.19.179

### Changed
- **Fan tile display (card 0.20.52).** The lower-right **Stby** badge now shows
  the standby gear as a percentage (gear 4 → `Stby 40%`) to match the tile's main
  value and the SF app. The **Environment** mode summary is now two lines —
  `Environment` on top, the run mode (e.g. `Temp/Humid`) below — instead of one
  combined `Enviro · …` line.

## 3.19.178

### Docs
- **README updated for the always-installed cards.** Removed the "Install Spider
  Farmer dashboard card" checkbox references (cards install automatically now),
  documented that the dashboard cards register themselves on install, and noted the
  single-path (Lovelace resource) card loading.

## 3.19.177

### Changed
- **Each card now loads once, via the Lovelace resource list only.** The integration
  used to register the cards through both the Lovelace resource list *and* the
  frontend extra-module list, so every bundle loaded twice (two `<script>` tags). It
  now prefers the storage-mode Lovelace resource — which the frontend loads on its
  own — and only falls back to a frontend module in YAML resource mode. Any leftover
  extra-module URLs from an earlier version are removed on upgrade.

## 3.19.176

### Fixed
- **Cards no longer show up twice in HA's "Add card" picker.** The card bundle now
  registers each card (Spider Farmer, Spider Light) de-duped by type, so when the
  file is loaded more than once — e.g. a manually-added resource plus the
  integration's auto-install — only one entry per card appears. If you added the
  card resource by hand before, you can remove it now (Settings → Dashboards → ⋮ →
  Resources) since the integration installs it for you. Card 0.20.51.

## 3.19.175

### Changed
- **Environment entities and dashboard cards are always set up — the two setup
  checkboxes are gone.** "Create Environment Settings entities" and "Install Spider
  Farmer dashboard cards" are no longer options; both are created automatically on
  every install (existing installs pick up the cards on the next restart). The
  Environment entities keep their own "…Environment" device as before.

## 3.19.174

### Fixed
- **Planting Plan sensor no longer bounces between the stage and "active".** A
  full-config read that reported the plan enabled but momentarily carried an empty
  stage list blanked the cached stages, so the sensor couldn't match the running
  stage and flipped to a bare "active" until the next read restored it (~20s later),
  cluttering the history. The last stage list is now kept while the plan stays
  active and cleared only when it actually goes inactive, so the state holds steady
  on the current stage (e.g. "Flowering"). Active/off is still shown by the
  Planting Plan switch.

## 3.19.173

### Fixed
- **Indicator light toggle is no longer inverted.** The strip status LED's `led`
  field is backwards versus HA's on/off (the SF app treats `led=0` as the LED lit
  and `led=1` as off). HA showed on while the app showed off, and turning it on in
  HA turned the LED off. Both the state decode and the write are now inverted so HA
  matches the SF app and the physical LED.

## 3.19.172

### Fixed
- **Outlet mode now updates on the card when changed to a non-Manual mode.** On a
  standalone power strip (e.g. AC5), changing an outlet to Time Slot / Cycle /
  Temperature / Humidity / CO₂ / Drip — in the SF app or on the card — didn't move
  the card's mode selector. The post-write confirm read a single outlet
  (`getConfigField ["outlet","O1"]`), which the controller answers with a bare
  `{"O1": …}` (no `"outlet"` wrapper) that the parser dropped. The confirm now reads
  the whole `["outlet"]` block, so every outlet's mode (and the LED) syncs within
  seconds. Manual appeared to work only because Manual+On also changes the live
  on/off state, which a separate status path already carried. CB-attached strips
  were unaffected. (Found via the AC5 diagnostic log.)

## 3.19.171

### Fixed
- **Device tile value bottom-alignment now actually applies.** The 3.19.170 rule was
  cancelled by a later icon-margin rule of equal specificity; the value + icon are now
  correctly pinned to the bottom, so a light's and a fan's values line up. Card 0.20.50.

## 3.19.170

### Fixed
- **Device tile value sits at the bottom-left on every tile.** The icon and value
  are now pinned to the bottom, so a light with a three-line summary and a fan with a
  two-line summary line their values up instead of the shorter tile's value floating.
- **Natural wind shows only when on.** The fan badge shows "Nat Wind" when natural
  wind is on and nothing when it's off. Card 0.20.49.

## 3.19.169

### Changed
- **Fan tile shows "Time Slot" instead of "Schedule".** A fan (or blower / climate
  accessory) in Time Slot mode now labels its summary "Time Slot", matching the mode
  selector and the light tiles.
- **Fan summary drops the gear speed line.** The fan's running speed is already the
  tile's main value, so the summary no longer repeats it (and its standby speed moves
  to the lower-right badge below). The blower keeps its speed line.

### Added
- **Oscillation, natural wind, and standby speed on fan tiles.** A fan tile now shows
  its oscillation level, natural-wind state, and (in auto modes) standby speed stacked
  in the lower-right — mirroring the PPFD target / DLI badge on light tiles. Card 0.20.48.

## 3.19.168

### Changed
- **The planting plan only shows metrics/lights the controller actually has.**
  A plan created in the SF app carries every part (Temp, Humidity, CO₂, Light 1,
  Light 2) even on a controller with no such sensor or light — which made the card
  show, for example, a CO₂ row on a controller with no CO₂ probe, or Light 1/2 on a
  bare power strip. The plan view and editor now hide any metric/light whose entity
  doesn't exist, matching the Overview tiles. If the user later adds the sensor, it
  starts showing again.
- **Plan writes stay complete so the controller still accepts them.** Because the
  controller requires every part in a plan, the card now always writes all parts
  even when a row is hidden: a missing metric is filled with a sane default (CO₂ →
  500 ppm) and a missing light is written **off** (Manual, brightness and all
  settings 0, with a 5am–11pm period stored) so a phantom light is never left
  running. Values already in the plan are preserved — the defaults only fill parts
  that don't exist, so the user never has to enter data for hardware they don't have.
- **Plan stage editor: Alarm and Light Duration each get their own centred row.**
  Start/End sit together; the Alarm reminder drops below them, centred. On/Off sit
  together; Light Duration drops below them, centred.
- **All tiles are a uniform 138px height.** Sensor and device tiles now share one
  height, so a light with a three-line summary no longer stands taller than the
  tiles around it.

### Added
- **Light tiles show the on-duration.** A light in a scheduled mode now adds a
  "LD - 18:00hrs" line under its on/off times in the device mode summary.
- **PPFD target and DLI on PPFD-mode light tiles.** A light in PPFD mode shows its
  PPFD target and the resulting Daily Light Integral (DLI = PPFD × photoperiod ×
  0.0036, in mol/m²/day) stacked in the lower-right of the tile. Computed from the
  PPFD setpoint, so no PPFD sensor is required. Card 0.20.47.

## 3.19.166

### Changed
- **Device tiles are a uniform height across panels.** The device mode-summary
  block now reserves two lines, so a single-line summary (e.g. a light or fan in
  **Manual** mode) takes the same vertical space as a scheduled two-line summary
  (**Time Slot** / **PPFD** / **Cycle**, which also shows the schedule). Previously
  a panel whose light was scheduled (2 lines) rendered taller device tiles than a
  panel whose devices were all Manual (1 line); they now match. Card 0.20.45.

## 3.19.165

### Fixed
- **Soil tiles show their target range in any colour mode.** A soil tile
  (Soil Temp / Moisture / EC) now shows its substrate alarm min/max as the target
  line + band whenever that soil alarm is enabled — previously it only appeared
  when the tile colour source included Alarms, so panels set to "Targets" showed no
  soil target (soil has no device env target). The substrate min/max is the soil
  target.
- **Overview tiles are now uniform height.** A tile alone on the last grid row
  (e.g. Soil EC) no longer renders shorter than the others. Card 0.20.44.

## 3.19.164

### Changed
- **Soil calibration dropdowns match the Air Calibration width.** The three soil
  controls (Temp / Moisture / EC) are now the same size as the air ones and spread
  evenly across the row, for consistency.
- README: documented that SF app outlet names, and SF cloud planting plans /
  templates, don't sync into the integration (name outlets in the card; the card
  reads/edits the single on-device plan; card-saved templates live in HA only).

## 3.19.163

### Fixed
- **Soil calibration spaces evenly.** A non-pro probe (Temp / Moisture / EC only)
  now spreads its three controls evenly across the full width instead of sitting in
  3 of 4 columns with a right-side gap and a clipped EC value. Pro probes with a
  Substrate still get the 4th column.
- **Delete-stage confirm no longer clips on mobile.** The "Delete this stage?"
  prompt gets its own header row so the Delete / Cancel buttons fit instead of
  running off the right edge.
- Tightened calibration/target dropdown padding so long values (e.g. PPFD units)
  clip less on narrow screens. Card 0.20.42.

## 3.19.162

### Changed
- **Delete stage now asks for confirmation.** The trash icon in the plan stage
  editor arms a "Delete / Cancel" confirm instead of deleting immediately, to
  prevent accidental stage deletes. Card 0.20.41.

## 3.19.161

### Added
- **12-hour time (AM/PM) option.** A new Settings toggle shows tile schedule times
  as 5:00am–11:00pm instead of 05:00–23:00 (applies to the Light, Fan, Blower, and
  climate tile summaries). Persists per panel like the other display options. The
  tile layout is unchanged (still centered). Card 0.20.40.

## 3.19.160

### Changed
- **Plan stage editor layout polish.** Light duration now reads "Light Duration"
  and is right-aligned on the on/off row; the Start/End/Alarm pickers are unified
  to the same compact size and the Alarm no longer clips; and all four light
  controls (Brightness, Sunrise/set, Go dark, Turn off) sit on one line. Card 0.20.39.

## 3.19.159

### Changed
- **Plan stage editor layout tidy-up.** Start / End / Alarm sit on one row; the
  light on/off times are compact with the light duration on the same row;
  Brightness pairs with Sunrise/set, and Go dark pairs with Turn off, two controls
  per row. Card 0.20.38.

## 3.19.158

### Changed
- **Plan editor reworked to edit one stage at a time, with dropdowns.** The
  Planting Plan view now shows only the current stage by default with a "Show all
  N stages" toggle; each stage has a pencil to edit just that stage. In the stage
  editor every value is a dropdown matching the device/Environment tiles — Temp,
  Humidity, CO2 and their dead zones, plus Light 1/2 brightness, PPFD target,
  dimming min/max, and sunrise/set fade. Added per-stage light **duration**
  (shown), **Go dark** and **Turn off** temperature thresholds, and an **alarm
  reminder** date+time next to the stage start/end dates. Add stage / remove stage
  and Save/Cancel per stage. Card 0.20.37.

## 3.19.157

### Added
- **Per-stage light schedules in the plan editor.** Each stage in the plan editor
  now has Light 1 (and Light 2) settings with the same Time Slot and PPFD modes as
  the device light tiles: on/off times, Time Slot target brightness + sunrise/set
  fade, or PPFD target, dimming min/max, and fade. Saved with the plan (merged onto
  each stage's existing light block, preserving weekmask and the rest). Card 0.20.36.

## 3.19.156

### Added
- **Create and edit planting plans from the card.** The Planting Plan view now has
  an Edit / Create plan mode: rename stages, set each stage's start/end date
  (real date pickers), and edit day/night temperature, humidity, and CO2 targets +
  dead zones; add or remove stages; then Save. Writes the whole plan back to the
  controller (`setConfigField ["plan"]`), read-modify-write so each stage keeps its
  light schedule and colour. Stage dates use the decoded date format; temps entered
  in your display unit are converted to the controller's native units. New service
  `sf.set_plan`. Card 0.20.35.

## 3.19.155

### Added
- **Planting Plan stages now show real dates.** Each stage on the Planting Plan
  view shows its calendar range and length (e.g. "Jun 1 – Oct 31 · 153 days"),
  decoded from the controller's stage date fields. Groundwork for creating and
  editing plans from the card. Card 0.20.34.

## 3.19.154

### Fixed
- **Overview tiles follow the active plan's targets.** While a plan is running, the
  Overview parameter tiles (Air Temp, Humidity, CO2, Air VPD) now show the current
  plan stage's day/night target and dead zone — the values the controller is
  actually driving to — instead of the paused manual Environment targets. The
  target subline, the healthy-range band, and the out-of-range colouring all follow
  the plan stage (matched to the running stage id), switching day/night with the
  controller. When no plan is active, the manual targets are used as before. Stage
  temps (stored in °C) are converted to the tile's display unit. Card 0.20.33.

## 3.19.153

### Fixed
- **Planting Plan stages no longer drop off the card during normal use.** Root
  cause of the "stages vanish (no reboot) until I open the app" report: the plan
  block was parsed from *any* config reply, but it only exists in a full
  `getConfigFile`. Every targeted `getConfigField` (confirm polls after a write,
  periodic module reads, the app's own field reads — many per minute) parsed as an
  empty plan and wiped the cached stages a second after `getConfigFile` filled
  them. The plan is now read only from a full `getConfigFile`, so the stages, and
  the plan's active state, stay put. Verified live on the AC10 (start/stop + the
  stages holding through subsequent field polls).

## 3.19.152

### Fixed
- **Planting Plan survives a reboot.** After a Home Assistant restart the plan's
  stages disappeared from the card until you opened the Spider Farmer app (which
  makes the controller re-send its full config). Two causes: the plan sensor and
  start/stop switch weren't among the entities recreated on startup, and even when
  recreated the stage list (an attribute) wasn't restored. Both are fixed — the
  Planting Plan view now comes back with its last-known stages immediately after a
  restart, then refreshes live on the next config report.

### Added
- **Planting Plan tab on every environment-capable controller.** The Environment /
  Planting Plan toggle now appears on any controller that runs an environment
  (has day/night targets), even one that has never had a plan — so you can start
  and manage a plan from the card. A device with no plan yet shows a "create one in
  the Spider Farmer app" note (creating brand-new plans from the card is still to
  come — see below).

### Notes
- Starting, stopping, and viewing an existing plan (its stages, targets, live
  progress, and current stage) all work from the card. Creating a brand-new plan
  from scratch still needs the Spider Farmer app, because the plan's stage-window
  dates use an encoding that isn't decoded yet.

## 3.19.151

### Fixed
- **Stages no longer vanish when a plan is stopped.** The plan parser was dropping
  the whole stage list whenever the plan was disabled, so the card's Stages section
  went empty right after pressing Stop. The stages are now always kept (the app
  shows them under a stopped plan too); only the active flag reflects enabled.
- **Card no longer shows "active" + Stop after a plan is stopped.** The active
  state is now driven by the controller's config (which reflects Start/Stop),
  instead of being OR-ed with a stale live "running" flag that could linger.
- **Faster Start/Stop feedback.** A plan write now triggers a full config re-read
  (grow-plan state only appears in the full config, not a targeted field read), so
  the card updates within a couple of seconds of Start/Stop instead of waiting for
  the next poll. Applies to Start/Stop from the card or the Spider Farmer app.
- Pressing Start/Stop keeps you on the Planting Plan view instead of flipping back
  to the Environment editor when the plan goes inactive. Card 0.20.32.

## 3.19.150

### Added
- **Planting Plan: live progress + start/stop (phase 2).** The Planting Plan view
  now shows the controller's live progress — a progress bar with percent complete,
  and days planted / remaining / total — read straight from the device (it reports
  these in `getDevSta`, so no stage-date decoding is needed). The current stage is
  highlighted with a "Current" badge, matched by the running stage id. A **Start
  Plan / Stop Plan** button starts or stops the plan directly from the card
  (`setConfigField ["plan","enabled"]`, exactly what the Spider Farmer app sends).
  Card 0.20.31.

### Notes
- Creating and editing plan stages (add/remove stages, edit each stage's schedule
  and targets) is still done in the Spider Farmer app; the card handles start/stop
  and shows the plan. The full write format is captured for a future editor.

## 3.19.149

### Added
- **Planting Plan view on the Environment tab (phase 1).** On controllers that
  run a grow plan, the Environment tab now has an **Environment / Planting Plan**
  segmented toggle. When a plan is active the tab opens on the Planting Plan view
  by default (and reverts to it whenever you return to the tab), showing the plan
  status and each stage's day/night temperature, humidity, and CO2 targets. Switch
  to Environment to see the manual day/night targets used when no plan is running.
  This fixes stale manual targets appearing as if they were live while a plan runs
  — during a plan the app hides those targets, and the card now does too. Card 0.20.30.

### Fixed
- **Reverted the 3.19.148 stage-target swap.** 3.19.148 replaced the base env
  target with a plan stage's target while a plan was active, but the stage target
  isn't a stable day/night pair and the app doesn't surface it as "the" target, so
  it could show drifting values. The base `configFile.target` is once again
  published as-is (it drives the manual Environment view); the plan is surfaced
  separately via the new Planting Plan view.

### Notes
- Read-only for now: create, start, and stop plans in the Spider Farmer app.
  Enabling/disabling a plan from the card is planned once the controller's plan
  write format is confirmed. Exact stage dates and progress % are also still
  app-side (the plan's stage-window dates use an opaque, not-yet-decoded code).

## 3.19.148

### Fixed
- **Environment targets now follow an active grow plan.** When a controller is
  running a grow plan (`configFile.plan.enabled`), the device applies the target
  from the plan's active stage, not the base `configFile.target`. The integration
  was always reading the base target, so devices on a plan showed the wrong
  temp/humidity setpoints (e.g. an AC10 on a seedling plan reported 24/22 °C and
  50 % instead of the plan's 26/22 °C and 55/60 %). The proxy now detects a
  running plan, selects the active stage (by date window, else the first stage),
  and reports that stage's target. Controllers with no plan are unchanged.

### Notes
- Integration-only release. The bundled card is unchanged from 3.19.147 (byte-for-byte
  identical); its version label is corrected to 0.20.29 to match `package.json`.

## 3.19.147

### Fixed
- **Heater/humidifier/dehumidifier tiles show "Manual" in the summary** when in
  Manual mode, matching the blower, fan, and light tiles (they were showing a
  blank summary instead). Card 0.20.29.

## 3.19.146

### Fixed
- **Auto-mode heater/humidifier/dehumidifier tiles now turn off when they stop.**
  The controller reports these accessories turning *on* in its status frames but
  never reports the *off* — it just keeps saying they're enabled. The bridge now
  reads the on/off from the controller's operation log (which records both the
  start and the stop) and polls it directly, so the tile matches the app when an
  auto-mode heater, dehumidifier, or humidifier cycles off.
- **Leaf VPD target is Apply/Discard gated again.** The Leaf VPD min/max on the
  Environment tab were writing live instead of staging behind the tab's Apply /
  Discard bar; they now stage like every other Environment control. Card 0.20.28.

### Changed
- **Device mode summary now shows on the light and fan tiles too** (their mode,
  plus schedule window / gear), and an offline tile no longer shows a stray
  "unavailable" line.

## 3.19.145

### Fixed
- **Climate device tiles now show off when idle, and their level when on.** A
  heater/humidifier/dehumidifier in an auto mode reports "on" while it's enabled
  but not actually running, so the tile stayed on even though the app showed it
  off. The tile now follows the real running output, and disabling the accessory
  turns the tile off promptly. The heater and humidifier tiles also show their
  level (e.g. "L3"), and the dehumidifier shows Low/High, while running.

## 3.19.144

### Fixed
- **Device mode dropdowns no longer blank out.** The Mode (and other) dropdowns
  could render empty even though the device had a valid mode — a stale-value
  glitch where the select's value got stuck at "" after re-renders. The selects
  now force-sync their value, so they always show the real mode/selection.
- **Auto/gear now shows on the climate tiles.** The heater/humidifier/dehumidifier
  gear (Automatic / level / Low-High) was being decoded from the wrong (live)
  frames, so it stayed "unknown" and the tile summary and gear dropdown were
  blank. It's now decoded from the controller's config responses, so the tile
  shows e.g. "Temp · Auto" / "Humid · High" and the gear dropdown fills in.
- **Blower/Fan Standby speed selectable when running is Automatic.** With the
  running speed set to Automatic, the Standby dropdown offered only "Off"; it now
  offers the full range (e.g. 39%).

## 3.19.142

### Fixed
- **Environment "Automatic" now shows as Auto on the tile.** The running-speed
  entities (Blower Running Speed, Fan Schedule Gear) had a minimum above 0, so
  the Automatic value (0) was dropped as "unknown" — the tile couldn't show it.
  Their minimum is now 0, so Automatic reads back correctly: the tile mode
  summary shows "Auto" and the Gear/Running Speed selector shows "Automatic".

## 3.19.141

### Fixed
- **Fan / blower "Automatic" running speed now actually sends Automatic.** The
  card sends `0` for the Automatic option, but the write clamped it up to the
  minimum speed (so the blower ran at 1% instead of auto-ramping). `0` now
  correctly writes `maxSpeed:0` (Automatic), and it no longer zeroes the stored
  level. Verified against the app on the wire.

## 3.19.140

### Changed
- **Device mode summary moved up and onto 2–3 lines.** The mode summary now sits
  right under the tile's expand arrow (the main on/off/level stays at the bottom)
  and is split into short, abbreviated lines instead of one long line — e.g.
  "Enviro · Pri Temp" / "55% · Stby 20%", "Cycle" / "5m on · 7m off" / "L4 · Stby
  Off", "Temp · Auto", "Humid · High". Card 0.20.24.

## 3.19.139

### Added
- **"Automatic" gear for the heater, fan, and blower; Low/High for the
  dehumidifier.** Following the humidifier, the other auto-capable devices now
  expose their full gear choices in their auto/Environment mode, matching the SF
  app:
  - **Heater** (Temperature mode): Automatic (controller picks the level) or a
    fixed level 1–10 — device `level` field (0 = Automatic).
  - **Fan** (Environment): Automatic or a fixed gear 1–10 — device `maxSpeed`
    field (0 = Automatic).
  - **Blower** (Environment): Automatic or a fixed running % (25–100) — device
    `maxSpeed` field (0 = Automatic).
  - **Dehumidifier** (Humidity mode): Low or High — device `level` field
    (0 = Low, 1 = High); "auto" for the dehumidifier is simply the Humidity mode.

  The tile mode summary shows these too (e.g. "Temperature · Auto",
  "Environment · Prioritize humidity · Auto", "Humidity · High"). Card 0.20.23.

## 3.19.138

### Added
- **Humidifier "Automatic" gear.** In Humidity mode the gear now offers
  **Automatic** (the controller picks the level from your day/night humidity
  targets) in addition to fixed levels 1–4 — matching the SF app. Automatic is
  stored in the device's `level` field (0 = Automatic); the tile keeps showing
  the actual running level. Card 0.20.22.
- **Device mode summary on tiles (Settings toggle).** A new "Device mode summary"
  toggle under Settings → Tile extras (Apply/Discard like the others). When on,
  each device tile shows a small line with its mode and key settings without
  opening it — e.g. blower "Environment · Prioritize humidity · 90/40%",
  humidifier "Humidity · Auto", a light "Schedule". Manual tiles are unchanged.

## 3.19.137

### Added
- **Automatic clock sync — controllers no longer drift.** When a controller
  connects, the bridge re-sends the current time and timezone (the same
  `setDevTimezone` the SF app uses), so schedules, cycles, and day/night windows
  always fire at the right wall-clock time. The timezone comes straight from Home
  Assistant's own configuration (including the correct DST rules), and the UTC
  clock is refreshed on every connect. It happens automatically for every
  controller — new or existing — whenever control is enabled; no app interaction
  needed.

## 3.19.135

### Fixed
- **Cycle Run/Off Duration is now an elapsed-time spinner, not a clock.** The
  Run Duration and Off Duration fields (blower, fan, heater, humidifier,
  dehumidifier Cycle mode) used a native time picker, which shows an AM/PM clock
  instead of a duration. They're now h / min / s number boxes matching the SF
  app's "00h 00min 00s" — Run Duration is how long it runs after it starts, Off
  Duration is how long it stays off before the next execution. Start Time stays a
  clock. Card 0.20.21.

## 3.19.134

### Fixed
- **Device mode selects now track the controller's real mode — no more reverting.**
  The Blower / Fan / Heater / Humidifier / Dehumidifier "Mode Set" selects were
  subscribed to the read-only Mode *sensor* topic, whose verbose label (e.g.
  "Environment: Prioritize Humi") never matches one of the four select options,
  so the select silently kept its last value — usually "Manual" — while the device
  was really in Environment/Cycle/etc. Changing a mode or saving settings then
  appeared to "revert." Two fixes: the controller's true `modeType` (which arrives
  in config responses and the full startup/reconnect snapshot) is now decoded into
  a properly collapsed Mode Set value plus the Environment Run Mode; and each Mode
  Set select now listens to its own topic. The card now reads the device's real
  current settings.
- **The card no longer auto-reverts a mode you picked.** A staged mode change now
  stays put until it's confirmed by the controller, or until you press Discard or
  leave the tab — there is no longer any time-based revert. Card 0.20.20.

## 3.19.132

### Added
- **Outlet mode config shows on selection — configure and apply in one step.**
  Picking a mode (Cycle, Temperature, Humidity, CO2) in the Outlets tab now shows
  that mode's settings immediately — Cycle timings (start / run / off / times), or
  the device dropdown for the environment modes — instead of the old two-step
  "apply, then the fields appear, then configure and apply again". Apply commits the
  mode and its settings in one atomic write (new `sf.set_outlet_config` service).
  Card 0.20.18.

## 3.19.131

### Fixed
- **Switching an outlet to a config mode now sticks.** Changing an outlet to Cycle
  / Time Slot / etc. sent a minimal `{modeType, mOnOff}` block with no `cycleTime` /
  `timePeriod`, which the firmware rejected — the outlet snapped back to Manual.
  The mode write now always includes a complete, valid config block (verified: the
  bare write in the log came back `modeType:0`).
- **Card no longer shows a stale mode after the device rejects it.** An optimistic
  mode pick that the controller doesn't confirm within a few seconds is now dropped,
  so the dropdown falls back to the real state instead of showing a mode the device
  never entered. Card 0.20.17.

## 3.19.130

### Changed
- **Fan Speed dropdown shows gears 1–10.** The fan is gear-based, so its Manual
  Speed dropdown now lists levels 1–10 instead of percentages (blower stays a
  25–100% list, light Brightness 11–100%). Card 0.20.16.

## 3.19.129

### Changed
- **Manual Speed / Brightness dropdowns use 1% steps.** Fan/blower Speed and light
  Brightness dropdowns now list every 1%, matching the old slider's granularity —
  fan Speed Off + 1–100%, blower Speed 25–100% (its hardware floor), light
  Brightness 11–100%. Card 0.20.15.

## 3.19.128

### Fixed
- **Outlet sub-settings applied together no longer clobber.** Changing an outlet's
  mode plus its cycle timings / device dropdowns in one Apply issued separate
  read-modify-writes that each read a stale cache, so only the last field stuck.
  The proxy now folds each outlet write back into its cache (same fix as env /
  fan / blower), so all the changes merge into the final block.

### Changed
- **Manual-mode Brightness is now a dropdown too.** Like the Speed control (3.19.127),
  the light's Manual Brightness is a percentage dropdown (5% steps) instead of a
  slider. Card 0.20.14.

## 3.19.127

### Changed
- **Manual-mode Speed is now a dropdown, not a slider.** The fan/blower Manual
  Speed control is a percentage dropdown (Off + 5% steps), easier to set an exact
  value than dragging a slider. Card 0.20.13.

## 3.19.126

### Fixed
- **Config-mode settings no longer clobbered by a base power/level change (full
  fix).** 3.19.125 fixed the blower power toggle but missed the **percentage/level**
  write path and leaked live-only keys into writes; a mode change (e.g. Manual →
  Environment) could still revert on reload. Now every bare power/brightness/level
  change on a **fan, blower, light, heater, humidifier, or dehumidifier** read-
  modify-writes the cached config block — preserving `modeType`, speeds, PPFD/Time
  Slot and Cycle settings — and strips live-only fields. The proxy also folds every
  `["device",<module>]` write back into its cache, so consecutive writes in one
  Apply build on each other regardless of order (verified against a device log).

## 3.19.125

### Fixed
- **Blower/fan Environment-mode speeds no longer wiped by the power toggle.** When
  a blower (or fan) was in a config mode (Environment / Cycle / Time Slot), applying
  changes fired two writes back-to-back — the mode + speed bundle, then the power
  toggle — and the power write sent a bare manual block that overwrote
  `modeType`/`maxSpeed`/`minSpeed`, so Running Speed reverted to blank and Standby
  Speed to Off right after Apply. The power toggle now read-modify-writes the cached
  config block (preserving the mode's speed settings), and the proxy folds
  `["device","fan"]`/`["device","blower"]` writes back into its cache so consecutive
  writes in one Apply build on each other (same fix as the environment "only 1 at a
  time" bug).

## 3.19.124

### Added
- **S-Station single-plug support.** The new Spider Farmer S-Station (a 1-outlet
  WiFi/Bluetooth smart plug) was being detected as an AC5 power strip. It's now
  recognised as its own device type — a single-outlet device types as **st**,
  shows as **"S-Station"** with `sf_st1_*` entities, and gets the same controls as
  the AC5/AC10 (outlet with modes, environment targets, alarms, calibration). The
  card recognises `st` panels and labels them S-Station. Detection is safe: a strip
  that happens to report only its first outlet early still upgrades to AC5/AC10
  once the rest appear. Card 0.20.12.
  (Built from the product listing + a menu screenshot — no device log yet, so
  mode-label wording may need a small tweak once a real S-Station log is captured.)

### Fixed
- **Card editor no longer lists a standalone strip as its own nested outlet
  device.** For a card whose panel *is* the AC5/AC10/S-Station, the "Outlet devices"
  list used to show that same strip (a redundant self-reference). Its outlets always
  render directly now, so the list only shows strips genuinely nested under a
  Display Panel.

## 3.19.123

### Changed
- Settings: the "Custom outlet names" toggle sits with the other tile toggles and
  keeps its description; the tile-display group is named "Tile extras". Card 0.20.11.

## 3.19.121

### Added
- **Custom layout (Phase 1): overall scale + tiles per row.** Settings → Layout has
  a "Custom layout" toggle; turn it on and you get a **Scale** slider (70–150%,
  default 100%) that zooms the whole card together — tiles, text, icons, graphs —
  and a **Tiles per row** selector (2–5). Both save to the controller (survive
  upgrades, sync across devices) and are per panel. Storage is a single layout blob
  so drag-to-reorder can be added later without another option. Card 0.20.9.

## 3.19.120

### Changed
- **Outlet name edits are now gated by Apply / Discard**, like every other outlet
  control. Typing a name stages it (the row shows the pending-edit highlight and
  the Apply bar activates); it's only saved on Apply and dropped on Discard or when
  you leave the tab — consistent with mode/power/schedule edits. Card 0.20.8.

## 3.19.119

### Added
- **Custom outlet names.** Outlet names aren't stored on the controller (the app
  keeps them cloud-side and never sends them to the device), so they can't be read
  through the bridge. Instead the card now lets you name outlets yourself: a
  "Custom outlet names" toggle in Settings → Outlet names, and once on, a Name
  field on each outlet in the Outlets tab that replaces "Outlet 1/2/…". Names are
  saved to the controller via the card-options store, so they survive upgrades and
  sync to your other devices. Card 0.20.7.

## 3.19.118

### Changed
- **Hotspot device-name map moved to `/config/sf/ap/`.** The integration now
  writes `sf_hotspot_devices.json` (the mac→friendly-name map the Wi-Fi AP add-on
  reads) to `/config/sf/ap/` instead of bare `/config`, keeping the integration's
  shared files together under `/config/sf/`. Pairs with Spider Farmer Hotspot
  add-on 0.8.1, which reads the new location and falls back to the old path so
  names keep working during the update.

## 3.19.117

### Fixed
- **Diagnostic log now lives at `/config/sf/logs/` and honours a custom path.**
  The default log location moved out of `custom_components/sf/logs/` — that folder
  is replaced on every integration update, which was wiping the log history. The
  default is now `sf/logs/diagnostic.log` (i.e. `/config/sf/logs/`), outside the
  integration, so updates can't delete it. Also fixes a bug where deliberately
  pointing the log at `/config/sf/logs` was silently rewritten back into the
  update-wiped folder on each reload, so the file was never created there. Existing
  installs on the old default are migrated out automatically; a path you set
  yourself is left alone. Point-of-truth for retention is unchanged.

## 3.19.116

### Changed
- **The 5-reading leaf calibrator now fills either Day or Night.** The
  "Calibrate from 5 readings" box gained a Day/Night selector, so the same box
  calibrates whichever offset you're setting — measure under the light and pick
  Day, or lights-off and pick Night, then Apply. The "Use" button labels the
  target it will fill. Card 0.20.6.

## 3.19.115

### Added
- **Separate Day and Night leaf offset for Leaf VPD.** Leaves run well below air
  temperature under the light (transpiration cooling) but settle close to air
  once it's off, so a single offset misreads Leaf VPD at night. The Leaf Offset
  control in the Calibration tab is now split into **Day** and **Night**, and the
  Leaf VPD sensor picks the active one from the controller's day cycle — flipping
  the instant the schedule crosses (it prefers the controller's own day/night
  flag, falling back to the Day Cycle start/stop times). The existing Leaf Offset
  keeps its value as the Day offset (no reset); Night defaults to 0.0 (leaf ≈ air)
  — adjust it in Calibration. The Leaf VPD target band stays a single range, since
  VPD targets track growth stage, not time of day. Card 0.20.5.

## 3.19.114

### Fixed
- **Tiles now follow the day/night cycle when picking targets.** The tile target
  (and the Air VPD healthy range) read a binary sensor that doesn't exist
  (`is_day_env_target`), so the lookup always fell through to "day" — tiles kept
  showing the day target even after the controller switched to its night cycle,
  while the header badge correctly showed "Night Cycle". Tiles now use the same
  day/night source as the badge (the `daytime_schedule` sensor, falling back to
  the Day Cycle start/stop times), so the target shown always matches the active
  cycle. Card 0.20.4.

## 3.19.113

### Fixed
- **Diagnostic log retention now really keeps N days.** Each restart writes a new
  per-boot log file, but the rotating handler only pruned its *own* file's dated
  backups — so old per-boot files from earlier restarts were never cleaned up and
  the "keep N days" setting wasn't enforced across them (files piled up, and the
  newest file looked empty/"reset"). Startup now sweeps the whole diagnostic-log
  set and deletes anything older than the retention window. The per-boot + midnight
  rotation behaviour is unchanged (new file on restart, and a fresh file at the
  midnight crossover).

## 3.19.112

### Fixed
- **Indicator Light switch stayed stale after toggling.** The LED confirm poll is a
  targeted `getConfigField ["outlet","led"]`, so the device replies with a bare
  `{"led": N}` (no `outlet` wrapper) — which the config-response handler skipped, so
  the switch didn't reflect the change even though the device applied it. The bare
  `led` value now drives the Indicator Light state. (Found during the live QA pass.)

## 3.19.111

### Fixed
- **Multi-field Apply on the Environment/Calibration tabs.** Changing more than one
  target (e.g. temp AND humidity) and applying together only kept the last one —
  each field's write rebuilt the whole config block from the cached copy, so the
  second write reverted the first ("only 1 at a time"). The proxy now folds each
  read-modify-write block back into the session cache before injecting, so
  back-to-back writes build on each other. Covers env targets, air + soil
  calibration, and alarm blocks.
- **Unsaved edits linger across tabs.** Switching tabs with a pending change (a
  Settings colour edit, an env/calibration input, an alerts edit) left the Apply
  bar waiting when you came back. Leaving a tab now discards its un-applied edits.

### Changed
- **Card: Leaf VPD target moved above the VPD kPa readout** on the Environment tab.
  (Card v0.20.3.)

## 3.19.110

### Fixed
- **Dead-zone band marker always visible.** When a reading sat well outside its band
  (e.g. Air Temp far above target) the marker clamped to the edge and got clipped, so
  it vanished on some tiles. The band scale now always includes the current value, and
  the marker is centred on its position — so it's shown on every tile and its distance
  past the band reads at a glance.

### Changed
- **Range shown for any colour source.** The band + subline now follow "Colour by":
  Targets shows the target band, **Alarms shows the alarm min/max range** ("range 16–32°F"),
  Both prefers the target and falls back to the alarm range — so the healthy range is
  legible at a glance in every mode, including metrics that only have alarms (soil, PPFD).
- **New Settings toggle: "Target / range line"** (Overview extras) to hide the
  target/range subline on tiles. On by default. (Card v0.20.2.)

## 3.19.109

### Changed
- **Richer tap-for-graph.** The inline history graph now shows the current value
  (coloured by state), min / avg / max and the target band over the window, y-axis
  range labels, start/now time labels, the amber near-edge margin behind the line, a
  soft area fill, and blue/red dots marking the 6-hour min and max. (Card v0.20.1.)

## 3.19.108

### Added
- **Amber near-edge + trend arrows + dead-zone band + tap-for-graph (Overview).**
  - **Amber near-edge** — target colouring is now 4-state: green in the band, **amber**
    in a margin just outside it (margin = the dead zone), then red/blue beyond. A new
    "Near edge" colour swatch sets the amber.
  - Target colouring, the band, and the graph now also cover **VPD Air** (its implied
    range from the active day/night temp + humidity targets) and **VPD Leaf** (its
    min/max band, which always colours since it has no device alarm).
  - **Trend arrows** — an up/down/flat arrow per tile from recent readings (in-memory,
    no recorder query). Toggle in Settings → Overview extras.
  - **Dead-zone band** — a small band under each tile showing the healthy band + amber
    margin with a marker at the live value. Toggle in Settings.
  - **Tap for graph** — tap any Overview tile to open an inline 6-hour history sparkline
    (from HA history) with the target band shaded behind it.
  (Card v0.20.0.)

## 3.19.107

### Added
- **Target-aware tile colouring — "Colour by: Alarms / Targets / Both".** A new
  Settings control chooses what drives the overview tile highlight:
  - **Alarms** (default, unchanged) — the controller's alarm thresholds (Alerts tab).
  - **Targets** — the environment day/night **target ± dead zone** for Temp / Humidity /
    CO2. Above the band colours like "above max", below like "below min", in-band like
    in-range. Tiles also gain a small "target 72°F · ±2" subline.
  - **Both** — an active alarm wins (stays red/blue); targets colour everything else.

  Reuses the existing Tile / Text / No-color highlight styles and the out-of-range /
  in-range colours, follows the active day/night period, and persists per panel (syncs
  across devices, survives upgrades). Defaults to Alarms so nothing changes until you opt
  in. (Card v0.19.0.)

## 3.19.106

### Fixed
- **Card build warning.** `alarmSources()` passed the optional `config.panel`
  into a helper typed for a required string (TS2345). Guarded it — no behaviour
  change, just a clean build. (Card v0.18.5.)

## 3.19.105

### Changed
- **Whole-number controls read as integers.** Targets, levels, dead zones, speeds
  and other step-1/step-10 numbers now show "16" instead of "16.0". Calibration
  offsets (step 0.1) and sensors keep their decimal.
- **Humidifier Level is an entry box** (1–4) instead of a slider, matching the
  other level controls.

## 3.19.104

### Changed
- **Uniform calibration/target controls.** CO2 Calibration and the three
  environment Dead Zone controls were sliders while every other calibration and
  target was an entry box, so the device page looked mixed. They're all boxes
  now, so the number controls line up consistently.

## 3.19.103

### Fixed
- **Soil calibration showing the wrong controller after a panel slot swap.** When
  two Display Panels swapped dp slots, the slot-reconcile re-homed the soil probe
  sensors but not the editable soil *calibration* (and substrate) entities, so
  those stranded on the other panel — e.g. one panel's Calibration tab listed a
  soil probe under the other panel's name. Reconcile now moves the calibration/substrate
  ids too, and a one-time repair corrects any already-stranded ids in place
  (history preserved). The "VPD Air"/"VPD Leaf" ids are pinned so the rename
  can't disturb them.

### Changed
- **Card layout.** Leaf VPD targets (Environment) and Leaf VPD calibration
  (Calibration) now sit **above** their Apply/Discard bar. Air-calibration
  dropdowns are narrower and share one row, and the soil substrate selector moved
  onto the same row as Temp / Moisture / EC. (Card v0.18.4.)

## 3.19.102

### Added
- **Leaf VPD target band + tile colouring.** New `number.sf_<panel>_leaf_vpd_min`
  and `_leaf_vpd_max` (kPa, defaults 0.8 / 1.2) set the leaf VPD you're aiming
  for. The card shows them under the **Environment** tab, and the VPD Leaf tile
  now colours when the reading drifts outside that band — reusing the Settings
  tab highlight colours, exactly like the air metrics. (Card v0.18.3.)

### Changed
- **Renamed the VPD sensors to "VPD Air" and "VPD Leaf"** so they list next to
  each other. Entity ids are unchanged (`sensor.sf_<panel>_vpd`,
  `sensor.sf_<panel>_leaf_vpd`), so dashboards and automations keep working.
- **Moved Leaf VPD calibration (offset + 5-reading calibrator) to the
  Calibration tab**, where it belongs alongside the other sensor calibrations.

## 3.19.101

### Added
- **Leaf VPD.** A new `sensor.sf_<panel>_leaf_vpd` computes VPD referenced to the
  leaf surface — which runs cooler than the air — as SVP(leaf) − RH·SVP(air),
  and shows as a tile in the Parameters grid. Leaf temperature comes from a new
  local **Leaf Offset** control (`number.sf_<panel>_leaf_offset`, a temperature
  delta that persists across restarts). The card's Settings tab adds a Leaf VPD
  section: set the offset directly, or use the 5-reading calibrator (enter five
  measured leaf-surface temps and it applies the implied leaf − air offset).
  Only created on panels that report both air temperature and humidity.
  (Card v0.18.2.)

## 3.19.100

### Changed
- **Card: smaller Indicator Light toggle in the Outlets tab.** The status-LED
  switch beside the strip name was noticeably taller than its "Indicator light"
  label; it's now sized to sit inline with that text. (Card v0.18.1.)

## 3.19.99

### Fixed
- **Device stuck "offline" in HA after a controller reconnect.** Controllers drop
  and re-open their connection periodically. Because a reconnect reuses the same
  internal session, the *old* connection's teardown could still fire and publish
  "offline" — evicting the live session — even though the controller was already
  back and reporting on its new connection. The device then latched unavailable in
  HA (all entities greyed out) and never recovered until a reload, while its data
  kept flowing underneath. Teardown now only runs for the connection that still
  owns the session, so a reconnect no longer knocks the device offline.

## 3.19.98

### Added
- **Block cloud / local-only toggle (air-gap).** A new Settings switch forces every controller onto the
  proxy's built-in local broker and never opens an upstream connection to the Spider Farmer cloud. It
  applies at the proxy, so it covers both hotspot (Wi-Fi AP) and NAT'd devices in one switch. Control
  and state keep working locally; the phone app loses its cloud path while this is on. Flip it live from
  Settings — active sessions reconnect into local mode without a reload.

## 3.19.97

### Fixed
- **Indicator Light switch missing on AC5/AC10 when "keep offline devices" is unchecked.** The strip's
  Indicator Light is a device-level entity (not tied to a reported data block), so the phantom-cleanup
  pass (`prune_blocks`, which only runs with keep-offline off) deleted it moments after it was created.
  Cleanup now never removes an entity that's valid under the device's current evidence, so the LED
  switch — and its card toggle in the Outlets tab — appears as intended.

## 3.19.96

### Added
- **Local-only fallback — control keeps working with no internet.** The integration is normally a
  transparent relay to the Spider Farmer cloud, so an outage used to drop every controller offline in
  HA. Now, when the cloud is unreachable, the proxy serves each controller **itself** as a minimal MQTT
  broker — answering its CONNECT/SUBSCRIBE/ping and processing the state it self-reports — so Home
  Assistant keeps full visibility and control with no cloud connection. Nothing is lost: the phone app
  can't reach the cloud during an outage either. When the internet returns, the proxy detects it and
  hands the controller back to full relay (restoring app control) automatically. (Your grow gear also
  keeps running its on-device schedules regardless — this is about HA staying in the loop.)

## 3.19.95

### Added
- **Feeds real device names to the Spider Farmer Hotspot add-on.** The integration writes a
  `mac → friendly name` map to `/config` (`sf_hotspot_devices.json`), so the hotspot add-on's
  connected-clients page (v0.7.0+) can show the real device name (e.g. "SF Power Strip AC10") instead
  of the DHCP hostname or "(unknown)". Debounced — only rewritten when the device set changes; harmless if the add-on isn't
  installed.

## 3.19.94

### Fixed
- **Reloading the integration no longer needs a full HA restart to reconnect.** On reload the listen
  socket wasn't fully released, so the re-setup couldn't rebind the port and devices stayed
  disconnected until HA restarted. The listener is now closed and awaited (`wait_closed`) on unload,
  with explicit address reuse on bind, so a reload cleanly re-establishes the connection.

### Added
- **Light 1 is now a per-device toggle too (Configure → Device accessories).** The step lists every
  device with Light 1, Light 2, and Fan checkboxes, always shown, so it's clear what each device
  reports vs what's toggled off. Useful for a fan-only strip where the light channel should be hidden.
  Checked = allow (created when reported); unchecked = hide and tear down.
- **Indicator Light (status LED) control for AC5/AC10.** A `switch.sf_<strip>_indicator_light` entity
  toggles the strip's physical LED (writes the top-level `["outlet","led"]` the SF app uses), and the
  card shows it in the Outlets tab, on the right of each strip's name bar.

### Changed
- **Card: all tabs show by default.** Environment, Calibration, Alerts, Log, and Settings always
  appear (each with a friendly empty state when the device hasn't reported that data yet); only the
  Outlets tab is gated on outlets being present. The Settings tab is no longer tied to Alerts. Card
  bumped to **v0.18.0**.

## 3.19.93

### Fixed
- **Standalone AC5/AC10 outlet control now actually switches the outlet.** A power strip with no host
  panel controls its outlets through the **top-level `["outlet","O{n}"]`** config path (matching the SF
  app); addressing it under `["device",…]` saved the config but never flipped the live outlet, so the
  toggle bounced back. HA now uses the top-level path for standalone strips (commands, polling, mode,
  and schedule writes); CB-hosted strips keep the `["device","ps5"/"ps10",…]` path.

### Notes
- **AC5/AC10 control requires "Smart Mode."** The strips have a Standalone mode (local only, ignores
  app/HA commands) and a Smart Mode (app/HA controlled). Outlet toggles only take effect in Smart Mode.

## 3.19.91

### Fixed
- **Power-strip Environment device was mislabeled "Display Panel".** The Environment sub-device for an
  AC5/AC10 now takes the strip's real name (e.g. "SF Power Strip AC10 Environment") instead of a
  hardcoded "Display Panel" label. Entity IDs are unchanged — display name only.

## 3.19.90

### Added
- **Environment setpoints on AC5/AC10.** The strips carry the same `target` block as the display
  panel (day/night temperature, humidity, and CO2 setpoints + deadband) plus air-sensor calibration —
  confirmed from the device config once those app screens were opened. A strip now gets the same
  Environment target entities the panel has; their state and writes flow through the existing
  type-agnostic normalizer/command paths, and the target block is polled for strips too. (Air-sensor
  calibration entities were already type-agnostic and appear once the strip reports a calibration
  block.)

### Changed
- **Diagnostic log: one toggle instead of two.** The separate "Enable diagnostic log" switch is gone;
  the surviving toggle — renamed **"Create diagnostic log (new file each restart, tagged with version
  + date/time)"** — now both enables logging and writes the versioned per-restart file. Your existing
  on/off state is carried over on upgrade.

## 3.19.89

### Changed
- **Housekeeping: the planning backlog is no longer published.** `BACKLOG.md` has been removed from
  the repository and the release package, and added to `.gitignore` so it stays local. Planned work
  and ideas are now kept privately; shipped changes remain documented here in the changelog. No
  functional change — integration only; card unchanged at v0.17.35.

## 3.19.88

### Added
- **Per-device accessory selection for Light 2 and Fan (supersedes 3.19.87's Hide Light 2).**
  The controllers report a second light (`light2`) and an add-on fan (`fan`) unreliably — a panel
  with neither can still surface a phantom tile (e.g. a panel reports a `fan` block with no fan
  attached). These two are now the only manually-gated accessories; everything else (blower, the
  primary light, humidifier, sensors, outlets) stays fully auto-detected. Manage them under
  **Settings → Devices & services → Spider Farmer Bridge → Configure → "Device accessories"** — one
  entry per device, so a real fan on one panel and a phantom fan on another are independent. Checked
  means "allowed" (created when the device reports it); unchecked hides it and tears down any existing
  entities.
- **First-run prompt for new devices.** When a newly-connected device reports a Light 2 or Fan we
  have no decision for, the integration **defers** creating those entities (so no phantom appears) and
  raises a fixable **Repair** ("Confirm accessories on …") that deep-links to the same picker. Answer
  it and the confirmed accessories are created; ignore it and nothing phantom is added. A bare-outlet
  strip reports neither block, so it never prompts. Plug a light/fan into it later and the prompt fires
  then.

### Changed
- **Upgrades are seamless.** A one-time migration seeds a decision for every device that already has a
  Light 2 / Fan entity (kept, marked confirmed) and folds in the prior card-driven Hide Light 2
  (`card_options[mac]["hide_light2"]=="1"` → Light 2 off). Existing panels aren't disrupted and don't
  prompt; only genuinely new devices defer + prompt. Stored per-MAC in
  `options["components"][mac][block]`.
- Internals: `build_device_entities(…, toggles=…)` gates only the `light2`/`fan` blocks on the
  per-device decision (True = evidence-based create, False = hide, undecided = defer);
  `SfBus.prune_toggled()` / `_raise_component_issue()` and a shared `repairs.py` flow drive the
  teardown and prompt. Card bumped to **v0.17.35** (its Settings note now points at "Device
  accessories").

## 3.19.87

### Changed
- **"Hide Light 2" moved from the card to the integration.** Some panels report a second light
  channel even when only one physical light is attached, creating a phantom `light.sf_<panel>_light_2`
  entity. That toggle used to live in the card's Settings and only hid the tile — the entity still
  existed in Home Assistant. It's now an integration option: **Settings → Devices & services → Spider
  Farmer Bridge → Configure → "Hide Light 2 (panels with a phantom 2nd light)"**. Check any
  light-capable panel to hide its Light 2; the integration removes the entity and all its `light_2_*`
  settings and never recreates them (via `build_device_entities(hide_light2=…)` + `SfBus.prune_light2`),
  so HA no longer registers it at all. Uncheck to bring Light 2 back. The setting is stored per-panel
  in the config entry (`card_options[mac]["hide_light2"]`), so any value you set previously from the
  card carries over. The card's Settings now shows a one-line pointer to the integration option
  instead of the toggle. Card bumped to **v0.17.34** (toggle removed; still respects the stored value).

## 3.19.86

### Changed
- **An outlet mode change now forces the outlet off.** When you switch an outlet's mode, the write
  sets `mOnOff = 0` so it stays idle until the new mode's settings are configured and saved — a stale
  schedule or level can't switch the outlet on the moment you change modes. (Your 3.19.85 log showed
  the setpoint was already preserved on a mode change; this makes "stays off through reconfigure"
  explicit and safe.) Turn it back on manually, or let the mode's schedule/target take over, after
  you've saved. Integration-only; card unchanged at v0.17.33.

## 3.19.85

### Changed
- **Outlet pop fully staged, like the device tiles (supersedes 3.19.84).** The outlet Mode select is
  staged again — changing it no longer writes to the device, so switching to a scheduled mode never
  auto-turns the outlet on; everything commits together on Apply. The pop is reordered to match the
  device tiles (Mode dropdown, then Power, then config), and the controls shown now follow the
  *staged* mode: the Time Slot schedule editor appears optimistically (from a local draft, committed
  on Apply), and the pop no longer shows the previous mode's fields after you switch. Note: the
  per-field dropdowns for other scheduled modes (Cycle timings, device-type selects) are created by
  the integration only once the device is actually in that mode, so those fill in right after Apply.
  (Bundled card v0.17.33.)

## 3.19.84

### Fixed
- **Outlet Mode change now reveals that mode's options immediately.** Since the outlets moved to
  staged Apply (3.19.71), changing an outlet's mode (e.g. Manual → Time Slot) didn't show the new
  mode's controls (the Time Slot schedule editor, cycle fields, …) until you pressed Apply. The
  integration only creates an outlet's per-mode config entities while the device is actually in that
  mode, so a staged mode change couldn't surface them. The outlet Mode select now writes live (with
  an optimistic pick), so the device switches and reports the new config right away; power and the
  config values still stage behind Apply. (Bundled card v0.17.32.)

## 3.19.83

### Added
- **Device active color by mode (Settings tab).** A "Device active color" section colours a device
  tile (light, fan, blower, heater, humidifier, dehumidifier) while it's on, by its mode — with a
  No color / Tile color / Text color choice and three pinwheels grouped as **Manual** (default
  accent), **Scheduled** (Time Slot + Cycle), and **Auto** (Environment, Temperature, Humidity,
  PPFD). A device **fault** (out of water / tank full / heater alarm) always overrides the mode
  colour with red. Shown when the panel has devices; staged behind the Apply bar and persisted
  server-side per controller. (Bundled card v0.17.31.)

## 3.19.82

### Added
- **Outlet active color by mode (Settings tab).** A new "Outlet active color" section colours an
  outlet tile while it's on, by its operating mode — with a No color / Tile color / Text color choice
  and four colour pinwheels grouped as **Manual** (default accent), **Scheduled** (Time Slot + Cycle),
  **Environment** (Temperature + Humidity + CO2), and **Drip Irrigation**. Off outlets stay neutral.
  Shown only when the panel has outlets; staged behind the Apply bar and persisted server-side per
  controller like the other colour settings. (Bundled card v0.17.30.)

## 3.19.81

### Fixed
- **Follow-up to the C/F unit change (3.19.80): green test suite + one decode fix.** The temperature
  dead-zone/offset decode returned a float (`1.0`) where the historical code returned an int (`1`)
  for whole-number deltas — restored the int so the imperial output is byte-for-byte unchanged
  (`tempunits.cdelta_to_disp`). Test suite updates: an autouse fixture resets the unit module global
  to °F before each test (kills cross-test leakage from the mutable global), the three
  temperature-touching integration setups are pinned to the imperial unit system so they keep
  validating the °F path, and a new `tests/test_tempunits.py` guards both paths (imperial =
  legacy formulas, metric = identity, incl. a metric `normalize_target`). `pytest tests/` →
  143 passed. (Integration-only; card unchanged at v0.17.29.)

## 3.19.80

### Added
- **Temperatures now follow your Home Assistant unit system (°C or °F).** Every temperature the
  integration decodes and writes — air/soil sensors (already), env Day/Night targets, Temp Dead
  Zone, Go-dark / Turn-off thresholds, air + soil calibration offsets, and the air/soil alarm
  thresholds — is emitted in your HA instance's configured temperature unit and converted back to
  the controller's native °C on write. A metric install now sees °C throughout; an imperial install
  is unchanged. Set once at setup from `hass.config.units.temperature_unit` (new `tempunits.py`);
  the card's temperature ranges/labels follow `hass.config.unit_system`. If you change your HA unit
  system, reload the integration to re-tag the entities.

  Implementation note: the imperial path is byte-for-byte identical to before (the conversion helpers
  reduce to the old formulas), and the metric path is a pure identity, so existing °F users see no
  change. Verified with °C↔°F round-trip tests.

## 3.19.79

### Changed
- **Log tab de-duplicates identical same-second entries.** When one physical device reports an alarm
  as two modules (e.g. the 4-in-1 Sensor = devType 17 + 18), the Log tab now shows a single row for
  that event — matching the SF app — instead of two identical lines. Rows are collapsed only when the
  panel, device name, alarm text, and second all match; a same-second "Soil Sensor" offline stays its
  own row. (Bundled card v0.17.28.)

## 3.19.78

### Fixed
- **Alarm log now names the "4-in-1 Sensor" instead of "Device 17 / Device 18".** Alarm devType 17
  and 18 are the two internal modules of the 4-in-1 air sensor; both report offline together, which
  the SF app logs as a single "4-in-1 Sensor" offline. Confirmed by matching the app's notifications
  to the card's Log tab at 2026-07-28 18:52:50 (alongside devType 19 = Soil Sensor). They now decode
  to "4-in-1 Sensor" in the Log tab. (Integration-only; card unchanged at v0.17.27.)

  Note: because both modules fire, the Log tab shows two "4-in-1 Sensor … offline" rows for one
  event where the app shows one — say the word and I can de-duplicate same-second, same-name entries.

## 3.19.77

### Changed
- **The standalone SE-light card now stages behind one Apply/Discard too.** Its power, brightness
  dial, mode, and schedule (both the multi-period editor and the legacy fields) previously wrote
  instantly; they now collect and commit together on Apply, matching the tent card's device tiles.
  The dial reflects your pending brightness/on-off before you apply, dragging brightness to 0 turns
  it off on Apply, and the schedule editor's separate Apply/Discard is gone (folded into the card
  bar; "+ Add period" stays). (Bundled card v0.17.27.)

## 3.19.76

### Fixed
- **Manual mode now shows each device's full control set, not just the primary control.** Manual was
  missing the always-applicable options that the scheduled modes expose: the Fan's **Oscillation**
  and **Natural Wind**, and the Light's **Go dark** and **Turn off** over-temperature thresholds are
  now available in Manual too (they apply regardless of mode; only schedule/cycle timing is
  mode-specific). Heater, humidifier, dehumidifier, and blower already carried their full non-timing
  controls (gear / wind / speed / Close CO2). (Bundled card v0.17.26.)

## 3.19.75

### Changed
- **Device tiles now stage every control behind one Apply/Discard, like the other tabs.** Opening a
  device (light, fan, blower, heater, humidifier, dehumidifier) and changing power, brightness /
  speed / gear, mode, oscillation, or any setting no longer writes instantly — the edits collect and
  commit together when you press Apply (Discard reverts). Previously power, the main slider, and
  Manual-mode controls acted immediately while only scheduled edits staged. Staged rows show the
  accent bar; the Apply bar is disabled until you change something. Under the hood the commit is one
  atomic `apply_bundle` for the module settings plus the right service call for power / brightness /
  speed, and an explicit power-off always wins over a brightness/speed turn-on. (Bundled card
  v0.17.25.)

## 3.19.74

### Added
- **"Hide Light 2" toggle in the Settings tab.** Some controllers report a phantom second light
  (e.g. an inline adapter on the port with no actual light attached), so a Light 2 tile shows with
  nothing behind it. The toggle — shown only when a `light_2` entity exists — hides that tile. It
  stages behind the Apply bar and persists server-side per controller like the colour settings.
  (Bundled card v0.17.24.)

  Note: this is the manual fix. The controller reports the `light2` block identically whether a real
  light or just an adapter is attached, so it can't be auto-detected from the light data alone; a
  data-driven auto-hide (via the controller's `getGGSDev` accessory list) is on the backlog pending
  more diagnostic captures.

## 3.19.73

### Added
- **Custom highlight colours and in-range colouring in the Settings tab.** The out-of-range section
  now has two colour pickers — **Above max** and **Below min** — so you can set your own colours in
  place of the default red / blue (they apply everywhere out-of-range colouring shows: Overview tiles
  and the soil per-probe breakdowns). A new **In-range highlight** section mirrors the same three
  modes (No color / Tile color / Text color) with its own colour picker, so readings *within* their
  limits can be highlighted too — it colours every reading and is off by default. All five settings
  stage behind the Apply bar and persist server-side per controller, like the existing colour mode.
  Offline / fault tiles stay their fixed red. (Bundled card v0.17.23.)

## 3.19.72

### Changed
- **Every Save/Discard prompt is now one standardized Apply/Discard bar.** All commit prompts across
  the card — device tiles, Environment, Calibration, Outlets, Settings, Alerts, and the SE-light
  schedule — share the same wording ("Apply" / "Discard"), the same button order and styling, and the
  same disabled-until-changed behaviour. Previously some read "Save" with the buttons in the opposite
  order; the older Alerts and schedule bars have been brought in line. (Bundled card v0.17.22.)

## 3.19.71

### Changed
- **Environment, Calibration, Outlets, and Settings now stage edits behind an Apply button.**
  Previously these tabs wrote to the device the instant you changed a dropdown or toggle. Each tab
  now collects your edits locally and commits them together when you press **Apply** at the bottom
  (with a **Discard** to revert), matching the Alerts tab. A staged control shows a small accent
  bar until applied.
  - Environment: Day Cycle start/stop and every Day / Night / Dead Zone value.
  - Calibration: all air and soil offsets plus the substrate pick.
  - Outlets: the outlet's power On/Off, mode, mode settings, and Time Slot schedule all apply
    together from the one Apply bar in the expanded outlet (the schedule's separate Save is gone;
    "+ Add slot" stays). The tile reflects your staged power/mode before you apply.
  - Settings: the out-of-range colour choice is applied on Apply instead of instantly.
  (Bundled card v0.17.21.)

## 3.19.70

### Added
- **Day / Night cycle pill on the Overview "Parameters" header.** The right of the header now
  shows a sun · "Day Cycle" or moon · "Night Cycle" badge, driven by the controller's own daytime
  schedule (the Environment tab's Day Cycle Start/Stop, or the device's schedule sensor where it
  exposes one; handles a window that wraps past midnight). Hidden on controllers with no cycle info.
- **Light-leak alert.** When it's the night cycle and light is present, a red "Light detected"
  alert appears centred between the Parameters label and the cycle pill. Controllers with a PPFD
  sensor trip it when PPFD rises above the dark floor (> 1 µmol) and show the reading
  ("Light detected · 118 µmol"); controllers without PPFD fall back to the hardware daytime light
  sensor. It stays hidden during the day and on genuinely dark nights. (Bundled card v0.17.20.)

## 3.19.69

### Changed
- **Out-of-range colouring now extends to individual soil-probe values in the breakdowns.** In the
  per-metric "by probe" popup and the All Soil Stats table, each probe's value is coloured red when
  it's above its soil alarm's max or blue when below its min — so you can see at a glance which
  probe is out of range, not just that the tile average is. Respects the Settings-tab colour choice
  (No color disables it) and only colours a value when that soil alarm (Soil Temp / WC / Soil EC) is
  enabled. Offline probes still show fully red, and the existing tile alerts are unchanged.
  (Bundled card v0.17.19.)

## 3.19.68

### Changed
- **Climate fault tiles read "EMPTY" / "FULL" instead of "TANK EMPTY" / "TANK FULL".** The
  longer text was clipping to "TANK E…" on narrow mobile tiles; the shorter word fits at the
  normal tile size (the "Humidifier" / "Dehumidifier" label already gives the context). Heater
  still reads "Alarm". (Bundled card v0.17.18.)

## 3.19.67

### Changed
- **The card's out-of-range colour choice now saves server-side.** Picking No color / Tile /
  Text in the Settings tab was remembered only in the browser's local storage, which the Home
  Assistant mobile app and other devices could reset. The choice is now persisted to the
  controller's config entry (new `sf.set_card_option` service) and read back from the Alarm
  Settings sensor's `card_options` attribute, so it survives upgrades, the mobile app, and syncs
  across devices. Local storage stays as an instant cache for first paint, and the optional
  `alarm_colors:` YAML default still works as a fallback. (Bundled card v0.17.17.)

## 3.19.66

### Changed
- **Outlet controls now expand under their own strip.** Tapping an outlet tile opens its
  control panel directly beneath that strip's grid, instead of at the bottom of the Outlets tab
  — clearer with more than one power strip. (Bundled card v0.17.16.)

## 3.19.65

### Fixed
- **Outlet tiles now work with a second same-type power strip.** A second AC5 / AC10 gets a
  slot with an underscore (`ac5_2`, `ac10_2`), which the new tile Outlets tab's key parser (from
  3.19.64) mis-read, so those outlets wouldn't expand. It now splits on the last underscore, so
  `ac5_2` outlet 3 resolves correctly. (The integration already assigned multi-strip slots fine;
  this was card-only.) (Bundled card v0.17.15.)

## 3.19.64

### Changed
- **Outlets tab is now tile-based.** Each outlet is a compact tile (plug icon, On/Off, and its
  mode) grouped by power strip, instead of a stack of full-width blocks. Tapping a tile expands
  its controls below the grid — power toggle, Mode selector, and any mode-specific config
  (Cycle timings, Temperature/Humidity/CO2 device type, Drip Irrigation, or the full Time-Slot
  schedule editor) — mirroring the Overview device tiles. Verified against ac10 + ac5 (the
  on/off toggle now lives in the expanded panel). (Bundled card v0.17.14.)

## 3.19.63

### Changed
- **"All Soil Stats" is now a tile.** The full-width "All Soil Sensors Stats" bar became a
  proper Overview tile in the Parameters grid that expands the same per-probe table (Temp / WC /
  EC) below the grid. The tile shows the probe count, and **turns red reading "N offline" when
  one or more probes are offline** — matching the red rows in the expanded table. Verified live
  (4 probes, 2 offline → red "2 offline"). (Bundled card v0.17.13.)

## 3.19.62

### Fixed
- **Humidifier "TANK EMPTY" fault tile never lit up.** The fault check looked for a
  `humidifier_water` entity, but the sensor's entity_id is `humidifier_tank` (derived from its
  "Tank" name), so an empty humidifier never turned the tile red. Corrected to the right entity —
  verified live with an empty tank. (Dehumidifier/heater ids were already correct.) (Bundled
  card v0.17.12.)

## 3.19.61

### Changed
- **Climate fault tiles reworded.** The humidifier's out-of-water fault now reads **"TANK
  EMPTY"** and the dehumidifier's full-tank fault reads **"TANK FULL"** (shown in red only when
  the fault is active). Same behaviour as 3.19.60, clearer wording. (Bundled card v0.17.11.)

## 3.19.60

### Added
- **Fault highlighting on the climate device tiles.** The Humidifier, Dehumidifier and Heater
  Overview tiles now turn red when the controller reports that device's live fault: the
  humidifier is **"Out of water"**, the dehumidifier tank is **"Tank full"**, or the heater
  reports an **"Alarm"**. These use the same always-on red treatment as the soil-offline flag
  (a hardware fault, independent of the Settings-tab colour choice). Verified against live
  entities (`humidifier_water` / `dehumidifier_tank` / `heater_status`). (Bundled card v0.17.10.)

### Notes
- The **heater "Alarm"** is decoded from the controller's per-device alarm flag; its exact
  meaning (likely an over-temperature/overheat cutout) isn't yet confirmed against the app, so
  the tile shows a generic "Alarm". If a capture pins it down, the label can be made specific.

## 3.19.59

### Fixed
- **Overview tiles clipping off the right edge on mobile.** A long tile value (notably the
  offline "Unavailable" text) widened its grid column enough to push the third column past the
  card and off-screen on narrow phones. The parameter grid now uses `minmax(0, 1fr)` columns
  with `min-width: 0` tiles so a wide value clips inside its own tile instead of overflowing the
  card, and an offline soil-average tile now reads the shorter **"Offline"** (no unit) rather
  than "Unavailable". Verified on a live card: at a 380px width the grid no longer overflows.
  (Bundled card v0.17.9.)

## 3.19.58

### Added
- **Offline soil probes are flagged red on the card.** Building on the per-probe offline
  detection (3.19.57): a **Soil Avg** Overview tile that's unavailable (a probe on that
  controller is offline) now shows red, and both soil breakdowns — the per-metric "by probe"
  popup and the "All Soil Sensors Stats" table — give the offline probe's row a red backing and
  red text (reading "Offline" in the popup) instead of a plain white row. This is a fault
  indicator, shown regardless of the Settings-tab colour choice. (Bundled card v0.17.8.)

## 3.19.57

### Fixed
- **An unplugged soil probe now shows offline instead of a frozen reading.** The controller
  simply drops an offline probe from its data, so its Temperature / Moisture / EC entities used
  to freeze on their last value (e.g. a plausible-looking 71 °F) with no sign the probe was
  gone. Each probe is now timestamped as it reports; if one goes silent for ~90 seconds its
  three entities flip to **unavailable** (per-probe — the controller and the other probes stay
  online), and clear again the moment it reports. A probe that's already unplugged when Home
  Assistant starts likewise reads unavailable once the 120-second startup grace closes. The
  per-controller **Soil Avg** sensors are
  unchanged: they still go unavailable when the controller has no live probes, which remains
  the at-a-glance "a probe is offline, go look" cue.

## 3.19.56

### Added
- **Settings tab: out-of-range tile highlighting.** A new Settings tab on the tent card lets
  you pick how an Overview reading is flagged when it crosses its alarm limits — **No color**,
  **Tile color** (the whole tile tints), or **Text color** (just the value). Red = above max,
  blue = below min. It only colours metrics whose alarm is switched on in the Alerts tab, and
  compares each reading against that metric's own min/max (Air Temp, Humidity, VPD, CO2, PPFD,
  Soil Temp, WC, Soil EC). The choice is remembered per panel on the device (localStorage) and
  can also be preset in YAML with `alarm_colors: tile | text | off`. The Settings tab appears
  once a controller's alarm thresholds exist. (Bundled card v0.17.7.)

## 3.19.55

### Fixed
- **PPFD alarm Min now stops at 3900 (100 below the 4000 Max), matching the app.** The Min
  dropdown had offered values all the way to 4000; the app's PPFD Min tops out 100 µmol/m²/s
  under the Max ceiling. Min now ranges 0–3900 while Max stays 0–4000. (Bundled card v0.17.6.)

## 3.19.54

### Fixed
- **PPFD alarm max now reaches 4000.** The Alerts-tab PPFD dropdowns were capped at 3000, but
  the controller's PPFD alarm range goes to 4000 µmol/m²/s (its default max is 4000) — so the
  default couldn't be shown and high maxes couldn't be set. Raised the bound to 4000 to match
  the app. (Bundled card v0.17.5.)

## 3.19.53

### Added
- **Min PPFD in the Alerts tab.** The PPFD alarm was max-only; it now offers a **Min** as well,
  matching the other range metrics. It writes a `vmin` into the same alarm block the controller
  already parses (the value round-trips); a controller that doesn't act on a low-PPFD alarm just
  won't fire it.

### Changed
- **Three more alarms decoded from a confirmed app capture (2026-07-27).** **Soil Sensor**
  offline (devType 19 — this was the "Device 19" still showing in the Log Type filter),
  **Light 1** over-temperature ("The light temperature is too high", devType 20 / alarmType 6),
  and its "Restoring normal" now read like the app instead of raw "Device N / Alarm N". That
  covers the over-temperature and soil-sensor-offline alarms. (devType 17 — a still-unnamed
  device that also fires the offline condition — remains "Device 17 Current device is offline"
  until its own app entry is captured.)

## 3.19.52

### Changed
- **Sensor-offline alarm now labelled.** An app capture confirmed a devType 16 / alarmType 3
  entry as **"Temperature & Humidity Sensor — Current device is offline"**, so it and its
  "Restoring normal" now read like the app instead of "Device 16 / Alarm 3". alarmType 3 is
  decoded as the offline condition generally, so devType 17 (a second device that fires it)
  reads "Device 17 Current device is offline" until its own device name is captured.

### Notes
- **Over-temperature is still the one remaining unmapped alarm** — it hasn't appeared in any
  capture. A diagnostic log while it's active (with the app's Notification screen) will finish
  the set.

## 3.19.51

### Changed
- **Alarm labels fully confirmed against the app, and two more decoded.** A frame-by-frame
  match of the SF app's Notification screen against the wire log confirmed every metric label
  from 3.19.50 to the second — including Soil Temp (devType 6) and Soil EC (devType 8), which
  were previously inferred and are now confirmed. Two alarms that had been surfacing as raw
  "Device 26 / Device 27" are now decoded: **Humidification — "Humidifier is out of water"**
  (devType 27 / alarmType 4) and **Dehumidification — "Dehumidifier water tank is full"**
  (devType 26 / alarmType 5), matching the app's wording exactly.

### Notes
- **Over-temperature and sensor/device-offline alarms are still not labelled.** The only
  candidates in captured history are a devType 16 / 17 pair (both alarmType 3) from
  2025-11-23, which surface as "Device 16/17". They aren't yet correlated to an app entry, so
  which is over-temp and which is offline is unconfirmed — a diagnostic log captured while one
  of those alarms is active (with the app's Notification screen for cross-reference) will pin
  them down.

## 3.19.50

### Fixed
- **Log tab only showed alarms since HA booted — the rest of the device's history
  was never fetched.** The controller pages its alarm history with a *cursor*
  (`{"limit":N,"id":X}`, returning entries with id greater than X — exactly how the
  SF app's Notification screen loads it). The integration was instead sending a
  single `{"offset":0,"count":50}`, which the firmware only answers with the
  *oldest ~10* entries; everything between that oldest slice and whatever arrived
  live since boot was invisible. The poll now walks the cursor forward from a
  per-device high-water id, one page at a time, until it catches up — so the full
  buffered history (hundreds of entries) backfills into the Alarms sensor and the
  Log tab. Later polls fetch only genuinely new entries. Verified against a live
  capture: all 344 buffered entries for a panel now ingest in a handful of pages.

### Changed
- **Alarm labels corrected from a confirmed app correlation.** Matching the app's
  Notification screen to the wire log by exact timestamp: **VPD** (devType 3) is now
  confirmed (was inferred), and **devType 7 is "WC"** (water content) — it was
  mislabelled "Soil Temp". The soil group is now read as devType 6/7/8 =
  Soil Temp / WC / Soil EC (6 and 8 remain inferred, anchored by the confirmed
  dev7=WC). Unmapped codes still surface as "Device N".

## 3.19.49

### Fixed
- **Dashboard cards intermittently showing "Configuration error" after a page refresh.**
  On a cache-cold reload Home Assistant could build the tent/light cards a moment before the
  (large) card bundle finished registering its custom elements; HA then rendered a
  "Configuration error" box and did not always rebuild it once the element appeared, so the
  card stayed broken until another manual refresh. The card now self-heals: after it loads it
  re-asserts its element registrations (which triggers HA's own rebuild) and nudges any
  stranded error card of its own to rebuild, across a few short passes right after load. Live
  testing confirmed that once the elements are (re)defined HA immediately swaps the error box
  for the real card. (Bundled card v0.17.4.)

## 3.19.48

### Fixed
- **Environment tab: the "Dead Zone" dropdown no longer stretches across the whole row.**
  It previously took all the space left after Night/Day, making it far wider than the values
  it holds. It's now a compact box aligned to the right edge of each row (Temperature,
  Humidity, CO2), with Night/Day still sized to their contents on the left. (Bundled card
  v0.17.3.)

## 3.19.47

### Changed
- **The Log tab now shows only the selected day.** It previously listed the picked date *and
  everything earlier*, so months-old entries appeared under today's date. Pick a date to see
  that day's alarms; the picker still defaults to the current day and rolls over at midnight.
  (Bundled card v0.17.2.)

## 3.19.46

### Fixed
- **Log tab clipped the tab bar and ran off the bottom of the card.** With six tabs the row
  scrolled horizontally, which left "Log" half cut off (and hid that it existed); the tab bar
  now wraps to a second row on narrow cards. The log list itself is capped at roughly ten
  rows and scrolls for the rest, with an entry count above it. (Bundled card v0.17.1.)

## 3.19.45

### Fixed
- **"Custom element doesn't exist: spider-farmer-card" (recurring).** Three separate causes,
  all fixed:
  - A **failed static-route registration was cached as success** — the integration marked the
    card route "served" even when registering it raised, so the Lovelace resource pointed at
    a URL that 404s for the rest of the HA run. Failures are no longer cached, and the
    integration now logs a clear error instead of registering a resource it can't serve.
  - **Card registration happened after the proxy bound its port.** If the bind failed (the
    classic "listen port 8883 is Mosquitto's" case) setup returned early, leaving a card
    resource from an earlier run pointing at a route that never got served. The card is now
    registered *before* the port work, so a bind failure no longer breaks the dashboard.
  - **Load order.** `lovelace` was missing from the integration's `after_dependencies`, so on
    a cold boot the resource registration could be skipped silently. It's declared now, and
    the registration is re-asserted once Home Assistant has fully started.

### Added
- **README: "Troubleshooting the dashboard card"** — an ordered checklist (hard refresh,
  integration load failure, wrong `custom_components` folder name, duplicate resources, YAML
  mode). Symlinking or copying the cards into `config/www/` is *not* needed; if that's the
  only thing that helps, one of the listed causes is the real one.

## 3.19.44

### Added
- **Log tab on the tent card** — the app's Notification screen, in HA. Shows the decoded
  alarm history (red bar = raised, green = restored) with a **Device** filter (panel + nested
  strips, shown when more than one has a log), a **Type** filter built from the metrics
  actually present (Air Temp, Humidity, CO2, …), and a **date picker that always defaults to
  the current day** — entries from the picked day and earlier are listed, newest first. The
  tab appears once a controller's Alarms sensor exists; `default_tab: log` is supported in
  the card config and editor. (Bundled card v0.17.0.)
- **`default_tab: alerts`** now works too (previously the editor offered tabs the option
  didn't accept).

### Changed
- **CO2 alarm label upgraded from inferred to confirmed** — an app-visible "CO₂ Below
  threshold" notification matched the wire entry exactly.

## 3.19.43

### Added
- **Alarm events now carry human-readable labels.** Decoded from live correlation of a
  triggered temp-above alarm and app-visible notification history: `Air Temp`/`Humidity`
  (confirmed) plus `VPD`/`CO2`/`Soil Temp`/`Soil WC` (inferred) for the source, and
  `Above threshold` / `Below threshold` / `Restoring normal` for the event — so the Alarms
  sensor and `sf_alarm` automation events read like the app's Notification screen instead of
  raw codes. Unknown codes still surface as `Device N` / `Alarm N`.

### Notes
- The alarm-log poll added in 3.19.41 is confirmed working: controllers answer the
  `{"offset": 0, "count": 50}` read with their full recent history (an empty `data` reply
  just means that device has no log).

## 3.19.42

### Added
- **System/health diagnostic sensors.** Controllers that report the `sys` block get
  **Firmware Version**, **Uptime**, **WiFi Signal** (dBm), **WiFi Connected**, and
  **Ethernet Connected** — created evidence-based, grouped under Diagnostic.
- **Operations log.** The controller pushes its latest operation (outlet switched by a mode,
  schedule fired, …) in every status frame; it's now an **Operations** sensor (state = latest
  operation time, last 50 decoded entries in the `events` attribute) plus an `sf_oplog` HA
  event per new entry for automations — same pattern as the Alarms sensor. Codes (`opType`,
  `devType`, `modeType`) are raw until label captures land.

### Fixed
- **Novel-field detector table refreshed.** Climate schedule read-backs
  (`heater/humidifier/dehumidifier timePeriod`/`cycleTime`) and the light threshold/PPFD
  read-backs (`darkTemp`, `offTemp`, `ppfdPeriod`) have been decoded since earlier releases —
  the diagnostic log wrongly flagged them as NOVEL. The known-fields table now matches
  reality, so the NOVEL feed is back to being a true to-do list.

## 3.19.41

### Added
- **Day/night binary sensors.** Controllers report two day/night flags in every status frame
  and they're now entities: **Daytime (Light Sensor)** (`isDaySensor` — day as detected by the
  light sensor) and **Daytime (Schedule)** (`isDayEnvTarget` — whether the environment
  day-cycle window is currently active). Created evidence-based like every other sensor, so
  they appear only on controllers that actually report them.
- **Alarm/notification history now backfills without the app.** The controller only reports
  its alarm log when asked, which used to mean HA's Alarms sensor filled in only while the SF
  app's Notification screen was open (plus the passive latest-alarm on every status frame).
  The integration now requests the alarm log at connect and on the periodic poll, so the
  Alarms sensor (last 50 events, newest first) and `sf_alarm` HA events work standalone.

### Notes
- Alarm device/type labels are still raw codes (`Device 8`, `Alarm 2`) — the wire values
  aren't documented. If you match a code to what the app's Notification screen shows for the
  same event, captures are welcome to fill in the label tables.

## 3.19.40

### Fixed
- **Environment / Calibration / Alerts dropdowns showed minimums (32°F / 0% / 300ppm) instead
  of the controller's saved settings.** The data was arriving fine — the card set each
  `<select>`'s value before its options existed (a Lit render-order quirk), so every dropdown
  fell back to its first option and never recovered, because the unchanged value was
  dirty-checked and never re-applied. Options now carry an explicit `selected` flag, so all
  dropdowns (Environment targets/dead zones, Calibration offsets, Alerts min/max, device mode
  and speed selects) render the real current value. (Bundled card v0.16.17.)

### Changed
- **The per-device "Apply" write-channel entities are gone.** Hiding them (3.19.35/3.19.36)
  removed them from dashboards, but HA always lists hidden entities on the device page, which
  is where they kept showing up. The card's Save buttons now call a proper `sf.apply_bundle`
  service instead, the apply text entities are no longer created, and leftover registry
  entries from older versions are removed automatically at startup. If you called
  `text.set_value` on an `*_apply` entity from an automation, switch it to `sf.apply_bundle`
  (see Developer Tools → Services).

## 3.19.39

### Fixed
- **README "dashboard card" badge showed "resource not found."** It pointed at a
  `spider-farmer-card/package.json` that isn't committed to this repo. The card version now
  ships as `custom_components/sf/cards/card-version.json` (bundled with the card), and the
  badge reads from there.

## 3.19.38

### Fixed
- **Devices mis-assigned an `ac10` slot on a fresh install/reload.** A config/senConfig frame
  that arrived before type detection finished assigned the device's logical slot from an
  unknown-type guess (which defaulted to a power strip → `ac10…`), so Display Panels landed
  on `ac10` instead of `dp1`. Slot assignment from those config paths now waits until the
  device type is actually detected. (Both power strips and CBs can carry soil probes, so
  there's no safe pre-detection guess — hence the wait.)
  *(To fix an install that already got wrong slots: edit them in the Device slot mappings
  dialog, or fully remove and re-add the integration on this version.)*
- **Dehumidifier/heater/humidifier switch could read "unknown"** (and render as flash
  buttons, and fail CI). Their on/off now always resolves to a definite ON/OFF: mOnOff/on
  when reported, else the live running level, else off.

## 3.19.36

### Fixed
- **Blower Close CO2 (and Fan Natural Wind) rendered as two flash buttons instead of a
  toggle.** Their switch state stayed "unknown" until the device happened to report the
  field, and HA draws an unknown toggle as on/off flash buttons. They now always publish a
  definite ON/OFF (default OFF), so they show as a normal toggle.
- **"Apply" entities are now auto-hidden on existing installs too.** A setup-time sweep hides
  any leftover visible `*_apply` write-channel entities, so you don't have to hide them one
  by one.

### Note
- Environment targets are confirmed to decode correctly (temp/humidity/CO2 day-night targets
  all produce the right values). If the Env tab still looks empty, it's the card not having
  loaded yet — see the 3.19.35 card-loading fix and check for a duplicate card resource.

## 3.19.35

### Fixed
- **Card sometimes needed several refreshes to load ("config error").** Older `?v=` copies of
  the card could pile up in the frontend's module list on repeated updates, so the browser
  tried to load multiple versions. The integration now purges stale card URLs and loads only
  the current version.
- **Environment targets now also decode from the full config file**, not just the targeted
  `["target"]` read — so the Env tab fills reliably from whichever config response arrives.

### Changed
- **Hidden the per-device "Apply" entities.** The card's Save write-channels (`Fan Apply`,
  `Heater Apply`, …) are now hidden from the dashboard by default — they're internal and
  never touched directly (still functional). Existing installs: hide the current ones from
  the device page, or they clear on a remove/re-add.

## 3.19.34

### Changed
- **Calibration and Alerts tabs now use dropdowns.** Air/soil calibration offsets and the
  alarm Min/Max thresholds are dropdowns (built from each field's range and step) instead of
  boxes and sliders. (Bundled card v0.16.16.)

### Fixed
- **Config settings (Environment / Calibration / Alerts) sometimes showed defaults until a
  save.** Some controllers don't answer the first config read on connect, so those tabs sat
  on placeholder values until the ~10-minute poll. The initial poll now retries the config
  read with backoff until the target/calibration/alarm thresholds actually arrive, so the
  CB's current saved settings appear promptly.

## 3.19.33

### Changed
- **Execution Times is a whole-number dropdown on every Cycle tile.** Fan, blower, heater,
  humidifier and dehumidifier now pick Execution Times from a 1–100 dropdown (integers only,
  no decimals) instead of a number box. (Bundled card v0.16.15.)

## 3.19.32

### Changed
- **Environment tab now uses dropdowns.** The temperature/humidity/CO2 Day, Night and Dead
  Zone targets are dropdowns instead of number boxes and sliders — options come from each
  field's own range (Temp 32–122 °F, Humidity 0–100 %, CO2 300–2500 ppm step 10, plus the
  dead-zone ranges). Still live (applied on change). (Bundled card v0.16.14.)

## 3.19.31

### Fixed
- **Gear / Wind Speed missing from the heater, humidifier and dehumidifier tiles.** The card
  referenced the wrong entity id (`..._level_set`); the actual settable entity id derives
  from the friendly name — `number.sf_<p>_heater_level`, `number.sf_<p>_humidifier_level`,
  `select.sf_<p>_dehumidifier_level`. The Gear (L1–L10 / L1–L4) and Wind Speed (Low/High)
  dropdowns now appear in every mode. (Bundled card v0.16.13.)

## 3.19.30

### Fixed
- **Humidifier (and dehumidifier) couldn't be turned off.** Their switch state was derived
  from an `on` field the device never sends — the humidifier/dehumidifier blocks report
  `mOnOff` (setpoint) and a live `level`, not `on`. The switch therefore read OFF even while
  running, so every tap sent ON and it never turned off. On/off state now comes from
  `mOnOff` (config frames) or the live running level (heater/humidifier, where level 0 is
  unambiguously off), so the toggle reflects reality and turns the device off.

### Added
- **Mode-aware Humidifier tile.** Manual (Switch + Gear **L1–L4**), Time Slot, Cycle
  (Start / Run Time / Closing Time / Execution Times / Gear), and Humidity — matching the
  heater/dehumidifier tiles, staged behind Save. New entities: `humidifier_mode_set`,
  `humidifier_schedule_start/stop`, `humidifier_cycle_start/run/off/times`.
  (Bundled card v0.16.12.) *As with the others, the Humidity mode value is a documented
  best-guess pending a confirmed capture; Manual/Time Slot/Cycle are confirmed.*

## 3.19.29

### Docs
- **README status badges.** Added header badges that read live from the repo — integration
  version (`manifest.json`), dashboard-card version (`package.json`), Hotspot add-on version
  (`config.yaml`), and total GitHub downloads.

## 3.19.28

### Fixed
- **Phantom environment sensors on sensor-less AC5/AC10 (run direct, no CB/DP).**
  Those controllers emit a full air-sensor block of all zeros
  (`temp:0, humi:0, co2:0, vpd:0, ppfd:0`) even with no probe attached, which was
  read as evidence and created empty Temperature/Humidity/CO2/VPD/PPFD entities
  (all showing 0 / 32 °F). Air-sensor entities are now created only when a real
  ambient reading is present (non-zero temperature or humidity), so a real CB with
  a probe is unaffected while a bare strip gets none.

  *Already have the phantom entities?* After updating, HA marks them "no longer
  provided by the integration" — delete them from the device page (or remove and
  re-add the device) to clear them.

## 3.19.27

### Added
- **Mode-aware Heater and Dehumidifier tiles.** Both now have expanded, per-mode tiles:
  - *Heater* — Manual (Switch + Gear L1–L10), Time Slot, Cycle (Start / Run Time / Closing
    Time HH:MM:SS / Execution Times / Gear), and Temperature.
  - *Dehumidifier* — Manual (Switch + Wind Speed Low/High), Time Slot, Cycle, and Humidity.

  Schedule/cycle changes commit atomically behind **Save**, same as the fan/blower/light
  tiles. Backed by a new climate schedule/cycle write path and decode, plus new entities
  (`heater_mode_set`, `heater_schedule_start/stop`, `heater_cycle_start/run/off/times`, and
  the dehumidifier equivalents). (Bundled card v0.16.11.)

  *Note:* Manual / Time Slot / Cycle use the confirmed universal mode values. The
  **Temperature** (heater) and **Humidity** (dehumidifier) modes use a best-guess mode value
  (temp-only / humidity-only) — still pending a confirmed packet capture of those two modes
  being saved in the app; everything else is confirmed. Humidifier tile is still to come
  (not yet recorded).

## 3.19.26

### Added
- **Mode-aware Blower tile.** The blower now has the same expanded tile as the fan:
  Manual (speed dial), Time Slot, Cycle, and Environment. Running Speed is a 25–100 %
  dropdown, Standby Speed tracks it (Off, then 25…running−1), Cycle uses HH:MM / HH:MM:SS
  pickers, Environment has a Run Mode selector, and every mode has the **Close CO2 Device**
  toggle. Staged behind Save like the other tiles. New blower entities:
  `blower_mode_set`, `blower_run_mode`, `blower_schedule_start/stop`,
  `blower_running_speed`, `blower_standby_speed`, `blower_cycle_start/run/off/times`,
  `blower_close_co2`. (Bundled card v0.16.10.)

  *Heater and Dehumidifier tiles are next — their schedule/cycle write format still needs a
  confirmed packet capture before their editable scheduling can be trusted.*

## 3.19.25

### Changed
- **Light & fan settings are now dropdowns with the app's ranges.**
  - *Light tile:* Target Brightness (11–100 %), Go dark and Turn off (**Off**, 59–122 °F),
    Simulate Sunrise/Sunset (**Off**, 1–60 min), Target PPFD (20–2000 µmol). PPFD mode now
    also exposes **Dimming Range Min/Max** (11–100 %).
  - *Fan tile:* Gear (L1–L10), Oscillation (**Off**, 1–10), and Standby Speed — whose
    options track the gear (gear 1 → Off only; gear 3 → Off/1/2; … gear 10 → Off/1–9),
    exactly like the SF app.

  "Off" on Go dark / Turn off now correctly disables the threshold (stores 0) instead of
  writing 0 °F, and decodes back to "Off". PPFD target range raised to 2000. Two new
  entities per light: `ppfd_min`, `ppfd_max`. (Bundled card v0.16.9.)

## 3.19.24

### Changed
- **Default proxy listen port is now `8000`** (was `8883`). The Mosquitto/MQTT broker
  add-on binds `8883` on the HA host, so a fresh install defaulting to `8883` would collide
  with it. New installs now listen on `8000` out of the box; the redirect/hotspot forwards
  the devices' `8883` traffic there. **Existing installs are unchanged** — your saved listen
  port is kept. The companion Hotspot add-on's `proxy_port` default moves to `8000` to match
  (add-on v0.6.8). README updated.

## 3.19.23

### Changed
- **Mode changes now activate only on Save (matches the SF app).** Picking a scheduled
  mode (Time Slot / PPFD / Cycle / Environment) no longer sends anything to the controller
  — it just switches the tile view. The mode is committed together with its settings when
  you press **Save**, which is also when the schedule activates. So choosing Time Slot no
  longer turns a light on until you save. Manual stays live (direct control). Discard
  reverts the staged mode too.

### Fixed
- **Fan tile: Time Slot now shows its settings.** Selecting Time Slot switches the fan tile
  to the schedule fields immediately (previously it could stay on Power/Speed until the
  device round-tripped).
- **Fan Cycle time/duration pickers.** Cycle **Start Time** is now a time picker (HH:MM),
  and **Run Duration** / **Off Duration** are HH:MM:SS pickers (the controller stores these
  as seconds; they were previously whole-minute number boxes). Legacy minute writes still
  work.

## 3.19.22

### Fixed
- **Mode dropdown now switches the tile body instantly.** Changing a light/fan mode
  (e.g. Time Slot → Manual) updated the tile body only after the device round-trip, so it
  looked stuck until you clicked elsewhere. The dropdown is now optimistic — the body
  reflects your pick immediately and reconciles when the device confirms. (Also fixes the
  card not re-rendering on staged edits: the Save-draft state was missing from the update
  check.)
- **Time fields no longer clip on mobile.** The schedule start/stop time inputs kept a
  usable minimum width and wrap instead of shrinking until the HH:MM (AM/PM) value is cut off.

### Note
- Switching a **light** to **Time Slot** may turn it on: that runs the light's saved
  schedule, and if the current time is inside the schedule's ON window the controller
  turns the light on (same as the Spider Farmer app). It isn't the integration forcing it
  — the writes send `mOnOff:0`. PPFD mode stays off when its PPFD window isn't active.
  Adjust or clear the schedule window, or use Manual, to keep it off.

## 3.19.21

### Added
- **Save button on climate accessories too.** Heater, Humidifier and Dehumidifier tiles
  now stage their Level behind the same **Save**/Discard flow as the fan and light tiles
  (Power stays live). Save commits as one atomic write that preserves the accessory's
  on/off state. New hidden Apply entities: `heater_apply`, `humidifier_apply`,
  `dehumidifier_apply`. (Bundled card v0.16.6.)

## 3.19.20

### Added
- **Save button for schedule settings (hybrid live/staged tiles).** Fan, blower and
  panel-light tiles now stage their schedule/cycle/environment parameters locally and
  commit them with a **Save** button as a single atomic device write — no more partial
  or racy per-field writes while you're mid-edit, and it matches the Spider Farmer app's
  configure-then-save flow. Momentary controls stay live: Power, the Manual speed/
  brightness slider, Oscillation and Natural Wind still apply the instant you change them.
  Rows with an uncommitted edit show a small accent bar; Discard reverts staged changes.

  New per-device "Apply" entities (hidden under Config) carry the bundle:
  `fan_apply`, `blower_apply`, `light_1_apply`, `light_2_apply`. (Bundled card v0.16.5.)

## 3.19.19

### Fixed
- **Changing a mode/setting could switch a device on.** Every accessory
  (fan, blower, light) preserves its on/off state across mode and setting
  changes now. The device's live telemetry fields (`on`/`level`) were leaking
  into the read-modify-write cache from device echoes and getting sent back in
  the config write — and `on:1` commands the device ON regardless of the manual
  setpoint, so e.g. switching the fan to Time Slot spun it up to 10%. Outgoing
  config writes now strip those live fields and send only setpoints
  (`mOnOff`/`mLevel`/…), so nothing we send flips the power.

  Note: in a *schedule/cycle/environment* mode the device's own automation still
  decides on/off from the schedule — same as the official app. This fix stops
  the integration from forcing it on.

## 3.19.18

### Fixed
- **Fan Mode dropdown desynced from the tile body.** The select was uncontrolled, so
  picking a mode made the dropdown jump ahead to your choice while the tile body still
  showed the previous mode's controls (e.g. dropdown said "Time Slot" but the Manual
  Speed slider stayed). All dropdowns are now bound to the confirmed entity state, so the
  mode selector and its per-mode controls always move together once the device confirms.
  (Bundled card v0.16.4.)

## 3.19.17

### Added
- **Mode-aware Fan tile.** The expanded fan tile now mirrors the app: a **Mode** selector
  (Manual / Time Slot / Cycle / Environment) drives which controls appear.
  - *Manual* — Speed slider.
  - *Time Slot* — Schedule start/stop, Gear, Oscillation, Standby Speed, Natural Wind.
  - *Cycle* — Start time, Run/Off minutes, Execution Times, Gear, Oscillation, Standby Speed, Natural Wind.
  - *Environment* — Run Mode (temp/humidity priority), Gear, Oscillation, Standby Speed, Natural Wind.

  Backed by 10 new fan entities and a confirmed write path (`modeType`, `shakeLevel`,
  `natural`, `minSpeed`/`maxSpeed`, `timePeriod`, `cycleTime`). (Bundled card v0.16.3.)

## 3.19.16

### Fixed
- **Device-tile fonts now match.** In an expanded device tile, the auto-surfaced controls
  (e.g. Fan Oscillation, Natural Wind, Heater Level) rendered in a smaller label style than
  the Power/Speed rows. They now use the same row style, so all labels in a tile match.
  (Bundled card v0.16.2.)

## 3.19.15

### Fixed
- **Lighting-period time boxes clipped on mobile.** The two time inputs plus their label
  didn't fit the row width. The period now stacks under its label with the two inputs
  flexing to share the full width (and given proper borders/padding). (Bundled card v0.16.1.)

## 3.19.14

### Added
- **Mode-aware light tile.** Expanding a Light tile now shows only the controls that apply
  to the selected Mode, mirroring the SF app:
  - **Manual** — Power, Brightness, Current PPFD.
  - **Time Slot** — current readout, **Light duration** (derived, shown above the period),
    **Lighting period** (start–stop), Target Brightness, Simulate Sunrise/Sunset (fade),
    Go dark, Turn off.
  - **PPFD** — current readout, **DLI + Light duration**, Lighting period, **Target PPFD**
    with the **current PPFD shown alongside it**, Simulate, Go dark, Turn off.
  - PPFD Target no longer appears under Manual/Time Slot.
- New light entities backing the above: schedule start/stop, schedule brightness, fade, and
  the PPFD start/stop/fade (decoded from `timePeriod` / `ppfdPeriod`; writes already
  supported). (Bundled card v0.16.0.)

## 3.19.13

### Fixed
- **Duplicate control in expanded device tiles.** A Fan/Blower tile showed both the pop's
  Speed slider and a second "Fan Speed" number (they're the same control). The de-dup check
  was matching the wrong entity_id (`…_gear_set` vs the name-slugged `…_fan_speed`); it now
  excludes the speed number correctly. Also strips the device-name prefix from the remaining
  labels, so they read "Fan Oscillation" / "Heater Level" instead of
  "SF Display Panel XXXX Fan Oscillation". (Bundled card v0.15.1.)

## 3.19.12

### Added
- **Light settings (Light 1 / Light 2).** Each panel light now exposes the SF app's
  advanced options as entities, which appear inline when you expand the light's tile on
  the Overview tab: **Mode** (Manual / Time Slot / PPFD), **Go dark** and **Turn off**
  temperature-overshoot thresholds (°F), and **PPFD Target** (µmol). Wire format confirmed
  from device logs (`keyPath ["device","light"]`: `modeType` 0/1/12, `darkTemp`/`offTemp`
  in °C, `ppfdPeriod[0].brightness` = target PPFD); temps are shown in °F and converted
  back on write.

### Changed
- **Environment tab** target columns reordered to **Night, then Day** (was Day, Night).
- **Alerts tab** threshold fields reordered to **Min, then Max** (was Max, Min).
- (Bundled card v0.15.0.)

## 3.19.11

### Changed
- **Overview tab: devices are now tiles.** Lights, Fan, Blower, Heater, Humidifier and
  Dehumidifier appear as tiles in a grid like the Parameters, mirroring the SF app's
  "Digital Device" screen. Each tile shows its live state (e.g. `65%`, `On`, `Off`,
  `Offline`) and **expands on click** to reveal its controls — power, brightness/speed
  slider, and any mode/level/oscillation options — the same drop-down pattern as the soil
  tiles. (Bundled card v0.14.0.)

## 3.19.10

### Added
- **Live value bubble on card sliders.** Every slider in the tent card and the SE light
  card now shows a small value bubble above the thumb while you drag it, updating in real
  time (e.g. `72°F`, `65%`, `250µmol`, `10m`). The value is only written to the device when
  you release, as before. Applies to environment targets, calibration offsets, light/fan
  levels, and the light schedule brightness/fade sliders. (Bundled card v0.13.0.)

## 3.19.9

### Fixes
- **Environment tab overflowed its card on mobile.** The Dead Zone slider couldn't shrink
  (missing `min-width: 0`), so the whole card was pushed wider than the screen and the title
  and dead-zone values were cut off. The slider now shrinks to fit like the other tabs.
  (Bundled card v0.12.1.)

## 3.19.8

### Added
- **Alarm thresholds + card "Alerts" tab.** The controller's alarm settings are now editable:
  the integration decodes the `alarm` block onto a per-controller
  **`sensor.sf_<slot>_alarm_settings`** (`settings` attribute), and the tent card gains an
  **Alerts** tab mirroring the SF app — Climate (Air Temp, Humidity, VPD, CO2, PPFD),
  Substrate (Soil Temp, WC, Soil EC), and Other Device (offline, water-full, over-temp, …).
  Each alert has an enable toggle and Max/Min limits; edits stage and write together via the
  new **`sf.set_alarm_settings`** service (read-modify-write; temps entered in °F, stored in
  °C). The tab appears only when the controller has reported its alarm block.
  (Bundled card v0.12.0.)

## 3.19.7

### Added
- **Controller alarm / event feed.** The integration now consumes the controller's alarm log
  (the `getAlarmLog` response, plus the `alarmLast` block pushed in every status frame) and
  exposes a per-controller **`sensor.sf_<slot>_alarms`** — state is the most recent alarm's
  time, with the decoded list (`id`, `time`, `devType`, `alarmType`) in the `events`
  attribute. A new HA event **`sf_alarm`** fires for each new alarm so automations can react
  (it does not replay old alarms on restart). Note: `devType`/`alarmType` are surfaced as raw
  values with placeholder labels for now — only one combination (devType 8 / alarmType 2) has
  been captured, so the human-readable labels will be filled in as more logs come in.

## 3.19.6

### Added
- **Outlet "Time Slot" schedule editor.** On the tent card's Outlets tab, an outlet in
  **Time Slot** mode now shows a full multi-slot, weekday-aware editor: add/remove up to 12
  slots, each with a per-day picker and start/stop times, with Save/Discard. Previously only a
  single slot with Daily/Custom was exposed.
- **Full outlet Time Slot parse + write.** The integration decodes the complete outlet
  `timePeriod` array (12 slots, weekday masks) onto a per-outlet `..._ts_schedule` sensor
  (`periods` attribute), and a new service **`sf.set_outlet_schedule`** writes it back —
  read-modify-write (the outlet's mode and other settings are preserved) and routed via the
  host CB (`ps5`/`ps10`) for nested strips. This completes the long-parked "Time Slot Custom"
  backlog item now that the weekmask bit order is confirmed (bit0=Sun … bit6=Sat).

## 3.19.5

### Added
- **New `custom:spider-light-card`** for SE-series lights. A dedicated card that mirrors the
  SF app's light screen: a circular brightness dial with an on/off toggle, a brightness
  slider, a Manual / Automatic mode selector, and — in Automatic — a full **multi-period,
  weekday-aware schedule editor**: add/remove time periods, per-period day pickers, start/stop
  times, brightness, and sunrise/sunset fade, with Save/Discard. Add it with
  `type: custom:spider-light-card` and `light: se1` (the SE light's slot). It's bundled in the
  same resource as the tent card, so no extra setup.
- **Full SE-light schedule support.** The integration now parses the controller's complete
  `timePeriod` array (multiple periods, each with a weekday mask) and exposes it on a new
  `sensor.sf_se1_schedule` (period count as state, decoded `periods` as an attribute). A new
  service **`sf.set_se_schedule`** writes the whole schedule back (used by the card; also
  callable from automations). Weekmask decoding was confirmed from device logs
  (bit0=Sun … bit6=Sat).
- **VPD range on the card's Environment tab.** A read-only **VPD kPa** section at the bottom
  mirrors the SF app: Daytime and Nighttime target ranges computed from each period's
  temperature and humidity targets and their dead zones (the range spans the hottest/driest
  to the coolest/wettest corner of the dead band). Updates live as you edit the setpoints.
  (Bundled card v0.10.1.)

## 3.19.4

### Added
- **Integration-usage badge** in the README (Home Assistant Analytics install count).
- **Calibration air offsets get a slider + entry box.** On the card's Calibration tab, Air
  Temp, Humidity, PPFD, and CO2 now show a slider on the left and an editable box on the
  right — adjust either and the other follows.

### Changed
- **Number formatting follows each field's step.** Whole-number / 10-step values (Environment
  Day/Night, dead zones, CO2 calibration) show without a decimal (`62`, `1 °F`, `250 ppm`),
  while 0.1-step calibration offsets keep one decimal (`0.0`, `-3.0`, `1.5`).

### Fixes
- **Card display issues on mobile.** The tab bar no longer clips the last tab (Calibration)
  on narrow screens — it scrolls horizontally instead. The Environment Day/Night number
  boxes no longer clip their values (e.g. "62" showing as "6", or a 4-digit CO2 target
  showing blank): the mobile number spin buttons are removed, the boxes are a fixed width
  sized for up to four digits regardless of screen size, and the Dead Zone slider takes
  the remaining width. (Bundled card v0.7.0.)

## 3.19.2

### Added
- **Per-probe soil breakdown on the card.** On `custom:spider-farmer-card`'s Overview tab,
  the Soil Temp, Moisture, and Soil EC tiles are now clickable when more than the average
  is available — clicking one expands a mini panel listing that reading for each individual
  probe (by its app name), so you can see per-probe values without leaving the Overview.
  Only appears when a panel has more than one probe (with a single probe the average is
  already that probe).
- **"All Soil Sensors Stats" table on the card.** Also on the Overview tab (2+ probes), a
  collapsible **All Soil Sensors Stats** section lists every probe in one table — name,
  Temp, WC (moisture), and EC per row. (Bundled card v0.6.0.)

## 3.19.1

### Fixes
- **Air/soil temperature spiked to ~176 °F on every reboot.** Home Assistant records a
  `temperature` sensor in the *display* unit (°F for Imperial users) while the integration's
  native unit is °C, so the keep-offline restore read the saved °F value back and re-applied
  it as °C — double-converting (e.g. 80 °F came back as 176 °F) and skewing history and
  automations for the seconds until the device next reported. The restore now converts the
  saved display value back to native °C first. Existing spikes already in history are
  unaffected; no new ones will be recorded.
- **Startup error log: "soil-cal park failed … New entity ID should be same domain".**
  The 3.18.x soil-calibration cleanup migration matched entities by unique_id only, so
  on 3.19 it also grabbed the new editable `number.` calibration entities and tried to
  park them under a `sensor.` temp id — which HA rejects (a rename can't change domain).
  The migration is now scoped to the legacy `sensor.` entities only; the `number.` /
  `select.` calibration entities are left alone (their platform already homes them
  correctly). No user action needed. (Bundled card v0.4.0.)

## 3.19.0

### Added
- **Editable sensor calibration.** The air-sensor and per-probe soil calibration
  offsets are now editable controls instead of read-only diagnostics. Adjusting one
  writes it straight back to the controller (no app needed):
  - **Air** (per Display Panel): Air Temp `±18 °F`, Air Humidity `±20 %`,
    PPFD `±20 µmol/m²/s` (box inputs, 0.1 steps) and CO2 `±200 ppm` (slider, 10-step).
  - **Soil** (per probe): Temp `±20 °F`, Moisture `±20 %`, EC `±5 mS/cm`
    (box inputs, 0.1 steps).
- **Substrate type.** Pro probes get a **Substrate** selector — Clay soil / Coco coir /
  Peat soil — that writes the probe's `soilType`.
- **Card tab overhaul.** `custom:spider-farmer-card` is reorganized into four tabs —
  **Overview**, **Environment**, **Outlets**, and **Calibration** — each shown only when
  the panel has the matching entities. Environment (day/night targets + dead zones) and
  Outlets (per-outlet modes) are now separate tabs, and the new Calibration tab mirrors
  the app's calibration screens: an Air Calibration section (Air Temp / Humidity / PPFD /
  CO2) and a per-probe Soil Calibration section (Temp / Moisture / EC + Substrate picker).
  Editing a value writes it straight to the controller. `default_tab` accepts `overview`,
  `environment`, `outlets`, or `calibration`. (bundled card v0.4.0)

### Notes
- Air-temp and soil-temp offsets are entered in °F (matching the app) and converted to
  °C on the wire. Humidity, EC, PPFD and CO2 are direct. PPFD stays in µmol/m²/s.
- Writes are read-modify-write: a soil change re-sends the full probe array so the other
  probes' settings are never disturbed. A soil write is held until the controller's
  config has been read at least once (so a partial array can't wipe the other probes).
- These entities moved from the `sensor.` domain (3.18.x, read-only) to `number.` /
  `select.` (editable). A one-time cleanup removes the old read-only sensors; the
  editable versions keep the same names and history.

## 3.18.3

### Fixes
- **Phantom soil sensors on every reboot (recorder errors).** The keep-offline restore
  parsed the new soil calibration unique_ids (`ggs_{mac}_soil_{serial}_cal_*`) as if
  "{serial}_cal" were a probe, spawning phantom `soilN` sensors (e.g. Soil 5-8) on each
  restart and churning the real calibration entity ids — which produced the recorder
  "cannot rename statistic_id / migrate history" errors. Restore now skips calibration
  and substrate ids, and a one-time cleanup removes the phantom entities and re-homes
  the real `cal_moisture` / `cal_ec` entities to their correct ids (history preserved).
- **Card `define` collision under tabbed-card.** `custom:spider-farmer-card`,
  `-editor`, and `ppfd-3d-card` now register with a guard (`if (!customElements.get(...))`),
  so a second load or tabbed-card's scoped registry no longer throws
  "Failed to execute 'define' … has already been used". (bundled card v0.2.4)
- **Calibration was "unknown" for up to ~10 min after startup.** The full `getConfigFile`
  (which carries air/soil calibration, substrate, and soil names) is now fetched ~3 s
  after each device connects, instead of waiting for the first periodic config poll.

## 3.18.2

### Fixes
- **Card: nested strips were dropped from the correct panel too.** The nesting filter
  (v0.2.2) resolved a panel's device via the first `sf_{slot}_*` entity it found, which
  could be an **Environment sub-device** entity (`sf_{slot}_env_*`). A nested strip's
  `via_device` points at the panel's **main** device, so the id mismatch filtered the
  strip out of its own panel's card as well. The card now resolves the panel's core
  device (prefers `sf_{slot}_temperature`, ignoring `_env_` sub-device entities), so a
  strip shows on its host panel and only there. (bundled card v0.2.3)

## 3.18.1

### Fixes (calibration read + card)
- **Soil/air calibration now populate on their own** — they no longer wait for a change
  in the app. The device doesn't answer targeted `getConfigField` reads for
  `["calibration"]` or `["device","senConfig"]`, so the integration now polls the full
  **`getConfigFile`** for panels/strips, which reliably carries the air calibration,
  soil calibration, substrate, and soil names. Missing calibration values default to
  **0** (instead of "unknown").
- **Substrate sensor is Pro-only.** Basic soil probes (firmware marker `mst_fw_ver`
  65535) no longer get a Substrate sensor — they have no substrate type.
- **Card:** a `custom:spider-farmer-card` bound to one panel now shows **only the power
  strip(s) actually nested under that panel** on the Config tab. Previously a card
  configured with multiple strips showed all of them on every panel's card. (bundled
  card v0.2.2)

## 3.18.0

### Sensor calibration & substrate (diagnostic, read-only)
- New **diagnostic sensors** surface the calibration offsets and soil substrate you
  set in the Spider Farmer app, read straight from the device config:
  - **Air** (per panel): Air Temp / Humidity / CO2 / PPFD Calibration offsets, from the
    config file's top-level `calibration` block. Air-temp is shown in **°F** to match
    the app (the wire is °C; converted on read).
  - **Soil** (per probe): Temp / Moisture / EC Calibration offsets, from
    `senConfig[].calibration` (soil-temp likewise °F). Plus a **Substrate** sensor
    (Clay / Coco / Peat) from `senConfig[].soilType`.
  - The integration now also polls `getConfigField ["calibration"]` so these stay
    current without the app open. Values update live within a poll cycle.
- Read-only for now — the app remains the source of truth. Making these **editable**
  (so you can enter offsets / pick substrate from HA and push to the app) is the next
  step; the write formats are already confirmed and locked.

## 3.17.0

### Fixes
- **Outlet "Mode" selectors disappeared after a restart** (with "Keep offline devices"
  on — the default). The keep-offline restore rebuilds an outlet's On/Off switch but
  not the dynamically-built Mode select, and the outlet-creation path only made the Mode
  select alongside a *new* switch — so once the switch was restored, the Mode select
  (and its per-mode config entities) was never recreated and HA reported it "no longer
  provided by the sf integration." The Mode select is now created independently of the
  switch, so it survives restarts. Affected AC5 and AC10 outlets. (Pre-existing bug,
  unrelated to the device-nesting change; a restart simply exposed it. The workaround of
  disabling "Keep offline devices" is no longer needed.)

### Soil probes
- **Soil sensors adopt the name you set in the Spider Farmer app.** The integration
  now reads each probe's app label (the device config's `senConfig` list, keyed by
  probe serial) and uses it as the sensor's **default name** — so a probe named
  "Front Left" in the app shows as "Front Left Temperature / Moisture / EC" instead
  of "Soil 1 …". Highlights:
  - **Live:** it polls the config each cycle and updates within about a minute of a
    rename in the app (no HA restart needed).
  - **Read-only:** the app is the source of truth. A **custom name you set in HA still
    wins** — the app name is only the default/placeholder. (An optional HA→app push is
    parked for a future release.)
  - **Non-destructive:** only the display name changes — entity IDs, history, and
    statistics are untouched (soil-probe entity IDs are slot-based, not name-based).
  - Per-device soil **averages** are unaffected (they aren't probes).

## 3.16.5

### Devices
- **Power strips nest under their host display panel.** When an AC5/AC10 strip is
  connected through a panel (the panel reports the strip's `ps5`/`ps10` block — the
  same signal that already routes the strip's outlet commands through the panel), the
  strip's device now shows **nested under that panel** in Settings → Devices, the same
  way the Environment sub-device nests. A strip run **standalone** (no hosting panel)
  stays **top-level**. The link is re-evaluated every discovery cycle, so plugging or
  unplugging a strip re-nests it within about a minute; only the device relationship
  changes — entity IDs, history, and automations are untouched.
  - Pairing is by strip *type* (the wire doesn't put the strip's MAC in the panel's
    block), so nesting is unambiguous for one panel per strip type — the normal
    single-tent setup. With multiple panels each hosting a same-type strip, the link
    may be approximate.

### Dashboard card (bundled card v0.2.1)
- **Outlet selection follows nesting.** In the card's visual editor, the "Outlet
  devices" picker now lists only the power strips **nested under the selected panel**
  (using the new device nesting above), instead of every strip in the system. If the
  panel has no nested strips, the outlet section is hidden entirely — so a standalone
  strip, controlled from its own card, no longer clutters an unrelated panel's card.
  New cards default their outlets to the panel's nested strips.

## 3.16.4

### Fixes
- **Soil-average sensors could be cross-assigned between panels** — dp1's card
  showed dp2's Soil Temp / Moisture / EC and vice versa. Two causes, both fixed:
  the slot reconcile skipped `soil_avg` entities entirely (it misread the "avg"
  in `ggs_{mac}_soil_avg_*` as a probe serial and found no slot for it), and the
  startup repair derived the target slot from the *current* entity_id instead of
  the device's MAC — so once a swap existed it stuck. Both now place each average
  by its host device's MAC → slot, using a collision-safe two-phase rename so a
  straight dp1↔dp2 swap resolves cleanly. History and statistics are preserved,
  and existing installs self-correct on the next restart. (Air sensors, lights,
  and other entities were unaffected — this was specific to the per-device soil
  averages.)

## 3.16.3

### Dashboard card (bundled card v0.2.0)
- **Visual editor with device dropdowns.** `custom:spider-farmer-card` now ships a
  working config UI. Previously the card advertised an editor that was never defined,
  so opening it errored with "Visual editor not supported … Cannot read properties of
  undefined (reading 'bind')". The editor lists your Spider Farmer devices in a **Panel
  device** dropdown (each shown with its friendly name), a **title** field, a
  **default tab** selector, and checkboxes to pick which power strips / panels expose
  their outlet controls on the Config tab — no more hand-typing slot names.
- **Device name in the header.** The card header now shows the selected panel's device
  name next to the title (e.g. "Spider Farmer · SF Display Panel 4E01"), so it's obvious
  which physical device a card is bound to — this makes a wrong `panel:` slot (e.g. dp1
  vs dp2) immediately visible.

## 3.16.2

### Fixes
- **Missing label on the initial setup form.** The "Create Environment Settings
  entities" checkbox showed its raw key (`environment_entities`) during first-time
  install because the config-flow translation was missing that field's label (the
  options flow already had it). Added the label so it reads correctly on install.

## 3.16.1

### Dashboard / controls
- **Blower Speed slider.** The blower now exposes a `number.sf_{panel}_blower_speed`
  control so its speed is adjustable inline (e.g. from the device's Controls card),
  matching the Heater/Humidifier level sliders. `0` = Off, and any value below the
  hardware's 25 % airflow floor snaps up to 25 %. It mirrors the existing
  `sensor.sf_{panel}_blower_speed` reading (which shows 0 while the blower is off).
  The blower `fan` entity's speed control is unchanged.
- **Fan Speed slider.** The circulation fan likewise gets a
  `number.sf_{panel}_fan_speed` control: a 0–100 % slider in 10 % steps mapped to the
  fan's 10 gears (`0` = Off, 10 % → gear 1 … 100 % → gear 10). It reads the reported
  gear and shows it as a percentage; the fan entity's own speed control is unchanged.

## 3.16.0

Base version for repo.

- Added licensing. 
- No functional changes from 3.15.3.

## 3.15.3

### Fixes
- **Phantom soil probes / correct soil-average handling.** Older builds' keep-offline
  startup restore mistakenly rebuilt the per-device soil AVERAGE as an extra probe named
  "avg", which was handed the next free probe slot — creating phantom entities like
  `sensor.sf_dp1_soil5_*` (on a 4-probe panel) or `sensor.sf_dp2_soil2_*` (on a 1-probe
  panel). Those phantoms are the averages in disguise, which is why the real
  `sensor.sf_{panel}_soil_avg_*` sensors never appeared and the card's soil tiles were
  missing. Two changes fix it:
  - Restore no longer touches the average unique IDs at all — it skips `ggs_{mac}_soil_avg_*`
    and lets the live path create the averages from probe reports.
  - **Automatic in-place repair on startup:** any existing phantom (an entity with the
    average unique_id `ggs_{mac}_soil_avg_*` sitting under a probe entity_id) is renamed by
    unique_id back to `sensor.sf_{slot}_soil_avg_{temperature|moisture|ec}`, **preserving
    history and statistics**. No manual entity deletion needed — just update and restart HA,
    and the soil-average sensors (and the card's tiles) appear with their correct IDs.

## 3.15.2

### Fixes
- **Soil average sensors were disappearing** (`sensor.sf_{panel}_soil_avg_temperature` /
  `_moisture` / `_ec`). The keep-offline startup restore predated the soil-average feature
  and misread their unique IDs (`ggs_{mac}_soil_avg_*`) as a soil probe with the serial
  "avg" — recreating them under the wrong entity_id and tripping the "create once" guard so
  the real averages never formed (which is why the dashboard card's Soil Temp / Moisture /
  EC tiles were missing). The restore now recognizes and rebuilds the per-device average
  sensors correctly.
  - **Recovery on an affected install:** after updating, delete any `soil_avg` entities in
    Settings → Devices & Services → Entities (search "soil_avg"), then reload the
    integration (or restart HA). They re-create with the correct IDs on the next soil-probe
    report, and the card tiles reappear.

## 3.15.1

### Dashboard cards
- Card loading made reliable: the integration now registers the bundled cards in
  **Lovelace's resource collection** (storage-mode dashboards — the same mechanism as
  the "Add resource" UI and HACS), with the frontend extra-module URL kept as a fallback
  for YAML-mode dashboards. They now appear automatically under Settings → Dashboards →
  Resources and in the card picker when the option is enabled.

### Fixes
- Fixed a blocking file read (the `manifest.json` version lookup) that ran inside the
  event loop during setup and logged a "blocking call" warning — now offloaded to an
  executor.

## 3.15.0 — first public release candidate

First public release of the Spider Farmer Bridge integration. Local control and
monitoring of Spider Farmer GGS controllers as native Home Assistant entities via
a TLS proxy — no cloud API, no MQTT broker.

### Highlights
- **Native entities** for Display Panels, AC5/AC10 power strips, light controllers,
  grow lights, climate gear (heater / humidifier / dehumidifier), and 3-in-1 soil
  probes — all created from live device evidence, with per-device availability,
  logical-slot entity IDs, hardware-replacement migration, and history preservation.
- **Environment settings** per display panel (day/night temp, humidity, CO2 targets
  and dead zones) with full block-preserving read/write and app↔HA sync.
- **Outlet modes** (Manual / Time Slot / Cycle / Temperature / Humidity / CO2 / Drip)
  with dynamic per-mode entities and real writes.
- **Optional bundled dashboard cards** (opt-in in Settings): `custom:spider-farmer-card`
  (tabbed Overview + Config) and `custom:ppfd-3d-card` (3D PPFD visualizer). Served at
  `/sf_bridge_frontend/` and auto-registered by the integration — no HACS card install or
  manual Lovelace resource. The version query on the URL cache-busts on each release.
- **Device control** is gated behind a Settings checkbox, default off (read-only).
- Diagnostic log with a novel-field detector; independent implementation.

### Packaging / CI
- Full test suite (92 tests) green; passes hassfest and HACS validation.
- Restored `const.py` signal constants; `pytest.ini` `pythonpath`; sorted manifest keys;
  valid `hacs.json`; `recorder` declared in `after_dependencies`; bundled-card assets in
  `cards/`.

## 3.14.1

### CI / packaging fixes
- Restored `const.py` (a packaging accident had dropped the trailing `SIGNAL_NEW_FMT`/`SIGNAL_REMOVE_FMT` signal constants, which broke entity setup and failed the whole test suite)
- `pytest.ini`: added `pythonpath = .` so the test suite imports `custom_components` under a plain `pytest tests/` run (CI collection was failing with `ModuleNotFoundError`)
- `hacs.json`: removed the invalid `render_readme` key so HACS manifest validation passes
- `manifest.json`: declared `recorder` in `after_dependencies` (used by the removal/purge path) to satisfy hassfest, and sorted the manifest keys (domain, name, then alphabetical) per hassfest lint
- Renamed the bundled-card asset folder `frontend/` → `cards/` to avoid a name collision with the `frontend.py` registrar module
- Docs: corrected stale `cb`/"Control Box"/"Power Strip 10" references to the current `dp`/"Display Panel"/"Power Strip AC10" naming in the README and options-flow text

## 3.14.0

### Second bundled card: PPFD 3D Grow Light
- The optional bundled-card install now includes a second card, **`custom:ppfd-3d-card`** — a 3D PPFD visualizer for Spider Farmer SE4500 / SF2000 grow lights — alongside `custom:spider-farmer-card`. The same Settings checkbox installs/removes both
- The frontend registrar now serves the whole `custom_components/sf/cards/` directory and auto-loads every bundled card module, so adding future cards is drop-in
- Note: the PPFD card loads three.js (r128) from cdnjs at runtime, so its 3D view needs internet access — the rest of the integration remains fully local

## 3.13.0

### Dashboard card (optional, bundled)
- New Settings option **"Install Spider Farmer dashboard card"** (default off). When enabled, the integration serves and auto-registers its bundled `custom:spider-farmer-card` Lovelace card — no HACS install and no manual Lovelace resource entry needed. Unchecking it removes the card from the frontend's auto-load list (the served file stays in the integration package, harmless)
- The card is a single tabbed card: **Overview** (parameter tiles + light/fan/blower/climate controls) and **Config** (Environment editor — day/night targets + dead zones for Temp/Humidity/CO2 — plus per-outlet mode configuration). Configure with `panel:` and optional `outlets:`
- Cache-busting is automatic: the served URL carries the integration version, so the browser refetches the card on each integration release
- The card element loads globally once enabled (it only defines the `spider-farmer-card` element; it has no effect until you add the card to a dashboard)

## 3.12.0
Consolidates the 3.11.2 beta series into a stable release.

### Environment Settings
- New **Environment device per display panel** ("SF Display Panel {last4} Environment", nested under its panel): Day Cycle start/stop and Temperature / Humidity / CO2 day + night targets and dead zones. Full read/write of the device's `["target"]` block, block-preserving, with app->HA sync. Temperatures shown in degF to match the SF app (wire is degC; converted both ways). VPD is read-only in the app, so it's not exposed
- UI: targets are manual-entry number boxes (whole numbers; temp/humidity step 1, CO2 step 10, range 300-2500 ppm); dead zones are sliders (Temp 1-18 degF, Humidity 1-10 %, CO2 10-250 ppm step 10). Number entities now show their units
- New Settings option "Create Environment Settings entities" (default on)

### Outlet modes (promoted from alpha)
- Per-outlet Mode selector (Manual / Time Slot / Cycle / Temperature / Humidity / CO2 / Drip Irrigation) with dynamic per-mode entity visibility, real block-preserving writes (mode switch, Manual on/off, Temp/Humidity/CO2 device, Cycle, Time Slot start/stop + Daily), and full app->HA sync via config polling
- The base outlet On/Off switch stays visible in every mode (the device only applies a Manual switch once on/off is toggled)
- Drip Irrigation advanced config and Time Slot custom-days / 12-slot support remain documented-but-unbuilt (`docs/OUTLET_MODES_WIRE.md`)

### Soil sensors
- Pro / Basic labels in the Device mappings list (from the probe firmware marker)
- One-step "Replace soil probe" action (new probe inherits the old slot; history continues)
- Per-controller average sensors (`..._soil_avg_temperature/_moisture/_ec`) when probes are present
- `retire_soil` made case-insensitive for uppercase hardware serials

### Renaming
- Display names: "Control Box" -> "Display Panel", "Power Strip 5/10" -> "Power Strip AC5/AC10". Entity-id slots: `cb`->`dp`, `ps5`/`ps10`->`ac5`/`ac10`. Automatic in-place migration on upgrade preserves unique IDs and history; update automations that referenced the old `sf_cb*`/`sf_ps5*`/`sf_ps10*` IDs
- Device wire-level protocol identifiers (cb/ps5/ps10) are unchanged

### Under the hood
- **Independent reimplementation of the `proxy/` layer** (MQTT codec, TLS proxy, normalizer, command translator) from the MQTT 3.1.1 spec, standard asyncio/TLS patterns, and this project's own documented captures. Attribution revised to credit the community protocol reverse-engineering while stating the source here is an independent implementation
- Diagnostic log can start a fresh, version+timestamp-named file per HA boot
- All Settings options are now labeled; a guard test enforces it
- New original brand icon (orange spider with an "SF" abdomen mark; no third-party logos)
- Test suite: 92 tests, all passing

## 3.11.1a4 (ALPHA)
- **App -> HA sync for outlet modes.** Changing an outlet's mode or settings in the SF app now flows back into HA: the polled outlet config (ps5/ps10/outlet block) is decoded into state topics, so the Mode selector, Device Type dropdowns, and Cycle/Time-Slot values update to match the device, and the visible per-mode entities switch automatically. Fixes the Mode selector and Temperature device (Cooling/Heating) not updating from the app
- A CB's ps5/ps10 config block is routed back to the correct standalone-strip entities (reverse of the command-side CB routing)
- Mode selector now reads the device's real mode on startup too (no longer Manual-only until you touch it)

## 3.11.1a3 (ALPHA)
- Decoded every outlet mode's wire format from a full app capture (see docs/OUTLET_MODES_WIRE.md) and made the writes **real**, block-preserving (read-modify-write from a freshly polled outlet config, so changing one setting never wipes the others):
  - Temperature/Humidity/CO2 **Device Type** dropdowns: Heating/Cooling (tempAdd 1/2), Humidifying/Dehumidifying (humiAdd 1/2), Aeration/Exhaust (co2Add 1/2)
  - **Cycle**: Start (HH:MM), Run/Off Duration (min→sec), Execution Times → cycleTime{}
  - **Time Slot**: Start/Stop (HH:MM), Week Daily→weekmask 127 → timePeriod[0]
- Added outlet-config polling (getConfigField on the ps5/ps10/outlet block) so the mode selector and writes work from the device's real current config
- Entity labels aligned to the SF app (Week, Execution Times, Device Type, Sensor)
- Still layout-only: Drip Irrigation advanced config (sensor→serial bind, irrigation periods, emergency protection) and the Time Slot custom day-of-week picker / 12-slot support — richer than the current entity set; formats are documented and ready to build if the feature is kept

## 3.11.1a2 (ALPHA)
- Drip Irrigation soil dropdown is now dynamic — it lists the soil probes actually detected, with no hard cap (up to 6 pro probes per device, or the single non-pro probe), instead of a fixed Soil 1-4. Falls back to just "Average" until probes are seen
- (Aside: pro vs non-pro probes are distinguishable in the data — non-pro reports mst_fw_ver 65535 and a short ID, pro reports a real firmware version and a 16-char serial — but the dropdown reflects real sensors directly, so no classification is needed)

## 3.11.1a1 (ALPHA)
- Fixed the outlet Mode selector snapping back to Manual after a change — the mode write was reaching the device correctly, but the selector (no device state topic) wasn't holding its chosen value; it's now optimistic and sticks
- Added Soil 4 to the Drip Irrigation soil-sensor dropdown

## 3.11.1a0 (ALPHA — layout preview, may be removed)
- **Per-outlet modes with dynamic visibility.** Each PS5/PS10 outlet gets a Mode selector (`select.sf_ps10_outlet_1_mode`): Manual, Time Slot, Cycle, Temperature, Humidity, CO2, Drip Irrigation. Only the active mode's config entities exist in HA — switching modes fully adds/removes them, so Manual shows just the On/Off switch + Mode selector, Cycle shows start/run/off/times, Temperature shows a Cooling/Heating device dropdown, etc. (dropdown-only layout for this preview)
- **Mode switching is a real write** — the confirmed device `modeType` (0 Manual, 1 Time Slot, 2 Cycle*, 3 Temperature, 4 Humidity, 5 CO2, 14 Drip; *2 inferred), block-preserving, routed through the hosting CB like all outlet commands
- **Sub-settings are layout-only in this alpha**: their exact wire encodings weren't in the capture, so changing them stores the value in HA but does not send to the device yet (logged). They become real once those specific toggles are captured
- This is an alpha to evaluate the layout — not a production feature yet. All prior functionality is unchanged

## 3.11.0
- **Automatic outlet command routing (CB-hosted vs. standalone)**: PS5/PS10 outlet switches now detect how the strip is connected and command it the right way — if a Control Box hosting the strip is connected (it reports the matching `ps5`/`ps10` block), the command routes through the CB using the confirmed app path `["device","ps5"|"ps10","O{n}"]`; if the strip is standalone, it's commanded directly with `["device","outlet","O{n}"]`. No configuration needed — plug the strip into a CB and control follows the CB; run it standalone and it goes direct
- Outlet switches stay grouped under the strip devices with their existing names (`switch.sf_ps10_outlet_1` …); only the underlying command target changes
- The CB's ps5/ps10 blocks are cached from reports so routed writes preserve outlet config (schedule/watering) and only flip on/off
- State feedback is unchanged — the strip reports its own outlet states regardless of which path issued the command

## 3.10.7
- **Fixed PS5/PS10 outlet control** — toggles were silently doing nothing. The outlet command built keyPath `["outlet","O{n}"]`, but the device requires the same `device`-rooted three-element path every other command uses; confirmed against an app capture: `["device","outlet","O{n}"]` with the outlet object carrying `modeType:0` (manual) + `mOnOff`. Cached outlet config (schedule/watering) is preserved on toggle, and outlet blocks are cached from reports so writes don't wipe it
- Added real outlet-command tests that assert the injected wire payload — the previous outlet test mocked the command handler and never exercised the payload, which is how this slipped through

## 3.10.6
- Repo prepared for publication: all real device identifiers (MAC addresses, OUI prefixes, device-name suffixes) replaced with internally consistent placeholders across tests, source comments, and docs; personal references removed. No functional changes — the test fixtures exercise identical logic

## 3.10.5
- "Schedule End" renamed to "Schedule Stop" (`text.sf_se1_schedule_stop`) so the schedule times list in start→stop order — HA sorts entities alphabetically by name and there's no explicit ordering hook. Unique ID unchanged; update automations that referenced the old entity_id

## 3.10.4
- The SE light's fade setting applies to **both sunrise and sunset** (one `fadeTime` drives the fade-in at schedule start and the fade-out at schedule end), so the entity is renamed accordingly: `number.sf_se1_sunrise_sunset_fade` (was `sunrise_minutes`). Unique ID is unchanged, so history carries over; update any automation that referenced the old entity_id

## 3.10.3
- **11% brightness floor on all lights** (hardware limit on SF panels, standalone SE and CB/strip-connected alike): any brightness command below 11% is raised to 11 — direct dimming, CB light blocks, and schedule brightness writes. The SE Schedule Brightness slider's range is now 11-100
- 0 still means "off" where off is the intent; the floor only applies to on-levels

## 3.10.2
- **Full SE-series light control**, built entirely from the captured app wire format (setOnOff / setLight / setMode / setConfigFile):
  - `light.sf_se1_light` — on/off + brightness (0-100%), non-optimistic (the light streams a report within ~200 ms of every change)
  - `select.sf_se1_mode` — Manual / Automatic
  - `text.sf_se1_schedule_start` / `text.sf_se1_schedule_end` (HH:MM), `number.sf_se1_schedule_brightness` (1-100%), `number.sf_se1_sunrise_minutes` (0-30, the sunrise fade) — block-preserving writes against the device's cached config file
- Mode sensor now shows names: Manual / Automatic / Automatic (Standby)
- The proxy reads the SE light's config file at connect and every 10 minutes, and re-reads it seconds after any schedule change (from HA or the app), so the schedule entities track both sides
- All control stays behind the device-control option
- New `text` platform (HH:MM fields with input validation)

## 3.10.1
- **Diagnostic log now captures every cloud/app → device command** (`DOWNCMD`), not just `setConfigField`. The SE4500's app writes use a method the log was silently passing through — this is the release that catches it
- Flat SE-light frames are captured in full on **value** changes (brightness/mode/pwm), not just structure changes, so app-side brightness tests are visible in the log
- No functional changes to entities or control

## 3.10.0
- **Standalone SE-series lights detected** (SE4500 and siblings, pcode 1005): these report a flat schema — top-level `brightness`/`mode`/`pwm`/`lightModel`, none of the Control-Box blocks — so detection never typed them. The `lightModel` marker is now conclusive evidence on the first frame; the device registers as "SF SE Light {last4}"
- Read-only entities for now: `sensor.sf_se1_brightness` (%), `sensor.sf_se1_mode` (raw mode number), `binary_sensor.sf_se1_active`. **Control is deferred on purpose**: the SF app's write format for standalone lights hasn't been captured yet, and guessing wire formats is how bugs get baked in. To enable control in a future release: turn on the diagnostic log, change the light's brightness/on-off from the SF app a few times, and send in the log
- SE frames no longer spam the diagnostic log's NOVEL-field warnings (schema added to the known-fields table)
- Keep-offline restart restore covers the SE type

## 3.9.0
- **"Keep offline devices" option (default ON)**: gear that is switched off at the tent no longer disappears from the integration after an HA restart. Two halves: entities for blocks that stop reporting are never pruned, and at startup every registered entity is recreated as a live object with its last state (RestoreEntity) — so automations referencing them keep resolving instead of erroring until the gear reports again
- Uncheck the option (Settings → Keep offline devices) to restore the old evidence-based phantom cleanup — useful once if you want to purge entities for gear you have permanently removed, then re-check it
- Outlet ghost-pruning is unaffected: a powered-off device plugged into a strip still reports its outlet, so that cleanup only ever catches true phantoms
- Note: version 3.8.0 was scrapped (dehumidifier slider experiment, reverted in favor of the dropdown)

## 3.7.0
- **Natural Wind toggle**: `switch.sf_cb1_fan_natural_wind` (per device with a circulation fan). Block-preserving write — speed, oscillation, and mode ride along untouched; state mirrors the controller's report (non-optimistic), gated behind the control option like all controls

## 3.6.1
- Bundled certificates renamed from `.crt`/`.key` to `.pem` (same PEM content, byte-for-byte): Windows flags `.crt` files extracted from downloaded zips as potentially harmful, which scared users at install time. No functional change; the device-facing CA and server cert are untouched

## 3.6.0
- **Level controls** (SF App ground-truth ranges): `number.sf_cb1_heater_level` (1-10), `number.sf_cb1_humidifier_level` (1-4 manual), `number.sf_cb1_fan_oscillation` (0-10, 0 = off), and `select.sf_cb1_dehumidifier_level` (Low/High) — likewise per strip
- Setting a level never flips the accessory on/off — `mOnOff` rides along unchanged; oscillation writes are block-preserving (speed/mode untouched)
- Sliders mirror the controller's reported level and show *unknown* while the accessory is idle (a reported 0 below the range floor is "not running", not a level)
- Dehumidifier level commands accept Low/High strings or 0/1
- Fan speed was already controllable via the fan entity's percentage slider (10 gears; blower 25-100%) — unchanged

## 3.5.0
- **Manual on/off switches for climate accessories**: Heater, Humidifier, and Dehumidifier each get a `switch` entity (`switch.sf_cb1_heater`, `switch.sf_cb1_humidifier`, `switch.sf_cb1_dehumidifier`, and likewise per strip). State mirrors the accessory's live `_active` report; commands are manual `mOnOff` writes, gated behind the device-control option like all other controls
- Heater/Humidifier ON now falls back to the last level the accessory actually ran at (else the lowest setting) instead of sending level 0, which the controller treats as off. Dehumidifier level 0 is a real setting (Low) and is left untouched
- Device name/model in the registry is now computed live from the bus, so an entity re-added mid-retype (LC → CB) can never write a stale device name back
- Test suite: 47 tests; added compat shims so the suite also runs on pre-2024.3 HA cores (no-ops on modern cores)

## 3.4.2
- **Reverts 3.4.1's per-install certificate generation — it broke every device connection.** The GGS devices only complete the TLS handshake with a server cert signed by the one specific CA already in their trust store, so a freshly generated CA can never work. The known-good certs ship bundled again (`custom_components/sf/certs/`) and are used as-is, never regenerated
- **Separated the two trust stores** (the root cause of the 3.4.1 outage): the generated CA had replaced the bundled `ca.crt` that was doubling as the upstream trust store, so the proxy could no longer verify the Spider Farmer cloud's certificate (signed by a private, self-signed CA — C=CN, O=MZ) and the relay collapsed. The cloud's public CA now ships separately in `custom_components/sf/upstream_ca/` and is used solely to verify the proxy→cloud leg (hostname check stays on); the device-facing certs are used only for the device→proxy leg
- The upstream TLS context no longer presents a client cert chain (the cloud never requested one)
- Test suite asserts the cloud CA is bundled, public-only (no private key), and distinct from the device-facing CA

## 3.4.1
- TLS certificates are now generated on first setup into `config/sf/certs/` (each install gets its own unique CA; no private key committed to the repo); requires the `cryptography` library
- Ships brand icons in `custom_components/sf/brand/` (HA 2026.3+ local brand assets)
- Added HACS `info.md`, GitHub issue templates, and CI (test suite + HACS + hassfest validation)

## 3.4.0
- **Detection rebuilt around real hardware capabilities**: AC5/AC10 power strips can host lights, fans, blowers, heaters, humidifiers, dehumidifiers, air sensors, and soil probes — so accessory blocks are no longer treated as Control-Box-exclusive
- Outlets are now the sole type discriminator: any outlet block = power strip (>5 outlets is conclusive PS10 on sight); accessory blocks without outlets suggest CB tentatively
- Power strips gain the full accessory entity set (air sensors, fan, blower, climate, lights, soil probes), all evidence-based — a loaded PS10 models exactly what's plugged into it
- Control Boxes no longer get outlet entities at all (matches hardware: CBs never report outlet blocks)
- CB detection now always uses the 3-frame window (accessory evidence is tentative), with the retype path correcting a loaded strip whose outlet block arrives late

## 3.3.3
- Soil probes on power strips now work correctly: the soil block is no longer Control-Box evidence (a probe on a PS5 previously retyped the strip as a CB)
- Fixed soil discovery consuming probe IDs during the detection window (tentatively-typed devices would permanently skip their probes' entities)

## 3.3.2
- Mappings screen displays and accepts CB-scoped soil values (`cb1_soil1`, `cb2_soil1`); bare values (`soil1`) also accepted
- Per-device soil duplicate validation actually shipped (a patch in 3.3.1 silently missed; global uniqueness was still enforced, blocking `soil1` on two CBs)
- Typing a different device's prefix on a probe is rejected with a clear error (probes follow their physical port; moves aren't mapping edits)

## 3.3.1
- Soil numbering is now per-device: each Control Box (or strip) counts its own probes, so `cb1_soil1` and `cb2_soil1` coexist
- Soil entity IDs are scoped to the host device: `sensor.sf_cb1_soil1_temperature`
- A probe moved to a device where its number is taken auto-renumbers on that device

## 3.3.0
- Soil probes become slot citizens: `sensor.sf_soil1_temperature` / `_moisture` / `_ec` (serials leave the entity IDs; unique IDs stay serial-based so history survives)
- Probes listed and editable in the Device mappings screen
- Probe replacement in one submit: give the new serial the dead probe's slot, blank the old serial (blank = retire: removes its entities and mapping)

## 3.2.6
- Clean removal no longer strands an empty `config/sf/` folder
- The customization snapshot is skipped entirely when "Preserve on removal" is unchecked

## 3.2.5
- **Fixed silent data loss**: saving the Settings form replaced the entry's options wholesale, wiping `device_slots` (slots would have reassigned by connect order on the next restart)
- Settings now merges into existing options; slot lookups self-heal a wiped stored mapping from the runtime cache

## 3.2.4
- Deleting a connected device now works as a **reset**: its session is severed, entities wiped, and it re-registers fresh on reconnect (power a device off first for permanent removal)
- Rolls up 3.2.3 (skip that version)

## 3.2.3
- **Field-level air sensor evidence**: temperature/humidity/