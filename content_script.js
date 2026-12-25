(() => {
  const setting = "reelScrollerEnabled";
  const player = createPlayer(toggle, resetPlayback, () => {
    if (trace) trace.checkedAt = -Infinity;
    sync();
  });
  const visible = { opacityProperty: true, visibilityProperty: true };
  const started = new WeakMap();
  const loopObserver = new MutationObserver(disableLoop);
  const adObserver = new MutationObserver(updateLabels);
  const labelSelector = "span, small, bdi, strong, div, [aria-label], [title]";
  const labels = new Set();
  let labelRoot = null;
  const recent = [];
  let trace;
  let traceSource;
  let tracePath;
  let enabled = false;
  let active = null;
  let restoreLoop = false;
  let tail = null;
  let move = null;
  let playbackTimer;
  let pendingFrame = 0;

  function onReels() {
    return !document.hidden && /^\/reels?(?:\/|$)/.test(location.pathname);
  }

  function focusedVideo() {
    if (document.hidden) return null;
    for (const dialog of [...document.querySelectorAll('[role="dialog"], dialog[open]')].reverse()) {
      if (!dialog.checkVisibility(visible) || dialog.closest('[aria-hidden="true"]')) continue;
      const rect = dialog.getBoundingClientRect();
      if (rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight &&
          rect.width && rect.height) return bestVideo(dialog);
    }
    return bestVideo(onReels() ? document.querySelector("main, [role=main]") ?? document : document);
  }

  function focusedReel() {
    const selected = onReels() && focusedVideo();
    return selected?.reel ? selected : null;
  }

  function visibleRect(video, { left, top, right, bottom }) {
    left = Math.max(0, left);
    top = Math.max(0, top);
    right = Math.min(innerWidth, right);
    bottom = Math.min(innerHeight, bottom);
    for (let node = video.parentElement; node && right > left && bottom > top; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const box = node.getBoundingClientRect();
      if (style.overflowX !== "visible") {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (style.overflowY !== "visible") {
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    }
    return new DOMRect(left, top, right - left, bottom - top);
  }

  function bestVideo(root) {
    let best = null;
    const reels = onReels();
    for (const video of root.querySelectorAll("video")) {
      const box = video.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth ||
          !video.checkVisibility(visible) || video.closest('[aria-hidden="true"]')) continue;
      const rect = visibleRect(video, box);
      const { width, height } = rect;
      if (width < 100 || height < 54 || width < Math.min(innerWidth, box.width) * 0.5 ||
          height < Math.min(innerHeight, box.height) * 0.55) continue;
      const reel = reels && width >= Math.min(innerWidth * 0.8, 210) && height >= innerHeight * 0.32;
      const playing = !video.paused && !video.ended && video.readyState >= 2;
      const distance = Math.abs(rect.top + rect.height / 2 - innerHeight / 2);
      const weight = width * height / (1 + distance / innerHeight);
      const priority = reel ? 2 : playing ? 1 : 0;
      if (!best || priority > best.priority || (priority === best.priority && weight > best.weight)) {
        best = { video, rect: reel ? box : rect, reel, playing, priority, weight };
      }
    }
    return best;
  }

  function unmuteControl(video, rect) {
    const owner = 'article, [role=article], [role=listitem], [role=dialog], dialog';
    const item = video.closest(owner);
    let match = null;
    for (const button of (item ?? document).querySelectorAll('button, [role=button]')) {
      const label = button.getAttribute("aria-label") || button.querySelector("svg[aria-label]")?.getAttribute("aria-label") ||
        button.querySelector("svg title")?.textContent || button.title;
      if (!/^(?:unmute(?: (?:video|audio))?|(?:audio|video) (?:is )?muted|sound (?:is )?off|turn (?:sound|audio) on|tap to unmute)$/i.test(label?.trim())) continue;
      if (!(button instanceof HTMLElement) || button.closest(owner) !== item ||
          button.closest('a, form, nav, aside, [role=menu], [disabled], [aria-disabled=true], [aria-hidden=true]') ||
          !button.checkVisibility(visible)) continue;
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (!box.width || !box.height || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom ||
          !button.contains(document.elementFromPoint(x, y))) continue;
      let group = button.parentElement;
      while (group && !group.contains(video)) {
        if (group.querySelector("video")) break;
        group = group.parentElement;
      }
      if (!group?.contains(video) || group.matches("body, html") || group.querySelectorAll("video").length !== 1) continue;
      if (match) return null;
      match = button;
    }
    return match;
  }

  function startSound({ video, rect, playing }) {
    if (!playing) return;
    const previous = started.get(video);
    const src = video.currentSrc;
    if (previous?.src === src && previous.done) return;
    const allowed = !navigator.getAutoplayPolicy || navigator.getAutoplayPolicy(video) === "allowed";
    const button = video.muted && allowed && unmuteControl(video, rect);
    if (video.muted && allowed && !button && previous?.src !== src) {
      started.set(video, { src, done: false });
      return;
    }
    started.set(video, { src, done: true });
    if (button) button.click();
    else if (video.muted && allowed) video.muted = false;
  }

  function adText(value) {
    if (!value || value.length > 64) return false;
    const text = value.replace(/[\s\u200b-\u200f\u2060\ufeff]/g, "");
    return /^[·•|]*(ad|sponsored|advertisement|paidpromotion|aboutthisad|adchoices)[·•|]*$/i.test(text);
  }

  function directAd(label) {
    return label.matches("span[dir=auto]") && !label.childElementCount && label.textContent.trim() === "Ad";
  }

  function indexLabel(label) {
    if (directAd(label) || adText(label.getAttribute("aria-label")) || adText(label.getAttribute("title")) ||
        (label.childElementCount <= 12 && adText(label.textContent))) labels.add(label);
    else labels.delete(label);
  }

  function indexTree(root) {
    if (root.matches(labelSelector)) indexLabel(root);
    for (const label of root.querySelectorAll(labelSelector)) indexLabel(label);
  }

  function updateLabels(records) {
    const changed = new Set();
    for (const { target, addedNodes } of records) {
      for (const node of addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE && node.isConnected) indexTree(node);
      }
      let parent = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      for (let i = 0; parent && i < 3; i++, parent = parent.parentElement) changed.add(parent);
    }
    for (const node of changed) {
      if (node.matches(labelSelector) || labels.has(node)) indexLabel(node);
    }
    for (const label of labels) {
      if (!label.isConnected) labels.delete(label);
    }
    if (labels.size) schedule();
  }

  function watchLabels(on) {
    const root = on ? document.body : null;
    if (labelRoot === root) return;
    labelRoot = root;
    adObserver.disconnect();
    labels.clear();
    if (root) {
      indexTree(root);
      adObserver.observe(root, {
        childList: true, subtree: true, characterData: true,
        attributeFilter: ["aria-label", "title", "hidden", "aria-hidden", "dir", "role"]
      });
    }
  }

  function inlineProse(label) {
    return [label.previousSibling, label.nextSibling].some(node =>
      node?.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(node.textContent));
  }

  function besideActiveReel(label, video, rect, x) {
    let overlay = false;
    for (let node = label; node && !node.matches("main, [role=main], body"); node = node.parentElement) {
      if (node.contains(video)) {
        if (node.querySelectorAll("video").length === 1) return true;
        break;
      }
      if (node.querySelector("video")) return false;
      const position = getComputedStyle(node).position;
      if (position === "fixed" || position === "absolute") overlay = true;
    }
    const gap = Math.max(rect.left - x, x - rect.right);
    return overlay && gap <= rect.width;
  }

  function labelCheck(label, { video, rect }, badge) {
    const dialog = video.closest('[role="dialog"], dialog');
    const excluded = 'p, h1, h2, nav, aside, [role=textbox], [contenteditable=true], [data-testid*="caption" i], [data-testid*="comment" i]';
    const owner = label.closest('article, [role=article]');
    const item = label.closest('[role=listitem]');
    if (label.closest('[role="dialog"], dialog') !== dialog) return "other dialog";
    if ((owner && !owner.contains(video)) || (item && !item.contains(video) && item.querySelector("video"))) return "other Reel";
    if (!label.checkVisibility(visible)) return "hidden";
    if (label.closest("p, h1, h2")) return "paragraph or heading";
    if (label.closest('nav, aside, [role=navigation], [role=complementary], [data-testid*="sidebar" i]')) return "navigation or sidebar";
    if (label.closest(excluded)) return "caption, comment or editor";
    if (inlineProse(label)) return "adjacent text";
    const accessible = adText(label.getAttribute("aria-label")) || adText(label.getAttribute("title"));
    if (!badge && !accessible && (label.childElementCount > 12 || !adText(label.textContent))) return "text changed";
    const link = label.closest('a, [role=link]');
    if (!badge && (label.closest('ul, [aria-hidden=true]') || (link && !link.matches('a[href*="/ads/"]')))) return "list or link";
    if (badge && link?.matches('a[href="/ad/" i], a[href="/ad" i]')) return "profile link";
    if (!accessible && label.childElementCount && (!adText(label.innerText) ||
        label.querySelector(`${excluded}, a, [role=link]`))) return "nested text";
    const box = label.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const margin = badge && owner ? 32 : 0;
    if (!box.width || !box.height) return "empty box";
    if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) return "offscreen";
    if (y < rect.top - margin || y > rect.bottom + margin) return "outside video height";
    if ((x < rect.left || x > rect.right) && !(badge && besideActiveReel(label, video, rect, x))) {
      return "outside active Reel row";
    }
    if (!document.elementsFromPoint(x, y).includes(label) && getComputedStyle(label).pointerEvents !== "none") return "clipped";
    return null;
  }

  function inspectLabels(reel) {
    const reasons = new Set();
    let accepted = false;
    let matched = false;
    let cached = 0;
    for (const label of labels) {
      if (label.isConnected && directAd(label)) cached++;
    }
    if (trace && (trace.cached !== cached || performance.now() - trace.checkedAt >= 1000)) {
      let found = 0;
      for (const span of document.querySelectorAll("span[dir=auto]")) {
        if (!directAd(span)) continue;
        found++;
        if (!labels.has(span)) {
          labels.add(span);
          trace.repaired = true;
        }
      }
      trace.lastCheck = `Exact Ad · direct ${found}, indexed ${cached}${trace.repaired ? " · cache repaired" : ""}`;
      trace.cached = found;
      trace.checkedAt = performance.now();
    }
    for (const label of labels) {
      if (!label.isConnected) continue;
      const badge = directAd(label);
      const reason = reel ? labelCheck(label, reel, badge) : "no active video";
      if (!reason) matched = true;
      if (badge) {
        if (!reason) accepted = true;
        else reasons.add(reason);
      }
    }
    const exact = accepted ? "accepted on active Reel" : reasons.size ? `rejected: ${[...reasons].join(", ")}` : "not found";
    return { matched, detail: `Ad span: ${exact}${matched && !accepted ? " · other label accepted" : ""}` };
  }

  function renderTrace() {
    const rows = [trace, ...recent].filter(Boolean).map((row, i) =>
      `${i ? `Previous ${i}` : "Now"} · ${row.selection}\n${row.check ? row.check + "\n" : ""}${row.detail}\n${row.action}`);
    player.diagnostics(rows.join("\n\n"));
  }

  function startTrace(reel) {
    if (trace) {
      if (move?.pending) trace.action += reel ? " → Reel changed" : " → lost focus";
      recent.unshift(trace);
      recent.length = Math.min(3, recent.length);
    }
    traceSource = reel?.video.currentSrc;
    tracePath = location.pathname;
    trace = {
      selection: !reel ? "no eligible video" : reel.video.closest('[role="dialog"], dialog') ? "dialog video" : "feed video",
      detail: "Auto off",
      action: "No navigation attempted"
    };
  }

  function nextControl({ video, rect }) {
    const dialog = video.closest('[role="dialog"], dialog');
    const controls = document.querySelectorAll('button, [role="button"]');
    for (const control of controls) {
      if (control.closest('form, nav, [aria-hidden=true], [aria-disabled=true], [disabled]') ||
          control.closest('[role="dialog"], dialog') !== dialog || !control.checkVisibility(visible)) continue;
      const name = control.getAttribute("aria-label") || control.querySelector("svg[aria-label]")?.getAttribute("aria-label") ||
        control.querySelector("svg title")?.textContent || control.title || control.textContent;
      const label = name.trim();
      const explicit = /^(?:(?:go to |play )?next reel|scroll to next reel)$/i.test(label);
      if (!explicit && !/^(next|down|down arrow|arrow down|down chevron|scroll down)$/i.test(label)) continue;
      const box = control.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const article = control.closest('article, [role=article]');
      if (!explicit && (x < rect.right - 48 || y < rect.top || y > rect.bottom ||
          control.closest('[aria-roledescription=carousel], aside, [role=complementary]') ||
          (article && !article.contains(video)))) continue;
      if (control.contains(document.elementFromPoint(x, y))) return control;
    }
    return null;
  }

  function scrollFeed({ video, rect }) {
    let scroller = video.parentElement;
    while (scroller && scroller !== document.scrollingElement) {
      if (/(auto|scroll|hidden)/.test(getComputedStyle(scroller).overflowY) &&
          scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > rect.height / 2) break;
      scroller = scroller.parentElement;
    }
    scroller ??= document.scrollingElement;
    if (scroller.scrollHeight <= scroller.clientHeight + scroller.scrollTop + 1) return false;
    let distance = Infinity;
    for (const next of scroller.querySelectorAll("video")) {
      const box = next.getBoundingClientRect();
      if (box.top >= rect.bottom - 2 && box.left < rect.right && box.right > rect.left &&
          box.width >= rect.width * 0.7 && next.checkVisibility(visible)) {
        distance = Math.min(distance, box.top - rect.top);
      }
    }
    scroller.scrollBy({
      top: distance <= scroller.clientHeight * 1.2 ? distance : scroller.clientHeight,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
    return true;
  }

  function advance(reel, reason) {
    const { video, rect } = reel;
    if (player.dragging) {
      trace.action = `${reason}: blocked by seek`;
      return;
    }
    if (move && move.src === video.currentSrc && (move.path === location.pathname || video.ended)) {
      if (reason === "Ad label" && move.reason !== reason) trace.action = "Ad blocked by prior navigation";
      return;
    }
    const attempt = { src: video.currentSrc, path: location.pathname, reason, pending: true };
    const actions = [];
    const row = trace;
    function note(message, done = false) {
      actions.push(message);
      row.action = `${reason}: ${actions.join(" → ")}`;
      attempt.pending = !done;
      player.status(`${reason}: ${message}`);
      renderTrace();
    }
    move = attempt;
    const control = nextControl(reel);
    const methods = [];
    if (control) methods.push(["Next control", () => control.click()]);
    methods.push(["feed scroll", () => scrollFeed(reel)]);
    methods.push(["ArrowDown", () => {
      if (document.activeElement?.isContentEditable ||
          document.activeElement?.matches("input, textarea, select, [role=textbox], [role=combobox], [role=searchbox]")) return false;
      video.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true, cancelable: true
      }));
    }]);
    if (reason === "Ad label") {
      methods.push(["retry Next control", () => {
        const next = nextControl(reel);
        if (!next) return false;
        next.click();
      }]);
    }
    function tryNext() {
      if (move !== attempt || !enabled || player.dragging) return;
      const current = focusedReel();
      if (current?.video !== video || video.currentSrc !== attempt.src || location.pathname !== attempt.path) {
        note(current ? "Reel changed" : "lost focus", true);
        return;
      }
      if (reason !== "Ad label" && Math.abs(current.rect.top - rect.top) > 20) {
        note("feed moved", true);
        return;
      }
      if (reason === "Ad label" && !inspectLabels(current).matched) {
        move = null;
        note("label cleared", true);
        return;
      }
      const method = methods.shift();
      if (!method) {
        note("no Reel change detected", true);
        if (reason === "Ad label") attempt.failedAd = true;
        return;
      }
      const [name, run] = method;
      if (run() === false) {
        note(`${name} unavailable`);
        tryNext();
      } else {
        note(name);
        setTimeout(tryNext, 1000);
      }
    }
    tryNext();
  }

  function resetPlayback() {
    tail = null;
    move = null;
  }

  function samplePlayback() {
    if (!enabled || !active || player.dragging || !onReels()) return;
    const { duration, currentTime, currentSrc, paused, seeking } = active;
    if (!Number.isFinite(duration) || duration <= 0) return;
    if (tail && tail.src === currentSrc && tail.path === location.pathname &&
        performance.now() - tail.at < 1500 && currentTime < Math.min(0.6, duration * 0.25)) {
      tail = null;
      const reel = focusedReel();
      if (reel?.video === active) advance(reel, "Replay detected");
    } else if (!paused && !seeking && duration - currentTime <= Math.min(0.8, duration * 0.3)) {
      tail = { src: currentSrc, path: location.pathname, at: performance.now() };
      if (!move) player.status("Watching end of Reel");
    } else if (!seeking && !paused) {
      tail = null;
    }
  }

  function ended(event) {
    if (!enabled || active !== event.target || !event.isTrusted) return;
    if (move?.failedAd) move = null;
    const reel = focusedReel();
    if (reel?.video === active) advance(reel, "Video ended");
  }

  function disableLoop() {
    if (active?.loop && enabled) {
      restoreLoop = true;
      active.loop = false;
    }
  }

  function release() {
    clearInterval(playbackTimer);
    resetPlayback();
    loopObserver.disconnect();
    if (restoreLoop) active.loop = true;
    restoreLoop = false;
    active = null;
  }

  function sync() {
    const selected = focusedVideo();
    const reel = selected?.reel ? selected : null;
    watchLabels(enabled && onReels());
    if (onReels() && (!trace || active !== (reel?.video ?? null) || traceSource !== reel?.video.currentSrc ||
        tracePath !== location.pathname)) startTrace(reel);
    const inspection = enabled && onReels() ? inspectLabels(reel) : null;
    if (trace && inspection && (!trace.detected || inspection.matched)) {
      trace.check = trace.lastCheck;
      trace.detail = inspection.detail;
      trace.detected = inspection.matched;
      if (trace.cached && !inspection.matched) trace.rejection = trace.detail;
      if (!trace.cached && !inspection.matched && trace.rejection) trace.detail += `\nLast ${trace.rejection}`;
    }
    if (active && active !== reel?.video) release();
    if (!selected) {
      player.hide();
      return;
    }
    const { video } = selected;
    startSound(selected);
    player.show(video, selected.rect, reel ? enabled : null);
    if (!reel) return;
    if (!active) {
      active = reel.video;
      if (enabled) {
        disableLoop();
        playbackTimer = setInterval(samplePlayback, 100);
        loopObserver.observe(active, { attributes: true, attributeFilter: ["loop"] });
        player.status("Watching playback");
      }
    }
    if (enabled && active.ended) advance(reel, "Video ended");
    else if (inspection?.matched) advance(reel, "Ad label");
    renderTrace();
  }

  function schedule() {
    if (document.hidden || pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = 0;
      sync();
    });
  }

  function setEnabled(value) {
    release();
    enabled = value !== false;
    player.status(enabled ? "Watching playback" : "Auto off");
    sync();
  }

  function toggle() {
    browser.storage.local.set({ [setting]: !enabled });
  }

  window.addEventListener("keydown", event => {
    if (event.code !== "Digit8" || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey ||
        event.repeat || event.isComposing || event.defaultPrevented || !active || !onReels() ||
        event.composedPath().some(node => node.isContentEditable ||
          node.matches?.("input, textarea, select, [role=textbox], [role=combobox], [role=searchbox]"))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    toggle();
  }, true);

  browser.storage.local.onChanged.addListener(changes => {
    if (changes[setting]) setEnabled(changes[setting].newValue);
  });
  browser.storage.local.get(setting).then(values => setEnabled(values[setting]));
  window.addEventListener("scroll", schedule, true);
  window.addEventListener("resize", schedule);
  window.addEventListener("popstate", sync);
  document.addEventListener("visibilitychange", sync);
  document.addEventListener("loadedmetadata", schedule, true);
  document.addEventListener("playing", schedule, true);
  document.addEventListener("emptied", event => started.delete(event.target), true);
  document.addEventListener("ended", ended, true);
  document.addEventListener("pointerdown", event => {
    if (event.isTrusted && !player.owns(event.target)) {
      if (move?.pending) trace.action += " → user input";
      resetPlayback();
    }
  }, true);
  setInterval(sync, 400);
})();
