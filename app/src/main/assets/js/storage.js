"use strict";

const SETS = ["A", "B", "C", "D"];
const STORE_KEY = "worldStereo.v1";
const LABEL_MAX = 30;
const $ = id => document.getElementById(id);
const audio = $("audio"), unit = $("unit");

const cityById = id => CITIES.find(c => c.id === id);
const byBand = b => city.stations.filter(s => s.band === b).sort((a, c) => a.freq - c.freq);
const findCall = (c, inCity) => (inCity || city).stations.find(s => s.call === c);
const fmtFreq = s => s.band === "FM" ? s.freq.toFixed(1) : String(s.freq);

function defaultPresets(c) {
  const src = Array.isArray(c.presets && c.presets.at(0)) ? c.presets : [c.presets || []];
  return SETS.map((_, b) => Array.from({ length: 6 }, (_, i) => (src.at(b) && findCall(src.at(b).at(i), c)) ? src.at(b).at(i) : null));
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s) return s;
    const old = JSON.parse(localStorage.getItem("chicagoStereo.v1"));
    if (old) {
      const p = defaultPresets(cityById("chicago"));
      if (old.presets && Array.isArray(old.presets.FM)) p.splice(0, 1, old.presets.FM.slice(0, 6));
      if (old.presets && Array.isArray(old.presets.AM)) p.splice(1, 1, old.presets.AM.slice(0, 6));
      return { city: "chicago", last: { chicago: old.call }, volume: old.volume, muted: old.muted, presets: { chicago: p } };
    }
  } catch (e) {}
  return {};
}

function save() {
  try {
    lastCall[city.id] = current.call;
    localStorage.setItem(STORE_KEY, JSON.stringify(settingsObject()));
  } catch (e) {}
}

const saved = loadSaved();

/* ---------- stations the listener added ---------- */
// Kept per city under saved.custom, e.g. { chicago: [{ band, freq, call, ... }] }.
// They join the city's list before presets are checked, so a preset can hold one.
const CALL_MAX = 12;
const FREQ_RANGE = { FM: { min: 76, max: 108 }, AM: { min: 530, max: 1710 } };

function cleanStation(x) {
  if (!x || typeof x !== "object") return null;
  const band = x.band === "AM" ? "AM" : x.band === "FM" ? "FM" : null;
  const r = band && FREQ_RANGE[band];
  const freq = Number(x.freq);
  const call = typeof x.call === "string" ? x.call.trim().toUpperCase().slice(0, CALL_MAX) : "";
  const str = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
  if (!r || !(freq >= r.min && freq <= r.max) || !call || !/^https?:\/\/\S+$/i.test(str(x.url, 2000))) return null;
  return { band, freq: band === "FM" ? Math.round(freq * 10) / 10 : Math.round(freq), call,
           name: str(x.name, 60) || call, genre: str(x.genre, 40), url: str(x.url, 2000), site: str(x.site, 2000), custom: true };
}

if (saved.custom && typeof saved.custom === "object") {
  for (const c of CITIES) {
    const list = saved.custom[c.id];
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      const s = cleanStation(x);
      if (s && !c.stations.some(o => o.call === s.call)) c.stations.push(s);
    }
  }
}

function customStations() {
  const out = {};
  for (const c of CITIES) {
    const list = c.stations.filter(s => s.custom)
      .map(s => ({ band: s.band, freq: s.freq, call: s.call, name: s.name, genre: s.genre, url: s.url, site: s.site || "" }));
    if (list.length) out[c.id] = list;
  }
  return out;
}
const lastCall = (saved.last && typeof saved.last === "object") ? saved.last : {};
const bankOf = (saved.bank && typeof saved.bank === "object") ? saved.bank : {};
const presets = {};
if (saved.presets && typeof saved.presets === "object") {
  for (const c of CITIES) {
    const sp = saved.presets[c.id];
    if (!Array.isArray(sp)) continue;
    presets[c.id] = SETS.map((_, b) => Array.from({ length: 6 }, (_, i) => {
      const call = Array.isArray(sp.at(b)) ? sp.at(b).at(i) : null;
      return (call && findCall(call, c)) ? call : null;
    }));
  }
}

const labels = {};
if (saved.labels && typeof saved.labels === "object") {
  for (const c of CITIES) {
    const sl = saved.labels[c.id];
    if (!Array.isArray(sl)) continue;
    labels[c.id] = SETS.map((_, b) => Array.from({ length: 6 }, (_, i) => {
      const t = Array.isArray(sl.at(b)) ? sl.at(b).at(i) : "";
      return typeof t === "string" ? t.slice(0, LABEL_MAX) : "";
    }));
  }
}

const EDITABLE = ["url", "name", "genre", "site"];
const keyOf = (c, s) => c.id + "/" + s.call;
const edits = (saved.edits && typeof saved.edits === "object") ? saved.edits : {};
const dead = (saved.dead && typeof saved.dead === "object") ? saved.dead : {};

for (const c of CITIES) for (const s of c.stations) {
  s.orig = {};
  EDITABLE.forEach(f => { s.orig[f] = s[f] || ""; });
  if (s.custom) continue;
  const e = edits[keyOf(c, s)];
  if (e && typeof e === "object") EDITABLE.forEach(f => { if (typeof e[f] === "string") s[f] = e[f]; });
}

const isDead = (c, s) => !!dead[keyOf(c, s)];
function setDead(c, s, on) {
  if (isDead(c, s) === !!on) return;
  if (on) dead[keyOf(c, s)] = 1; else delete dead[keyOf(c, s)];
  save();
  if (c === city) {
    document.querySelectorAll("#scale .tick").forEach(t => { if (t.dataset.call === s.call) t.classList.toggle("dead", !!on); });
    render();
  }
}

const settingsObject = () => ({ city: city.id, last: lastCall, volume, muted, bank: bankOf, presets, labels, edits, dead, custom: customStations(), theme });
const cityPresets = () => presets[city.id] || (presets[city.id] = defaultPresets(city));
const setLabels = () => (labels[city.id] || (labels[city.id] = SETS.map(() => Array(6).fill("")))).at(bank());
const bank = () => { const b = bankOf[city.id]; return (b >= 0 && b < SETS.length) ? b : 0; };
const slots = () => cityPresets().at(bank());
const firstStation = c => findCall(lastCall[c.id], c) || findCall(defaultPresets(c).at(0).find(Boolean), c) || c.stations.at(0);

let city = cityById(saved.city) || cityById(DEFAULT_CITY) || CITIES.at(0);
let current = firstStation(city);
let volume = (typeof saved.volume === "number" && saved.volume >= 0 && saved.volume <= 100) ? saved.volume : 60;
let muted = !!saved.muted;
let theme = typeof saved.theme === "string" ? saved.theme : "amber";