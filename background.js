const setting = "reelScrollerEnabled";

async function enabled() {
  return (await browser.storage.local.get(setting))[setting] !== false;
}

function render(on) {
  browser.browserAction.setTitle({ title: `Reel Scroller: Auto ${on ? "on" : "off"}` });
  browser.browserAction.setBadgeBackgroundColor({ color: "#c91865" });
  browser.browserAction.setBadgeText({ text: on ? "ON" : "" });
}

browser.browserAction.onClicked.addListener(async () => {
  await browser.storage.local.set({ [setting]: !(await enabled()) });
});
browser.storage.local.onChanged.addListener(changes => {
  if (changes[setting]) render(changes[setting].newValue !== false);
});
enabled().then(render);
