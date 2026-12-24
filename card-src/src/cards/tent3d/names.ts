// What things are called, in the user's language: kinds of devices and the looks they come
// in, the groups of the menus, and plants. Every text stands inside loc() as it is, so the
// translation test finds it.
import { loc } from "../../core/i18n";
import { lookOf } from "./catalog";
import type { LoadKind, PlantKind, PotPlant, StrainKind } from "./settings";

/** Name of a kind of device. */
export function loadName(k: LoadKind): string {
  switch (k) {
    case "pump": return loc("Water pump");
    case "heater": return loc("Heater");
    case "humidifier": return loc("Humidifier");
    case "dehumidifier": return loc("Dehumidifier");
    case "ac": return loc("Air conditioner");
    case "fan": return loc("Fan");
    case "exhaust": return loc("Exhaust fan");
    case "light": return loc("Extra light");
    case "co2": return loc("CO₂ supply");
    case "purifier": return loc("Air purifier");
    case "airpump": return loc("Air pump");
    case "chiller": return loc("Water chiller");
    case "doser": return loc("Dosing pump");
    case "camera": return loc("Camera");
    case "sulfur": return loc("Sulfur vaporizer");
    case "waterheater": return loc("Water heater");
    case "uv": return loc("UV lamp for the water");
    case "osmosis": return loc("Reverse osmosis");
    case "filter": return loc("Water filter");
    case "mixer": return loc("Tank mixer");
    case "meter": return loc("pH and EC meter");
    case "valve": return loc("Automatic top-up (valve)");
    case "fishtank": return loc("Fish tank");
    case "fishfilter": return loc("Fish filter");
    case "feeder": return loc("Fish feeder");
    case "worms": return loc("Worm composter");
    case "brewer": return loc("Compost tea brewer");
    case "cones": return loc("Watering cone");
    case "tensiometer": return loc("Tensiometer");
    case "sprayer": return loc("Sprayer");
    case "trap": return loc("Sticky trap");
    case "propagator": return loc("Propagator");
    case "cloner": return loc("Cloning machine");
    case "controller": return loc("Controller or timer");
    case "sensor": return loc("Sensor or display");
    case "ups": return loc("Backup battery (UPS)");
    case "safety": return loc("Safety");
    case "dryer": return loc("Drying net");
    case "scale": return loc("Scale for pots");
    case "trimmer": return loc("Trimmer");
    default: return loc("Other device");
  }
}

/** The menu "Add a device": its headings and what stands under them. */
export const loadGroups = (): { title: string; kinds: readonly LoadKind[] }[] => [
  { title: loc("Climate and air"), kinds: ["heater", "humidifier", "dehumidifier", "ac", "purifier", "fan", "exhaust", "co2", "sulfur"] },
  { title: loc("Water"), kinds: ["pump", "airpump", "waterheater", "chiller", "doser", "meter", "osmosis", "filter", "uv", "mixer", "valve"] },
  { title: loc("Fish (aquaponics)"), kinds: ["fishtank", "fishfilter", "feeder"] },
  { title: loc("Living soil and care"), kinds: ["worms", "brewer", "cones", "tensiometer", "sprayer", "trap"] },
  { title: loc("Seedlings and cuttings"), kinds: ["propagator", "cloner"] },
  { title: loc("Control and safety"), kinds: ["controller", "sensor", "camera", "ups", "safety"] },
  { title: loc("Harvest"), kinds: ["dryer", "trimmer", "scale"] },
  { title: loc("Other devices"), kinds: ["light", "other"] },
];

/** Name of one look of a kind (catalog.ts); "" for kinds that have only one. */
export function lookName(kind: string, look: string): string {
  switch (`${kind === "blower" ? "exhaust" : kind}.${look}`) {
    case "heater.ceramic": return loc("Ceramic heater");
    case "heater.oil": return loc("Oil radiator");
    case "heater.tube": return loc("Tube heater");
    case "heater.blower": return loc("Small fan heater");
    case "heater.panel": return loc("Panel heater");
    case "heater.mat": return loc("Heat mat");
    case "humidifier.round": return loc("Round");
    case "humidifier.tower": return loc("Tower");
    case "humidifier.drop": return loc("Small (drop)");
    case "humidifier.hose": return loc("With two mist hoses");
    case "humidifier.bucket": return loc("Fogger in a bucket");
    case "dehumidifier.cabinet": return loc("Household");
    case "dehumidifier.mini": return loc("Small, for a shelf");
    case "dehumidifier.pro": return loc("Large, on wheels");
    case "dehumidifier.duct": return loc("With two ducts");
    case "ac.portable": return loc("Portable");
    case "ac.split": return loc("On the wall (split)");
    case "ac.window": return loc("In a window");
    case "ac.cooler": return loc("Evaporative cooler");
    case "purifier.round": return loc("Round");
    case "purifier.square": return loc("Square");
    case "purifier.scrubber": return loc("Carbon filter with its fan");
    case "purifier.ozone": return loc("Ozone generator");
    case "airpump.box": return loc("Two outlets");
    case "airpump.piston": return loc("Piston compressor");
    case "airpump.mini": return loc("Small (aquarium)");
    case "waterheater.rod": return loc("Glass rod");
    case "waterheater.titanium": return loc("Titanium, with thermostat");
    case "waterheater.inline": return loc("In the pipe");
    case "chiller.box": return loc("Box");
    case "chiller.tower": return loc("Tower");
    case "chiller.mini": return loc("Small (Peltier)");
    case "doser.rack": return loc("Four pumps");
    case "doser.station": return loc("Station with five pumps");
    case "doser.inline": return loc("In the pipe (proportional)");
    case "doser.single": return loc("One pump");
    case "osmosis.frame": return loc("Three stages");
    case "osmosis.tank": return loc("With a pressure tank");
    case "filter.cartridge": return loc("Cartridge");
    case "filter.disc": return loc("Discs");
    case "fishtank.glass": return loc("Aquarium");
    case "fishtank.round": return loc("Round tank");
    case "fishfilter.swirl": return loc("Swirl filter");
    case "fishfilter.bio": return loc("Biofilter with moving media");
    case "fishfilter.canister": return loc("Canister filter");
    case "worms.trays": return loc("Stacked trays");
    case "worms.bag": return loc("Fabric bag");
    case "brewer.bucket": return loc("Bubbling bucket");
    case "brewer.cone": return loc("Tank with a cone");
    case "sprayer.bottle": return loc("Pressure sprayer");
    case "sprayer.backpack": return loc("Backpack");
    case "controller.digital": return loc("Thermostat");
    case "controller.timer": return loc("Timer");
    case "controller.cabinet": return loc("Control cabinet");
    case "sensor.display": return loc("Thermometer and hygrometer");
    case "sensor.co2": return loc("CO₂ meter");
    case "sensor.probe": return loc("Hanging probe");
    case "safety.smoke": return loc("Smoke detector");
    case "safety.extinguisher": return loc("Fire extinguisher");
    case "safety.leak": return loc("Water leak sensor");
    case "pump.surface": return loc("Surface pump");
    case "pump.diaphragm": return loc("Diaphragm pump");
    case "pump.pressure": return loc("Pressure pump with tank");
    case "exhaust.inline": return loc("Inline fan");
    case "exhaust.radial": return loc("Round, plastic");
    case "exhaust.quiet": return loc("Silenced");
    case "exhaust.box": return loc("Soundproof box");
    case "exhaust.axial": return loc("Axial, in the duct");
    case "light.bar": return loc("LED bar");
    case "light.t5": return loc("Fluorescent tubes (T5)");
    case "light.reflector": return loc("Bulb with reflector (HPS, CMH)");
    default: return "";
  }
}

/** Looks that are a thing of their own: a heat mat is not called "Heater". */
const OWN_NAME = /^(?:heater\.(?!ceramic)|purifier\.(?:scrubber|ozone)|ac\.cooler|fishtank\.glass|fishfilter\.|controller\.|sensor\.|safety\.|light\.(?:t5|reflector))/;
/** What a device is called when its owner gave it no name. */
export function deviceName(k: LoadKind, look: string | undefined): string {
  const l = lookOf(k, look);
  return (l && OWN_NAME.test(`${k}.${l}`) && lookName(k, l)) || loadName(k);
}

export function plantName(k: PlantKind): string {
  switch (k) {
    case "flower": return loc("Flowering plant");
    case "veg": return loc("Leafy plant (vegetative)");
    case "tomato": return loc("Tomato");
    case "pepper": return loc("Bell pepper");
    case "chilli": return loc("Chili pepper");
    case "aubergine": return loc("Eggplant");
    case "cucumber": return loc("Cucumber");
    case "strawberry": return loc("Strawberries");
    case "lettuce": return loc("Lettuce");
    case "redLettuce": return loc("Red lettuce");
    case "kale": return loc("Kale");
    case "basil": return loc("Basil");
    case "mint": return loc("Mint");
    case "orchid": return loc("Orchid");
    case "monstera": return loc("Monstera");
    case "cactus": return loc("Cactus");
    case "sprouts": return loc("Microgreens");
    case "mushrooms": return loc("Mushrooms");
    case "seedling": return loc("Seedling");
    default: return loc("Empty pot");
  }
}
export function strainName(k: StrainKind): string {
  switch (k) {
    case "indica": return loc("Indica (short and wide)");
    case "sativa": return loc("Sativa (tall, narrow leaves)");
    case "purple": return loc("Purple");
    case "white": return loc("White (frosted)");
    case "auto": return loc("Autoflowering (small)");
    default: return loc("Hybrid");
  }
}
/** The menu of plants: headings and what stands under them. */
export const plantGroups = (): { title: string; kinds: readonly PlantKind[] }[] => [
  { title: loc("Vegetables and fruit"), kinds: ["tomato", "pepper", "chilli", "aubergine", "cucumber", "strawberry", "lettuce", "redLettuce", "kale"] },
  { title: loc("Herbs"), kinds: ["basil", "mint"] },
  { title: loc("House plants"), kinds: ["orchid", "monstera", "cactus"] },
  { title: loc("Small ones"), kinds: ["sprouts", "mushrooms", "seedling", "none"] },
];
export const isStrain = (k: PotPlant): k is StrainKind => ["hybrid", "indica", "sativa", "purple", "white", "auto"].includes(k);
