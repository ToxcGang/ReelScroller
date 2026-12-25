function createPlayer(toggle, onSeek, inspect) {
  const host = document.createElement("div");
  host.id = "reel-scroller-player";
  host.style.cssText = "all: initial !important; position: fixed !important; z-index: 2147483646 !important; pointer-events: none !important";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    .dock {
      --brand: linear-gradient(110deg, #ffb542, #ff3169 48%, #bd49ff);
      display: flex; align-items: center; gap: 10px;
      padding: 4px 12px 4px 4px; border-radius: 24px;
      background: rgb(15 14 20 / 82%); backdrop-filter: blur(14px);
      box-shadow: 0 2px 10px #0003, inset 0 0 0 1px #ffffff24;
      font: 600 12px/1 system-ui, sans-serif; color: white;
      pointer-events: auto; direction: ltr; opacity: .8;
      transition: opacity .15s;
    }
    .dock:hover, .dock:focus-within { opacity: 1 }
    .seek { padding: 0 10px }
    button[hidden], .compact span { display: none }
    button {
      display: flex; align-items: center; gap: 6px; height: 30px;
      padding: 0 10px; color: inherit; font: inherit; cursor: pointer;
      background: #ffffff12; border: 0; border-radius: 20px;
    }
    button:hover { background: #ffffff26 }
    button::before {
      content: ""; width: 24px; height: 14px; border-radius: 8px;
      background: radial-gradient(circle at 7px 50%, white 4.5px, transparent 5px), #777680;
    }
    button[aria-checked=true]::before {
      background: radial-gradient(circle at 17px 50%, white 4.5px, transparent 5px), var(--brand);
    }
    input {
      appearance: none; flex: 1; min-width: 0; margin: 0;
      height: 28px; cursor: pointer; background: transparent; touch-action: none;
    }
    input::-moz-range-track { height: 4px; border-radius: 4px; background: #ffffff45 }
    input::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--brand) }
    input::-moz-range-thumb {
      width: 10px; height: 10px; border: none; background: white;
      border-radius: 50%; box-shadow: 0 1px 4px #0005;
    }
    input:disabled { opacity: .35; cursor: default }
    :focus-visible { outline: 2px solid white; outline-offset: 2px }
    span { font-variant-numeric: tabular-nums; white-space: nowrap; font-size: 11px }
    pre {
      position: absolute; bottom: 42px; left: 0; width: 100%; box-sizing: border-box;
      max-height: min(60vh, 360px); overflow: auto; padding: 14px 16px;
      background: #17161df7; color: white; border: 1px solid #ffffff26;
      border-radius: 16px; font: 12px/1.5 system-ui, sans-serif;
      pointer-events: auto; user-select: text; white-space: pre-wrap; direction: ltr;
    }
    pre::first-line { font-weight: bold; color: #ffadcb }
  `;
  const dock = document.createElement("div");
  dock.className = "dock";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Auto";
  const hint = "Auto-advance and skip ads (Ctrl+Shift+8) · Right-click Auto for diagnostics";
  button.title = hint;
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", "Auto-advance and skip ads");
  button.setAttribute("aria-keyshortcuts", "Control+Shift+8");
  button.onclick = toggle;
  const report = document.createElement("pre");
  report.hidden = true;
  report.setAttribute("aria-label", "Reel Scroller diagnostics");
  button.oncontextmenu = event => {
    event.preventDefault();
    event.stopPropagation();
    report.hidden = !report.hidden;
    if (!report.hidden) inspect();
  };
  const range = document.createElement("input");
  range.type = "range";
  range.step = "0.1";
  range.setAttribute("aria-label", "Seek video");
  const clock = document.createElement("span");
  dock.append(button, range, clock);
  root.append(style, dock, report);
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "keydown", "keyup"]) {
    dock.addEventListener(type, event => event.stopPropagation());
  }

  let video;
  let dragging = false;
  function time(seconds) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  }

  function update() {
    const duration = video.duration;
    range.disabled = !Number.isFinite(duration) || duration <= 0;
    range.max = range.disabled ? 1 : duration;
    if (!dragging) range.value = video.currentTime;
    clock.textContent = range.disabled ? "–:––" : `${time(video.currentTime)} / ${time(duration)}`;
    range.setAttribute("aria-valuetext", clock.textContent);
  }

  range.onpointerdown = event => {
    range.setPointerCapture(event.pointerId);
    dragging = true;
  };
  range.onlostpointercapture = () => { dragging = false; };
  range.oninput = () => {
    if (!video || range.disabled) return;
    onSeek();
    video.currentTime = Math.min(range.valueAsNumber, Math.max(0, video.duration - 0.05));
    update();
  };

  return {
    diagnostics(text) {
      const summary = `Reel Scroller · Local diagnostics\n${text}\n\nRight-click Auto to close`;
      if (report.textContent !== summary) report.textContent = summary;
    },
    owns(target) { return target === host; },
    status(message) {
      button.title = `${hint}\n${message}`;
    },
    get dragging() { return dragging; },
    show(target, rect, enabled) {
      if (target !== video) {
        video?.removeEventListener("timeupdate", update);
        target.addEventListener("timeupdate", update);
        dragging = false;
      }
      video = target;
      button.hidden = enabled === null;
      dock.classList.toggle("seek", button.hidden);
      if (button.hidden) report.hidden = true;
      button.setAttribute("aria-checked", String(enabled));
      const left = Math.max(0, rect.left);
      const right = Math.min(innerWidth, rect.right);
      const width = Math.min(370, button.hidden ? (right - left) * 0.7 : right - left - 24);
      dock.classList.toggle("compact", width < 240);
      const bottom = Math.min(innerHeight, rect.bottom);
      host.style.setProperty("width", `${width}px`, "important");
      host.style.setProperty("left", `${(left + right - width) / 2}px`, "important");
      const inset = button.hidden && location.pathname.startsWith("/stories/") ? 100 : 50;
      host.style.setProperty("top", `${Math.max(rect.top, bottom - inset)}px`, "important");
      const parent = video.closest("dialog[open]") ?? document.body;
      if (host.parentNode !== parent) parent.append(host);
      update();
    },
    hide() {
      video?.removeEventListener("timeupdate", update);
      host.remove();
      video = null;
      dragging = false;
    }
  };
}
