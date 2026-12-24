// The Polish card table (2026-11-21). Key = English UI text, value = Polish.
// Same terms as custom_components/sf/translations/pl.json.
//
// Glossary (EN → PL):
// controller → kontroler display panel / panel → panel
// power strip → listwa (zasilająca) outlet → gniazdo
// device → urządzenie entity → encja
// sensor → czujnik soil probe → sonda (glebowa)
// light (fixture) → lampa light (radiation) → światło
// fan (circulation) → wentylator blower (exhaust) → wyciąg
// heater → grzałka humidifier → nawilżacz
// dehumidifier → osuszacz intake air → (powietrze) nawiewu
// tent → namiot grow → uprawa
// planting plan → plan uprawy stage → faza
// vegetative → wegetacja / faza wzrostu flowering → kwitnienie / faza kwitnienia
// seedlings / clones → siewki / sadzonki canopy → wierzchołki (roślin)
// substrate → podłoże soil → gleba
// humidity → wilgotność (RH kept) leaf VPD / air VPD → VPD liścia / VPD powietrza
// leaf offset → offset liścia dead zone / deadband → histereza
// target → cel / docelowy range → zakres
// schedule → harmonogram Time Slot (mode) → okno czasowe
// cycle → cykl mode → tryb; Manual → Ręczny
// Environment (mode, tab) → Środowisko climate → klimat
// level / gear / speed → poziom / stopień / prędkość standby → czuwanie
// fade (sunrise/sunset) → czas przejścia go dark / turn off → przyciemnij / wyłącz przy
// cooldown (compressor lockout) → blokada cleaning (sensor) → czyszczenie
// calibration → kalibracja alarm / alerts → alarm / Alarmy
// tab → zakładka card → karta tile → kafelek
// Overview → Przegląd Settings → Ustawienia log → dziennik
// quick toggle → szybkie przełączanie highlight → wyróżnienie
// adaptive climate (AI) → klimat adaptacyjny (AI) confidence → pewność
// learning → nauka / uczenie learning profile → profil uczenia
// durable store → magazyn trwały recorder → rejestrator history → historia
// forecast / skill → prognoza / trafność response model → model reakcji
// time-lapse → timelapse frame → klatka overlay → nakładka
// Apply / Save / Cancel / Discard / Delete → Zastosuj / Zapisz / Anuluj / Odrzuć / Usuń
// On / Off (short) → Wł. / Wył.
// Counts stay plural-neutral: "Fazy: {n}", "{n} pkt", "do {n} gniazd", "{n} d".
import ai from "./ai";
import lightPpfd from "./light-ppfd";
import tent from "./tent";
import tabs from "./tabs";
import timelapse from "./timelapse";
import dynamic from "./dynamic";
import tent3d from "./tent3d";

const pl: Record<string, string> = { ...dynamic, ...ai, ...lightPpfd, ...tent, ...tabs, ...timelapse, ...tent3d };
export default pl;
