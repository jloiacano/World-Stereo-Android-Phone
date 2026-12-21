"use strict";

(function () {
  let currentFocus = null;   // control the remote highlight is on
  let lastMove = null;       // { from, to, dir } of the last arrow move

  // 1. Make tuning dial focusable for Left/Right tuning
  const dialEl = $("dial");
  if (dialEl) {
    dialEl.tabIndex = 0;
    dialEl.setAttribute("role", "slider");
    dialEl.setAttribute("aria-label", "Tuning dial");
  }

  // 2. TV Station Picker modal for EDIT PRESETS
  let pickerSlot = -1;
  const pickerDlg = $("tvPickerDlg");
  const pickerList = $("tvPickerList");

  function openTvStationPicker(slotIdx) {
    pickerSlot = slotIdx;
    $("tvPickerTitle").textContent = "Preset " + SETS.at(bank()) + (slotIdx + 1) + " (" + city.city + ")";
    pickerList.innerHTML = "";

    const allStations = [...byBand("FM"), ...byBand("AM")];
    allStations.forEach(st => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn" + (slots().at(slotIdx) === st.call ? " active" : "");
      btn.innerHTML = "<span><b>" + fmtFreq(st) + "</b> " + st.call + "</span><small>" + st.name + "</small>";
      btn.addEventListener("click", () => {
        slots().splice(slotIdx, 1, st.call);
        setLabels().splice(slotIdx, 1, "");
        save();
        pickerDlg.close();
        buildPresets();
        render();
        setTvFocus(document.querySelectorAll("#presets .preset").item(slotIdx));
      });
      pickerList.appendChild(btn);
    });

    pickerDlg.showModal();
    const activeBtn = pickerList.querySelector(".active") || pickerList.querySelector("button");
    setTvFocus(activeBtn);
  }

  $("tvPickerClear").addEventListener("click", () => {
    if (pickerSlot >= 0) {
      slots().splice(pickerSlot, 1, null);
      setLabels().splice(pickerSlot, 1, "");
      save();
      pickerDlg.close();
      buildPresets();
      render();
      setTvFocus(document.querySelectorAll("#presets .preset").item(pickerSlot));
    }
  });
  $("tvPickerClose").addEventListener("click", () => {
    pickerDlg.close();
    if (pickerSlot >= 0) setTvFocus(document.querySelectorAll("#presets .preset").item(pickerSlot));
  });

  // Override buildPresets so editMode opens the TV station picker
  const origBuildPresets = buildPresets;
  window.buildPresets = buildPresets = function () {
    // Tuning, storing or changing set redraws the preset buttons. Keep the
    // remote's highlight on the same slot instead of losing it (which made
    // the next arrow press jump back to the top-left control).
    const oldPresets = Array.from(document.querySelectorAll("#presets .preset"));
    const focusedSlot = oldPresets.indexOf(currentFocus);
    const fromSlot = lastMove ? oldPresets.indexOf(lastMove.from) : -1;
    buildPresetButtons();
    const fresh = document.querySelectorAll("#presets .preset");
    if (fromSlot >= 0 && fresh.item(fromSlot)) lastMove.from = fresh.item(fromSlot);
    if (focusedSlot >= 0 && fresh.item(focusedSlot)) {
      const again = fresh.item(focusedSlot);
      if (lastMove && lastMove.to === currentFocus) lastMove.to = again;
      setTvFocus(again);
    }
  };

  function buildPresetButtons() {
    if (!editMode) {
      origBuildPresets();
      return;
    }
    const box = $("presets");
    box.innerHTML = "";
    $("editPresets").textContent = "DONE";
    $("editPresets").classList.add("lit");
    $("resetPresets").hidden = false;
    $("editHint").textContent = "Select a preset button and press OK to choose its station for Set " + SETS.at(bank()) + ".";

    slots().forEach((call, i) => {
      const s = call ? findCall(call) : null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn preset editing" + (s ? "" : " empty");
      b.innerHTML = '<span class="c"></span><span class="f"></span><span class="t">PICK STATION</span>';
      b.children.item(0).textContent = s ? s.call : "—";
      b.children.item(1).textContent = s ? fmtFreq(s) + " " + s.band : "empty";
      b.addEventListener("click", () => openTvStationPicker(i));
      box.appendChild(b);
    });
  };

  // 3. Notify Android PlaybackService & AudioFocus on state change
  const origRender = render;
  let lastNotified = "";
  window.render = render = function () {
    origRender();
    const active = power && (state === "playing" || state === "buffering" || state === "tuning");
    const label = current.call + " " + fmtFreq(current) + " " + current.band + " · " + current.name;
    const sig = active + "|" + label;
    if (sig !== lastNotified && window.AndroidTV && window.AndroidTV.setPlaybackActive) {
      lastNotified = sig;
      window.AndroidTV.setPlaybackActive(active, label);
    }
  };

  window.tvPowerOff = function () {
    if (power) setPower(false);
  };

    const origSetPower = setPower;
    let lastPowerToggle = 0;
    window.setPower = setPower = function (on) {
      const now = Date.now();
      if (now - lastPowerToggle < 350) return;
      lastPowerToggle = now;
      origSetPower(on);
    };


  // 4. Spatial D-pad focus engine & remote key router
  let volAdjustMode = false;
  let okHoldTimer = null;
  let okLongFired = false;
  let lastBackTime = 0;

  function getFocusableElements() {
    const dlg = document.querySelector("dialog[open]");
    const root = dlg || document;
    // Text boxes count only inside a window (the station editor).
    const sel = "button:not([disabled]):not([hidden]), #knob, #dial" + (dlg ? ", input:not([disabled])" : "");
    return Array.from(root.querySelectorAll(sel))
      .filter(el => {
        if (el.id === "web" || el.id === "fallback") return false;
        // The little station marks inside the tuning dial are mouse targets.
        // On the remote the dial itself takes focus and Left/Right tunes, so
        // the marks would only be 20+ tiny stops in the way of Up/Down.
        if (!dlg && el.closest("#dial") && el.id !== "dial") return false;
        if (!dlg && el.closest("dialog")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
  }

  function setTvFocus(el) {
    if (!el) return;
    if (currentFocus) currentFocus.classList.remove("tv-focus");
    currentFocus = el;
    el.classList.add("tv-focus");
    el.focus({ preventScroll: false });
  }

  function setVolAdjust(on) {
    volAdjustMode = on;
    $("knob").classList.toggle("tv-adjust", on);
    if (on) flash("VOLUME ADJUST");
    else render();
  }

  // Remembers where focus came from, so pressing the opposite arrow goes
  // straight back (e.g. Down from preset 4 to the dial, Up returns to 4).
  const OPPOSITE = { ArrowUp: "ArrowDown", ArrowDown: "ArrowUp", ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };

  // Picks the next control in a direction. Only controls that lie beyond
  // the current one count. Each is scored by the gap between the facing
  // edges plus three times how far it sits off to the side (0 when it is
  // lined up with the current control).
  function findNext(cur, dir, items) {
    const c = cur.getBoundingClientRect();
    const horiz = dir === "ArrowLeft" || dir === "ArrowRight";
    const sign = (dir === "ArrowRight" || dir === "ArrowDown") ? 1 : -1;
    const ccx = c.left + c.width / 2, ccy = c.top + c.height / 2;
    const best = { beam: null, side: null };
    const better = (a, b) => !b || a.score < b.score - 0.5 || (Math.abs(a.score - b.score) <= 0.5 && a.minor < b.minor);

    for (const el of items) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect();
      const gap = horiz
        ? (sign > 0 ? r.left - c.right : c.left - r.right)
        : (sign > 0 ? r.top - c.bottom : c.top - r.bottom);
      const along = horiz ? (r.left + r.width / 2 - ccx) * sign : (r.top + r.height / 2 - ccy) * sign;
      // Behind us, or overlapping more than half way: not in that direction.
      if (along <= 4 || gap < -Math.min(horiz ? c.width : c.height, horiz ? r.width : r.height) / 2) continue;

      const sideGap = horiz
        ? Math.max(0, r.top - c.bottom, c.top - r.bottom)
        : Math.max(0, r.left - c.right, c.left - r.right);
      const cand = {
        el,
        score: Math.max(0, gap) + 3 * sideGap,
        minor: horiz ? Math.abs(r.top + r.height / 2 - ccy) : Math.abs(r.left + r.width / 2 - ccx)
      };
      const slot = sideGap === 0 ? "beam" : "side";
      if (better(cand, best[slot])) best[slot] = cand;
    }
    // Left/Right stay in the row whenever something in the row lies that way.
    // Up/Down may step to a near control in the next column over.
    const sideOk = best.side && (!best.beam || (!horiz && best.side.score < best.beam.score * 0.5));
    if (sideOk) return best.side.el;
    return best.beam ? best.beam.el : null;
  }

  function moveFocusSpatial(dir) {
    const items = getFocusableElements();
    if (!items.length) return;
    if (!currentFocus || !items.includes(currentFocus)) {
      setTvFocus(items.at(0));
      return;
    }

    let next = null;
    if (lastMove && lastMove.to === currentFocus && OPPOSITE[lastMove.dir] === dir && items.includes(lastMove.from)) {
      next = lastMove.from;
    } else {
      next = findNext(currentFocus, dir, items);
    }
    if (!next) return;
    const from = currentFocus;
    setTvFocus(next);
    lastMove = { from, to: next, dir };
  }

  window.tvFindNext = findNext;
  window.tvFocusables = getFocusableElements;

  // When a dialog opens, highlight its current choice. When it closes, put
  // the highlight back on the control that opened it (e.g. the city button)
  // instead of jumping to the power button.
  let beforeDialog = null;
  const observer = new MutationObserver(() => {
    if (document.querySelector("dialog[open]") && currentFocus && !currentFocus.closest("dialog")) {
      beforeDialog = currentFocus;
    }
    setTimeout(() => {
      const dlg = document.querySelector("dialog[open]");
      if (dlg) {
        const target = dlg.querySelector(".active, [autofocus], button");
        if (target) setTvFocus(target);
      } else {
        const items = getFocusableElements();
        if (!currentFocus || !items.includes(currentFocus)) {
          setTvFocus(items.includes(beforeDialog) ? beforeDialog : ($("power") || items.at(0)));
        }
        beforeDialog = null;
      }
    }, 30);
  });
  observer.observe(document.body, { attributes: true, subtree: true, attributeFilter: ["open"] });

  window.tvHandleKey = function (key, action, repeat) {
    const dlg = document.querySelector("dialog[open]");

    if (key === "Enter") {
      if (action === "down" && repeat === 0) {
        okLongFired = false;
        const presets = Array.from(document.querySelectorAll("#presets .preset"));
        const presetIdx = presets.indexOf(currentFocus);
        if (!dlg && !editMode && !volAdjustMode && presetIdx >= 0) {
          okHoldTimer = setTimeout(() => {
            okLongFired = true;
            storePreset(presetIdx);
          }, 950);
        }
      } else if (action === "up") {
        clearTimeout(okHoldTimer);
        if (okLongFired) {
          okLongFired = false;
          return;
        }
        if (volAdjustMode) {
          setVolAdjust(false);
          return;
        }
        if (currentFocus) {
          if (currentFocus.id === "knob") {
            setVolAdjust(true);
          } else if (currentFocus.id === "dial") {
            seek(1);
          } else if (currentFocus instanceof HTMLInputElement) {
            // OK on a text box brings up the TV's on-screen keyboard.
            currentFocus.focus();
            if (window.AndroidTV && window.AndroidTV.showKeyboard) window.AndroidTV.showKeyboard();
          } else if (currentFocus.id === "power") {
            setPower(!power);
          } else {
            currentFocus.click();
          }
        }
      }
      return;
    }

    if (action !== "down") return;

    // Remote number keys 1-6 are sent here instead of to the page; type
    // them into a text box that has focus (0, 7, 8 and 9 reach it directly).
    const typing = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    if (dlg && typing && key >= "1" && key <= "6" && key.length === 1) {
      typing.setRangeText(key, typing.selectionStart, typing.selectionEnd, "end");
      typing.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }

    if (volAdjustMode) {
      if (key === "ArrowUp" || key === "ArrowRight") setVolume(volume + 4);
      else if (key === "ArrowDown" || key === "ArrowLeft") setVolume(volume - 4);
      else if (key === "Back") setVolAdjust(false);
      return;
    }

    if (!dlg && currentFocus && currentFocus.id === "dial") {
      if (key === "ArrowRight") { seek(1); return; }
      if (key === "ArrowLeft") { seek(-1); return; }
    }

    // Up from the tuning dial goes to the volume knob: the left-hand
    // controls are used far more than the seek/band/mute column.
    if (!dlg && key === "ArrowUp" && currentFocus && currentFocus.id === "dial") {
      const from = currentFocus;
      setTvFocus($("knob"));
      lastMove = { from, to: currentFocus, dir: key };
      return;
    }

    // Left from the first preset / Right from the last one wraps into the
    // previous / next preset set (A-B-C-D, looping).
    if (!dlg && (key === "ArrowLeft" || key === "ArrowRight") && currentFocus) {
      const presetsNow = Array.from(document.querySelectorAll("#presets .preset"));
      const idx = presetsNow.indexOf(currentFocus);
      const last = presetsNow.length - 1;
      if ((key === "ArrowRight" && idx === last) || (key === "ArrowLeft" && idx === 0)) {
        setBank(bank() + (key === "ArrowRight" ? 1 : -1));
        const fresh = document.querySelectorAll("#presets .preset");
        setTvFocus(fresh.item(key === "ArrowRight" ? 0 : fresh.length - 1));
        lastMove = null;
        flash("SET " + SETS.at(bank()));
        return;
      }
    }

    if (key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight") {
      moveFocusSpatial(key);
      return;
    }

    if (key === "Back") {
      if (dlg) {
        dlg.close();
        return;
      }
      if (editMode) {
        toggleEdit();
        setTvFocus($("editPresets"));
        return;
      }
      const now = Date.now();
      if (now - lastBackTime < 2000) {
        setPower(false);
        if (window.AndroidTV && window.AndroidTV.exitApp) window.AndroidTV.exitApp();
      } else {
        lastBackTime = now;
        flash("PRESS BACK AGAIN TO EXIT");
      }
      return;
    }

    if (key === "PlayPause") setPower(!power);
    else if (key === "Stop") setPower(false);
    else if (key === "Next") seek(1);
    else if (key === "Prev") seek(-1);
    else if (key >= "1" && key <= "6" && !dlg) recallPreset(Number(key) - 1);
  };

  // Desktop browser testing shortcuts (Arrows, Enter, Escape, and classic letter keys)
  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target instanceof HTMLInputElement) return;
    const k = e.key;
    if (k === "ArrowUp" || k === "ArrowDown" || k === "ArrowLeft" || k === "ArrowRight" || k === "Enter" || k === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.tvHandleKey(k === "Escape" ? "Back" : k, "down", e.repeat ? 1 : 0);
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    if (k === " ") { e.preventDefault(); setPower(!power); }
    else if (k >= "1" && k <= "6") recallPreset(Number(k) - 1);
    else if (k === "s" || k === "S") setBank(bank() + 1);
else if (k === "c" || k === "C") { e.preventDefault(); openCities(); }
else if (k === "[") stepCity(-1);
else if (k === "]") stepCity(1);
else if (k === "b" || k === "B") switchBand();
else if (k === "e" || k === "E") toggleEdit();
else if (k === "d" || k === "D") openDiag();
else if (k === "t" || k === "T") stepTheme();
else if (k === "m" || k === "M") toggleMute();
else if (k === "h" || k === "H" || k === "?") toggleHelp();
}, true);
document.addEventListener("keyup", e => {
if (e.target instanceof HTMLInputElement) return;
if (e.key === "Enter" || e.key === "Escape") {
e.preventDefault();
e.stopImmediatePropagation();
window.tvHandleKey(e.key === "Escape" ? "Back" : "Enter", "up", 0);
}
}, true);
// 5. Auto-power on and resume last station on TV launch
window.addEventListener("load", () => {
setTvFocus($("power"));
setTimeout(() => setPower(true), 250);
});
})();
