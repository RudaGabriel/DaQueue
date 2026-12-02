// Toolbar popup: the same queue view as the in-page panel, usable from any tab.
// - Queue + settings sync live through chrome.storage (same as YouTube tabs).
// - Incognito: the popup always runs as a normal extension page, so it checks its
//   window and passes `incognito` along with each message to the background.
// - Playing: in the active tab if it's YouTube (SPA navigation), else a new tab.
// - Now playing + mini controls come from the active YouTube tab's content script.
(async () => {
  'use strict';

  const { el, icon, toast, createQueueView } = window.DaQueueUI;
  const { t } = window.DaQueueI18n;
  // Idioma do documento do popup (pt-BR ou en-US), igual ao da interface.
  document.documentElement.lang = window.DaQueueI18n.idioma;
  const YT = 'https://www.youtube.com';
  const DEFAULT_SETTINGS = { autoAdvance: true, collapsed: false };

  // ---- theme: match YouTube's last-seen theme, else the system ----
  function applyTheme(ytTheme) {
    const dark = ytTheme ? ytTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.toggleAttribute('dark', dark);
  }
  applyTheme((await chrome.storage.local.get('ytTheme')).ytTheme);

  // ---- context ----
  const win = await chrome.windows.getCurrent();
  const incognito = !!win.incognito;
  const queueArea = incognito ? 'session' : 'local';
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const ytTab = activeTab?.url?.startsWith(`${YT}/`) ? activeTab : null;

  // undefined = background unreachable; null = handled with nothing to return.
  const send = (msg) => chrome.runtime.sendMessage({ ...msg, incognito }).catch(() => undefined);
  const tabMessage = (msg) => (ytTab ? chrome.tabs.sendMessage(ytTab.id, msg).catch(() => null) : Promise.resolve(null));

  async function play(id) {
    const url = `${YT}/watch?v=${id}`;
    if (!ytTab) {
      await chrome.tabs.create({ url, windowId: win.id });
      return;
    }
    // Content script may be missing (tab not reloaded since install) → plain navigation.
    // It acknowledges with {ok:true}; anything else counts as not delivered.
    const delivered = await chrome.tabs
      .sendMessage(ytTab.id, { type: 'navigate', id })
      .then((ack) => !!ack?.ok, () => false);
    if (!delivered) await chrome.tabs.update(ytTab.id, { url });
  }

  // ---- view ----
  const openYouTube = el('button', { class: 'daq-pill', type: 'button' }, [icon('play'), el('span', { text: t('popup.abrirYouTube') })]);
  openYouTube.addEventListener('click', () => {
    chrome.tabs.create({ url: `${YT}/`, windowId: win.id });
    window.close();
  });

  let now = null;

  // One play action at a time: a double click must not take two videos off the queue.
  let playing = false;
  async function exclusive(task) {
    if (playing) return;
    playing = true;
    try {
      await task();
    } catch (err) {
      console.warn('[DaQueue]', err);
      toast(t('popup.erroReproduzir'));
    } finally {
      playing = false;
    }
  }

  const view = createQueueView({
    mode: 'popup',
    send,
    emptyExtra: openYouTube,
    onPlayItem: (id) =>
      exclusive(async () => {
        const item = await send({ type: 'take', id });
        if (item?.id) await play(item.id);
      }),
    onPlayNext: () =>
      exclusive(async () => {
        const item = await send({ type: 'next' });
        if (item?.id) await play(item.id);
        else if (item === null) toast(t('popup.filaVazia'));
        else toast(t('popup.erroProximo'));
      }),
    async onAddCurrent() {
      if (!now) return;
      const res = await send({ type: 'add', id: now.id, hint: { title: now.title, channel: now.channel } });
      if (res?.text) toast(res.text);
    },
    async onTogglePlay() {
      const res = await tabMessage({ type: 'togglePlay' });
      if (res) view.setPaused(res.paused);
    },
  });
  // ---- tabs: Queue | Skipping ----
  // YouTube channel-page style: text tabs with a sliding underline. On switch the panes
  // slide/cross-fade and the popup height animates between the two panes' natural sizes.
  const skipUI = buildSkipSettings((skip) => send({ type: 'setSettings', patch: { skip } }));
  const TABS = [['queue', t('popup.abaFila')], ['skip', t('popup.abaPular')]];
  const tabBar = el('div', { class: 'daq-tabs', role: 'tablist' });
  const indicator = el('div', { class: 'daq-tab-indicator', 'aria-hidden': 'true' });
  const panes = {
    queue: el('div', { class: 'daq-pane', role: 'tabpanel' }, view.el),
    skip: el('div', { class: 'daq-pane', role: 'tabpanel' }, skipUI.el),
  };
  const panesEl = el('div', { class: 'daq-panes' }, [panes.queue, panes.skip]);
  for (const [id, label] of TABS) {
    const tab = el('button', { class: 'daq-tab', type: 'button', role: 'tab', 'data-tab': id, text: label });
    tab.addEventListener('click', () => selectTab(id));
    tabBar.append(tab);
  }
  tabBar.append(indicator);

  const SLIDE = 24; // px
  const DURATION = 260;
  const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let currentTab = null;
  let settle = null; // finishes an in-flight switch immediately

  function placeIndicator(animate) {
    const tab = tabBar.querySelector('.daq-tab[aria-selected="true"]');
    if (!tab) return;
    const inset = 24;
    if (!animate) indicator.style.transition = 'none';
    indicator.style.width = `${tab.offsetWidth - inset * 2}px`;
    indicator.style.transform = `translateX(${tab.offsetLeft + inset}px)`;
    if (!animate) {
      void indicator.offsetWidth;
      indicator.style.transition = '';
    }
  }

  function selectTab(id) {
    if (id === currentTab) return;
    settle?.();
    const prevId = currentTab;
    currentTab = id;
    try {
      localStorage.setItem('daq-tab', id);
    } catch {
      /* storage unavailable: just don't remember the tab */
    }
    for (const tab of tabBar.querySelectorAll('.daq-tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
    placeIndicator(!!prevId && !reduceMotion);

    const next = panes[id];
    const prev = prevId ? panes[prevId] : null;
    if (!prev || reduceMotion) {
      for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== id;
      return;
    }

    const order = TABS.map(([chave]) => chave);
    const dir = Math.sign(order.indexOf(id) - order.indexOf(prevId));
    panesEl.classList.add('daq-switching');
    const fromHeight = panesEl.offsetHeight;
    // Outgoing pane becomes an overlay; the incoming one now defines the layout.
    prev.classList.add('daq-leaving');
    next.hidden = false;
    const toHeight = panesEl.offsetHeight;

    const timing = { duration: DURATION, easing: EASE };
    const anims = [
      next.animate([{ opacity: 0, transform: `translateX(${dir * SLIDE}px)` }, { opacity: 1, transform: 'none' }], timing),
      prev.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * SLIDE}px)` }], timing),
    ];
    if (fromHeight !== toHeight) {
      // Chrome resizes the popup window to follow the body, so this grows/shrinks it smoothly.
      anims.push(panesEl.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], timing));
    }

    let done = false;
    settle = () => {
      if (done) return;
      done = true;
      settle = null;
      for (const a of anims) a.cancel();
      prev.classList.remove('daq-leaving');
      prev.hidden = true;
      panesEl.classList.remove('daq-switching');
    };
    Promise.all(anims.map((a) => a.finished)).then(() => settle?.(), () => {});
  }

  document.body.classList.add('daq-scope');
  document.body.append(tabBar, panesEl);
  let startTab = 'queue';
  try {
    if (panes[localStorage.getItem('daq-tab')]) startTab = localStorage.getItem('daq-tab');
  } catch {
    /* default to the queue */
  }
  selectTab(startTab);
  // Layout (and fonts) settle after first paint; re-place the underline without animating.
  requestAnimationFrame(() => placeIndicator(false));

  // ---- state sync ----
  const [{ queue = [] }, { settings }] = await Promise.all([
    chrome.storage[queueArea].get('queue'),
    chrome.storage.local.get('settings'),
  ]);
  view.setState({ queue: Array.isArray(queue) ? queue : [], settings: { ...DEFAULT_SETTINGS, ...settings } });
  skipUI.render(window.DaQueueSkip.resolve(settings));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === queueArea && changes.queue) {
      const q = changes.queue.newValue;
      view.setState({ queue: Array.isArray(q) ? q : [] });
    }
    if (area === 'local' && changes.settings) {
      view.setState({ settings: { ...DEFAULT_SETTINGS, ...changes.settings.newValue } });
      skipUI.render(window.DaQueueSkip.resolve(changes.settings.newValue));
    }
    if (area === 'local' && changes.ytTheme) applyTheme(changes.ytTheme.newValue);
  });

  // ---- now playing: poll the active YouTube tab while the popup is open ----
  let polling = false; // a slow tab must not pile up overlapping polls
  async function pollNow() {
    if (polling) return;
    polling = true;
    let res;
    try {
      res = await tabMessage({ type: 'getNowPlaying' });
    } finally {
      polling = false;
    }
    now = res?.id ? { id: res.id, title: res.title, channel: res.channel } : null;
    view.setNowPlaying(now);
    if (res) view.setPaused(res.paused);
  }
  if (ytTab) {
    pollNow();
    setInterval(pollNow, 1000);
  }

  // ---- Skipping tab ----
  function buildSkipSettings(save) {
    const SK = window.DaQueueSkip;
    let cfg = SK.resolve();
    const commit = (next) => {
      cfg = next;
      render(cfg);
      save(cfg);
    };

    const master = el('input', { type: 'checkbox' });
    master.addEventListener('change', () => commit({ ...cfg, enabled: master.checked }));
    const header = el('div', { class: 'daq-header' }, [
      el('div', { class: 'daq-heading' }, [
        el('div', { class: 'daq-title', text: t('popup.skipTitulo') }),
        el('div', { class: 'daq-sub', text: t('popup.skipSubtitulo') }),
      ]),
      el('label', { class: 'daq-toggle', title: t('popup.skipAtivarDica') }, [master, el('span', { class: 'daq-switch' })]),
    ]);

    const MODE_LABELS = { auto: t('popup.modoAuto'), button: t('popup.modoBotao'), off: t('popup.modoDesligado') };
    const rows = SK.CATEGORIES.map((cat) => {
      const buttons = SK.MODES.map((m) => {
        const b = el('button', { type: 'button', 'data-mode': m, text: MODE_LABELS[m] });
        b.addEventListener('click', () => commit({ ...cfg, categories: { ...cfg.categories, [cat.id]: m } }));
        return b;
      });
      const dot = el('span', { class: 'daq-cat-dot' });
      dot.style.background = cat.color;
      const row = el('div', { class: 'daq-cat' }, [
        dot,
        el('div', { class: 'daq-cat-text' }, [el('div', { class: 'daq-cat-label', text: cat.label }), el('div', { class: 'daq-cat-desc', title: cat.desc, text: cat.desc })]),
        el('div', { class: 'daq-seg-ctl', role: 'radiogroup', 'aria-label': cat.label }, buttons),
      ]);
      return { cat, row, buttons };
    });

    const jumpInput = el('input', { type: 'checkbox' });
    jumpInput.addEventListener('change', () => commit({ ...cfg, jumpAhead: jumpInput.checked }));
    const jumpDot = el('span', { class: 'daq-cat-dot' });
    jumpDot.style.background = SK.HIGHLIGHT.color;
    const jumpRow = el('div', { class: 'daq-cat' }, [
      jumpDot,
      el('div', { class: 'daq-cat-text' }, [
        el('div', { class: 'daq-cat-label', text: t('popup.avancarRotulo') }),
        el('div', { class: 'daq-cat-desc', title: t('popup.avancarDesc'), text: t('popup.avancarDesc') }),
      ]),
      el('label', { class: 'daq-toggle' }, [jumpInput, el('span', { class: 'daq-switch' })]),
    ]);

    const link = el('a', { href: 'https://sponsor.ajay.app', target: '_blank', rel: 'noopener', text: 'SponsorBlock' });
    const credit = el('div', { class: 'daq-credit' }, [t('popup.creditoAntes'), link, t('popup.creditoDepois')]);

    const body = el('div', { class: 'daq-settings-body' }, [...rows.map((r) => r.row), jumpRow]);
    const root = el('div', { class: 'daq-settings' }, [header, body, credit]);

    function render(next) {
      cfg = next;
      master.checked = cfg.enabled;
      jumpInput.checked = cfg.jumpAhead;
      body.classList.toggle('daq-disabled', !cfg.enabled);
      for (const { cat, buttons } of rows) {
        for (const b of buttons) b.setAttribute('aria-pressed', String(cfg.categories[cat.id] === b.dataset.mode));
      }
    }
    render(cfg);
    return { el: root, render };
  }
})().catch((err) => {
  // Never leave a blank popup: say what happened instead.
  console.error('[DaQueue] popup', err);
  const msg = document.createElement('div');
  msg.className = 'daq-empty';
  // Pode falhar antes de t existir; usa DaQueueI18n direto.
  msg.textContent = window.DaQueueI18n.t('popup.erroCarregar');
  document.body?.append(msg);
});
