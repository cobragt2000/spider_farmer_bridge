// German texts for ai.
// Key = English full sentence (placeholders in {braces}), value = German.
// The AI card's sentences are whole sentences here (locHtml), built from the base German.
export default {
  "To start, enable {ai} in the integration options. It learns from live capture as soon as it's on — no device control needed.":
    "Schalte zuerst {ai} in den Integrationsoptionen ein. Es lernt aus der Live-Erfassung, sobald es eingeschaltet ist – ganz ohne Gerätesteuerung.",
  "Updating {live}": "Aktualisiert {live}",
  "Tag a plug outlet so the AI learns it from its on/off state — use this for outlets you drive from an automation in {manual} (an AC strip has no local sensor, so SF's environment modes won't hold there). Outlets already in an SF environment mode are detected automatically.":
    "Ordne einer Steckdose eine Rolle zu, damit die KI sie anhand ihres Ein-/Aus-Zustands lernt – für Steckdosen, die du per Automation steuerst, im Modus {manual} (eine AC-Leiste hat keinen eigenen Sensor, daher greifen die Umgebungsmodi von SF dort nicht). Steckdosen, die bereits in einem SF-Umgebungsmodus laufen, werden automatisch erkannt.",
  "{recommended} — the blower pulls this air, so it's a big driver of tent swings. Leave blank to hide.":
    "{recommended} – die Abluft zieht diese Luft ins Zelt, deshalb prägt sie die Schwankungen im Zelt stark. Leer lassen blendet den Vergleich aus.",
  "Window the model fits on: Slow = all data (most stable), Medium ≈ 7 days, Fast ≈ 3 days, {now}. After a tent change (adding/removing a device) pick a faster level so it re-learns from recent data, then dial back to Slow once it settles. {keep}":
    "Datenfenster des Modells: Langsam = alle Daten (am stabilsten), Mittel ≈ 7 Tage, Schnell ≈ 3 Tage, {now}. Wähle nach einer Änderung am Zelt (Gerät hinzugefügt/entfernt) eine schnellere Stufe, damit aus aktuellen Daten neu gelernt wird, und stell danach wieder auf Langsam zurück, sobald es sich eingependelt hat. {keep}",
 // Heat model, gain uncertainty and the hourly refit (backend additions; shown only when published).
  "Heat model": "Wärmemodell",
  "heat model": "Wärmemodell",
  "Collecting data": "Sammelt noch Daten",
  "No data yet": "Noch keine Daten",
  "Too few days of data yet": "Noch zu wenige Tage an Daten",
  "No usable devices yet": "Noch keine auswertbaren Geräte",
  "Loss to the surroundings": "Verlust an die Umgebung",
  "{v} {d}/h per {d}": "{v} {d}/h je {d}",
  "Time constants: {list}": "Zeitkonstanten: {list}",
  "fast {a} min": "schnell {a} Min.",
  "slow {b} h": "langsam {b} h",
  "Heater max.": "Heizung max.",
  "Night forecast": "Nacht-Prognose",
  "with heater {a} · without {b}": "mit Heizung {a} · ohne {b}",
  "with heater {a}": "mit Heizung {a}",
  "As last night: {v}": "Wie letzte Nacht: {v}",
  "Forecast": "Prognose",
  "Forecast skill": "Vorhersagegüte",
  "+{n} min": "+{n} Min.",
  "+{n} h": "+{n} h",
  "±{a} (no change ±{b})": "±{a} (Annahme „keine Änderung“ ±{b})",
  "at {level}": "bei {level}",
  "{n} switchings": "{n} Schaltvorgänge",
  "Too few switchings: {list}": "Zu wenige Schaltvorgänge: {list}",
  "too few switchings": "zu wenige Schaltvorgänge",
  "{device}: on, but no warming": "{device}: an, aber keine Erwärmung",
  "{device}: on, but no effect": "{device}: an, aber keine Wirkung",
  "not significant": "nicht signifikant",
  "uncertainty not determined yet": "Unsicherheit noch nicht bestimmt",
  "Skill 1 h {a} · 3 h {b}": "Güte 1 h {a} · 3 h {b}",
  "Forecast test failed — can't yet beat assuming no change {h} min ahead (skill {s}%).":
    "Prognosetest nicht bestanden – sagt {h} Min. im Voraus noch nicht besser vorher als die Annahme „keine Änderung“ (Güte {s} %).",
  "Refits hourly": "Stündlich neu berechnet",
  "Refits every {n} min": "Alle {n} Min. neu berechnet",
  "last {time}": "zuletzt {time}",
} as Record<string, string>;
