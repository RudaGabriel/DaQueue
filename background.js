// DaQueue service worker: single owner of all queue mutations.
//
// Incognito: the extension runs in "spanning" mode (one worker for both), so the
// queue is kept per context — normal windows use storage.local (persisted to disk),
// incognito windows use storage.session (memory only, wiped when the last
// incognito window closes). Settings are shared.

// Textos da interface (pt-BR/en-US pelo idioma do navegador): define DaQueueI18n.
importScripts('ui/i18n.js');
const { t } = self.DaQueueI18n;

const DEFAULT_SETTINGS = { autoAdvance: true, collapsed: false };
const ID_RE = /^[\w-]{11}$/;
const YT_ORIGIN = 'https://www.youtube.com';
const FETCH_TIMEOUT_MS = 8000;
const MAX_TEXT = 300; // cap for titles/channels coming from page DOM

// Content scripts need this to read the incognito queue from storage.session.
chrome.storage.session
  .setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' })
  .catch((err) => console.warn('[DaQueue] setAccessLevel', err));

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanText = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

// A hung server must never leave a request (and the caller awaiting it) pending forever.
function fetchWithTimeout(url) {
  return fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

function queueArea(incognito) {
  return incognito ? chrome.storage.session : chrome.storage.local;
}

function parseVideoId(url) {
  try {
    const u = new URL(url);
    const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
    return ID_RE.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

async function getQueue(incognito) {
  const { queue } = await queueArea(incognito).get('queue');
  // Corrupt/foreign data must not break every handler: keep only well-formed items.
  return Array.isArray(queue) ? queue.filter((v) => isObject(v) && ID_RE.test(v.id || '')) : [];
}

// Serialize every read-modify-write cycle (queue *and* settings) so concurrent
// messages can't clobber each other. Tasks must never call serialize() themselves.
let lock = Promise.resolve();
function serialize(task) {
  const run = lock.then(task);
  lock = run.catch(() => {});
  return run;
}

function mutate(incognito, fn) {
  return serialize(async () => {
    const queue = await getQueue(incognito);
    const result = fn(queue);
    await queueArea(incognito).set({ queue });
    return result;
  });
}

async function fetchMeta(id) {
  try {
    const target = encodeURIComponent(`${YT_ORIGIN}/watch?v=${id}`);
    const res = await fetchWithTimeout(`${YT_ORIGIN}/oembed?format=json&url=${target}`);
    if (!res.ok) return null;
    const json = await res.json();
    return isObject(json) ? json : null;
  } catch {
    return null;
  }
}

// next=true puts the video at the front ("play next"); if it's already queued it's
// moved to the front instead of duplicated.
async function addVideo(incognito, id, hint, next = false) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return { status: 'invalid' };
  hint = isObject(hint) ? hint : {};
  const existing = await getQueue(incognito);
  const queued = existing.some((v) => v.id === id);
  if (queued && !next) return { status: 'duplicate', length: existing.length };

  const meta = queued ? null : await fetchMeta(id);
  return mutate(incognito, (q) => {
    const i = q.findIndex((v) => v.id === id);
    if (i >= 0) {
      if (!next) return { status: 'duplicate', length: q.length };
      if (i === 0) return { status: 'already-next', length: q.length };
      q.unshift(q.splice(i, 1)[0]);
      return { status: 'moved', length: q.length };
    }
    const item = {
      id,
      title: cleanText(meta?.title) || cleanText(hint.title) || id,
      channel: cleanText(meta?.author_name) || cleanText(hint.channel),
      thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      addedAt: Date.now(),
    };
    if (next) q.unshift(item);
    else q.push(item);
    return { status: next ? 'added-next' : 'added', length: q.length };
  });
}

function addResultText(res) {
  switch (res?.status) {
    case 'added': return t('fundo.adicionado', { n: res.length });
    case 'added-next': return t('fundo.tocaraSeguir');
    case 'moved': return t('fundo.movido');
    case 'already-next': return t('fundo.jaSeguinte');
    case 'duplicate': return t('fundo.duplicado');
    default: return t('fundo.erroAdicionar');
  }
}

// Dominant thumbnail hue for YouTube-style tinted highlights. Done here because
// the service worker can read i.ytimg.com pixels (host permission bypasses CORS);
// a content script's canvas would be tainted.
const colorCache = new Map();
const COLOR_CACHE_MAX = 500;

function thumbColor(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (!colorCache.has(id)) {
    if (colorCache.size >= COLOR_CACHE_MAX) colorCache.delete(colorCache.keys().next().value); // oldest
    const job = computeThumbColor(id).catch(() => null);
    colorCache.set(id, job);
    // Don't remember failures (network blips): the next request retries.
    job.then((c) => {
      if (!c && colorCache.get(id) === job) colorCache.delete(id);
    });
  }
  return colorCache.get(id);
}

async function computeThumbColor(id) {
  const res = await fetchWithTimeout(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`);
  if (!res.ok) return null;
  const w = 32, h = 18;
  const bitmap = await createImageBitmap(await res.blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' });
  const ctx = new OffscreenCanvas(w, h).getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, w, h);

  // Circular mean of hue, weighted by saturation² so vivid colours dominate.
  let x = 0, y = 0, satSum = 0, count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (l < 0.08 || l > 0.92 || max === min) continue;
    const d = max - min;
    const s = d / (1 - Math.abs(2 * l - 1));
    const hue =
      max === r ? ((g - b) / d + 6) % 6
      : max === g ? (b - r) / d + 2
      : (r - g) / d + 4;
    const angle = (hue / 6) * 2 * Math.PI;
    x += Math.cos(angle) * s * s;
    y += Math.sin(angle) * s * s;
    satSum += s;
    count++;
  }
  const avgSat = count ? satSum / count : 0;
  if (avgSat < 0.1) return { h: 0, s: 0 }; // near-greyscale thumbnail → neutral highlight
  const hueDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { h: Math.round(hueDeg), s: Math.round(Math.min(Math.max(avgSat * 100, 25), 60)) };
}

// ---- Segment skipping: SponsorBlock lookup ----
// Privacy: only the first 4 hex chars of sha256(videoId) are sent; SponsorBlock returns
// segments for every video sharing that prefix and we pick ours out locally.
// Data: https://sponsor.ajay.app, CC BY-NC-SA 4.0.
const SB_API = 'https://sponsor.ajay.app/api/skipSegments';
const SB_CATEGORIES = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic', 'poi_highlight'];
const SEGMENT_TTL = 10 * 60 * 1000;
const SEGMENT_CACHE_MAX = 200;
const segmentCache = new Map(); // id -> { at, segments }
const segmentInflight = new Map(); // id -> Promise (dedupes concurrent lookups)

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Resolves to an array (definitive answer, possibly empty) or null (transient
// failure: offline, timeout, 5xx, 429…) so the caller knows it may retry.
function getSegments(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return Promise.resolve([]);
  const hit = segmentCache.get(id);
  if (hit && Date.now() - hit.at < SEGMENT_TTL) return Promise.resolve(hit.segments);
  if (!segmentInflight.has(id)) {
    const job = fetchSegments(id).finally(() => segmentInflight.delete(id));
    segmentInflight.set(id, job);
  }
  return segmentInflight.get(id);
}

async function fetchSegments(id) {
  try {
    const prefix = (await sha256Hex(id)).slice(0, 4);
    const query =
      `categories=${encodeURIComponent(JSON.stringify(SB_CATEGORIES))}` +
      `&actionTypes=${encodeURIComponent(JSON.stringify(['skip', 'poi']))}`;
    const res = await fetchWithTimeout(`${SB_API}/${prefix}?${query}`);
    let segments = [];
    if (res.ok) {
      const body = await res.json();
      const entry = Array.isArray(body) ? body.find((v) => v?.videoID === id) : null;
      segments = (Array.isArray(entry?.segments) ? entry.segments : [])
        .filter((s) => isObject(s) && Array.isArray(s.segment) && s.segment.length === 2)
        .map((s) => ({
          // Unique per segment even if the API ever omits UUID ('' would make one
          // "watch this segment" choice apply to every UUID-less segment).
          uuid: typeof s.UUID === 'string' && s.UUID ? s.UUID : `${s.category}:${s.segment[0]}:${s.segment[1]}`,
          category: s.category,
          actionType: s.actionType,
          start: +s.segment[0],
          end: +s.segment[1],
          videoDuration: +s.videoDuration || 0,
        }))
        .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end >= s.start)
        .sort((a, b) => a.start - b.start);
    } else if (res.status !== 404) {
      return null; // server trouble: don't cache, caller may retry
    }
    if (segmentCache.size >= SEGMENT_CACHE_MAX) segmentCache.delete(segmentCache.keys().next().value);
    segmentCache.set(id, { at: Date.now(), segments });
    return segments;
  } catch {
    return null; // network error / timeout / bad JSON
  }
}

// Only known keys with the right types get stored; anything else is dropped.
function cleanSettingsPatch(patch) {
  const out = {};
  if (!isObject(patch)) return out;
  if (typeof patch.autoAdvance === 'boolean') out.autoAdvance = patch.autoAdvance;
  if (typeof patch.collapsed === 'boolean') out.collapsed = patch.collapsed;
  if (isObject(patch.skip)) out.skip = patch.skip; // validated on read by DaQueueSkip.resolve()
  return out;
}

function setSettings(patch) {
  return serialize(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    const next = { ...DEFAULT_SETTINGS, ...(isObject(settings) ? settings : {}), ...cleanSettingsPatch(patch) };
    await chrome.storage.local.set({ settings: next });
    return next;
  });
}

// Each handler gets (message, incognito) — incognito comes from the sender tab.
const handlers = {
  add: async (m, inc) => {
    const res = await addVideo(inc, m.id, m.hint, !!m.next);
    return { ...res, text: addResultText(res) };
  },
  remove: (m, inc) =>
    mutate(inc, (q) => {
      const i = q.findIndex((v) => v.id === m.id);
      if (i >= 0) q.splice(i, 1);
    }),
  // The id (when sent) is authoritative: if the queue changed since the sender
  // computed `from`, locate the dragged item by id instead of moving a stranger.
  move: (m, inc) =>
    mutate(inc, (q) => {
      if (!Number.isInteger(m.to)) return;
      let from = m.from;
      if (typeof m.id === 'string' && q[from]?.id !== m.id) from = q.findIndex((v) => v.id === m.id);
      if (!Number.isInteger(from) || from < 0 || from >= q.length) return;
      const [item] = q.splice(from, 1);
      q.splice(Math.max(0, Math.min(m.to, q.length)), 0, item);
    }),
  clear: (_m, inc) => mutate(inc, (q) => void q.splice(0)),
  next: (_m, inc) => mutate(inc, (q) => q.shift() || null),
  take: (m, inc) =>
    mutate(inc, (q) => {
      const i = q.findIndex((v) => v.id === m.id);
      return i >= 0 ? q.splice(i, 1)[0] : null;
    }),
  setSettings: (m) => setSettings(m.patch),
  color: (m) => thumbColor(m.id),
  segments: (m) => getSegments(m.id),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // hasOwn: 'constructor', 'toString'… must not resolve through the prototype chain.
  if (!isObject(msg) || typeof msg.type !== 'string' || !Object.hasOwn(handlers, msg.type)) return false;
  const handler = handlers[msg.type];
  // Tabs report their own mode; the popup (no tab) passes it explicitly.
  const incognito = sender.tab ? !!sender.tab.incognito : !!msg.incognito;
  let result;
  try {
    result = handler(msg, incognito);
  } catch (err) {
    result = Promise.reject(err);
  }
  Promise.resolve(result).then(
    (value) => sendResponse(value === undefined ? null : value),
    (err) => {
      console.warn('[DaQueue]', msg.type, err);
      sendResponse({ error: String(err) });
    }
  );
  return true;
});

// ---- Badge: global text for normal windows, per-tab override for incognito tabs ----
const badgeText = (queue) => (queue.length ? String(queue.length) : '');

async function updateBadges() {
  const [normal, priv] = await Promise.all([getQueue(false), getQueue(true)]);
  await chrome.action.setBadgeText({ text: badgeText(normal) });
  const tabs = await chrome.tabs.query({});
  for (const aba of tabs) {
    if (aba.incognito) chrome.action.setBadgeText({ tabId: aba.id, text: badgeText(priv) }).catch(() => {});
  }
}

// Coalesce: storage bursts would otherwise run overlapping updates out of order.
let badgeRun = Promise.resolve();
function scheduleBadges() {
  badgeRun = badgeRun.then(updateBadges).catch((err) => console.warn('[DaQueue] badge', err));
}

chrome.action.setBadgeBackgroundColor({ color: '#cc0000' }).catch(() => {});
scheduleBadges();
chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === 'local' || area === 'session') && changes.queue) scheduleBadges();
});
// Any status change (not only 'complete'): a fresh incognito tab must never show
// the normal queue's count, even briefly.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!tab?.incognito || !info.status) return;
  try {
    await chrome.action.setBadgeText({ tabId, text: badgeText(await getQueue(true)) });
  } catch {
    /* tab closed meanwhile */
  }
});

// Incognito queue dies with the incognito session (through the lock, so an
// in-flight mutation can't write it back afterwards).
chrome.windows.onRemoved.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (!windows.some((w) => w.incognito)) await mutate(true, (q) => void q.splice(0));
  } catch (err) {
    console.warn('[DaQueue]', err);
  }
});

// ---- Install: context menus + default settings ----
// Menus first and independent of settings: a storage error must not leave the
// extension without its menus until the next update.
// Cria (ou recria) os menus de contexto; chamada na instalação e a cada início do
// navegador, para refletir uma mudança de idioma.
function criarMenus() {
  const link = { contexts: ['link'], targetUrlPatterns: ['*://www.youtube.com/watch*', '*://youtu.be/*'] };
  const page = { contexts: ['page'], documentUrlPatterns: ['*://www.youtube.com/watch*'] };
  const logError = () => {
    if (chrome.runtime.lastError) console.warn('[DaQueue] menu', chrome.runtime.lastError.message);
  };
  chrome.contextMenus.removeAll(() => {
    logError();
    chrome.contextMenus.create({ id: 'daq-add-link', title: t('menu.adicionarLink'), ...link }, logError);
    chrome.contextMenus.create({ id: 'daq-next-link', title: t('menu.tocarSeguinteLink'), ...link }, logError);
    chrome.contextMenus.create({ id: 'daq-add-page', title: t('menu.adicionarPagina'), ...page }, logError);
    chrome.contextMenus.create({ id: 'daq-next-page', title: t('menu.tocarSeguintePagina'), ...page }, logError);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  criarMenus();
  setSettings({}).catch((err) => console.warn('[DaQueue] settings init', err));
});
chrome.runtime.onStartup.addListener(criarMenus);

function notifyTab(tabId, text) {
  if (tabId != null && tabId >= 0) chrome.tabs.sendMessage(tabId, { type: 'toast', text }).catch(() => {});
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const menuId = String(info.menuItemId);
    const url = menuId.endsWith('-link') ? info.linkUrl : info.pageUrl;
    const id = parseVideoId(url);
    if (!id) return;
    const res = await addVideo(!!tab?.incognito, id, {}, menuId.startsWith('daq-next'));
    notifyTab(tab?.id, addResultText(res));
  } catch (err) {
    console.warn('[DaQueue]', err);
    notifyTab(tab?.id, t('fundo.erroAdicionar'));
  }
});

// ---- Keyboard shortcut ----
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'play-next') return;
  try {
    tab ??= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (!tab || tab.id == null) return;
    if (tab.url?.startsWith(`${YT_ORIGIN}/`)) {
      try {
        // The content script answers {ok:true}; anything else means it isn't there.
        const ack = await chrome.tabs.sendMessage(tab.id, { type: 'playNext' });
        if (ack?.ok) return;
      } catch {
        // No content script in tab (e.g. not reloaded after install) — fall through.
      }
    }
    const item = await handlers.next(null, !!tab.incognito);
    if (item?.id) await chrome.tabs.create({ windowId: tab.windowId, url: `${YT_ORIGIN}/watch?v=${item.id}` });
  } catch (err) {
    console.warn('[DaQueue] play-next', err);
  }
});
