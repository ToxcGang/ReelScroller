const { strict: assert } = require("node:assert");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { Builder, By, Button, Key } = require("selenium-webdriver");
const firefox = require("selenium-webdriver/firefox");
const manifest = require("../manifest.json");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-test-"));
const clip = `${temp}.webm`;
const fixture = `<!doctype html><style>
  body { margin:0; background:#101014; color:white; font:14px system-ui }
  main { height:100vh; overflow:auto; scroll-snap-type:y mandatory }
  article { position:relative; width:min(94vw,52vh); height:96vh; margin:2vh auto;
    border-radius:16px; overflow:hidden; scroll-snap-align:center;
    background:radial-gradient(circle at 60% 39%, #ffe4a4 0 9%, transparent 9.2%),
      linear-gradient(#452878,#ef695d 39%,#ffb873 50%,#883760 50%,#171334 83%) }
  article::before, article::after { content:""; position:absolute; inset:0; background:#482250;
    clip-path:polygon(0 32%,40% 50%,0 50%,0 100%,100% 100%,100% 40%,77% 50%,100% 50%,100% 100%,0 100%) }
  article::after { background:#120c24; clip-path:polygon(0 55%,100% 80%,100% 100%,0 100%) }
  video { position:absolute; inset:0; width:100%; height:100%; mix-blend-mode:screen }
  section { position:absolute; bottom:72px; left:20px; z-index:1 }
  input { position:fixed; left:0; top:0; width:12px; opacity:0 }
</style><main>${["Sunset over the bay", "Sponsored by nobody", "Another day", "Last Reel"].map((title, i) =>
  `<article><video src="/clip.webm" loop muted preload="auto"></video><section>
    <b>afterglow.studio</b> <span hidden>Ad</span><p>${title}</p>
    ${i === 1 ? "<a><span>Ad</span></a>" : ""}
    ${i === 2 ? "<span>Sponsored</span>" : ""}
  </section></article>`).join("")}</main><input>`;

const server = http.createServer((req, res) => {
  if (req.url.split("?")[0] !== "/clip.webm") {
    res.setHeader("Content-Type", "text/html");
    return res.end(fixture);
  }
  const bytes = fs.readFileSync(clip);
  const start = Number(req.headers.range?.match(/bytes=(\d+)/)?.[1] ?? 0);
  if (req.headers.range) {
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${bytes.length - 1}/${bytes.length}`);
  }
  res.setHeader("Content-Type", "video/webm");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Length", bytes.length - start);
  res.end(bytes.subarray(start));
});

async function test() {
  execFileSync(process.env.FFMPEG || "ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i",
    "color=black:s=180x320:r=24:d=8", "-c:v", "libvpx", clip]);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  for (const file of [...manifest.background.scripts, ...manifest.content_scripts[0].js, manifest.icons[48]]) {
    fs.copyFileSync(path.resolve(__dirname, "..", file), path.join(temp, file));
  }
  manifest.content_scripts[0].matches = ["http://127.0.0.1/*"];
  fs.writeFileSync(path.join(temp, "manifest.json"), JSON.stringify(manifest));
  const options = new firefox.Options().addArguments("-headless", "-no-remote");
  if (process.env.BROWSER_BINARY) options.setBinary(process.env.BROWSER_BINARY);
  const builder = new Builder().forBrowser("firefox").setFirefoxOptions(options);
  if (process.env.GECKODRIVER) builder.setFirefoxService(new firefox.ServiceBuilder(process.env.GECKODRIVER));
  const driver = await builder.build();
  try {
    console.log((await driver.getCapabilities()).get("browserVersion"));
    if (process.env.PACKAGE_PATH) {
      const id = await driver.installAddon(process.env.PACKAGE_PATH, true);
      assert.equal(id, manifest.browser_specific_settings.gecko.id);
      await driver.uninstallAddon(id);
    }
    const addon = await driver.installAddon(temp, true);
    assert.equal(addon, manifest.browser_specific_settings.gecko.id);
    await driver.manage().window().setRect({ width: 960, height: 940 });
    const home = `http://127.0.0.1:${server.address().port}/reels/`;
    await driver.get(home);
    const run = script => driver.executeScript(`const videos = document.querySelectorAll('video');
      const feed = document.querySelector('main'); ${script}`);
    const wait = expr => driver.wait(() => run(`return ${expr}`), 5000, expr);
    const keys = () => driver.actions().keyDown(Key.CONTROL).keyDown(Key.SHIFT).sendKeys("8")
      .keyUp(Key.SHIFT).keyUp(Key.CONTROL).perform();
    const dock = "document.getElementById('reel-scroller-player')";
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    await run(`
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.style = "position:fixed;left:-2000px;top:0";
      dialog.append(document.createElement("video"));
      document.body.append(dialog);
    `);
    await driver.sleep(650);
    const selected = await run(`return Boolean(${dock} && !videos[0].loop)`);
    await run("document.querySelector('[role=dialog]').remove()");
    await wait(`${dock} && !videos[0].loop`);
    await run(`
      document.body.replaceWith(document.body.cloneNode(true));
      document.getElementById('reel-scroller-player')?.remove();
    `);
    await wait(`${dock} && !videos[0].loop`);
    await run(`
      document.querySelector("section").insertAdjacentHTML("beforeend", '<span dir="auto">Ad</span>');
    `);
    await driver.sleep(1000);
    const refreshed = await run("return feed.scrollTop > 100");
    await driver.get(home);
    await wait(`${dock} && !videos[0].loop`);
    await run(`
      feed.replaceChildren(videos[0].parentElement);
      const button = document.createElement("button");
      button.setAttribute("aria-label", "Next Reel");
      button.style = "position:fixed;right:10%;top:50%;width:44px;height:44px";
      button.onclick = () => {
        feed.dataset.clicks = Number(feed.dataset.clicks || 0) + 1;
        if (feed.dataset.clicks === "1") {
          feed.style.transform = "translateY(-45px)";
        } else {
          feed.replaceChildren(videos[1].parentElement);
        }
      };
      document.body.append(button);
      document.querySelector("section").insertAdjacentHTML("beforeend", '<span dir="auto">Ad</span>');
    `);
    await wait("feed.dataset.clicks === '1'");
    await driver.sleep(3300);
    const retried = await run("return feed.dataset.clicks === '2'");
    console.log({selected, refreshed, retried});
    assert.ok(selected && refreshed && retried);
    const diagnostics = async () => {
      const host = await driver.findElement(By.id("reel-scroller-player"));
      const root = await host.getShadowRoot();
      const auto = await root.findElement(By.css("button"));
      await driver.actions().move({ origin: auto }).press(Button.RIGHT).release(Button.RIGHT).perform();
      const panel = await root.findElement(By.css("pre"));
      assert.ok(await panel.isDisplayed());
      const text = await panel.getText();
      assert.doesNotMatch(text, /afterglow|127\.0\.0\.1|clip\.webm|Sunset|https?:/);
      return text;
    };
    const navigation = await diagnostics();
    console.log(navigation);
    assert.match(navigation, /Previous 1[\s\S]*retry Next control.*Reel changed/);
    assert.match(navigation, /Exact Ad · direct 1, indexed 1/);
    await driver.get(home);
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    await run(`
      const badge = '<span dir="auto">Ad</span>';
      for (const top of ["-120vh", "130vh"]) {
        feed.insertAdjacentHTML("beforeend", '<div style="position:fixed;left:50%;top:' + top + '">' + badge + '</div>');
      }
      const row = videos[0].parentElement;
      row.style.width = "90vw";
      videos[0].style = "width:38vw;left:10vw";
      row.insertAdjacentHTML("beforeend", '<div role="complementary" style="position:absolute;right:6%;top:40%">' + badge + '</div>');
      feed.addEventListener("click", () => videos[0].play(), {once:true});
    `);
    await driver.actions().move({ x: 320, y: 240 }).click().perform();
    await wait("videos[0].currentTime > 0.5");
    assert.equal(await run("return feed.scrollTop"), 0);
    await run(`
      const rail = document.querySelector("[role=complementary]");
      rail.removeAttribute("role");
      rail.style.right = "14%";
    `);
    await driver.sleep(850);
    const offset = await diagnostics();
    console.log(offset);
    assert.match(offset, /Exact Ad · direct 3, indexed 3/);
    assert.match(offset, /Ad span: accepted on active Reel/);
    assert.equal(await run("return !videos[1].loop && !videos[0].ended"), true);
    await driver.get(home);
    await wait(`${dock} && !videos[0].loop`);
    await run(`
      const overlay = document.createElement("div");
      overlay.style = "position:fixed;top:62%;left:" + (videos[0].getBoundingClientRect().right + 95) + "px";
      overlay.innerHTML = '<span dir="auto">Ad</span>';
      document.body.append(overlay);
      feed.addEventListener("scroll", () => overlay.remove(), {once:true});
    `);
    await wait("!videos[1].loop");
    console.log("Passed: offset row, two offscreen labels, sidebar exclusion and adjacent overlay");
    await driver.get(home);
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    await run("videos[0].currentTime = 3");
    await driver.sleep(600);
    assert.equal(await run("return feed.scrollTop"), 0);
    if (process.env.SCREENSHOT) fs.writeFileSync(process.env.SCREENSHOT, await driver.takeScreenshot(), "base64");
    await run("document.querySelector('input').focus()");
    await keys();
    await driver.sleep(300);
    assert.equal(await run("return videos[0].loop"), false);
    await run(`document.activeElement.blur();
      window.addEventListener('keydown', e => {
        if (e.code === 'Digit8') document.body.dataset.shortcut = 'received';
      })`);
    await keys();
    await wait("videos[0].loop");
    assert.equal(await run("return document.body.hasAttribute('data-shortcut')"), false);
    const click = async offset => {
      const [x, y] = await run(`const r=${dock}.getBoundingClientRect();
        return [Math.round(r.left + ${offset}), Math.round(r.top + 19)]`);
      await driver.actions().move({ x, y }).click().perform();
    };
    await click(220);
    await wait("videos[0].currentTime > 4");
    await click(110);
    await wait("videos[0].currentTime < 2");
    await click(32);
    await wait("!videos[0].loop");
    await run("videos[1].loop = false; videos[1].currentTime = 7.8; videos[1].play()");
    await wait("videos[1].ended");
    assert.equal(await run("return feed.scrollTop"), 0);
    await run("videos[1].currentTime = 0; videos[1].loop = true");
    await run("videos[0].loop = true; videos[0].currentTime = 7.6; videos[0].play()");
    await wait("videos[0].ended && videos[0].loop && !videos[1].loop");
    await driver.sleep(1100);
    assert.equal(await run("return videos[1].loop"), false);
    await keys();
    await wait("videos[1].loop");
    await run("videos[2].scrollIntoView({block:'center'})");
    await driver.sleep(900);
    assert.equal(await run("return videos[2].getBoundingClientRect().top < 50 && videos[2].loop"), true);
    await keys();
    await wait("!videos[3].loop");
    await run("history.pushState(null, '', '/explore/')");
    await wait(`${dock} && videos[3].loop`);
    const controls = await (await driver.findElement(By.id("reel-scroller-player"))).getShadowRoot();
    assert.equal(await (await controls.findElement(By.css("button"))).isDisplayed(), false);
    await run("history.pushState(null, '', '/reel/test/')");
    await wait(`${dock} && !videos[3].loop`);
    console.log("Passed: typing, shortcut, seek while off, switch, loop/end, ad isolation, SPA");

    await run(`
      feed.replaceChildren(videos[3].parentElement);
      feed.style.overflow = "hidden";
      const decoy = document.createElement("button");
      decoy.setAttribute("aria-label", "Next");
      decoy.style = "position:fixed;left:10px;top:50%";
      decoy.onclick = () => feed.dataset.wrong = "clicked";
      document.body.append(decoy);
      const next = document.createElement("div");
      next.setAttribute("role", "button");
      next.style = "position:fixed;right:10%;top:50%;width:44px;height:44px";
      next.innerHTML = '<svg aria-label="Next" width="24" height="24"></svg>';
      next.onclick = () => {
        feed.dataset.moves = Number(feed.dataset.moves || 0) + 1;
        history.replaceState(null, "", "/reels/second/");
        videos[3].pause();
        videos[3].currentTime = 0;
      };
      document.body.append(next);
      videos[3].currentTime = 7.8;
    `);
    await driver.sleep(500);
    await click(105);
    await wait("videos[0].currentTime < 1");
    await driver.sleep(900);
    assert.equal(await run("return feed.dataset.moves || 0"), 0);
    await run(`
      const video = videos[0];
      const check = setInterval(() => {
        if (video.currentTime >= 7.8 && !video.paused) {
          clearInterval(check);
          feed.dataset.rewound = "yes";
          video.currentTime = 0;
        }
      }, 20);
      video.currentTime = 6.8;
      video.play();
    `);
    await wait("feed.dataset.rewound === 'yes'");
    await wait("feed.dataset.moves === '1'");
    await driver.sleep(1300);
    assert.equal(await run("return feed.dataset.moves"), "1");
    assert.equal(await run("return feed.hasAttribute('data-wrong')"), false);
    console.log("Passed: manual rewind, site-managed replay, virtualized Next control and decoy");

    await run(`
      const video = videos[0];
      document.querySelector('[role=button]').onclick = () => feed.dataset.inert = "clicked";
      document.addEventListener("keydown", event => {
        if (event.key === "ArrowDown") {
          feed.dataset.moves = Number(feed.dataset.moves) + 1;
          history.replaceState(null, "", "/reels/third/");
          video.currentTime = 0;
        }
      });
      video.addEventListener("ended", () => { video.currentTime = 0; }, {once:true});
      video.currentTime = 7.5;
      video.play();
    `);
    await wait("feed.dataset.inert === 'clicked' && feed.dataset.moves === '2'");
    await driver.sleep(1200);
    assert.equal(await run("return feed.dataset.moves"), "2");
    console.log("Passed: immediate ended reset and fallback after inert control");

    await driver.get(`http://127.0.0.1:${server.address().port}/reels/ads/`);
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    await run(`
      const neighbor = document.createElement("span");
      neighbor.style = "position:fixed;top:40%;left:50%;z-index:2";
      neighbor.textContent = "Sponsored";
      videos[1].parentElement.append(neighbor);
      document.querySelector("section").insertAdjacentHTML("beforeend",
        '<div data-testid="caption"><span>Ad</span></div><div role="textbox">Sponsored</div>' +
        '<div style="padding:6px"><span hidden>Ad</span></div>' +
        '<div><a><span>Ad</span></a></div>');
      const next = document.createElement("button");
      next.setAttribute("aria-label", "Next Reel");
      next.style = "position:fixed;right:10%;top:50%;width:44px;height:44px";
      next.onclick = () => {
        feed.dataset.time = videos[0].currentTime;
        feed.dataset.delay = performance.now() - Number(feed.dataset.start);
        feed.dataset.moves = Number(feed.dataset.moves || 0) + 1;
        videos[0].pause();
        videos[1].scrollIntoView({block:"center", behavior:"instant"});
        neighbor.remove();
        document.getElementById("ad-label")?.remove();
      };
      document.body.append(next);
      feed.addEventListener("click", () => videos[0].play(), {once:true});
    `);
    await driver.actions().move({ x: 420, y: 240 }).click().perform();
    await wait("videos[0].currentTime > 0.5");
    assert.equal(await run("return feed.dataset.moves || 0"), 0);
    const start = performance.now();
    await run(`
      const overlay = document.createElement("div");
      overlay.id = "ad-label";
      overlay.style = "position:fixed;top:72%;left:45%;pointer-events:none";
      overlay.innerHTML = "<span>· Sp</span><b>ons</b>ored";
      feed.dataset.start = performance.now();
      document.body.append(overlay);
    `);
    await wait("feed.dataset.moves === '1' && !videos[1].loop");
    const timing = await run("return [Number(feed.dataset.delay), Number(feed.dataset.time)]");
    assert.ok(timing[0] < 1000 && timing[1] < 3, `Delayed overlay: ${timing}`);
    console.log(`Passed: inactive neighbor, caption, delayed overlay and Reel change in ${Math.round(performance.now() - start)} ms`);

    await run(`
      const button = document.querySelector("button");
      feed.replaceChildren(videos[1].parentElement);
      button.onclick = () => {
        feed.dataset.clicks = Number(feed.dataset.clicks || 0) + 1;
        if (feed.dataset.clicks === "2") {
          feed.dataset.atEnd = videos[1].ended;
          videos[1].pause();
          feed.replaceChildren(videos[3].parentElement);
        }
      };
      videos[1].play();
      videos[1].parentElement.querySelector("section").insertAdjacentHTML("beforeend",
        '<div role="button" aria-label="Ad"><b>···</b></div>');
    `);
    await wait("feed.dataset.clicks === '2' && !videos[0].loop");
    await driver.sleep(1100);
    assert.equal(await run("return feed.dataset.clicks"), "2");
    assert.equal(await run("return feed.dataset.atEnd"), "false");
    console.log("Passed: nested accessible ad label, one bounded retry, no extra advance");

    await driver.get(`http://127.0.0.1:${server.address().port}/reels/badge/`);
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    await run(`
      const style = document.createElement("style");
      style.textContent = 'span[dir=auto]::before,span[dir=auto]::after{content:"";display:inline-block;width:1px}';
      document.head.append(style);
      const badge = '<span class="random-42" style="--x---base-line-clamp-line-height: 16px; --x-lineHeight: 16px;" dir="auto">Ad</span>';
      const metadata = document.querySelector("section");
      metadata.insertAdjacentHTML("beforeend", '<p>' + badge + '</p><div data-testid="comment">' + badge +
        '</div><div hidden>' + badge + '</div><div>Watch ' + badge + ' now</div>');
      videos[1].parentElement.insertAdjacentHTML("beforeend",
        '<div id="neighbor" style="position:fixed;top:35%;left:45%">' + badge + '</div>');
      feed.addEventListener("click", () => videos[0].play(), {once:true});
    `);
    await driver.actions().move({ x: 420, y: 240 }).click().perform();
    await wait("videos[0].currentTime > 0.5");
    assert.equal(await run("return feed.scrollTop"), 0);
    const rejection = await diagnostics();
    console.log(rejection);
    assert.match(rejection, /Exact Ad · direct 5, indexed 5/);
    assert.match(rejection, /rejected: .*paragraph or heading/);
    assert.match(rejection, /other Reel/);
    assert.match(rejection, /No navigation attempted/);
    assert.equal(await run("return videos[0].loop"), false);
    await driver.actions().press(Button.RIGHT).release(Button.RIGHT).perform();
    const badgeStart = performance.now();
    await run(`
      document.getElementById("neighbor").remove();
      const row = document.createElement("div");
      row.setAttribute("role", "listitem");
      row.innerHTML = '<div role="link"></div>';
      const badge = document.querySelector("p span[dir=auto]").cloneNode(true);
      badge.className = "other-" + Math.random();
      badge.textContent = "  Ad  ";
      row.firstChild.append(badge);
      document.querySelector("section").append(row);
    `);
    await wait("!videos[1].loop");
    assert.equal(await run("return videos[0].ended"), false);
    assert.ok(performance.now() - badgeStart < 2000);
    console.log(`Passed: direct Ad span, pseudo-elements, generated class change and metadata link in ${Math.round(performance.now() - badgeStart)} ms`);
    const summary = await diagnostics();
    console.log(summary);
    assert.match(summary, /Ad span: accepted on active Reel/);
    if (process.env.SCREENSHOT) fs.writeFileSync(`${process.env.SCREENSHOT}.trace.png`, await driver.takeScreenshot(), "base64");

    await driver.get(home);
    await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    const policy = await run("return navigator.getAutoplayPolicy?.(videos[0])");
    console.log("Pre-interaction autoplay policy:", policy);
    assert.ok(await run("return videos[0].paused && videos[0].muted"));
    if (policy === "allowed-muted") {
      await run("videos[0].play()");
      await wait("videos[0].currentTime > 0.6");
      assert.ok(await run("return videos[0].muted"));
      await driver.get(home);
      await wait(`${dock} && !videos[0].loop && videos[0].readyState >= 2`);
    }
    await keys();
    await wait("videos[0].loop");
    await run(`
      for (const video of [videos[0], videos[1]]) {
        const button = document.createElement("div");
        button.setAttribute("role", "button");
        button.style = "position:absolute;top:30px;right:30px;width:44px;height:44px;z-index:3";
        button.innerHTML = '<svg aria-label="Audio is muted"></svg>';
        button.dataset.clicks = "0";
        let muted = true;
        button.onclick = () => {
          button.dataset.clicks++;
          muted = !muted;
          button.firstChild.setAttribute("aria-label", muted ? "Audio is muted" : "Audio is playing");
          setTimeout(() => video.muted = muted, 60);
        };
        video.parentElement.append(button);
      }
      const other = document.createElement("button");
      other.setAttribute("aria-label", "Unmute");
      other.style = "position:fixed;top:120px;left:50%;z-index:4";
      other.onclick = () => feed.dataset.wrong = "yes";
      videos[1].parentElement.append(other);
      videos[0].play();
    `);
    const sound = `document.querySelectorAll('[data-clicks]')`;
    await wait(`!videos[0].muted && ${sound}[0].firstChild.getAttribute("aria-label") === "Audio is playing"`);
    assert.ok(await run(`return ${sound}[0].dataset.clicks === '1' && ${sound}[1].dataset.clicks === '0' && !feed.dataset.wrong`));
    await driver.findElement(By.css("[data-clicks]")).click();
    await wait(`videos[0].muted && ${sound}[0].firstChild.getAttribute("aria-label") === "Audio is muted"`);
    await run(`videos[0].pause(); history.pushState(null, "", "/");`);
    await driver.sleep(550);
    await run("videos[0].play()");
    await driver.sleep(600);
    assert.ok(await run("return videos[0].muted && !videos[0].paused && videos[1].muted && videos[1].paused"));
    await run(`videos[0].pause(); document.querySelector('[aria-label="Unmute"]').remove();
      videos[1].scrollIntoView({block:'center'}); videos[1].play()`);
    await wait(`!videos[1].muted && ${sound}[1].firstChild.getAttribute("aria-label") === "Audio is playing"`);
    assert.ok(await run(`return ${sound}[0].dataset.clicks === '2' && ${sound}[1].dataset.clicks === '1' && !feed.dataset.wrong`));
    console.log("Passed: native audio state, first-click mute, next video and neighboring control isolation");
    await driver.get(home);
    await wait(`${dock} && videos[0].loop && videos[0].readyState >= 2`);
    await driver.actions().move({ x: 320, y: 240 }).click().perform();
    await run(`history.pushState(null, "", "/"); videos[0].play()`);
    await wait("!videos[0].muted && !videos[0].paused");
    await run(`
      videos[0].muted = true;
      videos[0].src = "/clip.webm?new";
      videos[0].play();
    `);
    await wait("!videos[0].muted && !videos[0].paused");
    await run(`
      videos[0].pause();
      history.pushState(null, "", "/p/carousel/");
      const row = videos[0].parentElement;
      row.style = "height:180px;width:240px;margin:200px auto";
      row.append(videos[1]);
      videos[1].style.left = "100%";
      videos[1].play();
    `);
    await driver.sleep(650);
    assert.ok(await run(`return !videos[1].paused && videos[1].muted && ${dock}.offsetWidth < 200`));
    await run(`
      videos[0].style.left = "-100%";
      videos[1].style.left = "0";
      document.addEventListener("click", () => feed.dataset.clicked = "yes");
    `);
    await wait("!videos[1].muted");
    await run("videos[1].pause(); videos[1].currentTime = 0");
    await click(120);
    await wait("videos[1].currentTime > 4");
    assert.ok(await run("return !feed.dataset.clicked && videos[1].paused"));
    await run(`
      history.pushState(null, "", "/stories/test/1/");
      const dialog = document.createElement("dialog");
      dialog.style = "width:320px;height:480px";
      dialog.append(videos[3]);
      document.body.append(dialog);
      dialog.showModal();
      videos[3].play();
    `);
    await wait(`!videos[3].muted && document.querySelector('dialog').contains(${dock})`);
    await run("videos[3].pause(); videos[3].currentTime = 0");
    const storyControls = await (await driver.findElement(By.id("reel-scroller-player"))).getShadowRoot();
    const slider = await storyControls.findElement(By.css("input"));
    await driver.actions().move({ origin: slider, x: 24 }).click().perform();
    await wait("videos[3].currentTime > 4");
    await run("document.querySelector('dialog').close()");
    await wait(`${dock}?.parentNode === document.body`);
    console.log("Passed: Auto-off sound, manual mute, source reuse, clipped carousel, Story dialog and seeking");
  } finally {
    await driver.quit();
  }
}

test().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  server.close();
  fs.rmSync(temp, { recursive: true, force: true });
  fs.rmSync(clip, { force: true });
});
