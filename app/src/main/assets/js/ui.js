"use strict";

/* ---------- display rendering ---------- */
function render() {
  unit.classList.toggle("on", power);
  unit.classList.toggle("off", !power);
  $("cityLbl").textContent = city.city + ", " + city.country;
  $("freq").textContent = fmtFreq(current);
  $("unitLbl").textContent = current.band === "FM" ? "MHz" : "kHz";
  $("call").textContent = current.call;
  $("name").textContent = current.name;
  $("genre").textContent = current.genre;
  $("flagFM").classList.toggle("lit", current.band === "FM");
  $("flagAM").classList.toggle("lit", current.band === "AM");
  $("flagST").classList.toggle("lit", state === "playing" && current.band === "FM");
  $("flagMute").classList.toggle("lit", muted);
  $("flagDead").classList.toggle("lit", isDead(city, current));
  $("volText").textContent = "SET " + SETS.at(bank()) + " · VOL " + Math.round(volume);

  const st = $("status");
  st.textContent = { off: "OFF", tuning: "TUNING…", buffering: "BUFFERING…", playing: "PLAYING", error: "NO SIGNAL" }[state];
  st.className = "status" + (state === "playing" ? " playing" : state === "error" ? " error" : (state === "tuning" || state === "buffering") ? " busy" : "");
  const fb = $("fallback");
  fb.classList.toggle("show", state === "error");
  fb.href = siteOf(current);

  $("knobMark").style.transform = "rotate(" + (-135 + volume * 2.7) + "deg)";
  $("knob").setAttribute("aria-valuenow", Math.round(volume));
  document.querySelectorAll("#knobRing .tk").forEach((t, i) => t.classList.toggle("lit", !muted && volume > 0 && i * 10 <= volume));

  const d = dialRange(current.band);
  $("needle").style.left = ((current.freq - d.min) / (d.max - d.min) * 100) + "%";

  document.querySelectorAll("#presets .preset").forEach((b, i) => {
    b.classList.toggle("active", slots().at(i) === current.call);
    const ps = slots().at(i) ? findCall(slots().at(i)) : null;
    b.classList.toggle("dead", !!ps && isDead(city, ps));
  });
  document.querySelectorAll("#sets .btn").forEach((b, i) => b.classList.toggle("lit", i === bank()));
  document.title = (state === "playing" ? "▶ " : "") + current.call + " " + fmtFreq(current) + " · " + city.city + " - World Stereo";
  showSong();
  tick();
}

function dialRange(band) {
  if (band === "AM") return { min: 530, max: 1700, marks: [540, 700, 900, 1100, 1300, 1500, 1700] };
  const low = city.stations.some(s => s.band === "FM" && s.freq < 87.5);
  return low ? { min: 76, max: 108, marks: [76, 80, 84, 88, 92, 96, 100, 104, 108] }
             : { min: 87.5, max: 108, marks: [88, 92, 96, 100, 104, 108] };
}

let dialKey = null;
function buildDial() {
  const key = city.id + current.band;
  if (dialKey === key) return;
  dialKey = key;
  const scale = $("scale"), d = dialRange(current.band);
  scale.querySelectorAll(".num,.tick").forEach(n => n.remove());
  const pct = f => ((f - d.min) / (d.max - d.min) * 100) + "%";
  d.marks.forEach(m => { const n = document.createElement("span"); n.className = "num"; n.style.left = pct(m); n.textContent = m; scale.appendChild(n); });
  byBand(current.band).forEach(s => {
    const t = document.createElement("button");
    t.className = "tick";
    t.style.left = pct(s.freq);
    t.title = fmtFreq(s) + "  " + s.call + " - " + s.name;
    t.setAttribute("aria-label", t.title);
    t.dataset.call = s.call;
    t.classList.toggle("dead", isDead(city, s));
    t.addEventListener("click", () => tune(s));
    scale.appendChild(t);
  });
}

/* ---------- presets & sets ---------- */
function buildPresets() {
  const box = $("presets");
  box.innerHTML = "";
  $("editPresets").textContent = editMode ? "DONE" : "EDIT PRESETS";
  $("editPresets").classList.toggle("lit", editMode);
  $("resetPresets").hidden = !editMode;
  $("editHint").textContent = editMode ? "Pick a station and type your own note for each button in set " + SETS.at(bank()) + " (" + city.city + ")." : "";
  slots().forEach((call, i) => {
    const s = call ? findCall(call) : null;
    if (editMode) {
      const cell = document.createElement("div");
      cell.className = "btn preset editing";
      const note = document.createElement("input");
      note.type = "text"; note.maxLength = LABEL_MAX; note.spellcheck = false; note.autocomplete = "off";
      note.setAttribute("aria-label", "Your note for preset " + (i + 1));
      const syncNote = st => { note.value = st ? setLabels().at(i) : ""; note.placeholder = st ? st.name : "your note"; note.disabled = !st; };
      note.addEventListener("input", () => { setLabels().splice(i, 1, note.value.trim()); save(); });
      const sel = document.createElement("select");
      sel.setAttribute("aria-label", "Station for preset " + (i + 1));
      const none = document.createElement("option"); none.value = ""; none.textContent = "— empty —"; sel.appendChild(none);
      for (const b of ["FM", "AM"]) {
        const list = byBand(b); if (!list.length) continue;
        const g = document.createElement("optgroup"); g.label = b;
        list.forEach(st => { const o = document.createElement("option"); o.value = st.call; o.textContent = fmtFreq(st) + "  " + st.call; o.title = st.name; g.appendChild(o); });
        sel.appendChild(g);
      }
      sel.value = s ? s.call : "";
      sel.addEventListener("change", () => {
        slots().splice(i, 1, sel.value || null); setLabels().splice(i, 1, ""); syncNote(sel.value ? findCall(sel.value) : null); save(); render();
      });
      syncNote(s);
      cell.append(sel, note); box.appendChild(cell);
      return;
    }
    const mine = s ? setLabels().at(i) : "";
    const b = document.createElement("button");
    b.className = "btn preset" + (s ? "" : " empty");
    b.title = (s ? s.name + " - " : "") + "Preset " + (i + 1) + " - hold to store current station";
    b.innerHTML = '<span class="c"></span><span class="f"></span><span class="t"></span>';
    b.children.item(0).textContent = s ? s.call : "—";
    b.children.item(1).textContent = s ? fmtFreq(s) + " " + s.band : "empty";
    b.children.item(2).textContent = mine || (s ? s.name : "");
    b.children.item(2).classList.toggle("mine", !!mine);
    let holdTimer = null, held = false, downAt = null;
    const start = e => { held = false; downAt = { x: e.clientX, y: e.clientY }; holdTimer = setTimeout(() => { held = true; storePreset(i); }, 800); };
    const cancel = () => clearTimeout(holdTimer);
    // A finger that slides (a swipe or a scroll) is not a hold.
    const moved = e => { if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 10) cancel(); };
    b.addEventListener("pointerdown", start);
    b.addEventListener("pointermove", moved);
    b.addEventListener("pointerup", cancel);
    b.addEventListener("pointerleave", cancel);
    b.addEventListener("pointercancel", cancel);
    b.addEventListener("click", () => { if (!held) recallPreset(i); });
    box.appendChild(b);
  });
}

function toggleEdit() { editMode = !editMode; buildPresets(); render(); }
function resetPresets() { cityPresets().splice(bank(), 1, defaultPresets(city).at(bank())); setLabels().fill(""); save(); buildPresets(); render(); }
function recallPreset(i) {
  const s = slots().at(i) ? findCall(slots().at(i)) : null;
  if (s) tune(s); else flash("EMPTY - HOLD TO STORE");
}
function storePreset(i) {
  if (slots().at(i) !== current.call) setLabels().splice(i, 1, "");
  slots().splice(i, 1, current.call);
  save(); buildPresets(); render();
  flash("STORED " + SETS.at(bank()) + (i + 1));
}
function setBank(b) { bankOf[city.id] = (b + SETS.length) % SETS.length; save(); buildPresets(); render(); }
function flash(msg) { $("status").textContent = msg; setTimeout(render, 1300); }

function buildSets() {
  SETS.forEach((name, i) => {
    const b = document.createElement("button");
    b.className = "btn small"; b.textContent = name;
    b.addEventListener("click", () => setBank(i));
    $("sets").appendChild(b);
  });
}

/* ---------- cities ---------- */
function buildCities() {
  const box = $("cityList");
  box.innerHTML = "";
  const regions = [...new Set(CITIES.map(c => c.region || "Other"))];
  regions.forEach(r => {
    const h = document.createElement("h3"); h.textContent = r; box.appendChild(h);
    const grid = document.createElement("div"); grid.className = "city-grid";
    CITIES.filter(c => (c.region || "Other") === r).forEach(c => {
      const b = document.createElement("button");
      b.className = "btn" + (c === city ? " active" : ""); b.type = "button";
      const n = document.createElement("span"); n.textContent = c.city;
      const sm = document.createElement("small"); sm.textContent = c.country + " · " + c.stations.length + " stations";
      b.append(n, sm);
      b.addEventListener("click", () => { $("cityDlg").close(); setCity(c); });
      grid.appendChild(b);
    });
    box.appendChild(grid);
  });
}

function openCities() { buildCities(); $("cityDlg").showModal(); const a = $("cityList").querySelector(".active"); if (a) a.focus(); }
function setCity(c) {
  if (!c || c === city) return;
  save();
  city = c; editMode = false;
  tune(firstStation(c));
}
function stepCity(dir) { setCity(CITIES.at((CITIES.indexOf(city) + dir + CITIES.length) % CITIES.length)); }

/* ---------- controls & knob ---------- */
$("power").addEventListener("click", () => setPower(!power));
$("seekUp").addEventListener("click", () => seek(1));
$("seekDown").addEventListener("click", () => seek(-1));
$("band").addEventListener("click", switchBand);
$("mute").addEventListener("click", toggleMute);
$("web").addEventListener("click", openSite);
$("editPresets").addEventListener("click", toggleEdit);
$("resetPresets").addEventListener("click", resetPresets);
$("cityBtn").addEventListener("click", openCities);

const help = $("help");
const toggleHelp = () => { if (help.open) help.close(); else help.showModal(); };
$("helpBtn").addEventListener("click", toggleHelp);
for (const d of document.querySelectorAll("dialog.panel")) d.addEventListener("click", e => { if (e.target === d) d.close(); });

const knob = $("knob"), ring = $("knobRing");
for (let i = 0; i <= 10; i++) {
  const t = document.createElement("span");
  t.className = "tk";
  t.style.transform = "rotate(" + (-135 + i * 27) + "deg) translateY(-4rem)";
  ring.appendChild(t);
}
let turn = null;
function pointerAngle(e) {
const r = knob.getBoundingClientRect();
const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
if (dx * dx + dy * dy < 64) return null;
return Math.atan2(dy, dx) * 180 / Math.PI;
}
knob.addEventListener("pointerdown", e => {
if (e.button !== undefined && e.button !== 0) return;
turn = { angle: pointerAngle(e), vol: volume };
knob.setPointerCapture(e.pointerId); knob.classList.add("turning"); e.preventDefault();
});
knob.addEventListener("pointermove", e => {
if (!turn) return;
const a = pointerAngle(e);
if (a === null) return;
if (turn.angle !== null) {
let d = a - turn.angle;
if (d > 180) d -= 360; else if (d < -180) d += 360;
turn.vol = Math.max(0, Math.min(100, turn.vol + d / 2.7));
setVolume(turn.vol);
}
turn.angle = a;
});
const endTurn = () => { turn = null; knob.classList.remove("turning"); };
knob.addEventListener("pointerup", endTurn);
knob.addEventListener("pointercancel", endTurn);
knob.addEventListener("lostpointercapture", endTurn);
knob.addEventListener("wheel", e => { e.preventDefault(); setVolume(volume + (e.deltaY < 0 ? 3 : -3)); }, { passive: false });
$("volUp").addEventListener("click", () => setVolume(volume + 5));
$("volDown").addEventListener("click", () => setVolume(volume - 5));
/* ---------- themes ---------- */
const THEMES = [
{ id: "amber",     name: "Amber Night",        desc: "Dark graphite, amber display, orange highlights.",            sw: ["#2b2e36", "#0c1410", "#ffb648", "#ff7a2e"] },
{ id: "walnut",    name: "Old School",         desc: "Walnut cabinet, cream keys, brass knob, backlit glass dial.", sw: ["#6a3f20", "#efe3c4", "#e2c273", "#b3261e"] },
{ id: "seventies", name: "Seventies Receiver", desc: "Champagne-silver face, walnut cheeks, blue-lit dial.",        sw: ["#5a3418", "#cfc19a", "#0c2038", "#9fdcff"] },
{ id: "hifi",      name: "Eighties Hi-Fi",     desc: "Brushed aluminium, black keys, teal display, red LEDs.",      sw: ["#bfc3c8", "#111214", "#3ff5c8", "#ff3b30"] },
{ id: "synth",     name: "Synthwave",          desc: "Neon purple, hot pink and cyan with a sunset stripe.",        sw: ["#2c1150", "#ff4fd8", "#7df9ff", "#ffd34f"] },
{ id: "car",       name: "Nineties Car Deck",  desc: "All black, red-lit legends, blue-green display.",             sw: ["#151517", "#06302b", "#5cf2e0", "#ff5a36"] },
{ id: "minimal",   name: "Studio Minimal",     desc: "Light: off-white, grey-green LCD, one orange accent.",        sw: ["#efeee9", "#c9d1c0", "#1d2a1f", "#e8590c"] },
];
function setTheme(id, quiet) {
const t = THEMES.find(x => x.id === id) || THEMES.at(0);
theme = t.id;
if (t.id === THEMES.at(0).id) delete document.documentElement.dataset.theme;
else document.documentElement.dataset.theme = t.id;
if (!quiet) { save(); flash(t.name.toUpperCase()); }
}
function openThemes() {
const box = $("themeList"); box.innerHTML = "";
THEMES.forEach(t => {
const b = document.createElement("button");
b.type = "button"; b.className = "tbtn" + (t.id === theme ? " active" : "");
const n = document.createElement("span"); n.textContent = t.name;
const d = document.createElement("small"); d.textContent = t.desc;
const sw = document.createElement("span"); sw.className = "sw";
t.sw.forEach(c => { const i = document.createElement("i"); i.style.background = c; sw.appendChild(i); });
b.append(n, sw, d);
b.addEventListener("click", () => { setTheme(t.id); openThemes(); });
box.appendChild(b);
});
if (!$("themeDlg").open) $("themeDlg").showModal();
const a = box.querySelector(".active"); if (a) a.focus();
}
const stepTheme = () => setTheme(THEMES.at((THEMES.findIndex(t => t.id === theme) + 1) % THEMES.length).id);
$("themeBtn").addEventListener("click", openThemes);
$("themeDlg").addEventListener("click", e => { if (e.target === $("themeDlg")) $("themeDlg").close(); });
setTheme(theme, true);
/* ---------- level meter & city clock ---------- */
const meter = $("meter");
for (let i = 0; i < 14; i++) meter.appendChild(document.createElement("span"));
setInterval(() => {
const live = state === "playing" && !muted && !document.hidden;
for (const bar of meter.children) bar.style.height = (live ? 3 + Math.random() * 19 * (0.4 + volume / 170) : 3) / 16 + "rem";
}, 130);
function tick() {
let t;
try { t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: city.tz }); }
catch (e) { t = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
$("clock").textContent = city.city + " " + t;
}
setInterval(tick, 15000);
buildSets(); buildDial(); buildPresets(); applyVolume(); render();