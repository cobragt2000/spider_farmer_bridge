# Outlet mode wire formats (decoded from app capture 2026-07-13)

Commands: setConfigField, keyPath ["device", <block>, "O{n}"], params { "O{n}": <full outlet object> }.
<block> = ps5/ps10 when routed via the hosting CB, or outlet for a standalone strip.
Config read: getConfigField keyPath ["device", <block>] -> data.<block>.O{n} = full object per outlet.
Writes MUST send the FULL object (read-modify-write) — the app always does.

## modeType
Manual 0 | Time Slot 1 | Cycle 2 | Temperature 3 | Humidity 4 | CO2 5 | Temperature priority 7 | Humidity priority 8 |
Temperature & humidity 13 | Drip Irrigation 14 | Auto Refill 15 | Substrate Heating 16 | VPD 17 (not supported)

15 and 16 (and the S-Station's Fan) need firmware 3.23 on PS5/PS10 and 1.13 on the S-Station.

## Device-type dropdowns (value 1 / 2)
tempAdd (Temperature): 1 Heating, 2 Cooling
humiAdd (Humidity):    1 Humidifying, 2 Dehumidifying
co2Add  (CO2):         1 Aeration, 2 Exhaust

## Manual (0): mOnOff 0/1.

## Time Slot (1)
timePeriod[0..11]: each {enabled, weekmask, startTime, endTime}.
startTime/endTime seconds since midnight (28800=08:00, 72000=20:00).
weekmask: Daily=127; Custom=subset (e.g. 85 = 0b1010101).

## Cycle (2)
cycleTime {startTime, openDur(run s), closeDur(off s), times, weekmask}.
startTime 43200=12:00. weekmask Daily=127/Custom.

## Substrate Heating (16) — capture 2026-12-24
heatingSoil {target, trigger} in °C with four decimals (75 °F = 23.8889); tempAdd 1. Off at target, on below trigger.
Which soil sensor it follows is chosen in the app.

## Auto Refill (15)
addWater {time: max run in s}. Needs a water-level sensor, bound in the app. The bridge reads it and changes the
time limit, but never starts the mode itself: a pump without its sensor would not stop.

## S-Station devType (capture 2026-12-24)
0 General | 1 Timer period | 2 Timer loop | 3 Blower | 4 Humidification | 5 Dehumidification | 6 Heater | 7 Cooler |
8 CO2 | 9 Exhaust fan | 10 Drip | 12 Fan | 13 Auto Refill | 14 Heating Pad.
Only the S-Station has it; AC5/AC10 outlets carry no devType. It must agree with modeType.
Fan = devType 12 with tempAdd 2, humiAdd 2 and modeType 7, 8, 3, 4 or 13. Heating Pad = devType 14 with modeType 16.

## Drip Irrigation (14) — advanced parts still layout-only
bind: {"bindType":1,"id":"<probe serial>"} for a specific probe; Average = default (bindType 0).
  Probe serials are 16-char hardware IDs (redacted here). The app's directional
  labels (e.g. Back Right / Front Left) are user labels layered over these serials.
wateringEnv.period[]: {enabled,startTime,endTime,openDur,closeDur,target,dry,tmn}.
wateringEnv.extra (emergency protection): {enabled,openDur,closeDur,dry}.
addWater.time: 60 (constant).

## Status note
Outlet modeType is NOT in getDevSta (only {on:x}); it lives in the config block, read via
getConfigField ["device", <block>].

## Drip Irrigation (14) — full decode (capture 2026-07-13)
- `bind`: soil sensor. `{}` (empty) = Average value; `{"bindType":1,"id":"<serial>"}` = a specific probe.
- `wateringEnv.period[]`: up to N irrigation periods, each:
  `{enabled, startTime, endTime, openDur, closeDur, target, dry, tmn}`
  - startTime/endTime seconds since midnight; openDur/closeDur = water on/off seconds.
  - target = target moisture %; dry = dry-trigger %; tmn = 1 (flag, purpose TBD).
  - example: `{"enabled":1,"startTime":28800,"endTime":72000,"openDur":90,"closeDur":600,"target":35,"dry":15,"tmn":1}`
- `wateringEnv.extra`: Emergency Protection `{enabled, openDur, closeDur, dry}`.
  - example: `{"enabled":1,"openDur":300,"closeDur":3600,"dry":5}`

## Time Slot (1) — multi-slot + custom days (capture 2026-07-13)
- `timePeriod` is a list of up to 12 slots; more than one can be enabled at once.
  example (two active): `[{enabled:1,startTime:28800,endTime:64800,weekmask:127},
  {enabled:1,startTime:64800,endTime:75600,weekmask:127}, ...]`
- `weekmask`: day bitmask; 127 = Daily (all 7). Custom = subset (values seen: 53).
  The exact bit->weekday order still needs confirming against a capture where the
  selected days are known.

## Device quirk — switching to Manual
On the SF app itself, changing an outlet to Manual mode does not take effect until
the on/off status is toggled. This is device behavior, not integration behavior;
it is why the base On/Off switch is kept visible in every mode (backlog #3).

## Environment Settings (keyPath ["target"]) — decoded 2026-07-13
Read: getConfigField ["target"] -> data.target. Write: setConfigField ["target"] (full block).
Per display panel (sent to the CB mac). All temps are degC on the wire; the app
(and this integration's Environment device) show degF (device tempUnit:1 = F).
```
target: {
  dayTime: {startTime, endTime}          # day-cycle seconds since midnight
  temp:    {targetDay, targetNight, deadband}   # degC (deadband = degC span)
  humi:    {targetDay, targetNight, deadband}   # %
  co2:     {targetDay, targetNight, deadband}   # ppm
}
```
Conversions: degF = degC*9/5+32 (targets); degF-span = degC*9/5 (deadband).
VPD in the app is read-only (computed), so it is not written here.
