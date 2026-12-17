"use strict";

const HLS_JS = "https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.17/hls.min.js";   // fallback only: hls.min.js is bundled in assets
const SONG_EVERY = 25000;
const NOWPLAYING = "https://np.tritondigital.com/public/nowplaying?numberToFetch=1&eventType=track&mountName=";
const IHEART_NOW = "https://us.api.iheart.com/api/v3/live-meta/stream/";


let editMode = false;
let power = false;
let state = "off";           // off | tuning | buffering | playing | error
let retries = 0, watchdog = null, retryTimer = null, tuneToken = 0;
let hls = null, hlsLoading = null;
const lastOnBand = {};

let song = "", shownSong = null, songTimer = null, songAbort = null, songToken = 0, songFor = -1, songErrors = 0;

/* ---------- playback & HLS ---------- */
const isHls = url => /\.m3u8(\?|$)/i.test(url);

function loadHlsLib() {
  if (window.Hls) return Promise.resolve();
  if (!hlsLoading) hlsLoading = new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = HLS_JS;
    s.onload = ok;
    s.onerror = () => { hlsLoading = null; no(new Error("hls.js did not load")); };
    document.head.appendChild(s);
  });
  return hlsLoading;
}

function clearTimers() {
  clearTimeout(watchdog);
  clearTimeout(retryTimer);
  watchdog = retryTimer = null;
}

function dropStream() {
  if (hls) { try { hls.destroy(); } catch (e) {} hls = null; }
  stopSong();
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
}

function stopAudio() {
  tuneToken++;
  clearTimers();
  dropStream();
}

function playNow(token) {
  const p = audio.play();
  if (p && p.catch) p.catch(err => {
    if (!power || token !== tuneToken || err.name === "AbortError") return;
    if (err.name === "NotAllowedError") { setPower(false); return; }
  });
}

function startAudio() {
  const token = ++tuneToken;
  clearTimers();
  dropStream();
  state = "tuning";
  render();
  applyVolume();
  const url = current.url;
  if (isHls(url) && !audio.canPlayType("application/vnd.apple.mpegurl")) {
    loadHlsLib().then(() => {
      if (token !== tuneToken || !power) return;
      if (!window.Hls || !Hls.isSupported()) { fail(); return; }
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (ev, data) => { if (data && data.fatal && token === tuneToken) fail(); });
      hls.loadSource(url);
      hls.attachMedia(audio);
      playNow(token);
    }).catch(() => { if (token === tuneToken) fail(); });
  } else {
    audio.src = url;
    playNow(token);
  }
  watchdog = setTimeout(() => { if (power && token === tuneToken && state !== "playing") fail(); }, 20000);
}

function fail() {
  if (!power) return;
  if (retries < 1) {
    retries++;
    state = "tuning";
    render();
    clearTimers();
    retryTimer = setTimeout(() => { if (power) startAudio(); }, 1500);
    return;
  }
  tuneToken++;
  clearTimers();
  dropStream();
  state = "error";
  render();
}

audio.addEventListener("playing", () => { if (!power) return; clearTimeout(watchdog); retries = 0; state = "playing"; setDead(city, current, false); render(); startSong(); });
audio.addEventListener("waiting", () => { if (power && state === "playing") { state = "buffering"; render(); } });
audio.addEventListener("stalled", () => { if (power && state === "playing" && audio.readyState < 3) { state = "buffering"; render(); } });
audio.addEventListener("error",   () => { if (power && !hls && audio.getAttribute("src")) fail(); });
audio.addEventListener("ended",   () => { if (power) { retries = 0; startAudio(); } });

function applyVolume() {
  audio.muted = muted;
  audio.volume = Math.pow(volume / 100, 1.6);
}

function setVolume(v) {
  v = Math.max(0, Math.min(100, v));
  if (muted && v > volume) muted = false;
  volume = v;
  applyVolume();
  save();
  render();
}

function toggleMute() {
  muted = !muted;
  applyVolume();
  save();
  render();
}

function setPower(on) {
  power = on;
  retries = 0;
  if (on) startAudio();
  else { stopAudio(); state = "off"; render(); }
}

function tune(s) {
  if (!s) return;
  current = s;
  retries = 0;
  buildDial();
  buildPresets();
  save();
  if (power) startAudio();
  else render();
  updateMediaInfo();
}

function updateMediaInfo() {
  if (!("mediaSession" in navigator)) return;
  const s = current, station = s.call + " " + fmtFreq(s) + " " + s.band;
  try {
    navigator.mediaSession.metadata = song
      ? new MediaMetadata({ title: song, artist: station + " · " + s.name, album: city.city })
      : new MediaMetadata({ title: station, artist: s.name, album: city.city + " · " + s.genre });
  } catch (e) {}
}

function seek(dir) {
  const list = byBand(current.band);
  const i = list.indexOf(current);
  tune(list.at((i + dir + list.length) % list.length));
}

function switchBand() {
  const other = current.band === "FM" ? "AM" : "FM";
  const list = byBand(other);
  if (!list.length) { flash("NO " + other + " IN " + city.city.toUpperCase()); return; }
  lastOnBand[city.id + current.band] = current.call;
  tune(findCall(lastOnBand[city.id + other]) || list.at(0));
}

function siteOf(s) {
  return s.site || "https://www.bing.com/search?q=" + encodeURIComponent(s.name + " " + fmtFreq(s) + " " + city.city + " listen live");
}

function openSite() {
  window.open(siteOf(current), "_blank", "noopener");
}

/* ---------- now playing metadata ---------- */
function showSong() {
  const text = (song && (state === "playing" || state === "buffering")) ? song : "";
  if (text === shownSong) return;
  shownSong = text;
  const box = $("song"), span = $("songTxt");
  box.classList.toggle("has", !!text);
  box.classList.remove("scroll");
  $("songStr").textContent = text;
  box.title = song;
  const over = span.offsetWidth - box.clientWidth;
  if (over > 2 && box.clientWidth > 0) {
    box.style.setProperty("--shift", -(over + 8) + "px");
    box.style.setProperty("--dur", Math.max(6, over / 25 + 5) + "s");
    box.classList.add("scroll");
  }
}
window.addEventListener("resize", () => { shownSong = null; showSong(); });

function setSong(t) {
  if (t === song) return;
  song = t;
  showSong();
  updateMediaInfo();
}

function stopSong() {
  songToken++;
  songFor = -1;
  clearTimeout(songTimer);
  songTimer = null;
  if (songAbort) { songAbort.abort(); songAbort = null; }
  setSong("");
}

function startSong() {
  if (songFor === tuneToken) return;
  songFor = tuneToken;
  songErrors = 0;
  pollSong();
}

async function pollSong() {
  const token = ++songToken, s = current;
  clearTimeout(songTimer);
  try {
    const t = cleanSong(await lookupSong(s), s);
    if (token !== songToken) return;
    songErrors = 0;
    setSong(t);
  } catch (e) {
    if (token !== songToken) return;
    if (++songErrors >= 2) { setSong(""); return; }
  }
  songTimer = setTimeout(pollSong, SONG_EVERY);
}

const tvPendingNet = {};
let tvReqSeq = 0;
window.tvOnNetResult = function (reqId, data) {
  const fn = tvPendingNet[reqId];
  if (fn) {
    delete tvPendingNet[reqId];
    fn(data || "");
  }
};

function tvNativeGet(method, url) {
  return new Promise(resolve => {
    const id = "r" + (++tvReqSeq);
    const timer = setTimeout(() => { delete tvPendingNet[id]; resolve(""); }, 9500);
    tvPendingNet[id] = res => { clearTimeout(timer); resolve(res); };
    window.AndroidTV[method](id, url);
  });
}

function lookupSong(s) {
  const stwMatch = s.url.match(/streamtheworld\.com\/(?:api\/livestream-redirect\/)?([^/?#.]+)/i);
  if (stwMatch) return tritonSong(stwMatch.at(1));
  const ih = s.url.match(/ihrhls\.com\/zc(\d+)/i);
  if (ih) return iheartSong(ih.at(1));
  if (isHls(s.url)) return Promise.resolve("");
  return icySong(s.url);
}

async function tritonSong(mount) {
  const url = NOWPLAYING + encodeURIComponent(mount);
  let xmlText = "";
  if (window.AndroidTV && window.AndroidTV.fetchText) {
    xmlText = await tvNativeGet("fetchText", url);
  } else {
    const ac = songAbort = new AbortController();
    const kill = setTimeout(() => ac.abort(), 9000);
    try {
      const r = await fetch(url, { signal: ac.signal, cache: "no-store" });
      if (!r.ok) return "";
      xmlText = await r.text();
    } catch (e) {
      if (e.name === "AbortError") return "";
      throw e;
    } finally { clearTimeout(kill); }
  }
  if (!xmlText) return "";
  const doc = new DOMParser().parseFromString(xmlText, "text/xml");
  const info = doc.querySelector("nowplaying-info");
  if (!info) return "";
  const prop = n => { const p = info.querySelector('property[name="' + n + '"]'); return p ? p.textContent.trim() : ""; };
  const artist = prop("track_artist_name");
  const title = prop("cue_title");
  return [artist, title].filter(Boolean).join(" - ");
}


async function iheartSong(id) {
  const url = IHEART_NOW + id + "/currentTrackMeta";
  let raw = "";
  if (window.AndroidTV && window.AndroidTV.fetchText) {
    raw = await tvNativeGet("fetchText", url);
  } else {
    const ac = songAbort = new AbortController();
    const kill = setTimeout(() => ac.abort(), 9000);
    try {
      const r = await fetch(url, { signal: ac.signal, cache: "no-store" });
      if (r.status !== 200) return "";
      raw = await r.text();
    } catch (e) {
      if (e.name === "AbortError") return "";
      throw e;
    } finally { clearTimeout(kill); }
  }
  if (!raw) return "";
  const j = JSON.parse(raw);
  if (j.endTime && Date.now() > j.endTime + 120000) return "";
  return [j.artist, j.title].filter(Boolean).join(" - ");
}

async function icySong(url) {
  if (window.AndroidTV && window.AndroidTV.fetchIcyTitle) {
    return await tvNativeGet("fetchIcyTitle", url);
  }
  try { return await icyRead(url); }
  catch (e) {
    const ac = songAbort = new AbortController();
    const kill = setTimeout(() => ac.abort(), 9000);
    let final = "";
    try { final = (await fetch(url, { signal: ac.signal, cache: "no-store" })).url; }
    catch (e2) { if (e2.name === "AbortError") return ""; throw e; }
    finally { clearTimeout(kill); ac.abort(); }
    if (!final || final === url) throw e;
    return icyRead(final);
  }
}


async function icyRead(url) {
  const ac = songAbort = new AbortController();
  const kill = setTimeout(() => ac.abort(), 9000);
  try {
    const r = await fetch(url, { headers: { "Icy-MetaData": "1" }, signal: ac.signal, cache: "no-store" });
    if (!r.ok || !r.body) return "";
    const reader = r.body.getReader(), LIMIT = 140000;
    const buf = new Uint8Array(LIMIT + 70000);
    let n = 0;
    while (n < LIMIT) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, buf.length - n);
      buf.set(part, n);
      const from = Math.max(0, n - 600);
      n += part.length;
      const text = new TextDecoder("latin1").decode(buf.subarray(from, n));
      const a = text.indexOf("StreamTitle='");
      if (a < 0) continue;
      const b = text.indexOf("';", a + 13);
      if (b < 0) continue;
      const raw = buf.subarray(from + a + 13, from + b);
try { return new TextDecoder("utf-8", { fatal: true }).decode(raw); }
catch (e) { return new TextDecoder("windows-1252").decode(raw); }
}
return "";
} catch (e) {
if (e.name === "AbortError") return "";
throw e;
} finally { clearTimeout(kill); ac.abort(); }
}
function cleanSong(t, s) {
  t = (t || "").replace(/\s+/g, " ").trim();
  const m = t.match(/^(.*?)\s*-?\s*text="([^"]*)"/);
  if (m) t = [m.at(1).trim(), m.at(2).trim()].filter(Boolean).join(" - ");
  t = t.replace(/^[\s\-–|]+|[\s\-–|]+$/g, "");
  if (!t || /adContext|adw_ad|insertionType|spot ?block|durationMilliseconds|^ad\||commercial break|^advertisement$|not-available|info goes here|- offline$/i.test(t)) return "";
  const same = x => x && t.toLowerCase() === String(x).toLowerCase();
  if (same(s.name) || same(s.call)) return "";
  return t.length > 120 ? t.slice(0, 117) + "…" : t;
}
