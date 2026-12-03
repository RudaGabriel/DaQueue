// Content script do ProQueue (isolated world). A interface da fila em si fica em
// ui/queue-view.js (compartilhada com o popup da barra de ferramentas); este arquivo cuida das partes do YouTube:
// - botões "adicionar à fila" / "tocar em seguida" nas miniaturas de vídeos
// - monta a visão da fila acima das recomendações nas páginas de vídeo
// - avanço automático, e assume o botão próximo do YouTube, Shift+N e as teclas de mídia
// - responde ao popup (reproduzindo agora, play/pause, navegação) e registra o tema do YouTube
(() => {
  'use strict';
  if (window.__proqueueLoaded) return;
  window.__proqueueLoaded = true;

  const { el, icon, toast, createQueueView } = window.ProQueueUI;
  const { t } = window.ProQueueI18n;

  const ID_RE = /^[\w-]{11}$/;
  const { PADROES: DEFAULT_SETTINGS, normalizar: normalizarConfig } = window.ProQueueConfig;
  // A marcação do YouTube muda com frequência — mantenha todos os seletores aqui.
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
    // Miniaturas que não são outro vídeo: capítulos e momentos do vídeo atual (painel "Neste vídeo").
    semBotoes: 'ytd-engagement-panel-section-list-renderer, ytd-macro-markers-list-item-renderer',
    // Botão "Cancelar" da reprodução automática do próprio YouTube, no fim do vídeo.
    autonavCancel: '.ytp-autonav-endscreen-upnext-cancel-button',
  };

  let queue = [];
  let settings = { ...DEFAULT_SETTINGS };

  // ---------- auxiliares ----------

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

  // ---------- ciclo de vida da extensão ----------
  // Depois que a extensão é atualizada ou recarregada, este script fica órfão: as chamadas chrome.*
  // falham. Ele precisa então parar de interceptar o botão próximo do YouTube, Shift+N e as teclas de mídia.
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
    queue = []; // toda interceptação verifica queue.length → os controles do próprio YouTube voltam a funcionar
    syncBridge(); // o bridge deixa de redirecionar as teclas de mídia
    toast(t('pagina.atualizada'));
  }

  setInterval(() => {
    if (!dead && !alive()) markDead();
  }, 5000);

  // Resolve para a resposta do background (null = tratado, sem nada a devolver), ou
  // undefined quando o background não pôde ser acessado.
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
      else console.warn('[ProQueue]', err);
      return undefined;
    }
  }

  // ---------- ações da fila ----------

  // next=true → início da fila ("tocar em seguida").
  async function addVideo(id, hint = {}, next = false) {
    if (!id) return;
    const res = await send({ type: 'add', id, hint, next });
    if (res?.text) toast(res.text);
    else if (res === undefined && !dead) toast(t('pagina.erroAdicionar'));
  }

  // Alternativa: se o roteador SPA do YouTube ignorou a ação, faz um carregamento normal da página — mas só se
  // nada tiver navegado nesse meio tempo (nunca sobrescreve um vídeo que o usuário escolheu).
  const NAV_FALLBACK_MS = 3000;
  let fallbackTimer = null;

  // Garantia contra a reprodução automática do YouTube: se, logo depois do nosso pedido, outra
  // navegação terminar num vídeo diferente SEM que o usuário tenha clicado ou teclado, insistimos
  // no vídeo da fila (ele já saiu da fila; sem isso, seria perdido). Se o usuário interagiu,
  // a escolha dele prevalece.
  const NAV_GARANTIA_MS = 10000;
  const NAV_MAX_INSISTENCIAS = 2;
  let navPendente = null; // { id, ate, interagiu, insistencias }

  for (const tipo of ['pointerdown', 'keydown']) {
    window.addEventListener(
      tipo,
      (e) => {
        if (navPendente && e.isTrusted) navPendente.interagiu = true;
      },
      true
    );
  }

  function conferirNavegacao() {
    if (!navPendente) return;
    const pendente = navPendente;
    const atual = currentVideoId();
    if (atual === pendente.id || pendente.interagiu || Date.now() > pendente.ate) {
      navPendente = null;
      return;
    }
    if (pendente.insistencias >= NAV_MAX_INSISTENCIAS) {
      navPendente = null;
      location.assign(`/watch?v=${pendente.id}`); // último recurso: carregamento normal da página
      return;
    }
    pendente.insistencias += 1;
    cancelarAutoplayDoYouTube();
    navegarPara(pendente.id);
  }

  function cancelarAutoplayDoYouTube() {
    try {
      document.querySelector(SEL.autonavCancel)?.click();
    } catch {
      /* botão ausente ou diferente nesta versão do YouTube */
    }
  }

  function navigate(id) {
    navPendente = { id, ate: Date.now() + NAV_GARANTIA_MS, interagiu: false, insistencias: 0 };
    navegarPara(id);
  }

  function navegarPara(id) {
    clearTimeout(fallbackTimer);
    const startHref = location.href;
    window.postMessage({ source: 'proqueue', type: 'navigate', videoId: id }, location.origin);
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (location.href === startHref && currentVideoId() !== id) location.assign(`/watch?v=${id}`);
    }, NAV_FALLBACK_MS);
  }
  // Qualquer navegação iniciada significa que o roteador assumiu (a nossa ou a do usuário).
  document.addEventListener('yt-navigate-start', () => {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  });

  // Um "tocar em seguida" por vez: cliques duplos ou teclas seguradas não podem esvaziar a fila.
  // Liberado quando a navegação termina, ou após NAV_LOCK_MS como rede de segurança.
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
      return; // trava liberada por yt-navigate-finish (ou pelo tempo limite)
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

  // ---------- botões das miniaturas ----------

  function scanThumbnails() {
    // :not([data-daq]) mantém cada varredura leve: links já decorados não são revisitados.
    const atual = currentVideoId();
    for (const link of document.querySelectorAll(`${SEL.thumbLink}:not([data-daq])`)) {
      if (!link.querySelector('img')) continue;
      // Capítulos do vídeo atual não são um vídeo para a fila: nunca recebem botões.
      if (link.closest(SEL.semBotoes)) {
        link.dataset.daq = 'ignorado';
        continue;
      }
      // Link para o próprio vídeo em reprodução (ex.: item atual de uma playlist): sem botões
      // por enquanto; ele é reavaliado depois de uma navegação.
      if (atual && parseId(link.href) === atual) continue;
      link.dataset.daq = '1';
      link.classList.add('pq-thumb-host');
      // Empilhados como os botões de passagem do mouse do YouTube; os rótulos deslizam ao passar o mouse.
      const thumbBtn = (action, iconName, label) =>
        el('button', { class: 'pq-add-btn', type: 'button', 'data-action': action, 'aria-label': label }, [
          icon(iconName),
          el('span', { class: 'pq-add-label', text: label }),
        ]);
      const actions = el('div', { class: 'pq-thumb-actions' }, [
        thumbBtn('add', 'queueAdd', t('pagina.adicionarFila')),
        thumbBtn('next', 'playNext', t('pagina.tocarSeguinte')),
      ]);
      // Intercepta todos os cliques dentro da pilha (inclusive no espaço entre eles), para que o link da miniatura nunca seja acionado.
      actions.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        const btn = e.target.closest('.pq-add-btn');
        if (!btn) return;
        // Lê o href no momento do clique — o YouTube reaproveita os nós DOM dos renderizadores.
        const renderer = link.closest(SEL.renderer);
        const title = renderer?.querySelector(SEL.rendererTitle)?.textContent?.trim();
        addVideo(parseId(link.href), { title }, btn.dataset.action === 'next');
      });
      link.append(actions);
    }
  }

  // ---------- painel (visão compartilhada da fila, montada na barra lateral do YouTube) ----------

  let view = null;

  // "Reproduzindo agora" reflete o que a página do vídeo mostra, esteja ou não na fila. Título e canal
  // vêm do DOM da página, que o YouTube preenche logo após a navegação — isso é relido
  // a cada ciclo de mudança do DOM; a visão só é renderizada de novo quando há mudança real.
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

  // ---------- avanço automático ----------

  // Vários sinais de fim alimentam uma única verificação protegida, pois nenhum deles é confiável sozinho:
  //  - onStateChange ENDED do player (via bridge.js) — cobre quando se busca até o fim
  //  - evento "ended" nativo do <video> — fim natural
  //  - uma busca que cai a até END_SLACK do fim — reserva caso os dois anteriores falhem
  // advancedFor garante que cada vídeo avance no máximo uma vez.
  //
  // Anúncios compartilham o elemento <video>: o fim de um pré-roll ou mid-roll pode parecer o fim do vídeo.
  // Por isso, cada sinal é verificado de novo um instante depois (VERIFY_MS), quando o player já
  // voltou ao conteúdo: o vídeo ainda precisa estar no fim, e não em um anúncio.
  // Enquanto um anúncio está sendo exibido (pós-roll), continuamos aguardando o término dele.
  const END_SLACK = 0.3; // segundos — busca que cai a esta distância do fim conta como fim
  const END_NEAR = 1.5; // segundos — tolerância para "no fim" na verificação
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
    if (!video || video.loop) return false; // loop ativado: o usuário quer assistir este vídeo de novo
    const d = video.duration;
    if (!Number.isFinite(d) || d <= 0) return false; // transmissões ao vivo / não carregado
    return video.ended || d - video.currentTime <= END_NEAR;
  }

  // Última interação real do usuário (clique ou tecla). Serve para distinguir uma navegação
  // feita por ele de uma feita pela reprodução automática do YouTube.
  let ultimaInteracao = 0;
  for (const tipo of ['pointerdown', 'keydown']) {
    window.addEventListener(
      tipo,
      (e) => {
        if (e.isTrusted) ultimaInteracao = Date.now();
      },
      true
    );
  }

  // Fim de vídeo de verdade (conteúdo, sem anúncio) ainda não atendido. Se a reprodução
  // automática do YouTube navegar antes de nós (ela pode ser imediata), o ProQueue toca o
  // próximo da fila mesmo assim, desde que o usuário não tenha clicado nem teclado depois do fim.
  const FIM_VALIDO_MS = 15000;
  let fimPendente = null; // { vid, em }

  function atenderFimPendente() {
    const fim = fimPendente;
    fimPendente = null;
    if (!fim || dead || !settings.autoAdvance || !queue.length) return;
    if (Date.now() - fim.em > FIM_VALIDO_MS || ultimaInteracao > fim.em) return; // o usuário escolheu
    if (currentVideoId() === fim.vid) return; // não houve navegação: o fluxo normal cuida
    cancelarAutoplayDoYouTube();
    advancedFor = currentVideoId(); // não avançar de novo quando este vídeo (o do YouTube) acabar
    playNext();
  }

  function requestAdvance() {
    if (dead || advanceTimer || !settings.autoAdvance || !queue.length) return;
    const vid = currentVideoId();
    if (!vid || advancedFor === vid) return;
    const player0 = document.querySelector(SEL.watchPlayer);
    if (!player0?.classList.contains('ad-showing') && atContentEnd()) fimPendente = { vid, em: Date.now() };
    let waited = 0;
    const check = () => {
      advanceTimer = null;
      if (currentVideoId() !== vid) {
        atenderFimPendente(); // navegou antes de nós: provavelmente a reprodução automática do YouTube
        return;
      }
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
    fimPendente = null; // atendido pelo fluxo normal
    if (settings.advanceDelay > 0) startCountdown(vid, settings.advanceDelay);
    else {
      cancelarAutoplayDoYouTube(); // o próximo é o da fila, não o escolhido pelo YouTube
      playNext();
    }
  }

  // ---------- contagem antes de avançar (opção "Contagem antes de avançar") ----------
  // Aparece sobre o player (visível também em tela cheia), com "Tocar agora" e "Cancelar".
  // É cancelada por navegação, por o usuário voltar a tocar ou buscar no vídeo, por a fila
  // esvaziar ou por o avanço automático ser desligado.
  let countdown = null; // { vid, timer, el }

  function cancelCountdown() {
    if (!countdown) return;
    clearInterval(countdown.timer);
    countdown.el.remove();
    countdown = null;
  }

  function startCountdown(vid, segundos) {
    cancelCountdown();
    const player = document.querySelector(SEL.watchPlayer);
    const proximo = queue[0];
    if (!player || !proximo) {
      playNext();
      return;
    }
    // Impede que a reprodução automática do próprio YouTube navegue durante a contagem.
    try {
      document.querySelector(SEL.autonavCancel)?.click();
    } catch {
      /* botão ausente ou diferente nesta versão do YouTube */
    }
    const texto = el('span', { class: 'pq-countdown-texto' });
    const agora = el('button', { class: 'pq-countdown-btn pq-countdown-agora', type: 'button', text: t('pagina.tocarAgora') });
    const cancelar = el('button', { class: 'pq-countdown-btn', type: 'button', text: t('pagina.cancelar') });
    const caixa = el('div', { class: 'pq-countdown', role: 'status' }, [texto, el('div', { class: 'pq-countdown-acoes' }, [agora, cancelar])]);
    // Cliques na caixa não chegam ao player (que pausaria ou entraria em tela cheia).
    for (const tipo of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick']) {
      caixa.addEventListener(tipo, (e) => e.stopPropagation());
    }
    let restante = segundos;
    const atualizar = () => {
      texto.textContent = t('pagina.contagem', { s: restante, titulo: proximo.title || proximo.id });
    };
    atualizar();
    const timer = setInterval(() => {
      if (dead || currentVideoId() !== vid || !settings.autoAdvance || !queue.length) {
        cancelCountdown();
        return;
      }
      restante -= 1;
      if (restante > 0) {
        atualizar();
        return;
      }
      cancelCountdown();
      playNext();
    }, 1000);
    countdown = { vid, timer, el: caixa };
    agora.addEventListener('click', () => {
      cancelCountdown();
      playNext();
    });
    cancelar.addEventListener('click', cancelCountdown); // advancedFor continua: não avança mais neste vídeo
    player.append(caixa);
  }

  // O usuário voltou a tocar ou buscou no vídeo: cancela a contagem e permite avançar de novo
  // quando ele terminar outra vez.
  for (const tipo of ['play', 'seeking']) {
    document.addEventListener(
      tipo,
      (e) => {
        if (!isWatchVideo(e.target)) return;
        if (countdown) {
          cancelCountdown();
          advancedFor = null;
          return;
        }
        // Depois de um "Cancelar", voltar a tocar ou buscar para longe do fim reativa o avanço
        // para quando o vídeo terminar de novo.
        if (advancedFor && advancedFor === currentVideoId() && !atContentEnd()) advancedFor = null;
      },
      true
    );
  }

  function isWatchVideo(target) {
    return !!document.querySelector(SEL.watchPlayer)?.contains(target);
  }

  // Eventos de mídia não borbulham, mas a captura no document os enxerga.
  document.addEventListener('ended', (e) => isWatchVideo(e.target) && requestAdvance(), true);
  document.addEventListener(
    'seeked',
    (e) => {
      const video = e.target;
      if (!isWatchVideo(video) || video.loop) return;
      const d = video.duration;
      if (!Number.isFinite(d) || d <= 0) return; // ao vivo: o "fim" é a borda ao vivo, não um fim
      if (video.ended || d - video.currentTime <= END_SLACK) requestAdvance();
    },
    true
  );

  for (const type of ['play', 'pause', 'emptied']) document.addEventListener(type, syncPaused, true);

  // ---------- assume o "próximo" do YouTube (apenas enquanto a fila tiver vídeos) ----------

  // Botão ⏭ do player. A captura na janela roda antes dos handlers do próprio player.
  window.addEventListener(
    'click',
    (e) => {
      if (dead || !takeover() || !queue.length || !e.target.closest?.(SEL.nextButton)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      playNext();
    },
    true
  );

  // Shift+N — atalho nativo do YouTube para o próximo vídeo.
  window.addEventListener(
    'keydown',
    (e) => {
      if (dead || !takeover() || !queue.length || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      if (typeof e.key !== 'string' || e.key.toLowerCase() !== 'n') return;
      // composedPath: o alvo real, mesmo dentro de shadow DOM (o e.target redirecionado engana).
      const target = (e.composedPath?.()[0]) || e.target;
      if (target?.isContentEditable || target?.closest?.('input, textarea, select, [contenteditable]')) return;
      if (!document.querySelector(SEL.watchPlayer) || location.pathname !== '/watch') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) playNext(); // uma tecla segurada ignora as repetições em vez de esvaziar a fila
    },
    true
  );

  // bridge.js (mundo principal) trata as teclas de mídia e o "Adicionar à fila" nativo e responde de volta.
  // Opção "Assumir o próximo do YouTube": desligada, o botão ⏭, o Shift+N e as teclas de
  // mídia continuam com o YouTube mesmo com vídeos na fila.
  function takeover() {
    return settings.takeover !== false;
  }

  function syncBridge() {
    window.postMessage({ source: 'proqueue', type: 'state', hasQueue: queue.length > 0 && takeover() }, location.origin);
  }

  window.addEventListener('message', (e) => {
    if (dead || e.source !== window || e.data?.source !== 'proqueue-bridge') return;
    const videoId = typeof e.data.videoId === 'string' ? e.data.videoId : null;
    if (e.data.type === 'playNext') playNext();
    else if (e.data.type === 'ended' && (!videoId || videoId === currentVideoId())) requestAdvance();
    else if (e.data.type === 'add' && ID_RE.test(videoId || '')) addVideo(videoId);
  });

  // ---------- tema: registra o claro/escuro do YouTube para que o popup combine com ele ----------

  let lastTheme = null;
  function recordTheme() {
    if (dead) return;
    const theme = document.documentElement.hasAttribute('dark') ? 'dark' : 'light';
    if (theme === lastTheme) return;
    lastTheme = theme;
    try {
      // Pode lançar exceção síncrona depois que o contexto da extensão for invalidado.
      chrome.storage.local.set({ ytTheme: theme }).catch(() => {});
    } catch {
      markDead();
    }
  }
  new MutationObserver(recordTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
  recordTheme();

  // ---------- sincronização de estado ----------

  // O modo anônimo tem sua própria fila em memória (storage.session); as configurações são compartilhadas.
  const QUEUE_AREA = chrome.extension.inIncognitoContext ? 'session' : 'local';

  function pushState() {
    syncBridge();
    // Opção "Botões nas miniaturas": o CSS esconde os botões quando o atributo existe.
    document.documentElement.toggleAttribute('data-pq-sem-miniaturas', settings.thumbButtons === false);
    if (countdown && (!settings.autoAdvance || !queue.length)) cancelCountdown();
    view?.setState({ queue, settings });
  }

  const asQueue = (q) => (Array.isArray(q) ? q.filter((v) => v && ID_RE.test(v.id || '')) : []);
  const asSettings = (s) => normalizarConfig(s);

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
      // o acesso ao storage.session é concedido pelo service worker na inicialização — pode demorar na primeira carga.
      if (retries > 0) setTimeout(() => loadState(retries - 1), 1000);
      else console.warn('[ProQueue]', err);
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

  // ---------- mensagens do background / popup ----------
  // Toda mensagem tratada recebe resposta, para que o remetente distinga "entregue" de "sem script".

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

  // ---------- observação do DOM ----------

  let scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      if (dead) return;
      // Isolados para que um problema de marcação do YouTube em um deles não pare o outro.
      for (const job of [scanThumbnails, ensurePanel]) {
        try {
          job();
        } catch (err) {
          console.warn('[ProQueue]', err);
        }
      }
    }, 400);
  }

  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('yt-navigate-finish', () => {
    advancedFor = null;
    cancelAdvance();
    cancelCountdown();
    unlockNav();
    conferirNavegacao();
    atenderFimPendente();
    schedule();
  });
  schedule();
})();
