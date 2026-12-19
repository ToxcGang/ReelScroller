(() => {
  const setting = "reelScrollerEnabled";
  const player = createPlayer(toggle);
  const visible = { opacityProperty: true, visibilityProperty: true };
  const loopObserver = new MutationObserver(disableLoop);
  let enabled = false;
  let active = null;
  let restoreLoop = false;
  let lastMove = -Infinity;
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

  function hasAdLabel({ video, rect }) {
    let card = video;
    while (card.parentElement && !card.matches('article, [role="article"]')) {
      const parent = card.parentElement;
      if (parent.matches("body, main, [role=main]") || parent.querySelectorAll("video").length !== 1) break;
      card = parent;
    }
    for (const label of card.querySelectorAll("span, small, [aria-label]")) {
      if (label.childElementCount || label.closest('a, p, h1, h2, ul, [role=link], [role=textbox], [aria-hidden=true], [contenteditable=true], [data-testid*="caption" i], [data-testid*="comment" i]')) continue;
      const text = label.textContent.trim() || label.getAttribute("aria-label") || "";
      if (!/^(ad|sponsored|advertisement|paid promotion)$/i.test(text) || !label.checkVisibility(visible)) continue;
      const box = label.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      if (box.width && box.height && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom &&
          document.elementsFromPoint(x, y).includes(label)) return true;
    }
    return false;
  }

  function advance({ video, rect }) {
    if (player.dragging || performance.now() - lastMove < 700) return;
    let scroller = video.parentElement;
    while (scroller && scroller !== document.scrollingElement) {
      if (/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) &&
          scroller.scrollHeight > scroller.clientHeight + 1) break;
      scroller = scroller.parentElement;
    }
    scroller ??= document.scrollingElement;
    let distance = Infinity;
    for (const next of scroller.querySelectorAll("video")) {
      const box = next.getBoundingClientRect();
      if (box.top >= rect.bottom - 2 && box.left < rect.right && box.right > rect.left &&
          box.width >= rect.width * 0.7 && next.checkVisibility(visible)) {
        distance = Math.min(distance, box.top - rect.top);
      }
    }
    lastMove = performance.now();
    scroller.scrollBy({
      top: distance <= scroller.clientHeight * 1.2 ? distance : scroller.clientHeight,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"
    });
  }

  function ended(event) {
    if (!enabled || active !== event.target || !active.ended || active.seeking) return;
    const reel = focusedReel();
    if (reel?.video === active) advance(reel);
  }

  function disableLoop() {
    if (active?.loop && enabled) {
      restoreLoop = true;
      active.loop = false;
    }
  }

  function release() {
    loopObserver.disconnect();
    if (restoreLoop) active.loop = true;
    restoreLoop = false;
    active?.removeEventListener("ended", ended);
    active?.removeEventListener("timeupdate", player.update);
    active = null;
  }

  function sync() {
    const reel = focusedReel();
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
        loopObserver.observe(active, { attributes: true, attributeFilter: ["loop"] });
        active.addEventListener("ended", ended);
      }
    }
    player.show(active, reel.rect, enabled);
    if (enabled && (active.ended || hasAdLabel(reel))) advance(reel);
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
  setInterval(sync, 400);
})();
