(() => {
  const setting = "reelScrollerEnabled";
  const player = createPlayer(toggle, resetPlayback);
  const visible = { opacityProperty: true, visibilityProperty: true };
  const loopObserver = new MutationObserver(disableLoop);
  const adObserver = new MutationObserver(updateLabels);
  const labelSelector = "span, small, bdi, strong, div, [aria-label], [title]";
  const labels = new Set();
  let watchingLabels = false;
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

  function focusedReel() {
    if (!onReels()) return null;
    const dialog = [...document.querySelectorAll('[role="dialog"], dialog[open]')]
      .find(element => element.checkVisibility(visible) && element.querySelector("video"));
    const root = dialog ?? document.querySelector("main, [role=main]") ?? document;
    let best = null;
    let score = 0;
    for (const video of root.querySelectorAll("video")) {
      const rect = video.getBoundingClientRect();
      const width = Math.min(innerWidth, rect.right) - Math.max(0, rect.left);
      const height = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
      if (width < Math.min(innerWidth * 0.8, 210) || height < innerHeight * 0.32 ||
          height < Math.min(innerHeight, rect.height) * 0.55 ||
          !video.checkVisibility(visible) || video.closest('[aria-hidden="true"]')) continue;
      const distance = Math.abs(rect.top + rect.height / 2 - innerHeight / 2);
      const weight = width * height / (1 + distance / innerHeight);
      if (weight > score) {
        best = { video, rect };
        score = weight;
      }
    }
    return best;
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
    if (watchingLabels === on) return;
    watchingLabels = on;
    if (on) {
      indexTree(document.body);
      adObserver.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributeFilter: ["aria-label", "title", "hidden", "aria-hidden", "dir"]
      });
    } else {
      adObserver.disconnect();
      labels.clear();
    }
  }

  function inlineProse(label) {
    return [label.previousSibling, label.nextSibling].some(node =>
      node?.nodeType === Node.TEXT_NODE && /[\p{L}\p{N}]/u.test(node.textContent));
  }

  function hasAdLabel({ video, rect }) {
    const dialog = video.closest('[role="dialog"], dialog');
    const excluded = 'p, h1, h2, nav, aside, [role=textbox], [contenteditable=true], [data-testid*="caption" i], [data-testid*="comment" i]';
    for (const label of labels) {
      if (!label.isConnected || !label.checkVisibility(visible) || label.closest(excluded) || inlineProse(label)) continue;
      const badge = directAd(label);
      const accessible = adText(label.getAttribute("aria-label")) || adText(label.getAttribute("title"));
      if (!badge && !accessible && (label.childElementCount > 12 || !adText(label.textContent))) continue;
      const link = label.closest('a, [role=link]');
      if (!badge && (label.closest('ul, [aria-hidden=true]') || (link && !link.matches('a[href*="/ads/"]')))) continue;
      if (badge && link?.matches('a[href="/ad/" i], a[href="/ad" i]')) continue;
      if (!accessible && label.childElementCount && (!adText(label.innerText) ||
          label.querySelector(`${excluded}, a, [role=link]`))) continue;
      if (label.closest('[role="dialog"], dialog') !== dialog) continue;
      const owner = label.closest('article, [role=article]');
      if (owner && !owner.contains(video)) continue;
      const item = label.closest('[role=listitem]');
      if (item && !item.contains(video) && item.querySelector("video")) continue;
      const box = label.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const margin = badge && owner ? 32 : 0;
      if (!box.width || !box.height || x < Math.max(0, rect.left - margin) || x > Math.min(innerWidth, rect.right + margin) ||
          y < Math.max(0, rect.top - margin) || y > Math.min(innerHeight, rect.bottom + margin)) continue;
      if (document.elementsFromPoint(x, y).includes(label) || getComputedStyle(label).pointerEvents === "none") return true;
    }
    return false;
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
    if (player.dragging || (move && move.src === video.currentSrc &&
        (move.path === location.pathname || video.ended))) return;
    const attempt = { src: video.currentSrc, path: location.pathname };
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
      if (current?.video !== video || video.currentSrc !== attempt.src || location.pathname !== attempt.path ||
          Math.abs(current.rect.top - rect.top) > 20) {
        player.status(`${reason}: Reel changed`);
        return;
      }
      if (reason === "Ad label" && !hasAdLabel(current)) {
        move = null;
        player.status("Ad label cleared");
        return;
      }
      const method = methods.shift();
      if (!method) {
        player.status(`${reason}: no Reel change detected`);
        if (reason === "Ad label") attempt.failedAd = true;
        return;
      }
      const [name, run] = method;
      player.status(`${reason}: ${name}`);
      if (run() === false) tryNext();
      else setTimeout(tryNext, 1000);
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
    active?.removeEventListener("timeupdate", player.update);
    active = null;
  }

  function sync() {
    const reel = focusedReel();
    watchLabels(enabled && onReels());
    if (active && active !== reel?.video) release();
    if (!reel) {
      player.hide();
      return;
    }
    if (!active) {
      active = reel.video;
      active.addEventListener("timeupdate", player.update);
      if (enabled) {
        disableLoop();
        playbackTimer = setInterval(samplePlayback, 100);
        loopObserver.observe(active, { attributes: true, attributeFilter: ["loop"] });
        player.status("Watching playback · no ad label detected");
      }
    }
    player.show(active, reel.rect, enabled);
    if (enabled && active.ended) advance(reel, "Video ended");
    else if (enabled && hasAdLabel(reel)) advance(reel, "Ad label");
  }

  function schedule() {
    if (!onReels() || pendingFrame) return;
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
  document.addEventListener("ended", ended, true);
  document.addEventListener("pointerdown", event => {
    if (event.isTrusted) resetPlayback();
  }, true);
  setInterval(sync, 400);
})();
