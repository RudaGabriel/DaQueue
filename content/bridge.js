// Executa no mundo MAIN da página (document_start). Coisas possíveis somente aqui:
//  1. Acionar a navegação SPA nativa do YouTube (sem recarregar a página inteira).
//  2. Encapsular o handler "nexttrack" da Media Session, para que as teclas de mídia e os controles do sistema toquem
//     o próximo vídeo da fila do ProQueue, em vez do escolhido pelo YouTube.
//  3. Redirecionar as ações nativas "Adicionar à fila" do YouTube (item do menu de três pontos, botão
//     ao passar o mouse na miniatura) para o ProQueue. A detecção lê os dados dos elementos Polymer, que o
//     content script isolado não enxerga — por isso funciona em qualquer idioma da interface.
// Comunica-se com content.js via window.postMessage:
//   entrada: { source: 'proqueue', type: 'navigate' | 'state' | 'getHeatmap' | 'seek' }
//   saída: { source: 'proqueue-bridge', type: 'playNext' | 'add' | 'ended' | 'heatmap' }
(() => {
  if (window.__proqueueBridge) return;
  window.__proqueueBridge = true;

  const ID_RE = /^[\w-]{11}$/;
  let hasQueue = false;

  const post = (msg) => window.postMessage({ source: 'proqueue-bridge', ...msg }, location.origin);

  // ---------- 1. Navegação SPA ----------

  function navigate(id) {
    const url = `/watch?v=${id}`;
    const app = document.querySelector('ytd-app');
    if (!app) {
      location.assign(url);
      return;
    }
    app.dispatchEvent(
      new CustomEvent('yt-navigate', {
        bubbles: true,
        composed: true,
        detail: {
          endpoint: {
            commandMetadata: {
              webCommandMetadata: { url, webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 },
            },
            watchEndpoint: { videoId: id },
          },
        },
      })
    );
  }

  // ---------- 2. Teclas de mídia ----------

  const originalSetHandler = window.MediaSession?.prototype.setActionHandler;
  let nativeNext = null;

  function queueAwareNext(details) {
    if (hasQueue) post({ type: 'playNext' });
    else nativeNext?.(details);
  }

  function registerNext() {
    if (!originalSetHandler || !navigator.mediaSession) return;
    // Mantém o controle "próximo" do sistema habilitado sempre que o ProQueue ou o YouTube puder tratá-lo.
    const handler = hasQueue || nativeNext ? queueAwareNext : null;
    try {
      originalSetHandler.call(navigator.mediaSession, 'nexttrack', handler);
    } catch {
      /* action unsupported */
    }
  }

  if (originalSetHandler) {
    MediaSession.prototype.setActionHandler = function (action, handler) {
      if (action !== 'nexttrack') return originalSetHandler.call(this, action, handler);
      nativeNext = handler;
      registerNext();
    };
  }

  // ---------- 2b. Detecção do fim do vídeo ----------
  // Buscar até o fim (arrastando a barra, com as setas ou a tecla End) muitas vezes não dispara
  // o evento "ended" do <video> — o player pula direto para o próprio estado ENDED.
  // O onStateChange da API do player (0 = ENDED) é confiável, não importa como o fim foi alcançado.

  const hookedPlayers = new WeakSet();
  function hookPlayer() {
    const player = document.querySelector('ytd-watch-flexy #movie_player');
    if (!player || hookedPlayers.has(player) || typeof player.getPlayerState !== 'function') return;
    hookedPlayers.add(player);
    player.addEventListener('onStateChange', (state) => {
      if (state !== 0) return;
      post({ type: 'ended', videoId: player.getVideoData?.()?.video_id || null });
    });
  }
  for (const type of ['yt-navigate-finish', 'yt-player-updated']) document.addEventListener(type, hookPlayer);
  setInterval(hookPlayer, 2000); // operação barata após o gancho; cobre a inicialização tardia do player

  // ---------- 2c. Heatmap "Mais repetidos" (para Avançar) ----------
  // Fica nos dados da página do vídeo: ytInitialData no primeiro carregamento, a resposta do yt-navigate-finish
  // após navegações SPA. Só pode ser lido a partir do mundo principal.

  let lastNavResponse = null;
  document.addEventListener('yt-navigate-finish', (e) => {
    lastNavResponse = e.detail?.response?.response || null;
  });

  function heatmapFor(id) {
    for (const data of [lastNavResponse, window.ytInitialData]) {
      if (!data) continue;
      // Correspondência estrita: dados que não dizem a qual vídeo pertencem podem ser de outro vídeo.
      const vid = data.currentVideoEndpoint?.watchEndpoint?.videoId;
      if (vid !== id) continue;
      for (const m of data.frameworkUpdates?.entityBatchUpdate?.mutations || []) {
        const list = m?.payload?.macroMarkersListEntity?.markersList;
        if (list?.markerType !== 'MARKER_TYPE_HEATMAP' || !Array.isArray(list.markers)) continue;
        return list.markers
          .map((k) => ({
            start: +k?.startMillis / 1000,
            dur: +k?.durationMillis / 1000,
            v: +k?.intensityScoreNormalized || 0,
          }))
          .filter((marcador) => Number.isFinite(marcador.start) && Number.isFinite(marcador.dur) && marcador.dur > 0);
      }
    }
    return [];
  }

  // ---------- 3. "Adicionar à fila" nativo → ProQueue ----------

  // Elementos que podem carregar um comando nativo de adicionar à fila. Só o *mais próximo* é
  // inspecionado: contêineres (cards, menus) também guardam o comando em seus dados e
  // sequestrariam cliques não relacionados.
  const ACTION_EL =
    'ytd-menu-service-item-renderer, ytd-menu-navigation-item-renderer, yt-list-item-view-model, ' +
    'ytd-thumbnail-overlay-toggle-button-renderer, toggle-button-view-model, button-view-model';
  const RENDERER =
    'ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ' +
    'ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, yt-lockup-view-model';

  // Percurso limitado: os dados de um elemento podem ser enormes (renderizadores inteiros), e isso roda a cada
  // clique em quase qualquer botão do YouTube. Getters que lançam exceção são tolerados.
  const MAX_VISITS = 4000;
  function findQueueCommand(obj, depth = 0, seen = new Set()) {
    if (!obj || typeof obj !== 'object' || depth > 12 || seen.has(obj) || seen.size >= MAX_VISITS) return null;
    if (obj instanceof Node) return null;
    seen.add(obj);
    try {
      const cmd = obj.addToPlaylistCommand;
      if (cmd?.listType === 'PLAYLIST_EDIT_LIST_TYPE_QUEUE') return cmd;
      for (const key of Object.keys(obj)) {
        const found = findQueueCommand(obj[key], depth + 1, seen);
        if (found) return found;
      }
    } catch {
      /* objeto exótico / getter que lança exceção: não é nosso */
    }
    return null;
  }

  function elementData(el) {
    try {
      return [el.data, el.__data?.data, el.polymerController?.data, el.componentProps, el.props];
    } catch {
      return [];
    }
  }

  // Card cujo menu de três pontos foi aberto por último — id de vídeo alternativo para itens de menu
  // cujos dados não trazem um.
  let lastCardVideoId = null;
  function cardVideoId(node) {
    const href = node?.closest?.(RENDERER)?.querySelector('a[href*="/watch?v="]')?.href;
    try {
      const id = href && new URL(href).searchParams.get('v');
      return ID_RE.test(id || '') ? id : null;
    } catch {
      return null;
    }
  }

  // Um único pressionar dispara até 6 eventos no mesmo elemento: inspeciona os dados uma só vez.
  const TARGET_TTL_MS = 1000;
  const targetCache = new WeakMap(); // element -> { at, id }

  // Retorna o id do vídeo se este evento tiver como alvo um controle nativo de adicionar à fila; senão, null.
  function nativeQueueTarget(target) {
    const el = target?.closest?.(ACTION_EL);
    if (!el || el.closest('#proqueue-panel, .pq-thumb-actions')) return null;
    const now = performance.now();
    const hit = targetCache.get(el);
    if (hit && now - hit.at < TARGET_TTL_MS) return hit.id;
    const id = inspectQueueTarget(el);
    targetCache.set(el, { at: now, id });
    return id;
  }

  function inspectQueueTarget(el) {
    for (const data of elementData(el)) {
      const cmd = findQueueCommand(data);
      if (cmd) return ID_RE.test(cmd.videoId || '') ? cmd.videoId : cardVideoId(el) || lastCardVideoId;
    }
    // Alternativa dependente do idioma, para marcações cujos dados não podemos ler.
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim();
    if (/^(add to queue|adicionar à fila)$/i.test(label)) return cardVideoId(el) || lastCardVideoId;
    return null;
  }

  function closeMenu(target) {
    const dropdown = target.closest?.('tp-yt-iron-dropdown');
    if (dropdown?.close) dropdown.close();
    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
  }

  // A captura na janela roda antes dos handlers de gesto do próprio YouTube (no document, via Polymer).
  // Bloqueia toda a sequência de pressionamento para que o YouTube nunca veja um toque; age somente no clique.
  function interceptNativeQueue(e) {
    if (e.type === 'pointerdown') {
      const id = cardVideoId(e.target);
      if (id) lastCardVideoId = id;
    }
    const id = nativeQueueTarget(e.target);
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') {
      post({ type: 'add', videoId: id });
      closeMenu(e.target);
    }
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'tap']) {
    window.addEventListener(type, interceptNativeQueue, true);
  }

  // ---------- mensagens do content script ----------

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.source !== 'proqueue') return;
    if (e.data.type === 'navigate' && ID_RE.test(e.data.videoId || '')) {
      navigate(e.data.videoId);
    } else if (e.data.type === 'seek' && Number.isFinite(e.data.time)) {
      // Busca do jeito que a própria interface do YouTube faz; alterar <video>.currentTime pode travar o streaming dele.
      const player = document.querySelector('ytd-watch-flexy #movie_player');
      if (typeof player?.seekTo === 'function') player.seekTo(e.data.time, true);
      else if (player?.querySelector('video')) player.querySelector('video').currentTime = e.data.time;
    } else if (e.data.type === 'getHeatmap' && ID_RE.test(e.data.videoId || '')) {
      post({ type: 'heatmap', videoId: e.data.videoId, markers: heatmapFor(e.data.videoId) });
    } else if (e.data.type === 'state') {
      const next = !!e.data.hasQueue;
      if (next !== hasQueue) {
        hasQueue = next;
        registerNext();
      }
    }
  });
})();
