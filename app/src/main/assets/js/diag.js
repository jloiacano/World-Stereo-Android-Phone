"use strict";

const DIAG_WAIT = 15000;        // ms to wait for a station before calling it
const DIAG_SLOW = 8000;         // answers slower than this are shown as SLOW
const DIAG_AT_ONCE = 4;         // how many stations are tried at the same time
const DIAG_TEXT = { wait: "WAITING", busy: "TESTING", ok: "OK", slow: "SLOW", dead: "NO REPLY", skip: "NOT CHECKED" };

let diagRun = 0, diagBusy = false, diagRows = [];
let stTarget = null, stTested = "";

/* ---------- silent stream probe ---------- */
function testStream(url, ms) {
  return new Promise(resolve => {
    const a = new Audio(), t0 = Date.now();
    let h = null, over = false;
    a.muted = true;
    a.preload = "auto";
    const finish = ok => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (h) { try { h.destroy(); } catch (e) {} }
      a.pause();
      a.removeAttribute("src");
      a.load();
      resolve({ ok, ms: Date.now() - t0 });
    };
    const timer = setTimeout(() => finish(false), ms || DIAG_WAIT);
    a.addEventListener("playing", () => finish(true));
    a.addEventListener("timeupdate", () => { if (a.currentTime > 0) finish(true); });
    a.addEventListener("error", () => { if (!h) finish(false); });
    const go = () => { const p = a.play(); if (p && p.catch) p.catch(() => {}); };

    if (isHls(url) && !a.canPlayType("application/vnd.apple.mpegurl")) {
      loadHlsLib().then(() => {
        if (over) return;
        if (!window.Hls || !Hls.isSupported()) { finish(false); return; }
        h = new Hls();
        h.on(Hls.Events.ERROR, (ev, d) => { if (d && d.fatal) finish(false); });
        h.loadSource(url);
        h.attachMedia(a);
        go();
      }).catch(() => finish(false));
    } else {
      try { a.src = url; go(); } catch (e) { finish(false); }
    }
  });
}

const whenVisible = () => !document.hidden ? Promise.resolve() : new Promise(ok => {
  const f = () => { if (!document.hidden) { document.removeEventListener("visibilitychange", f); ok(); } };
  document.addEventListener("visibilitychange", f);
});

async function checkStation(c, s) {
  if (c === city && s === current && state === "playing") return { ok: true, ms: 0 };
  let r = { ok: false, ms: 0 };
  for (let tries = 0; tries < 2; ) {
    await whenVisible();
    r = await testStream(s.url);
    if (r.ok) return r;
    if (!document.hidden) tries++;
  }
  return r;
}

/* ---------- diagnostic list UI ---------- */
function drawRow(row) {
  if (!row.el) {
    row.el = document.createElement("div");
    row.el.className = "drow";
    row.badge = document.createElement("span");
    row.who = document.createElement("span");
    row.who.className = "who";
    const acts = document.createElement("span");
    acts.className = "acts";
    const mk = (label, title, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small";
      b.textContent = label;
      b.title = title;
      b.addEventListener("click", fn);
      acts.appendChild(b);
      return b;
    };
    mk("TUNE", "Tune the radio to this station", () => { $("diagDlg").close(); goTo(row.c, row.s); });
    mk("EDIT", "Change this station's stream link", () => openStation(row.c, row.s));
    row.again = mk("RETEST", "Try this station again", () => retest(row));
    row.el.append(row.badge, row.who, acts);
  }
  row.badge.className = "badge " + row.st;
  row.badge.textContent = DIAG_TEXT[row.st];
  row.who.textContent = fmtFreq(row.s) + " " + row.s.band + "  " + row.s.call + "  " + row.s.name + " ";
  const sm = document.createElement("small");
  sm.textContent = row.c.city + ((row.st === "ok" || row.st === "slow") && row.ms ? " · " + (row.ms / 1000).toFixed(1) + " s" : "");
  row.who.appendChild(sm);
  row.who.title = row.s.url;
  row.again.disabled = diagBusy || row.st === "busy";
}

function drawDiag(sorted) {
  const order = { dead: 0, skip: 1, busy: 2, wait: 3, slow: 4, ok: 5 };
  if (sorted) diagRows.sort((a, b) => order[a.st] - order[b.st]);
  const box = $("diagList");
  box.innerHTML = "";
  diagRows.forEach(r => { drawRow(r); box.appendChild(r.el); });
  $("diagCity").textContent = "CHECK " + city.city.toUpperCase();
  $("diagCity").disabled = $("diagAll").disabled = diagBusy;
  $("diagStop").hidden = !diagBusy;
}

function diagSummary() {
  const tested = diagRows.filter(r => r.st === "ok" || r.st === "slow" || r.st === "dead").length;
  const bad = diagRows.filter(r => r.st === "dead").length;
  const msg = $("diagMsg");
  msg.className = "msg " + (bad ? "bad" : "ok");
  msg.textContent = !tested
    ? "Nothing was checked."
    : bad
      ? bad + " of " + tested + " did not answer. They are marked in red until they pass a check or play."
      : "All " + tested + " stations answered.";
}

function applyResult(row, r) {
  row.st = r.ok ? (r.ms > DIAG_SLOW ? "slow" : "ok") : "dead";
  row.ms = r.ms;
  setDead(row.c, row.s, !r.ok);
}

async function runDiag(pairs) {
  if (diagBusy) return;
  const run = ++diagRun;
  diagBusy = true;
  diagRows = pairs.map(p => ({ c: p.c, s: p.s, st: "wait", ms: 0 }));
  drawDiag();
  const msg = $("diagMsg"), bar = $("diagProg");
  let next = 0, done = 0;
  const tell = () => {
    msg.className = "msg";
    msg.textContent = "Checking " + done + " of " + diagRows.length + "… keep this window in view.";
    bar.style.width = (done / diagRows.length * 100) + "%";
  };
  tell();
  const worker = async () => {
    while (next < diagRows.length && run === diagRun) {
      const row = diagRows.at(next++);
      row.st = "busy";
      drawRow(row);
      const r = await checkStation(row.c, row.s);
      if (run !== diagRun) return;
      applyResult(row, r);
      drawRow(row);
      done++;
      tell();
    }
  };
  await Promise.all(Array.from({ length: DIAG_AT_ONCE }, worker));
  if (run !== diagRun) return;
  diagBusy = false;
  bar.style.width = "100%";
  drawDiag(true);
  diagSummary();
}

function stopDiag() {
  if (!diagBusy) return;
  diagRun++;
  diagBusy = false;
  diagRows.forEach(r => { if (r.st === "wait" || r.st === "busy") r.st = "skip"; });
  drawDiag(true);
  diagSummary();
}

async function retest(row) {
  if (diagBusy || row.st === "busy") return;
  row.st = "busy";
  drawRow(row);
  const r = await checkStation(row.c, row.s);
  applyResult(row, r);
  drawRow(row);
  if (!diagBusy) diagSummary();
}

function openDiag() {
  if (!diagRows.length) {
    for (const c of CITIES) for (const s of c.stations) if (isDead(c, s)) diagRows.push({ c, s, st: "dead", ms: 0 });
    if (diagRows.length) {
      $("diagMsg").className = "msg bad";
      $("diagMsg").textContent = diagRows.length + " station" + (diagRows.length > 1 ? "s are" : " is") + " marked from an earlier check.";
    }
  }
  drawDiag();
  $("diagDlg").showModal();
}

function goTo(c, s) {
  if (c !== city) { save(); city = c; editMode = false; }
  tune(s);
}

$("diagBtn").addEventListener("click", openDiag);
$("diagCity").addEventListener("click", () => runDiag(city.stations.map(s => ({ c: city, s }))));
$("diagAll").addEventListener("click", () => runDiag(CITIES.flatMap(c => c.stations.map(s => ({ c, s })))));
$("diagStop").addEventListener("click", stopDiag);
$("diagDlg").addEventListener("close", stopDiag);

/* ---------- station editor (edit, add and delete) ---------- */
const stMsg = (text, kind) => { const m = $("stMsg"); m.className = "msg" + (kind ? " " + kind : ""); m.textContent = text; };
let stBand = "FM", stDeleteArmed = false;

function setStBand(b) {
  stBand = b;
  $("stFM").classList.toggle("lit", b === "FM");
  $("stAM").classList.toggle("lit", b === "AM");
  $("stFreqUnit").textContent = b === "FM" ? "MHz, e.g. 95.1" : "kHz, e.g. 720";
}

function armDelete(on) {
  stDeleteArmed = on;
  $("stRestore").textContent = on ? "PRESS AGAIN TO DELETE" : "DELETE STATION";
  $("stRestore").classList.toggle("lit", on);
  $("stRestore").classList.toggle("always", on);
}

// s is null when adding a new station to city c.
function openStation(c, s) {
  stTarget = { c, s };
  stTested = "";
  const adding = !s;
  $("stAddFields").hidden = !adding;
  $("stRestore").hidden = adding;
  $("stRestore").classList.remove("lit", "always");
  if (adding) {
    $("stationTitle").textContent = "Add a station to " + c.city;
    ["stFreq", "stCall", "stUrl", "stName", "stGenre", "stSite"].forEach(id => { $(id).value = ""; });
    setStBand(current.band);
    stMsg("Paste the station's direct stream link. A station's web page will not play, but you can put it under Station website.");
  } else {
    $("stationTitle").textContent = "Edit " + s.call + " " + fmtFreq(s) + " " + s.band + " · " + c.city;
    $("stUrl").value = s.url;
    $("stName").value = s.name;
    $("stGenre").value = s.genre;
    $("stSite").value = s.site || "";
    if (s.custom) armDelete(false);
    else $("stRestore").textContent = "RESTORE ORIGINAL";
    $("stRestore").title = s.custom ? "Remove this station you added" : "Put back the details this station came with";
    stMsg(s.custom ? "You added this station." : edits[keyOf(c, s)] ? "This station has been edited on this device." : "");
  }
  $("stationDlg").showModal();
}

const validUrl = u => /^https?:\/\/[^\s]+$/i.test(u);

async function testStation() {
  const t = stTarget, url = $("stUrl").value.trim();
  if (!validUrl(url)) { stMsg("The stream link has to start with http:// or https://", "bad"); return; }
  $("stTest").disabled = true;
  stMsg("Testing… up to 15 seconds.");
  const r = await testStream(url);
  $("stTest").disabled = false;
  if (stTarget !== t || !$("stationDlg").open) return;
  if (r.ok) { stTested = url; stMsg("It plays (answered in " + (r.ms / 1000).toFixed(1) + " s). SAVE to keep it.", "ok"); }
  else stMsg("No sound from that link. Check that it is the direct stream address, not the station's web page.", "bad");
}

function refreshStations(c, s) {
  dialKey = null;
  buildDial();
  buildPresets();
  render();
  updateMediaInfo();
  diagRows.forEach(r => { if (r.s === s && r.el) drawRow(r); });
}

function addStation(c, v) {
  const r = FREQ_RANGE[stBand];
  const freq = Number($("stFreq").value.trim().replace(",", "."));
  const call = $("stCall").value.trim().toUpperCase();
  if (!(freq >= r.min && freq <= r.max)) { stMsg(stBand + " frequency has to be between " + r.min + " and " + r.max + ".", "bad"); return; }
  if (!call) { stMsg("Give the station a call sign or short name, e.g. WIIL. It is shown on the preset buttons.", "bad"); return; }
  if (c.stations.some(o => o.call === call)) { stMsg(c.city + " already has a station called " + call + ". Pick another name.", "bad"); return; }
  const s = cleanStation(Object.assign({ band: stBand, freq, call }, v));
  if (!s) { stMsg("Something in the form is not right. Check the frequency and stream link.", "bad"); return; }
  s.orig = {};
  EDITABLE.forEach(f => { s.orig[f] = s[f] || ""; });
  c.stations.push(s);
  save();
  $("stationDlg").close();
  dialKey = null;
  goTo(c, s);
  flash("ADDED " + s.call);
}

function deleteStation(c, s) {
  const i = c.stations.indexOf(s);
  if (i < 0 || !s.custom) return;
  c.stations.splice(i, 1);
  const p = presets[c.id];
  if (p) p.forEach(set => set.forEach((call, j) => { if (call === s.call) set.splice(j, 1, null); }));
  const l = labels[c.id];
  if (p && l) p.forEach((set, b) => set.forEach((call, j) => { if (!call && l.at(b)) l.at(b).splice(j, 1, ""); }));
  delete dead[keyOf(c, s)];
  delete edits[keyOf(c, s)];
  if (lastCall[c.id] === s.call) delete lastCall[c.id];
  diagRows = diagRows.filter(r => r.s !== s);
  $("stationDlg").close();
  if (c === city && s === current) { current = firstStation(c); tune(current); }
  save();
  refreshStations(c, s);
  flash("DELETED " + s.call);
}

function saveStation() {
  if (!stTarget) return;
  const { c, s } = stTarget;
  const v = { url: $("stUrl").value.trim(), name: $("stName").value.trim(), genre: $("stGenre").value.trim(), site: $("stSite").value.trim() };
  if (!validUrl(v.url)) { stMsg("The stream link has to start with http:// or https://", "bad"); return; }
  if (v.site && !validUrl(v.site)) { stMsg("The website has to start with http:// or https:// (or be left blank).", "bad"); return; }
  if (!s) { if (!v.name) v.name = $("stCall").value.trim().toUpperCase(); addStation(c, v); return; }
  if (!v.name) { stMsg("The station needs a name.", "bad"); return; }
  const urlChanged = v.url !== s.url;
  if (s.custom) {
    EDITABLE.forEach(f => { s[f] = v[f]; s.orig[f] = v[f]; });
  } else {
    const diff = {};
    EDITABLE.forEach(f => { s[f] = v[f]; if (v[f] !== s.orig[f]) diff[f] = v[f]; });
    if (Object.keys(diff).length) edits[keyOf(c, s)] = diff; else delete edits[keyOf(c, s)];
  }
  if (v.url === stTested) setDead(c, s, false);
  save();
  refreshStations(c, s);
  $("stationDlg").close();
  if (c === city && s === current && power && urlChanged) { retries = 0; startAudio(); }
}

$("editStation").addEventListener("click", () => openStation(city, current));
$("addStation").addEventListener("click", () => openStation(city, null));
$("stFM").addEventListener("click", () => setStBand("FM"));
$("stAM").addEventListener("click", () => setStBand("AM"));
$("stTest").addEventListener("click", testStation);
$("stSave").addEventListener("click", saveStation);
$("stCancel").addEventListener("click", () => $("stationDlg").close());
$("stRestore").addEventListener("click", () => {
  if (!stTarget || !stTarget.s) return;
  const { c, s } = stTarget;
  if (s.custom) {
    if (stDeleteArmed) deleteStation(c, s);
    else { armDelete(true); stMsg("Press DELETE again to remove " + s.call + " from " + c.city + ".", "bad"); }
    return;
  }
  const o = s.orig;
  $("stUrl").value = o.url;
  $("stName").value = o.name;
  $("stGenre").value = o.genre;
  $("stSite").value = o.site;
  stMsg("The original details are filled in. SAVE to keep them.");
});
