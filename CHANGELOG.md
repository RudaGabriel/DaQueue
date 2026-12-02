# Changelog

## 2.1.0

### Added
- **English and Portuguese.** The whole interface (queue panel, popup, thumbnail buttons, skip buttons and notices, right-click menus, messages) follows your browser's language: Portuguese for any Portuguese variant, English otherwise. The extension's description in `chrome://extensions` is translated too.
- YouTube's own "Add to queue" menu item is also taken over when YouTube is in Portuguese ("Adicionar à fila"), even where its data can't be read.
- Automated checks for contributors: `npm run qualidade` runs ESLint, the project checks, the translation tests and an end-to-end browser test in both languages.

### Fixed
- With the SponsorBlock extension installed, **Jump ahead** keeps working again, as documented (only skipping and progress-bar marks step aside). 2.0.2 had hidden it too.
- Right-click menus are recreated at browser startup, so they follow a change of browser language.

## 2.0.2

### Fixed
- **Queue no longer drains on repeated input.** Holding Shift+N, or double-clicking the player's next button, the panel's or the popup's **Play next**, used to take several videos off the queue and play only the last one. Now one action plays exactly one video.
- **Your own navigation wins.** The 3-second "SPA navigation failed" fallback could pull you back to the queued video after you had clicked another one. It now only fires if nothing navigated at all.
- **After updating DaQueue**, already-open YouTube tabs no longer hijack the next button, Shift+N and media keys (which stopped working until a reload); they hand control back to YouTube and say "reload this tab".
- **Auto-advance and ads:** the end of a pre-roll or mid-roll ad no longer advances the queue, and a post-roll ad no longer cancels the advance. Seeking to the end with loop on, or on a live stream, no longer advances.
- **Settings changed at the same time** (panel and popup) are no longer lost.
- **Reordering** while another tab changes the queue no longer moves the wrong video.
- **Segment skipping:** no more repeated skips/notices while a skip's seek lands; seeking into a segment yourself is always respected; **Undo** works with overlapping segments; SponsorBlock lookups time out and retry after network trouble; markers aren't drawn on ads; skipping and Jump ahead step aside even when the SponsorBlock extension loads late; the "most replayed" data is retried a few more times.
- Toasts are visible in fullscreen.
- Drag-to-reorder can no longer get stuck (alt-tab or a context menu mid-drag), and touch drags on the grip no longer cancel.
- Context menus are always created on install, even if saving the default settings fails.

### Changed
- Network requests (video info, thumbnail colour, SponsorBlock) time out after 8 seconds.
- Stored queue and settings are validated on read; malformed values fall back to defaults.

## 2.0.1

### Fixed
- In fullscreen, the **Jump ahead** / **Skip** buttons overlapped YouTube's like, dislike, comment and share row. They (and the "Skipped" notice) now sit above YouTube's own bottom-corner overlays, whatever is showing.

### Changed
- Popup tabs restyled like YouTube's channel tabs: text tabs with an underline that slides to the selected one.
- Switching between **Queue** and **Skipping** slides and cross-fades, and the popup height animates smoothly between the two.
- The popup sizes to its content (compact when the queue is empty), up to 580px; past that only the queue list scrolls.
- No more width jitter when switching tabs: the scrollbar's space is always reserved.
- The Skipping tab is tighter and fits without scrolling; long descriptions are shortened, with the full text on hover.
- The popup reopens on the tab you used last.

## 2.0.0

### Added
- **Sponsor and segment skipping** using [SponsorBlock](https://sponsor.ajay.app) data.
  - Sponsor reads auto-skip by default, with an Undo notice on the player.
  - Self-promotion, interaction reminders, intros, outros and previews show a **Skip** button.
  - Filler and non-music sections are off by default.
  - Each category can be set to Auto, Button or Off in the new **Skipping** tab of the popup.
  - Coloured segment marks on the progress bar.
  - Seeking into a segment yourself means it won't be skipped.
  - Segments recorded against a different version of a video (duration mismatch over 3s) are ignored.
  - Skipping is disabled automatically when the SponsorBlock extension is installed.
- **Jump ahead**: a player button that jumps to the SponsorBlock highlight, or to the next "most replayed" peak from YouTube's heatmap.
- Popup now has **Queue** and **Skipping** tabs.

### Privacy
- SponsorBlock lookups send only a 4-character hash prefix of the video ID, never the ID itself.

### Changed
- Skips seek through YouTube's own player API rather than the `<video>` element, which avoids playback stalls.

## 1.0.0

Initial release: persistent, reorderable YouTube queue with an in-page panel, toolbar popup, drag-to-reorder, auto-advance, and takeover of YouTube's Next button, `Shift+N`, media keys and native "Add to queue".
