# Reel Scroller 1.0.1

Firefox and LibreWolf extension for Instagram videos. Look for the timeline near the bottom of the active video in your feed, posts, carousels, Stories, dialogs and [Reels](https://www.instagram.com/reels/).

- **Seek** by clicking or dragging the timeline, or focus it and use the arrow keys. The video needs a finite duration and must support seeking.
- **Sound** starts on when the active video plays, where browser policy allows. Reel Scroller uses Instagram's own unmute button when it can identify it safely. Otherwise it unmutes the video directly, so Instagram's icon may still show muted on unfamiliar layouts or in other languages. Mute it normally to keep it muted during pauses, seeks and replays. The extension doesn't start playback, change volume levels or grant autoplay permission.
- **Auto** advances after the active Reel ends and skips visibly labeled Reel ads. It starts on. Switch it off to keep Instagram's normal looping behavior. Seeking and sound work independently of Auto.
- **Ctrl+Shift+8** (top row) toggles Auto while viewing a Reel. The shortcut ignores repeats, extra modifiers, composition and typing in text fields or editable areas. OS shortcuts can take precedence.
- The **toolbar button** controls the same setting across tabs. The extension keeps the existing Firefox ID and local `reelScrollerEnabled` preference from 0.2.x.

## Try an unsigned build

Use Firefox 140+ or a LibreWolf build based on Firefox 140+. In `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the packaged ZIP or the checkout's `manifest.json`. Refresh any Instagram tabs that were already open. Temporary installs disappear on restart. No changes to signing or privacy settings are required.

## Scope and limitations

The content script follows in-page navigation on HTTPS Instagram pages. One timeline follows the visible video, prioritizing dialogs and playing videos. If autoplay is restricted, interact with Instagram to play or unmute the video. Only visible `/reels/` and `/reel/` routes get Auto. Auto temporarily disables native looping on the active Reel and detects Instagram replaying the last moments from the start. Moving the seek bar resets this check.

To advance, Auto looks for a visible Reel navigation control, then tries the surrounding scroll container and finally an ArrowDown event on the video if the Reel hasn't changed. A standalone Reel without a next item cannot advance. Instagram and browser autoplay settings still control playback.

**Troubleshooting:** refresh already-open tabs after updating. With Auto on, **right-click Auto** to open local diagnostics. Right-click it again to close. This doesn't toggle playback. You can open it during a problem or on the next Reel.

Auto checks for English ad labels (`Ad`, `Sponsored`, `Advertisement`, `Paid promotion`, `About this ad`, `Ad choices`) as the active Reel and its overlays render. A standalone `Ad` badge can sit beside the video in the same Reel row or an adjacent overlay. Offscreen badges, other Reels, navigation and sidebars are excluded. Auto also reads nested text and accessible labels and retries the Next control once if the ad remains in place. It doesn't follow links, block network requests or treat shopping buttons as ads. Other languages, alternate layouts or captions styled like labels can lead to missed or incorrect skips.

If an ad keeps playing, report the **Now** or **Previous** entry for that ad. “Exact Ad” compares a direct lookup of standalone `span[dir=auto]` badges with the cached count, including hidden or neighboring badges. The next line explains which matched the active Reel or why they were rejected. The last line shows whether navigation was attempted and what happened. The panel keeps the current and three recent selections in memory until a page reload. It displays only counts and fixed status messages, never page text, URLs, account names or video data. Share only the panel, not a screenshot of the whole page.

Only the Auto preference is stored, in local extension storage. There are no analytics, remote scripts, external requests or tabs permissions.

## Development

The runtime is plain JavaScript. Package only `manifest.json`, `icon-48.png`, `background.js`, `player.js` and `content_script.js` at the archive root.

```sh
npx web-ext lint --ignore-files 'tests/**' 'node_modules/**'
npm install --no-save --package-lock=false selenium-webdriver
node tests/browser.cjs
```

The browser test uses Node 22+, FFmpeg with libvpx, GeckoDriver and a disposable headless profile. Set `BROWSER_BINARY` to the Firefox or LibreWolf executable, `GECKODRIVER` and `FFMPEG` to tool paths if needed, and optionally `PACKAGE_PATH` for a temporary install check or `SCREENSHOT` for a PNG. It changes only the test copy's match pattern to serve synthetic Instagram layouts on loopback. Check real Instagram separately before publishing, especially autoplay, ad markup, navigation, captions and comments.
