// German texts for devices.
// Key = English full sentence (placeholders in {braces}), value = German.
export default {
 // Accessory faults on a device tile.
  "EMPTY": "LEER",
  "FULL": "VOLL",
 // Dehumidifier wind speed (select option; "Low" was already translated).
  "High": "Hoch",
 // Tile summary / fan badge parts (whole composed lines go to loc).
  "Stby {speed}": "Standby {speed}",
  "Auto - Lvl {level}": "Auto - Stufe {level}",
  "Osc {n}": "Schwenk {n}",
} as Record<string, string>;
