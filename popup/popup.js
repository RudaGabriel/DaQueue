// Popup da barra de ferramentas: a mesma visualização da fila do painel na página, utilizável em qualquer aba.
// - A fila e as configurações sincronizam em tempo real pelo chrome.storage (como nas abas do YouTube).
// - Modo anônimo: o popup sempre roda como uma página comum da extensão, então verifica sua
//   janela e envia `incognito` junto com cada mensagem ao service worker.
// - Reprodução: na aba ativa, se for o YouTube (navegação SPA); caso contrário, em uma nova aba.
// - O vídeo em reprodução e os mini controles vêm do content script da aba ativa do YouTube.
(async () => {
  'use strict';

  const { el, icon, toast, createQueueView } = window.ProQueueUI;
  const { t } = window.ProQueueI18n;
  // Idioma do documento do popup (pt-BR ou en-US), igual ao da interface.
  document.documentElement.lang = window.ProQueueI18n.idioma;
  const YT = 'https://www.youtube.com';
  const { normalizar: normalizarConfig } = window.ProQueueConfig;
  // Aberto numa guia (ex.: para importar), e não no balão da barra de ferramentas.
  const emAba = !!(await chrome.tabs.getCurrent().catch(() => null));
  // Aberto numa guia inteira: o CSS centraliza o conteúdo num cartão (html.pq-em-aba).
  document.documentElement.classList.toggle('pq-em-aba', emAba);
  const parametros = new URLSearchParams(location.search);

  // ---- tema: acompanha o último tema visto no YouTube; senão, o do sistema ----
  function applyTheme(ytTheme) {
    const dark = ytTheme ? ytTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.toggleAttribute('dark', dark);
  }
  applyTheme((await chrome.storage.local.get('ytTheme')).ytTheme);

  // ---- contexto ----
  const win = await chrome.windows.getCurrent();
  const incognito = !!win.incognito;
  const queueArea = incognito ? 'session' : 'local';
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const ytTab = activeTab?.url?.startsWith(`${YT}/`) ? activeTab : null;

  // undefined = service worker inacessível; null = tratado, sem nada a retornar.
  const send = (msg) => chrome.runtime.sendMessage({ ...msg, incognito }).catch(() => undefined);
  const tabMessage = (msg) => (ytTab ? chrome.tabs.sendMessage(ytTab.id, msg).catch(() => null) : Promise.resolve(null));

  async function play(id) {
    const url = `${YT}/watch?v=${id}`;
    if (!ytTab) {
      await chrome.tabs.create({ url, windowId: win.id });
      return;
    }
    // O content script pode não existir (aba não recarregada desde a instalação) → navegação simples.
    // Ele confirma com {ok:true}; qualquer outra resposta conta como não entregue.
    const delivered = await chrome.tabs
      .sendMessage(ytTab.id, { type: 'navigate', id })
      .then((ack) => !!ack?.ok, () => false);
    if (!delivered) await chrome.tabs.update(ytTab.id, { url });
  }

  // ---- visualização ----
  const openYouTube = el('button', { class: 'pq-pill', type: 'button' }, [icon('play'), el('span', { text: t('popup.abrirYouTube') })]);
  openYouTube.addEventListener('click', () => {
    chrome.tabs.create({ url: `${YT}/`, windowId: win.id });
    window.close();
  });

  let now = null;

  // Uma ação de reprodução por vez: um clique duplo não pode retirar dois vídeos da fila.
  let playing = false;
  async function exclusive(task) {
    if (playing) return;
    playing = true;
    try {
      await task();
    } catch (err) {
      console.warn('[ProQueue]', err);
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
  // ---- abas: Fila | Pular ----
  // Estilo da página de canal do YouTube: abas de texto com sublinhado deslizante. Ao trocar, os painéis
  // deslizam ou fazem cross-fade, e a altura do popup anima entre os tamanhos naturais dos dois painéis.
  const skipUI = buildSkipSettings((skip) => send({ type: 'setSettings', patch: { skip } }));
  const opcoesUI = window.ProQueueOpcoes.criar({
    send,
    toast,
    emAba,
    lerFila: async () => {
      const { queue: fila } = await chrome.storage[queueArea].get('queue');
      return Array.isArray(fila) ? fila : [];
    },
  });
  const TABS = [['queue', t('popup.abaFila')], ['skip', t('popup.abaPular')], ['opcoes', t('popup.abaOpcoes')]];
  const tabBar = el('div', { class: 'pq-tabs', role: 'tablist' });
  const indicator = el('div', { class: 'pq-tab-indicator', 'aria-hidden': 'true' });
  const panes = {
    queue: el('div', { class: 'pq-pane', role: 'tabpanel' }, view.el),
    skip: el('div', { class: 'pq-pane', role: 'tabpanel' }, skipUI.el),
    opcoes: el('div', { class: 'pq-pane', role: 'tabpanel' }, opcoesUI.el),
  };
  const panesEl = el('div', { class: 'pq-panes' }, Object.values(panes));
  for (const [id, label] of TABS) {
    const tab = el('button', { class: 'pq-tab', type: 'button', role: 'tab', 'data-tab': id, text: label });
    tab.addEventListener('click', () => selectTab(id));
    tabBar.append(tab);
  }
  tabBar.append(indicator);

  const SLIDE = 24; // px
  const DURATION = 260;
  const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let currentTab = null;
  let settle = null; // conclui imediatamente uma troca em andamento

  function placeIndicator(animate) {
    const tab = tabBar.querySelector('.pq-tab[aria-selected="true"]');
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
      localStorage.setItem('pq-tab', id);
    } catch {
      /* storage indisponível: apenas não memoriza a aba */
    }
    for (const tab of tabBar.querySelectorAll('.pq-tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === id));
    placeIndicator(!!prevId && !reduceMotion);

    const next = panes[id];
    const prev = prevId ? panes[prevId] : null;
    if (!prev || reduceMotion) {
      for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== id;
      return;
    }

    const order = TABS.map(([chave]) => chave);
    const dir = Math.sign(order.indexOf(id) - order.indexOf(prevId));
    panesEl.classList.add('pq-switching');
    const fromHeight = panesEl.offsetHeight;
    // O painel que sai vira uma sobreposição; o que entra passa a definir o layout.
    prev.classList.add('pq-leaving');
    next.hidden = false;
    const toHeight = panesEl.offsetHeight;

    const timing = { duration: DURATION, easing: EASE };
    const anims = [
      next.animate([{ opacity: 0, transform: `translateX(${dir * SLIDE}px)` }, { opacity: 1, transform: 'none' }], timing),
      prev.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dir * SLIDE}px)` }], timing),
    ];
    if (fromHeight !== toHeight) {
      // O Chrome redimensiona a janela do popup para acompanhar o body, então ela cresce ou diminui suavemente.
      anims.push(panesEl.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], timing));
    }

    let done = false;
    settle = () => {
      if (done) return;
      done = true;
      settle = null;
      for (const a of anims) a.cancel();
      prev.classList.remove('pq-leaving');
      prev.hidden = true;
      panesEl.classList.remove('pq-switching');
    };
    Promise.all(anims.map((a) => a.finished)).then(() => settle?.(), () => {});
  }

  document.body.classList.add('pq-scope');
  document.body.append(tabBar, panesEl);
  let startTab = 'queue';
  try {
    if (panes[localStorage.getItem('pq-tab')]) startTab = localStorage.getItem('pq-tab');
  } catch {
    /* por padrão, a fila */
  }
  // ?aba=opcoes (aberto pela importação) tem prioridade sobre a última aba usada.
  if (panes[parametros.get('aba')]) startTab = parametros.get('aba');
  selectTab(startTab);
  if (emAba && parametros.has('importar')) toast(t('opcoes.importarNaAba'));
  // Layout (e fontes) se estabilizam após a primeira pintura; reposiciona o sublinhado sem animação.
  requestAnimationFrame(() => placeIndicator(false));

  // ---- sincronização de estado ----
  const [{ queue = [] }, { settings }] = await Promise.all([
    chrome.storage[queueArea].get('queue'),
    chrome.storage.local.get('settings'),
  ]);
  view.setState({ queue: Array.isArray(queue) ? queue : [], settings: normalizarConfig(settings) });
  skipUI.render(window.ProQueueSkip.resolve(settings));
  opcoesUI.render(settings);

  chrome.storage.local
    .get(['stats', 'sponsorBlockVistoEm'])
    .then(({ stats, sponsorBlockVistoEm }) => {
      skipUI.renderEconomia(stats);
      skipUI.renderSponsorBlock(sponsorBlockVistoEm);
    })
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.stats) skipUI.renderEconomia(changes.stats.newValue);
    if (area === 'local' && changes.sponsorBlockVistoEm) skipUI.renderSponsorBlock(changes.sponsorBlockVistoEm.newValue);
    if (area === queueArea && changes.queue) {
      const q = changes.queue.newValue;
      view.setState({ queue: Array.isArray(q) ? q : [] });
    }
    if (area === 'local' && changes.settings) {
      view.setState({ settings: normalizarConfig(changes.settings.newValue) });
      skipUI.render(window.ProQueueSkip.resolve(changes.settings.newValue));
      opcoesUI.render(changes.settings.newValue);
    }
    if (area === 'local' && changes.ytTheme) applyTheme(changes.ytTheme.newValue);
  });

  // ---- reproduzindo agora: consulta a aba ativa do YouTube enquanto o popup estiver aberto ----
  let polling = false; // uma aba lenta não pode acumular consultas sobrepostas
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

  // ---- aba Pular ----
  function buildSkipSettings(save) {
    const SK = window.ProQueueSkip;
    let cfg = SK.resolve();
    const commit = (next) => {
      cfg = next;
      render(cfg);
      save(cfg);
    };

    const master = el('input', { type: 'checkbox' });
    master.addEventListener('change', () => commit({ ...cfg, enabled: master.checked }));
    const header = el('div', { class: 'pq-header' }, [
      el('div', { class: 'pq-heading' }, [
        el('div', { class: 'pq-title', text: t('popup.skipTitulo') }),
        el('div', { class: 'pq-sub', text: t('popup.skipSubtitulo') }),
      ]),
      el('label', { class: 'pq-toggle', title: t('popup.skipAtivarDica') }, [master, el('span', { class: 'pq-switch' })]),
    ]);

    const MODE_LABELS = { auto: t('popup.modoAuto'), button: t('popup.modoBotao'), off: t('popup.modoDesligado') };
    const rows = SK.CATEGORIES.map((cat) => {
      const buttons = SK.MODES.map((m) => {
        const b = el('button', { type: 'button', 'data-mode': m, text: MODE_LABELS[m] });
        b.addEventListener('click', () => commit({ ...cfg, categories: { ...cfg.categories, [cat.id]: m } }));
        return b;
      });
      const dot = el('span', { class: 'pq-cat-dot' });
      dot.style.background = cat.color;
      const row = el('div', { class: 'pq-cat' }, [
        dot,
        el('div', { class: 'pq-cat-text' }, [el('div', { class: 'pq-cat-label', text: cat.label }), el('div', { class: 'pq-cat-desc', title: cat.desc, text: cat.desc })]),
        el('div', { class: 'pq-seg-ctl', role: 'radiogroup', 'aria-label': cat.label }, buttons),
      ]);
      return { cat, row, buttons };
    });

    const jumpInput = el('input', { type: 'checkbox' });
    jumpInput.addEventListener('change', () => commit({ ...cfg, jumpAhead: jumpInput.checked }));
    const jumpDot = el('span', { class: 'pq-cat-dot' });
    jumpDot.style.background = SK.HIGHLIGHT.color;
    const jumpRow = el('div', { class: 'pq-cat' }, [
      jumpDot,
      el('div', { class: 'pq-cat-text' }, [
        el('div', { class: 'pq-cat-label', text: t('popup.avancarRotulo') }),
        el('div', { class: 'pq-cat-desc', title: t('popup.avancarDesc'), text: t('popup.avancarDesc') }),
      ]),
      el('label', { class: 'pq-toggle' }, [jumpInput, el('span', { class: 'pq-switch' })]),
    ]);

    const link = el('a', { href: 'https://sponsor.ajay.app', target: '_blank', rel: 'noopener', text: 'SponsorBlock' });
    const credit = el('div', { class: 'pq-credit' }, [t('popup.creditoAntes'), link, t('popup.creditoDepois')]);

    const body = el('div', { class: 'pq-settings-body' }, [...rows.map((r) => r.row), jumpRow]);
    // Tempo economizado até agora (storage.local 'stats', gravado pelo service worker).
    const economia = el('div', { class: 'pq-economia', role: 'status' });
    function renderEconomia(stats) {
      const segundos = Number.isFinite(stats?.seconds) ? stats.seconds : 0;
      const trechos = Number.isInteger(stats?.count) ? stats.count : 0;
      economia.textContent = trechos > 0
        ? t('popup.economiaTotal', { tempo: window.ProQueueI18n.duracao(segundos), n: trechos })
        : t('popup.economiaNenhuma');
    }
    renderEconomia(null);

    // Extensão SponsorBlock detectada no YouTube (content/skip.js grava quando a vê): o
    // ProQueue não pula para evitar pulos duplicados, a menos que o usuário peça.
    const SB_RECENTE_MS = 14 * 24 * 3600 * 1000;
    const coexistInput = el('input', { type: 'checkbox', 'aria-label': t('popup.sbPularMesmoAssim') });
    coexistInput.addEventListener('change', () => commit({ ...cfg, coexist: coexistInput.checked }));
    const avisoSb = el('div', { class: 'pq-aviso-sb', role: 'note', hidden: '' }, [
      el('div', { class: 'pq-aviso-sb-texto', text: t('popup.sbDetectado') }),
      el('label', { class: 'pq-aviso-sb-opcao' }, [
        el('span', { text: t('popup.sbPularMesmoAssim') }),
        el('span', { class: 'pq-toggle' }, [coexistInput, el('span', { class: 'pq-switch' })]),
      ]),
    ]);
    let sbVistoEm = 0;
    function renderSponsorBlock(vistoEm) {
      if (vistoEm !== undefined) sbVistoEm = Number.isFinite(vistoEm) ? vistoEm : 0;
      avisoSb.hidden = !(cfg.coexist || Date.now() - sbVistoEm < SB_RECENTE_MS);
    }

    const resumo = el('div', { class: 'pq-resumo' }, [economia, avisoSb]);
    const root = el('div', { class: 'pq-settings' }, [header, resumo, body, credit]);

    function render(next) {
      cfg = next;
      master.checked = cfg.enabled;
      jumpInput.checked = cfg.jumpAhead;
      coexistInput.checked = !!cfg.coexist;
      renderSponsorBlock();
      body.classList.toggle('pq-disabled', !cfg.enabled);
      for (const { cat, buttons } of rows) {
        for (const b of buttons) b.setAttribute('aria-pressed', String(cfg.categories[cat.id] === b.dataset.mode));
      }
    }
    render(cfg);
    return { el: root, render, renderEconomia, renderSponsorBlock };
  }
})().catch((err) => {
  // Nunca deixe o popup em branco: informe o que aconteceu.
  console.error('[ProQueue] popup', err);
  const msg = document.createElement('div');
  msg.className = 'pq-empty';
  // Pode falhar antes de t existir; usa ProQueueI18n direto.
  msg.textContent = window.ProQueueI18n.t('popup.erroCarregar');
  document.body?.append(msg);
});
