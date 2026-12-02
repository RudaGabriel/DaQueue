// DaQueue content script (isolated world). The queue UI itself lives in
// ui/queue-view.js (shared with the toolbar popup); this file does the YouTube parts:
// - "add to queue" / "play next" buttons on video thumbnails
// - mounts the queue view above recommendations on watch pages
// - auto-advance, and taking over YouTube's next button / Shift+N / media keys
// - answers the popup (now playing, play/pause, navigate) and records YouTube's theme
(() => {
  'use strict';
  if (window.__daqueueLoaded) return;
  window.__daqueueLoaded = true;

  const { el, icon, toast, createQueueView } = window.DaQueueUI;
  const { t } = window.DaQueueI18n;

  const ID_RE = /^[\w-]{11}$/;
  const DEFAULT_SETTINGS = { autoAdvance: true, collapsed: false };
  // YouTube markup changes often — keep every selector here.
  const SEL = {
    thumbLink: 'a[href*="/watch?v="]',
    sidebar: 'ytd-watch-flexy #secondary-inner',
    watchPlayer: 'ytd-watch-flexy #movie_player',
    nextButton: '#movie_player .ytp-next-button',
    watchTitle: 'ytd-watch-metadata h1',
    watchChannel: 'ytd-watch-metadata #owner ytd-channel-name a, ytd-watch-metadata #channel-name a',
    renderer:
      'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ' +
      'ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model',
    rendererTitle: '#video-title, h3',
  };

  let queue = [];
  let settings = { ...DEFAULT_SETTINGS };

  // ---------- helpers ----------

  function parseId(href) {
    try {
      const id = new URL(href, location.origin).searchParams.get('v');
      return ID_RE.test(id || '') ? id : null;
    } catch {
      return null;
    }
  }

  function currentVideoId() {
    return location.pathname === '/watch' ? parseId(location.href) : null;
  }

  function watchVideo() {
    return document.querySelector(`${SEL.watchPlayer} video`);
  }

  // ---------- extension lifecycle ----------
  // After the extension is updated/reloaded this script is orphaned: chrome.* calls
  // fail. It must then stop hijacking YouTube's next button / Shift+N / media keys.
  let dead = false;

  function alive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  function markDead() {
    if (dead) return;
    dead = true;
    queue = []; // every takeover checks queue.length → YouTube's own controls work again
    syncBridge(); // bridge stops redirecting media keys
    toast(t('pagina.atualizada'));
  }

  setInterval(() => {
    if (!dead && !alive()) markDead();
  }, 5000);

  // Resolves to the background's reply (null = handled, nothing to return), or
  // undefined when the background couldn't be reached.
  async function send(msg) {
    if (dead) return undefined;
    if (!alive()) {
      markDead();
      return undefined;
    }
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch (err) {
      if (!alive() || String(err).includes('context invalidated')) markDead();
      else console.warn('[DaQueue]', err);
      return undefined;
    }
  }

  // ---------- queue actions ----------

  // next=true → front of the queue ("play next").
  async function addVideo(id, hint = {}, next = false) {
    if (!id) return;
    const res = await send({ type: 'add', id, hint, next });
    if (res?.text) toast(res.text);
    else if (res === undefined && !dead) toast(t('pagina.erroAdicionar'));
  }

  // Fallback: if YouTube's SPA router ignored us, do a normal page load — but only if
  // nothing navigated at all meanwhile (never override a video the user picked).
  const NAV_FALLBACK_MS = 3000;
  let fallbackTimer = null;

  function navigate(id) {
    clearTimeout(fallbackTimer);
    const startHref = location.href;
    window.postMessage({ source: 'daqueue', type: 'navigate', videoId: id }, location.origin);
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (location.href === startHref && currentVideoId() !== id) location.assign(`/watch?v=${id}`);
    }, NAV_FALLBACK_MS);
  }
  // Any navigation starting means the router took over (ours or the user's).
  document.addEventListener('yt-navigate-start', () => {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  });

  // One "play next" at a time: double clicks / held keys must not drain the queue.
  // Released when the navigation finishes, or after NAV_LOCK_MS as a safety net.
  const NAV_LOCK_MS = 4000;
  let navLock = null;

  function lockNav() {
    if (navLock) return false;
    navLock = setTimeout(unlockNav, NAV_LOCK_MS);
    return true;
  }

  function unlockNav() {
    clearTimeout(navLock);
    navLock = null;
  }

  async function playNext() {
    if (dead || !lockNav()) return;
    const item = await send({ type: 'next' });
    if (item?.id && ID_RE.test(item.id)) {
      navigate(item.id);
      return; // lock released by yt-navigate-finish (or the timeout)
    }
    unlockNav();
    if (dead) return;
    if (item === null) toast(t('pagina.filaVazia'));
    else toast(t('pagina.erroProximo'));
  }

  async function playItem(id) {
    if (dead || !lockNav()) return;
    const item = await send({ type: 'take', id });
    if (item?.id && ID_RE.test(item.id)) navigate(item.id);
    else unlockNav();
  }

  // ---------- thumbnail buttons ----------

  function scanThumbnails() {
    // :not([data-daq]) keeps each scan cheap: already-decorated links aren't revisited.
    for (const link of document.querySelectorAll(`${SEL.thumbLink}:not([data-daq])`)) {
      if (!link.querySelector('img')) continue;
      link.dataset.daq = '1';
      link.classList.add('daq-thumb-host');
      // Stacked like YouTube's own hover buttons; labels slide out on hover.
      const thumbBtn = (action, iconName, label) =>
        el('button', { class: 'daq-add-btn', type: 'button', 'data-action': action, 'aria-label': label }, [
          icon(iconName),
          el('span', { class: 'daq-add-label', text: label }),
        ]);
      const actions = el('div', { class: 'daq-thumb-actions' }, [
        thumbBtn('add', 'queueAdd', t('pagina.adicionarFila')),
        thumbBtn('next', 'playNext', t('pagina.tocarSeguinte')),
      ]);
      // Swallow every click inside the stack (incl. the gap) so the thumbnail link never fires.
      actions.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const btn = e.target.closest('.daq-add-btn');
        if (!btn) return;
        // Read href at click time — YouTube recycles renderer DOM nodes.
        const renderer = link.closest(SEL.renderer);
        const title = renderer?.querySelector(SEL.rendererTitle)?.textContent?.trim();
        addVideo(parseId(link.href), { title }, btn.dataset.action === 'next');
      });
      link.append(actions);
    }
  }

  // ---------- panel (shared queue view, mounted in YouTube's sidebar) ----------

  let view = null;

  // "Now playing" reflects whatever the watch page shows, queued or not. Title/channel
  // come from the page DOM, which YouTube fills in shortly after navigation — this is
  // re-read on every DOM-change tick; the view only re-renders on actual change.
  function getNowPlaying() {
    const id = currentVideoId();
    if (!id) return null;
    const title =
      document.querySelector(SEL.watchTitle)?.textContent?.trim() ||
      document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
    const channel = document.querySelector(SEL.watchChannel)?.textContent?.trim() || '';
    return { id, title, channel };
  }

  function isPaused() {
    const video = watchVideo();
    return !video || video.paused;
  }

  function syncPaused() {
    view?.setPaused(isPaused());
  }

  function ensurePanel() {
    if (location.pathname !== '/watch') return;
    const host = document.querySelector(SEL.sidebar);
    if (!host) return;
    if (!view) {
      view = createQueueView({
        mode: 'panel',
        send,
        onPlayItem: playItem,
        onPlayNext: playNext,
        onAddCurrent: () => {
          const now = getNowPlaying();
          if (now) addVideo(now.id, { title: now.title, channel: now.channel });
        },
      });
      view.setState({ queue, settings });
    }
    if (host.firstElementChild !== view.el) host.prepend(view.el);
    view.setNowPlaying(getNowPlaying());
    syncPaused();
  }

  // ---------- auto-advance ----------

  // Several end signals feed one guarded check, since no single one is reliable:
  //  - player onStateChange ENDED (via bridge.js) — covers seeking to the end
  //  - native <video> "ended" — natural end
  //  - a seek that lands within END_SLACK of the end — backup if both above are missed
  // advancedFor makes sure each video advances at most once.
  //
  // Ads share the <video> element: the end of a pre/mid-roll can look like an end.
  // So every signal is re-verified a moment later (VERIFY_MS), when the player has
  // switched back to the content: the video must still be at its end, not in an ad.
  // While an ad is showing (post-roll) we keep waiting for it to finish.
  const END_SLACK = 0.3; // seconds — seek landing this close to the end counts as the end
  const END_NEAR = 1.5; // seconds — at verification, "at the end" tolerance
  const VERIFY_MS = 400;
  const AD_POLL_MS = 1000;
  const AD_WAIT_MAX_MS = 120000;
  let advancedFor = null;
  let advanceTimer = null;

  function cancelAdvance() {
    clearTimeout(advanceTimer);
    advanceTimer = null;
  }

  function atContentEnd() {
    const video = watchVideo();
    if (!video || video.loop) return false; // loop on: the user wants this video again
    const d = video.duration;
    if (!Number.isFinite(d) || d <= 0) return false; // live streams / not loaded
    return video.ended || d - video.currentTime <= END_NEAR;
  }

  function requestAdvance() {
    if (dead || advanceTimer || !settings.autoAdvance || !queue.length) return;
    const vid = currentVideoId();
    if (!vid || advancedFor === vid) return;
    let waited = 0;
    const check = () => {
      advanceTimer = null;
      if (currentVideoId() !== vid) return; // navigated away meanwhile
      const player = document.querySelector(SEL.watchPlayer);
      if (player?.classList.contains('ad-showing')) {
        waited += AD_POLL_MS;
        if (waited <= AD_WAIT_MAX_MS) advanceTimer = setTimeout(check, AD_POLL_MS);
        return;
      }
      maybeAdvance();
    };
    advanceTimer = setTimeout(check, VERIFY_MS);
  }

  function maybeAdvance() {
    if (dead || !settings.autoAdvance || !queue.length || location.pathname !== '/watch') return;
    const player = document.querySelector(SEL.watchPlayer);
    if (!player || player.classList.contains('ad-showing')) return;
    const vid = currentVideoId();
    if (!vid || advancedFor === vid || !atContentEnd()) return;
    advancedFor = vid;
    playNext();
  }

  function isWatchVideo(target) {
    return !!document.querySelector(SEL.watchPlayer)?.contains(target);
  }

  // Media events don't bubble, but capture on document sees them.
  document.addEventListener('ended', (e) => isWatchVideo(e.target) && requestAdvance(), true);
  document.addEventListener(
    'seeked',
    (e) => {
      const video = e.target;
      if (!isWatchVideo(video) || video.loop) return;
      const d = video.duration;
      if (!Number.isFinite(d) || d <= 0) return; // live: the "end" is the live edge, not an end
      if (video.ended || d - video.currentTime <= END_SLACK) requestAdvance();
    },
    true
  );

  for (const type of ['play', 'pause', 'emptied']) document.addEventListener(type, syncPaused, true);

  // ---------- take over YouTube's "next" (only while the queue has videos) ----------

  // Player ⏭ button. Window-capture runs before the player's own handlers.
  window.addEventListener(
    'click',
    (e) => {
      if (dead || !queue.length || !e.target.closest?.(SEL.nextButton)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      playNext();
    },
    true
  );

  // Shift+N — YouTube's own "next video" shortcut.
  window.addEventListener(
    'keydown',
    (e) => {
      if (dead || !queue.length || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (typeof e.key !== 'string' || e.key.toLowerCase() !== 'n') return;
      // composedPath: the real target, even inside shadow DOM (retargeted e.target lies).
      const target = (e.composedPath?.()[0]) || e.target;
      if (target?.isContentEditable || target?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (!document.querySelector(SEL.watchPlayer) || location.pathname !== '/watch') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) playNext(); // a held key swallows repeats instead of draining the queue
    },
    true
  );

  // bridge.js (main world) handles media keys + native "Add to queue" and reports back.
  function syncBridge() {
    window.postMessage({ source: 'daqueue', type: 'state', hasQueue: queue.length > 0 }, location.origin);
  }

  window.addEventListener('message', (e) => {
    if (dead || e.source !== window || e.data?.source !== 'daqueue-bridge') return;
    const videoId = typeof e.data.videoId === 'string' ? e.data.videoId : null;
    if (e.data.type === 'playNext') playNext();
    else if (e.data.type === 'ended' && (!videoId || videoId === currentVideoId())) requestAdvance();
    else if (e.data.type === 'add' && ID_RE.test(videoId || '')) addVideo(videoId);
  });

  // ---------- theme: remember YouTube's light/dark so the popup can match it ----------

  let lastTheme = null;
  function recordTheme() {
    if (dead) return;
    const theme = document.documentElement.hasAttribute('dark') ? 'dark' : 'light';
    if (theme === lastTheme) return;
    lastTheme = theme;
    try {
      // Can throw synchronously once the extension context is invalidated.
      chrome.storage.local.set({ ytTheme: theme }).catch(() => {});
    } catch {
      markDead();
    }
  }
  new MutationObserver(recordTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
  recordTheme();

  // ---------- state sync ----------

  // Incognito gets its own in-memory queue (storage.session); settings are shared.
  const QUEUE_AREA = chrome.extension.inIncognitoContext ? 'session' : 'local';

  function pushState() {
    syncBridge();
    view?.setState({ queue, settings });
  }

  const asQueue = (q) => (Array.isArray(q) ? q.filter((v) => v && ID_RE.test(v.id || '')) : []);
  const asSettings = (s) => ({ ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) });

  async function loadState(retries = 3) {
    if (dead) return;
    try {
      const [{ queue: q }, { settings: s }] = await Promise.all([
        chrome.storage[QUEUE_AREA].get('queue'),
        chrome.storage.local.get('settings'),
      ]);
      if (dead) return;
      queue = asQueue(q);
      settings = asSettings(s);
      pushState();
    } catch (err) {
      // storage.session access is granted by the service worker at startup — may lag on first load.
      if (retries > 0) setTimeout(() => loadState(retries - 1), 1000);
      else console.warn('[DaQueue]', err);
    }
  }
  loadState();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (dead) return;
    let changed = false;
    if (area === QUEUE_AREA && changes.queue) {
      queue = asQueue(changes.queue.newValue);
      changed = true;
    }
    if (area === 'local' && changes.settings) {
      settings = asSettings(changes.settings.newValue);
      changed = true;
    }
    if (changed) pushState();
  });

  // ---------- messages from background / popup ----------
  // Every handled message answers, so senders can tell "delivered" from "no script".

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    switch (msg?.type) {
      case 'toast':
        if (typeof msg.text === 'string') toast(msg.text);
        sendResponse({ ok: true });
        break;
      case 'playNext':
        playNext();
        sendResponse({ ok: true });
        break;
      case 'navigate': {
        const ok = typeof msg.id === 'string' && ID_RE.test(msg.id);
        if (ok) navigate(msg.id);
        sendResponse({ ok });
        break;
      }
      case 'getNowPlaying': {
        const now = getNowPlaying();
        sendResponse(now ? { ...now, paused: isPaused() } : null);
        break;
      }
      case 'togglePlay': {
        const video = watchVideo();
        if (video?.paused) video.play().catch(() => {});
        else video?.pause();
        sendResponse({ paused: isPaused() });
        break;
      }
    }
  });

  // ---------- DOM watching ----------

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      if (dead) return;
      // Isolated so a YouTube markup surprise in one can't stop the other.
      for (const job of [scanThumbnails, ensurePanel]) {
        try {
          job();
        } catch (err) {
          console.warn('[DaQueue]', err);
        }
      }
    }, 400);
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('yt-navigate-finish', () => {
    advancedFor = null;
    cancelAdvance();
    unlockNav();
    schedule();
  });
  schedule();
})();
