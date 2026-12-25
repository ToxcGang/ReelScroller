# Changelog

All notable changes to Reel Scroller are documented here.

## 1.0.1

- Extended the seek bar to Instagram feed videos, posts, carousels, Stories and dialogs.
- Start the active video unmuted where allowed, respecting subsequent manual muting.
- Both features work with Auto off. Auto-advance and ad skipping remain Reels-only.

## 1.0.0

- Rebuilt playback around the active Reel's native end event, including looping videos.
- Added an on-screen Auto switch, Ctrl+Shift+8 shortcut and independent seek bar.
- Scoped ad detection to visible labels on the current Reel.
- Kept the global toolbar setting and removed tabs, activeTab and programmatic injection.

## 0.2.1 - 2026-05-06

### Fixed

- Added support for Instagram Reels ads labeled with a short visible `Ad` span.
- Improved ad detection by scanning visible nearby label elements around the active Reel.

## 0.2.0 - 2026-05-06

### Changed

- Replaced per-tab enabled state with one global toolbar toggle.
- Defaulted the extension to enabled when no saved preference exists.
- Broadcast toggle changes to all open Instagram tabs.
- Made the content script safe to inject multiple times without stacking duplicate listeners.
- Scoped auto-scroll behavior to Instagram Reels routes.
- Tightened ad skipping to visible sponsored-label detection.
- Updated the extension description.

### Fixed

- Reduced false positives from broad ad-link and call-to-action heuristics.
- Cleaned up video listeners, observers, and intervals when disabled.

## 0.1.1 - 2026-04-15

### Added

- Initial Firefox extension structure.
- Toolbar toggle support.
- Instagram content script for scrolling when Reels end.
- Early sponsored/ad detection heuristics.
