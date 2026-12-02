// DaQueue v2: segment skipping + Jump ahead (content script, isolated world).
// - Segments (sponsors, intros, …) come from SponsorBlock via the background worker.
// - Per category: auto-skip (with Undo), offer a "Skip" button, or ignore (see ui/skip-config.js).
// - Coloured marks on the progress bar show where segments are.
// - Jump ahead: SponsorBlock highlight, else the next "most replayed" peak (heatmap via bridge.js).
// - Seeking into a segment yourself means you want to watch it: it won't be auto-skipped.
// - Steps aside if the SponsorBlock extension is installed, to avoid double skipping.
(() => {
  'use strict';
  if (window.__daqueueSkipLoaded) return;
  window.__daqueueSkipLoaded = true;

  const SK = window.DaQueueSkip;
  const { el, icon } = window.DaQueueUI;
  const { t } = window.DaQueueI18n;

  const ID_RE = /^[\w-]{11}$/;
  const SEL = {
    player: 'ytd-watch-flexy #movie_player',
    // querySelector returns the first match in document order, and the parent comes before its
    // .ytp-progress-list child — so the old two-part selector always resolved to .ytp-progress-bar.
    // Kept as that single selector to leave the current look unchanged.
    progress: '.ytp-progress-bar',
    // YouTube overlays in the bottom corners (fullscreen like/dislike/comment row, product badges).
    // Our buttons and notice are lifted above whatever of these is showing.
    obstaclesRight: '.ytp-overlay-bottom-right, .ytp-fullscreen-quick-actions',
    obstaclesLeft: '.ytp-overlay-bottom-left, .ytp-suggested-action-badge',
    // Elements the SponsorBlock extension injects; if present we don't skip or draw marks.
    sponsorBlock: '#previewbar, .sponsorSkipButton, #sponsorblock-skip-notice, .sponsorSkipObject, [id^="sponsorBlock"]',
  };
  const STALE_TOLERANCE = 3; // s — segments submitted for a different cut of the video are ignored
  const END_GUARD = 0.25; // s — don't re-trigger right at a segment's end
  const NOTICE_MS = 5000;
  const JUMP_MIN_AHEAD = 10; // s — Jump ahead targets must be at least this far ahead
  const SEEK_WINDOW_MS = 1500; // how long a seek we issued may still be "in flight"
  const SEEK_TOLERANCE = 1.0; // s — |currentTime - target| for a `seeked` to count as ours
  const PENDING_MARGIN = 0.5; // s — below target - margin we assume the skip's seek hasn't landed
  const MARKER_RETRY_MS = 1000; // throttle for re-trying renderMarkers when the bar is missing
  const SEGMENT_RETRY_MS = [5000, 15000, 45000]; // transient SponsorBlock failures
  const HEATMAP_RETRY_MS = [1000, 3000, 6000, 10000];

  let cfg = SK.resolve();
  let videoId = null;
  let segments = [];
  let heat = [];
  let heatAttempt = 0;
  let heatTimer = null;
  let segTimer = null;
  let sponsorBlockSeen = false; // once SponsorBlock was seen on the page, it stays "installed"
  const allowed = new Set(); // segment UUIDs the user chose to watch
  let ourSeek = null; // { target, until } — a seek we issued, waiting for its `seeked`
  let pendingSkip = null; // { target, until } — a skip whose seek hasn't landed yet
  let skipChain = []; // segments auto-skipped back to back (what one Undo reverts)

  const player = () => document.querySelector(SEL.player);
  const video = () => player()?.querySelector('video');
  const isAd = () => !!player()?.classList.contains('ad-showing');
  // The extension injects its elements only after it loads, so check on every call and memoise.
  function sponsorBlockInstalled() {
    if (sponsorBlockSeen) return true;
    try {
      if (document.querySelector(SEL.sponsorBlock)) sponsorBlockSeen = true;
    } catch {
      /* ignore */
    }
    return sponsorBlockSeen;
  }
  const isLive = () => video()?.duration === Infinity;
  // False once the extension context is gone (reloaded/updated); retrying is pointless then.
  function alive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }
  const isWatchVideo = (target) => !!player()?.contains(target);

  function currentId() {
    if (location.pathname !== '/watch') return null;
    const id = new URLSearchParams(location.search).get('v');
    return ID_RE.test(id || '') ? id : null;
  }

  async function send(msg) {
    try {
      return await chrome.runtime.sendMessage(msg);
    } catch {
      return null; // extension reloaded — content.js already tells the user to refresh
    }
  }

  function mode(seg) {
    if (!cfg.enabled || sponsorBlockInstalled()) return 'off';
    return cfg.categories[seg.category] || 'off';
  }

  // Segments submitted against a different duration (re-uploads, edits) would skip the wrong part.
  function fresh(seg) {
    const d = video()?.duration;
    return !seg.videoDuration || !d || !isFinite(d) || Math.abs(seg.videoDuration - d) <= STALE_TOLERANCE;
  }

  const skippable = () => segments.filter((s) => s.actionType === 'skip' && s.end > s.start && fresh(s));
  const labelOf = (seg) => SK.category(seg.category)?.label || t('skip.segmento');

  // ---------- player overlay: Skip / Jump ahead buttons + "Skipped" notice ----------

  let actionsEl, skipBtn, jumpBtn, noticeEl, noticeTimer, markersEl;
  let markersPending = false; // last render couldn't draw (no bar/duration yet, or an ad) — retry
  let lastRenderAt = 0;
  let shownSkip = null;
  let shownJumpTime = null;

  function ensureUI() {
    const p = player();
    if (!p) return false;
    if (!actionsEl) {
      skipBtn = el('button', { class: 'daq-skip-btn', type: 'button' });
      jumpBtn = el('button', { class: 'daq-skip-btn daq-jump-btn', type: 'button' });
      actionsEl = el('div', { class: 'daq-player-actions' }, [jumpBtn, skipBtn]);
      noticeEl = el('div', { class: 'daq-skip-notice', role: 'status' });
      skipBtn.hidden = jumpBtn.hidden = noticeEl.hidden = true;
      // Keep clicks from reaching the player (which would toggle play/pause or fullscreen).
      for (const node of [actionsEl, noticeEl]) {
        for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick']) {
          node.addEventListener(type, (e) => e.stopPropagation());
        }
      }
      skipBtn.addEventListener('click', () => shownSkip && skip(shownSkip));
      jumpBtn.addEventListener('click', () => shownJumpTime != null && seek(shownJumpTime));
    }
    if (actionsEl.parentElement !== p) p.append(actionsEl, noticeEl);
    return true;
  }

  // Keep clear of YouTube's own bottom-corner overlays (they change with fullscreen and per video).
  const OVERLAY_GAP = 12;
  function layoutOverlay() {
    const p = player();
    if (!p || !actionsEl) return;
    const pr = p.getBoundingClientRect();
    const base = p.classList.contains('ytp-big-mode') ? 100 : 72; // above the control bar
    const lift = (selector) => {
      let bottom = base;
      for (const node of p.querySelectorAll(selector)) {
        const r = node.getBoundingClientRect();
        if (r.width && r.height) bottom = Math.max(bottom, pr.bottom - r.top + OVERLAY_GAP);
      }
      return `${Math.round(bottom)}px`;
    };
    actionsEl.style.bottom = lift(SEL.obstaclesRight);
    noticeEl.style.bottom = lift(SEL.obstaclesLeft);
  }

  function showSkip(seg) {
    if (!skipBtn || seg === shownSkip) return;
    shownSkip = seg;
    skipBtn.hidden = !seg;
    if (seg) skipBtn.replaceChildren(el('span', { text: t('skip.pular', { categoria: labelOf(seg).toLowerCase() }) }), icon('next'));
  }

  function showJump(target) {
    if (!jumpBtn) return;
    const time = target ? target.time : null;
    if (time === shownJumpTime) return;
    shownJumpTime = time;
    jumpBtn.hidden = !target;
    if (target) jumpBtn.replaceChildren(el('span', { text: target.label }), icon('fastForward'));
  }

  function hideNotice() {
    clearTimeout(noticeTimer);
    skipChain = [];
    if (noticeEl) noticeEl.hidden = true;
  }

  function showNotice(seg) {
    if (!noticeEl) return;
    const undo = el('button', { class: 'daq-skip-undo', type: 'button', text: t('skip.desfazer') });
    undo.addEventListener('click', () => {
      // Undo reverts the whole chain of back-to-back skips, plus any other skippable segment
      // that also covers the place we're returning to (overlapping segments).
      const chain = skipChain.length ? skipChain.slice() : [seg];
      const target = chain[0].start;
      for (const s of chain) allowed.add(s.uuid);
      for (const s of skippable()) if (s.start <= target && target < s.end) allowed.add(s.uuid);
      hideNotice();
      seek(target);
    });
    noticeEl.replaceChildren(el('span', { text: t('skip.pulado', { categoria: labelOf(seg).toLowerCase() }) }), undo);
    noticeEl.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideNotice, NOTICE_MS);
  }

  // ---------- seeking ----------

  // Routed through bridge.js → player.seekTo(), the same path YouTube's own UI uses.
  function seek(time) {
    if (!video()) return;
    pendingSkip = null;
    ourSeek = { target: time, until: performance.now() + SEEK_WINDOW_MS };
    window.postMessage({ source: 'daqueue', type: 'seek', time }, location.origin);
  }

  function skip(seg) {
    const v = video();
    if (!v) return;
    // Skipping an outro straight to the end lets DaQueue's auto-advance take over.
    const target = isFinite(v.duration) ? Math.min(seg.end, v.duration) : seg.end;
    seek(target);
    // Until the seek lands, timeupdate still reports a time inside the segment: don't skip twice.
    pendingSkip = { target, until: performance.now() + SEEK_WINDOW_MS };
    if (!(noticeEl && !noticeEl.hidden)) skipChain = [];
    if (!skipChain.includes(seg)) skipChain.push(seg);
    showSkip(null);
    showNotice(seg);
  }

  // ---------- Jump ahead ----------

  function jumpTarget(agora) {
    const highlight = segments.find((s) => s.actionType === 'poi' && fresh(s) && s.start > agora + 5);
    if (highlight) return { time: highlight.start, label: t('skip.irDestaque') };
    if (heat.length < 3) return null;
    const here = heat.find((m) => agora >= m.start && agora < m.start + m.dur)?.v ?? 0;
    for (let i = 1; i < heat.length - 1; i++) {
      const m = heat[i];
      if (m.start < agora + JUMP_MIN_AHEAD) continue;
      const isPeak = m.v >= heat[i - 1].v && m.v >= heat[i + 1].v;
      if (isPeak && m.v >= 0.5 && m.v >= here + 0.15) return { time: m.start, label: t('skip.avancar') };
    }
    return null;
  }

  // ---------- main loop (driven by timeupdate, ~4x/second) ----------

  function tick() {
    if (currentId() !== videoId) load();
    if (sponsorBlockInstalled()) {
      // A extensão SponsorBlock apareceu (talvez depois de nós): ela cuida dos pulos e das
      // marcas. O botão "Jump ahead" continua, como diz o README. mode() já devolve 'off'.
      if (markersEl || markersPending) dropMarkers();
    } else if (segments.length) {
      // YouTube rebuilds the progress bar (e.g. when chapters load), dropping our marks.
      if (markersEl) {
        if (!markersEl.isConnected) renderMarkers();
      } else if (markersPending && performance.now() - lastRenderAt >= MARKER_RETRY_MS) {
        renderMarkers();
      }
    }
    const v = video();
    if (!v || !videoId || isAd() || !ensureUI() || isLive()) {
      showSkip(null);
      showJump(null);
      return;
    }
    layoutOverlay();
    const agora = v.currentTime;
    if (pendingSkip) {
      if (performance.now() > pendingSkip.until || agora >= pendingSkip.target - PENDING_MARGIN) pendingSkip = null;
      else return; // our skip is still seeking
    }
    let offer = null;
    for (const s of skippable()) {
      if (agora < s.start || agora >= s.end - END_GUARD || allowed.has(s.uuid)) continue;
      const m = mode(s);
      if (m === 'auto') {
        skip(s);
        return;
      }
      if (m === 'button' && !offer) offer = s;
    }
    showSkip(offer);
    showJump(cfg.jumpAhead ? jumpTarget(agora) : null);
  }

  // ---------- progress-bar markers ----------

  function dropMarkers() {
    markersEl?.remove();
    markersEl = null;
    markersPending = false;
  }

  const pct = (x) => Math.min(100, Math.max(0, x));

  function renderMarkers() {
    dropMarkers();
    lastRenderAt = performance.now();
    if (sponsorBlockInstalled()) return;
    if (isAd()) {
      markersPending = true; // the ad's duration/bar aren't ours to mark; redraw once it ends
      return;
    }
    const d = video()?.duration;
    if (d === Infinity) return; // live: nothing to mark
    const bar = player()?.querySelector(SEL.progress);
    if (!bar || !d || !isFinite(d)) {
      markersPending = true;
      return;
    }
    const spans = [];
    for (const s of segments) {
      if (!Number.isFinite(s.start) || !Number.isFinite(s.end)) continue;
      const cat = SK.category(s.category);
      if (!cat || !fresh(s)) continue;
      const isPoi = s.actionType === 'poi';
      if (isPoi ? !cfg.jumpAhead || !cfg.enabled : mode(s) === 'off') continue;
      const span = el('span', { class: `daq-seg${isPoi ? ' daq-seg-poi' : ''}`, title: cat.label });
      const left = pct((s.start / d) * 100);
      span.style.left = `${left}%`;
      if (!isPoi) span.style.width = `${Math.min(pct(((s.end - s.start) / d) * 100), 100 - left)}%`;
      span.style.background = cat.color;
      spans.push(span);
    }
    if (!spans.length) return; // nothing to draw — not a failure, no retry
    markersEl = el('div', { class: 'daq-seg-markers' }, spans);
    bar.append(markersEl);
  }

  // ---------- per-video loading ----------

  function requestHeatmap(id) {
    window.postMessage({ source: 'daqueue', type: 'getHeatmap', videoId: id }, location.origin);
  }

  const wanted = () => cfg.enabled || cfg.jumpAhead;

  // Only well-formed segments get in; everything downstream assumes finite numbers.
  function sanitize(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(
      (s) =>
        s &&
        typeof s === 'object' &&
        Number.isFinite(s.start) &&
        Number.isFinite(s.end) &&
        (s.actionType !== 'skip' || s.end > s.start)
    );
  }

  function applySegments(result) {
    segments = sanitize(result);
    renderMarkers();
    tick();
  }

  // null/undefined = transient failure (network, 5xx, 429): try again a few times, same video only.
  function scheduleSegmentRetry(id, n) {
    if (n >= SEGMENT_RETRY_MS.length || videoId !== id || !alive()) return;
    clearTimeout(segTimer);
    segTimer = setTimeout(async () => {
      segTimer = null;
      if (videoId !== id || !alive()) return;
      const result = await send({ type: 'segments', id });
      if (videoId !== id) return;
      if (result == null) scheduleSegmentRetry(id, n + 1);
      else applySegments(result);
    }, SEGMENT_RETRY_MS[n]);
  }

  async function load() {
    const id = currentId();
    if (id === videoId) return;
    videoId = id;
    clearTimeout(heatTimer);
    clearTimeout(segTimer);
    heatTimer = segTimer = null;
    segments = [];
    heat = [];
    heatAttempt = 0;
    allowed.clear();
    ourSeek = null;
    pendingSkip = null;
    lastRenderAt = 0;
    dropMarkers();
    showSkip(null);
    showJump(null);
    hideNotice(); // also resets the skip chain
    if (!id || !wanted()) return; // both features off → no SponsorBlock request at all
    requestHeatmap(id);
    const result = await send({ type: 'segments', id });
    if (videoId !== id) return; // navigated away meanwhile
    if (result == null) {
      scheduleSegmentRetry(id, 0);
      return;
    }
    applySegments(result);
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.source !== 'daqueue-bridge' || e.data.type !== 'heatmap') return;
    if (e.data.videoId !== videoId) return;
    heat = Array.isArray(e.data.markers) ? e.data.markers : [];
    clearTimeout(heatTimer);
    heatTimer = null;
    // Page data can land after navigation finishes — ask again a few times, with growing gaps.
    if (!heat.length && heatAttempt < HEATMAP_RETRY_MS.length) {
      const id = videoId;
      heatTimer = setTimeout(() => {
        heatTimer = null;
        if (videoId === id && !heat.length) requestHeatmap(id);
      }, HEATMAP_RETRY_MS[heatAttempt++]);
    }
  });

  // ---------- events ----------

  document.addEventListener('timeupdate', (e) => isWatchVideo(e.target) && tick(), true);
  document.addEventListener(
    'seeked',
    (e) => {
      if (!isWatchVideo(e.target)) return;
      const agora = e.target.currentTime;
      if (ourSeek) {
        const mine = performance.now() <= ourSeek.until && Math.abs(agora - ourSeek.target) < SEEK_TOLERANCE;
        if (performance.now() > ourSeek.until || mine) ourSeek = null; // expired or consumed
        if (mine) return;
      }
      // The user sought into a segment: let it play (ads have their own timeline, so not then).
      if (!isAd()) {
        for (const s of skippable()) if (agora >= s.start && agora < s.end) allowed.add(s.uuid);
      }
      tick();
    },
    true
  );
  for (const type of ['loadedmetadata', 'durationchange']) {
    document.addEventListener(type, (e) => isWatchVideo(e.target) && renderMarkers(), true);
  }
  document.addEventListener('yt-navigate-finish', () => {
    if (currentId() === videoId) {
      // Same video (load() would return early): the heatmap may simply not have been ready before.
      if (videoId && wanted() && !heat.length) requestHeatmap(videoId);
      return;
    }
    load();
  });
  // Fullscreen swaps in YouTube's quick-action row; re-place once its layout has settled.
  document.addEventListener('fullscreenchange', () => setTimeout(layoutOverlay, 300));
  window.addEventListener('resize', layoutOverlay);

  // Settings first, so a user who turned everything off never triggers a lookup.
  chrome.storage.local
    .get('settings')
    .then(({ settings }) => {
      cfg = SK.resolve(settings);
      load();
    })
    .catch(() => {
      /* context invalidated: nothing to do until the tab is reloaded */
    });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    const wasWanted = wanted();
    cfg = SK.resolve(changes.settings.newValue);
    if (!wasWanted && wanted()) videoId = null; // re-enabled: fetch for the current video
    renderMarkers();
    shownSkip = undefined; // force the buttons to re-evaluate
    shownJumpTime = undefined;
    tick();
  });
})();
