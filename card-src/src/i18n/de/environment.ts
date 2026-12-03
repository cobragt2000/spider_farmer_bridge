// German texts for environment.
// Key = English full sentence (placeholders in {braces}), value = German.
export default {
 // Plan editor: the temperature row label carries the unit (loc("Temp " + unit), untranslated).
  "Temp {unit}": "Temp {unit}",
 // Stage dates "Jun 1 – Oct 31 · 153 days" (English "day"/"days").
  "{n} day": "{n} Tag",
  "{n} days": "{n} Tage",
 // Plan banner: "51 planted · 87 left · 138 total days" (English fragments).
  "{n} planted": "{n} gepflanzt",
  "{n} left": "{n} übrig",
  "{n} total": "{n} gesamt",
  "{days} days": "Tage: {days}",
 // Accessible names of icon-only / unlabelled controls.
  "Back": "Zurück",
  "Edit stage": "Phase bearbeiten",
  "Delete stage": "Phase löschen",
  "Stage name": "Name der Phase",
  "Use {name}": "{name} verwenden",
  "Delete {name}": "{name} löschen",
} as Record<string, string>;
