"use strict";

/* Touch controls for phones and tablets. */
(function () {
  if (!document.documentElement.classList.contains("phone")) return;

  const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };

  // A small buzz when holding a preset stores a station.
  const origStore = storePreset;
  window.storePreset = storePreset = function (i) { buzz(40); origStore(i); };

  // Long-pressing anything must not open the browser's copy/share menu.
  document.addEventListener("contextmenu", e => {
    if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
  });

  // Tells a sideways swipe from a tap or a vertical scroll.
  function swipeOf(start, e) {
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
    return dx < 0 ? 1 : -1;   // finger moves left = next, right = previous
  }

  // Swallows the click that follows a swipe, so it does not also press the
  // preset or control the finger started on.
  function eatNextClick(el) {
    const eat = e => { e.stopPropagation(); e.preventDefault(); };
    el.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => el.removeEventListener("click", eat, { capture: true }), 400);
  }

  /* ---------- tuning dial: drag or tap ---------- */
  const dial = $("dial"), scale = $("scale"), needle = $("needle");
  let drag = null;

  function nearestAt(clientX) {
    const r = scale.getBoundingClientRect();
    const d = dialRange(current.band);
    const f = d.min + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * (d.max - d.min);
    let best = null;
    for (const s of byBand(current.band)) {
      if (!best || Math.abs(s.freq - f) < Math.abs(best.freq - f)) best = s;
    }
    return { best, pct: (f - d.min) / (d.max - d.min) * 100 };
  }

  function preview(s) {
    if (!s) return;
    $("freq").textContent = fmtFreq(s);
    $("call").textContent = s.call;
    $("name").textContent = s.name;
    $("genre").textContent = s.genre;
  }

  dial.addEventListener("pointerdown", e => {
    if (e.button !== undefined && e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, sliding: false, last: null };
  });
  dial.addEventListener("pointermove", e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.sliding) {
      const dx = Math.abs(e.clientX - drag.x), dy = Math.abs(e.clientY - drag.y);
      if (dx < 8 || dx < dy) return;
      drag.sliding = true;
      try { dial.setPointerCapture(e.pointerId); } catch (err) {}
      dial.classList.add("dragging");
    }
    const n = nearestAt(e.clientX);
    needle.style.left = n.pct + "%";
    if (n.best && n.best !== drag.last) {
      drag.last = n.best;
      preview(n.best);
      buzz(8);
    }
    e.preventDefault();
  });
  dial.addEventListener("pointerup", e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    dial.classList.remove("dragging");
    const n = nearestAt(e.clientX);
    if (n.best && n.best !== current) tune(n.best);
    else render();   // put the needle back on the current station
  });
  const dropDrag = () => {
    if (!drag) return;
    drag = null;
    dial.classList.remove("dragging");
    render();
  };
  dial.addEventListener("pointercancel", dropDrag);

  /* ---------- display: swipe to seek ---------- */
  const lcd = $("lcd");
  let lcdStart = null;
  lcd.addEventListener("pointerdown", e => { lcdStart = { x: e.clientX, y: e.clientY }; });
  lcd.addEventListener("pointercancel", () => { lcdStart = null; });
  lcd.addEventListener("pointerup", e => {
    if (!lcdStart) return;
    const dir = swipeOf(lcdStart, e);
    lcdStart = null;
    if (dir) seek(dir);
  });

  /* ---------- presets: swipe to change set A-D ---------- */
  const presetsBox = $("presets");
  let presetStart = null;
  presetsBox.addEventListener("pointerdown", e => { presetStart = { x: e.clientX, y: e.clientY }; }, true);
  presetsBox.addEventListener("pointercancel", () => { presetStart = null; }, true);
  presetsBox.addEventListener("pointerup", e => {
    if (!presetStart) return;
    const dir = swipeOf(presetStart, e);
    presetStart = null;
    if (!dir) return;
    eatNextClick(presetsBox);
    // Change set after the click has been swallowed, while the button the
    // finger started on is still on the page.
    setTimeout(() => {
      setBank(bank() + dir);
      flash("SET " + SETS.at(bank()));
      buzz(15);
    }, 0);
  }, true);
})();
