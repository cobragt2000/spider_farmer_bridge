// German texts for Settings tab (full sentences
// assembled from coloured-word fragments).
export default {
  "What drives the tile highlight — {alarms} (the controller's alarm limits on the Alerts tab), {targets} (the environment day/night target ± dead zone), or {both} (an active alarm wins; targets colour everything else). Targets add a small “target …” line to Temp / Humidity / CO2 tiles.":
    "Wonach die Kacheln hervorgehoben werden – {alarms} (die Alarmgrenzen des Controllers im Reiter Alarme), {targets} (das Tag-/Nachtziel der Umgebung ± Spielraum) oder {both} (ein aktiver Alarm hat Vorrang; die Ziele färben alles andere). Ziele fügen den Kacheln Temperatur / Feuchte / CO2 eine kleine Zeile „Ziel …“ hinzu.",
  "Colour an Overview reading when it crosses its alarm limits — {above}, {below}. Saved to the controller, so it sticks across upgrades and your other devices.":
    "Einen Wert in der Übersicht einfärben, wenn er seine Alarmgrenzen überschreitet – {above}, {below}. Wird im Controller gespeichert und bleibt so über Updates und auf deinen anderen Geräten erhalten.",
  "Colour a reading that's {within} its limits. Applies to every reading; off by default.":
    "Einen Wert einfärben, der {within} seiner Grenzen liegt. Gilt für jeden Wert; standardmäßig aus.",
  "Colour an outlet tile while it's on, by its mode — {manual}, {scheduled}, {environment}, {drip}. Off outlets stay neutral.":
    "Eine Steckdosenkachel einfärben, solange sie an ist, je nach Modus – {manual}, {scheduled}, {environment}, {drip}. Ausgeschaltete Steckdosen bleiben neutral.",
  "Colour a device tile while it's on, by its mode — {manual}, {scheduled}, {auto} (Environment / PPFD). A {fault} always overrides.":
    "Eine Gerätekachel einfärben, solange das Gerät an ist, je nach Modus – {manual}, {scheduled}, {auto} (Umgebung / PPFD). Eine {fault} hat immer Vorrang.",
  "{n} min": "{n} min",
  "How the soil probes appear on Overview. {averaged} keeps one tile per metric (averaged across probes). {perSensor} shows one tile per probe with Temp, Moisture and EC on it, tap for its graph. {split} gives each probe three separate tiles.":
    "Wie die Bodensensoren in der Übersicht erscheinen. {averaged} behält eine Kachel je Messgröße (über alle Sensoren gemittelt). {perSensor} zeigt eine Kachel je Sensor mit Temperatur, Feuchte und EC, antippen für das Diagramm. {split} gibt jedem Sensor drei eigene Kacheln.",
  "{replace}: show only the per-sensor tiles. {keep}: also keep the averaged tiles and All Soil Stats. {stats}: keep just the All Soil Stats summary tile above the per-sensor tiles.":
    "{replace}: nur die Kacheln je Sensor zeigen. {keep}: die gemittelten Kacheln und „Alle Bodenwerte“ zusätzlich behalten. {stats}: nur die Übersichtskachel „Alle Bodenwerte“ über den Sensor-Kacheln behalten.",
  "This strip has no Spider Farmer air sensor. Use a 3rd-party Home Assistant temperature/humidity sensor as its reference — the readings appear on the card (and as {temp} / {humi}) so you can drive the outlets from your own automations.":
    "Diese Leiste hat keinen Spider-Farmer-Luftsensor. Nimm einen fremden Temperatur-/Feuchtesensor aus Home Assistant als Bezug – die Werte erscheinen auf der Karte (und als {temp} / {humi}), damit du die Steckdosen mit eigenen Automationen steuern kannst.",
} as Record<string, string>;
