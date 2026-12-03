// ProQueue v2: pulo de trechos + Jump ahead (content script, mundo isolado).
// - Os trechos (patrocínios, aberturas, …) vêm do SponsorBlock pelo service worker.
// - Por categoria: pulo automático (com Desfazer), oferecer um botão "Pular" ou ignorar (veja ui/skip-config.js).
// - Marcas coloridas na barra de progresso indicam onde estão os trechos.
// - Jump ahead: destaque do SponsorBlock; se não houver, o próximo pico de "mais assistidos" (mapa de calor via bridge.js).
// - Se você mesmo buscar um ponto dentro de um trecho, é porque quer assisti-lo: ele não será pulado automaticamente.
// - Recua se a extensão SponsorBlock estiver instalada, para evitar pulos duplicados.
(() => {
  'use strict';
  if (window.__proqueueSkipLoaded) return;
  window.__proqueueSkipLoaded = true;

  const SK = window.ProQueueSkip;
  const { el, icon } = window.ProQueueUI;
  const { t, duracao } = window.ProQueueI18n;

  const ID_RE = /^[\w-]{11}$/;
  const SEL = {
    player: 'ytd-watch-flexy #movie_player',
    // querySelector retorna a primeira correspondência na ordem do documento, e o pai vem antes do seu
    // filho .ytp-progress-list — por isso o seletor antigo de duas partes sempre resolvia para .ytp-progress-bar.
    // Mantido como esse seletor único para não alterar a aparência atual.
    progress: '.ytp-progress-bar',
    // Sobreposições do YouTube nos cantos inferiores (linha de curtir/não curtir/comentar em tela cheia, selos de produtos).
    // Nossos botões e o aviso são elevados acima de qualquer uma dessas sobreposições que esteja visível.
    obstaclesRight: '.ytp-overlay-bottom-right, .ytp-fullscreen-quick-actions',
    obstaclesLeft: '.ytp-overlay-bottom-left, .ytp-suggested-action-badge',
    // Elementos injetados pela extensão SponsorBlock; se estiverem presentes, não pulamos nem desenhamos marcas.
    sponsorBlock: '#previewbar, .sponsorSkipButton, #sponsorblock-skip-notice, .sponsorSkipObject, [id^="sponsorBlock"]',
  };
  const STALE_TOLERANCE = 3; // s — segmentos enviados para um corte diferente do vídeo são ignorados
  const END_GUARD = 0.25; // s — não disparar novamente logo no fim de um trecho
  const GAP_MERGE = 1.0; // s — trechos que se sobrepõem ou ficam a até 1 s um do outro formam um bloco único
  const NOTICE_MS = 6000;
  const JUMP_MIN_AHEAD = 10; // s — os alvos do Jump ahead devem estar pelo menos esta distância à frente
  const SEEK_WINDOW_MS = 1500; // por quanto tempo uma busca que emitimos ainda pode estar "em andamento"
  const SEEK_TOLERANCE = 1.0; // s — |currentTime - target| para que um `seeking` seja considerado nosso
  const PENDING_MARGIN = 0.5; // s — abaixo de target - margem, presumimos que a busca do pulo ainda não foi concluída
  const MARKER_RETRY_MS = 1000; // intervalo mínimo para tentar renderMarkers novamente quando a barra estiver ausente
  const SEGMENT_RETRY_MS = [5000, 15000, 45000]; // falhas transitórias do SponsorBlock
  const HEATMAP_RETRY_MS = [1000, 3000, 6000, 10000];

  let cfg = SK.resolve();
  let videoId = null;
  let segments = [];
  let heat = [];
  let heatAttempt = 0;
  let heatTimer = null;
  let segTimer = null;
  let sponsorBlockSeen = false; // depois que o SponsorBlock é visto na página, ele permanece como "instalado"
  const allowed = new Set(); // UUIDs dos trechos que o usuário escolheu assistir
  let ourSeek = null; // { target, until } — uma busca emitida por nós, aguardando o seu `seeking`
  let pendingSkip = null; // { target, until } — um pulo cuja busca ainda não foi concluída
  let skipChain = []; // pulos seguidos ({ segs, economia }); um Desfazer reverte todos

  const player = () => document.querySelector(SEL.player);
  const video = () => player()?.querySelector('video');
  const isAd = () => !!player()?.classList.contains('ad-showing');
  // A extensão injeta seus elementos somente depois de carregar; por isso verifica a cada chamada e memoriza o resultado.
  function sponsorBlockInstalled() {
    if (sponsorBlockSeen) return true;
    try {
      if (document.querySelector(SEL.sponsorBlock)) {
        sponsorBlockSeen = true;
        // O popup mostra um aviso com a opção "Pular com o ProQueue mesmo assim".
        chrome.storage.local.set({ sponsorBlockVistoEm: Date.now() }).catch(() => {});
      }
    } catch {
      /* ignore */
    }
    return sponsorBlockSeen;
  }
  const isLive = () => video()?.duration === Infinity;
  // Falso quando o contexto da extensão não existe mais (recarregada/atualizada); tentar novamente não adianta nesse caso.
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
      return null; // extensão recarregada — o content.js já orienta o usuário a atualizar a página
    }
  }

  // Com a extensão SponsorBlock presente, só pulamos se o usuário pediu ("Pular mesmo assim").
  const cederAoSponsorBlock = () => !cfg.coexist && sponsorBlockInstalled();

  function mode(seg) {
    if (!cfg.enabled || cederAoSponsorBlock()) return 'off';
    return cfg.categories[seg.category] || 'off';
  }

  // Trechos enviados para outra duração (reenvios, edições) pulariam a parte errada.
  function fresh(seg) {
    const d = video()?.duration;
    return !seg.videoDuration || !d || !isFinite(d) || Math.abs(seg.videoDuration - d) <= STALE_TOLERANCE;
  }

  const skippable = () => segments.filter((s) => s.actionType === 'skip' && s.end > s.start && fresh(s));
  const labelOf = (seg) => SK.category(seg.category)?.label || t('skip.segmento');

  // ---------- sobreposição do player: botões Pular / Jump ahead + aviso "Pulado" ----------

  let actionsEl, skipBtn, jumpBtn, noticeEl, noticeTimer, markersEl;
  let markersPending = false; // a última renderização não conseguiu desenhar (ainda sem barra/duração, ou um anúncio) — tentar novamente
  let lastRenderAt = 0;
  let shownSkip = null;
  let shownJumpTime = null;

  function ensureUI() {
    const p = player();
    if (!p) return false;
    if (!actionsEl) {
      skipBtn = el('button', { class: 'pq-skip-btn', type: 'button' });
      jumpBtn = el('button', { class: 'pq-skip-btn pq-jump-btn', type: 'button' });
      actionsEl = el('div', { class: 'pq-player-actions' }, [jumpBtn, skipBtn]);
      noticeEl = el('div', { class: 'pq-skip-notice', role: 'status' });
      noticeEl.addEventListener('pointerenter', pausarAviso);
      noticeEl.addEventListener('pointerleave', retomarAviso);
      noticeEl.addEventListener('focusin', pausarAviso);
      noticeEl.addEventListener('focusout', () => setTimeout(retomarAviso, 0));
      skipBtn.hidden = jumpBtn.hidden = noticeEl.hidden = true;
      // Impede que os cliques cheguem ao player (o que alternaria reprodução/pausa ou tela cheia).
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

  // Mantém distância das sobreposições dos cantos inferiores do próprio YouTube (elas mudam com a tela cheia e a cada vídeo).
  const OVERLAY_GAP = 12;
  function layoutOverlay() {
    const p = player();
    if (!p || !actionsEl) return;
    const pr = p.getBoundingClientRect();
    const base = p.classList.contains('ytp-big-mode') ? 100 : 72; // acima da barra de controles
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

  // Lista legível no idioma da interface ("introdução e autopromoção" / "intro and self-promotion").
  const listaFormatada = (() => {
    try {
      return new Intl.ListFormat(window.ProQueueI18n.idioma, { style: 'long', type: 'conjunction' });
    } catch {
      return { format: (itens) => itens.join(', ') };
    }
  })();
  const chaveBloco = (bloco) => (bloco ? bloco.segs.map((s) => s.uuid).join('|') : '');

  // Um único botão por vez: diz exatamente o que será pulado (todos os tipos do bloco) e
  // mostra a cor de cada um.
  function showSkip(bloco) {
    if (!skipBtn) return;
    const chave = chaveBloco(bloco);
    if (chave === chaveBloco(shownSkip)) return;
    shownSkip = bloco;
    skipBtn.hidden = !bloco;
    if (!bloco) return;
    const rotulos = [...new Set(bloco.segs.map((s) => labelOf(s).toLowerCase()))];
    const cores = [...new Set(bloco.segs.map((s) => SK.category(s.category)?.color || '#888'))];
    const pontos = el('span', { class: 'pq-skip-cores', 'aria-hidden': 'true' }, cores.map((cor) => {
      const ponto = el('span', { class: 'pq-skip-cor' });
      ponto.style.background = cor;
      return ponto;
    }));
    const texto = rotulos.length > 1
      ? t('skip.pularVarios', { categorias: listaFormatada.format(rotulos) })
      : t('skip.pular', { categoria: rotulos[0] });
    skipBtn.dataset.categorias = bloco.segs.map((s) => s.category).join(' ');
    skipBtn.replaceChildren(pontos, el('span', { text: texto }), icon('next'));
  }

  function showJump(target) {
    if (!jumpBtn) return;
    const time = target ? target.time : null;
    if (time === shownJumpTime) return;
    shownJumpTime = time;
    jumpBtn.hidden = !target;
    if (target) jumpBtn.replaceChildren(el('span', { text: target.label }), icon('fastForward'));
  }

  // ---------- cartão "Trecho pulado" ----------
  // Mostra a categoria (com a cor dela), o tempo economizado por este pulo (ou pela cadeia de
  // pulos seguidos) e o total economizado no vídeo, com Desfazer e Fechar. Fecha sozinho após
  // NOTICE_MS; o mouse sobre o cartão (ou o foco num botão dele) pausa a contagem.
  let economizadoNoVideo = 0; // segundos pulados neste vídeo (desfeitos são descontados)
  let restanteAviso = 0; // ms até o cartão fechar
  let inicioAviso = 0; // performance.now() em que a contagem atual começou
  let avisoPausado = false;

  // Total acumulado (todas as sessões) fica no storage via service worker; desfazer desconta.
  function registrarEconomia(segundos, trechos) {
    if (!Number.isFinite(segundos) || segundos === 0) return;
    send({ type: 'skipStats', seconds: segundos, count: trechos });
  }

  function hideNotice() {
    clearTimeout(noticeTimer);
    noticeTimer = null;
    skipChain = [];
    avisoPausado = false;
    if (noticeEl) noticeEl.hidden = true;
  }

  function agendarFechamento(ms) {
    clearTimeout(noticeTimer);
    restanteAviso = Math.max(0, ms);
    inicioAviso = performance.now();
    noticeTimer = setTimeout(hideNotice, restanteAviso);
  }

  function pausarAviso() {
    if (!noticeEl || noticeEl.hidden || avisoPausado) return;
    avisoPausado = true;
    clearTimeout(noticeTimer);
    restanteAviso -= performance.now() - inicioAviso;
    noticeEl.classList.add('pq-pausado');
  }

  function retomarAviso() {
    if (!noticeEl || noticeEl.hidden || !avisoPausado) return;
    // Continua pausado enquanto o mouse estiver sobre o cartão ou o foco estiver dentro dele.
    if (noticeEl.matches(':hover') || noticeEl.contains(document.activeElement)) return;
    avisoPausado = false;
    noticeEl.classList.remove('pq-pausado');
    agendarFechamento(Math.max(restanteAviso, 1200));
  }

  function desfazer() {
    // Desfazer reverte toda a cadeia de pulos consecutivos, além de qualquer outro trecho pulável
    // que também cubra o ponto para onde estamos voltando (trechos sobrepostos).
    const chain = skipChain.slice();
    if (!chain.length) return;
    const todos = chain.flatMap((item) => item.segs);
    const target = Math.min(...todos.map((s) => s.start));
    for (const s of todos) allowed.add(s.uuid);
    for (const s of skippable()) if (s.start <= target && target < s.end) allowed.add(s.uuid);
    const devolvido = chain.reduce((soma, item) => soma + item.economia, 0);
    economizadoNoVideo = Math.max(0, economizadoNoVideo - devolvido);
    registrarEconomia(-devolvido, -todos.length);
    hideNotice();
    seek(target);
  }

  function showNotice() {
    if (!noticeEl || !skipChain.length) return;
    const chain = skipChain;
    const todos = chain.flatMap((item) => item.segs);
    const economia = chain.reduce((soma, item) => soma + item.economia, 0);
    const cores = [...new Set(todos.map((s) => SK.category(s.category)?.color || '#888'))];
    const rotulos = [...new Set(todos.map((s) => labelOf(s)))];

    const marcador = el('span', { class: 'pq-aviso-cor', 'aria-hidden': 'true' });
    marcador.style.background = cores.length > 1 ? `linear-gradient(180deg, ${cores.join(', ')})` : cores[0];
    const titulo = todos.length > 1 ? t('skip.cartaoVarios', { n: todos.length }) : t('skip.cartaoTitulo');
    const detalhes = [t('skip.economizados', { tempo: duracao(economia) })];
    if (economizadoNoVideo > economia + 0.5) detalhes.push(t('skip.noVideo', { tempo: duracao(economizadoNoVideo) }));

    const desfazerBtn = el('button', { class: 'pq-skip-undo', type: 'button', text: t('skip.desfazer') });
    desfazerBtn.addEventListener('click', desfazer);
    const fecharBtn = el('button', { class: 'pq-aviso-fechar', type: 'button', title: t('skip.fechar'), 'aria-label': t('skip.fechar') }, icon('close'));
    fecharBtn.addEventListener('click', hideNotice);

    noticeEl.replaceChildren(
      marcador,
      el('div', { class: 'pq-aviso-texto' }, [
        el('div', { class: 'pq-aviso-titulo', text: titulo }),
        el('div', { class: 'pq-aviso-categoria', text: rotulos.join(', '), title: rotulos.join(', ') }),
        el('div', { class: 'pq-aviso-detalhe', text: detalhes.join(' · ') }),
      ]),
      el('div', { class: 'pq-aviso-acoes' }, [desfazerBtn, fecharBtn]),
      el('div', { class: 'pq-aviso-progresso', 'aria-hidden': 'true' })
    );
    noticeEl.style.setProperty('--pq-aviso-ms', `${NOTICE_MS}ms`);
    noticeEl.classList.remove('pq-pausado');
    avisoPausado = false;
    // Reinicia a animação de entrada e a barra de tempo a cada novo pulo.
    noticeEl.hidden = true;
    void noticeEl.offsetWidth;
    noticeEl.hidden = false;
    agendarFechamento(NOTICE_MS);
  }

  // ---------- busca ----------

  // Encaminhado por bridge.js → player.seekTo(), o mesmo caminho usado pela interface nativa do YouTube.
  function seek(time) {
    if (!video()) return;
    pendingSkip = null;
    ourSeek = { target: time, until: performance.now() + SEEK_WINDOW_MS };
    window.postMessage({ source: 'proqueue', type: 'seek', time }, location.origin);
  }

  // Bloco a partir do instante atual: os trechos (nos modos pedidos) que contêm `agora`, mais
  // todos os que se sobrepõem ou começam até GAP_MERGE depois do fim acumulado. Pular o bloco
  // de uma vez evita cair dentro do trecho seguinte e precisar de um segundo pulo.
  function blocoEm(agora, modos) {
    const candidatos = skippable().filter((s) => !allowed.has(s.uuid) && modos.includes(mode(s)));
    const atuais = candidatos.filter((s) => agora >= s.start && agora < s.end - END_GUARD);
    if (!atuais.length) return null;
    const membros = new Set(atuais);
    let fim = Math.max(...atuais.map((s) => s.end));
    for (let cresceu = true; cresceu; ) {
      cresceu = false;
      for (const s of candidatos) {
        if (membros.has(s) || s.start > fim + GAP_MERGE || s.end <= fim) continue;
        membros.add(s);
        fim = s.end;
        cresceu = true;
      }
    }
    return { segs: [...membros].sort((a, b) => a.start - b.start), fim };
  }

  function skip(bloco) {
    const v = video();
    if (!v || !bloco?.segs?.length) return;
    // Pular um trecho de encerramento (outro) diretamente até o fim deixa o avanço automático do ProQueue assumir.
    const target = isFinite(v.duration) ? Math.min(bloco.fim, v.duration) : bloco.fim;
    // Economia real: do ponto atual até o destino (entrar no meio do trecho conta só o que faltava).
    const economia = Math.max(0, target - v.currentTime);
    seek(target);
    // Até a busca ser concluída, o timeupdate ainda informa um tempo dentro do trecho: não pular duas vezes.
    pendingSkip = { target, until: performance.now() + SEEK_WINDOW_MS };
    if (!(noticeEl && !noticeEl.hidden)) skipChain = [];
    const jaContados = new Set(skipChain.flatMap((item) => item.segs.map((s) => s.uuid)));
    const novos = bloco.segs.filter((s) => !jaContados.has(s.uuid));
    if (novos.length) {
      skipChain.push({ segs: novos, economia });
      economizadoNoVideo += economia;
      registrarEconomia(economia, novos.length);
    }
    showSkip(null);
    showNotice();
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

  // ---------- loop principal (disparado pelo timeupdate, ~4 vezes por segundo) ----------

  function tick() {
    if (currentId() !== videoId) load();
    if (cederAoSponsorBlock()) {
      // A extensão SponsorBlock apareceu (talvez depois de nós): ela cuida dos pulos e das
      // marcas. O botão "Jump ahead" continua, como diz o README. mode() já devolve 'off'.
      if (markersEl || markersPending) dropMarkers();
    } else if (segments.length) {
      // O YouTube reconstrói a barra de progresso (por exemplo, ao carregar capítulos), descartando nossas marcas.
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
      else return; // nosso pulo ainda está em busca
    }
    // Automático: pula o bloco de trechos automáticos de uma vez.
    const automatico = blocoEm(agora, ['auto']);
    if (automatico) {
      skip(automatico);
      return;
    }
    // Botão: oferece um único botão para o bloco inteiro (inclui trechos automáticos que o
    // continuem). Enquanto ele aparece, o "Avançar" fica oculto: uma ação por vez.
    const oferta = blocoEm(agora, ['button', 'auto']);
    showSkip(oferta);
    showJump(cfg.jumpAhead && !oferta ? jumpTarget(agora) : null);
  }

  // ---------- marcas na barra de progresso ----------

  function dropMarkers() {
    markersEl?.remove();
    markersEl = null;
    markersPending = false;
  }

  const pct = (x) => Math.min(100, Math.max(0, x));

  function renderMarkers() {
    dropMarkers();
    lastRenderAt = performance.now();
    if (cederAoSponsorBlock()) return;
    if (isAd()) {
      markersPending = true; // a duração e a barra do anúncio não nos cabem marcar; redesenhar quando ele terminar
      return;
    }
    const d = video()?.duration;
    if (d === Infinity) return; // transmissão ao vivo: nada a marcar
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
      // O destaque pertence ao "Avançar", que tem chave própria e independe da chave geral.
      if (isPoi ? !cfg.jumpAhead : mode(s) === 'off') continue;
      const span = el('span', { class: `pq-seg${isPoi ? ' pq-seg-poi' : ''}`, title: cat.label });
      const left = pct((s.start / d) * 100);
      span.style.left = `${left}%`;
      if (!isPoi) span.style.width = `${Math.min(pct(((s.end - s.start) / d) * 100), 100 - left)}%`;
      span.style.background = cat.color;
      spans.push(span);
    }
    if (!spans.length) return; // nada a desenhar — não é uma falha, sem nova tentativa
    markersEl = el('div', { class: 'pq-seg-markers' }, spans);
    bar.append(markersEl);
  }

  // ---------- carregamento por vídeo ----------

  function requestHeatmap(id) {
    window.postMessage({ source: 'proqueue', type: 'getHeatmap', videoId: id }, location.origin);
  }

  const wanted = () => cfg.enabled || cfg.jumpAhead;

  // Só entram trechos bem formados; todo o restante do código assume números finitos.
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

  // null/undefined = falha transitória (rede, 5xx, 429): tentar novamente algumas vezes, apenas para o mesmo vídeo.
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
    hideNotice(); // também zera a cadeia de pulos
    economizadoNoVideo = 0;
    if (!id || !wanted()) return; // ambos os recursos desligados → nenhuma requisição ao SponsorBlock
    requestHeatmap(id);
    const result = await send({ type: 'segments', id });
    if (videoId !== id) return; // o usuário navegou para outro lugar nesse meio tempo
    if (result == null) {
      scheduleSegmentRetry(id, 0);
      return;
    }
    applySegments(result);
  }

  window.addEventListener('message', (e) => {
    if (e.source !== window || e.data?.source !== 'proqueue-bridge' || e.data.type !== 'heatmap') return;
    if (e.data.videoId !== videoId) return;
    heat = Array.isArray(e.data.markers) ? e.data.markers : [];
    clearTimeout(heatTimer);
    heatTimer = null;
    // Os dados da página podem chegar depois que a navegação termina — pedir novamente algumas vezes, com intervalos crescentes.
    if (!heat.length && heatAttempt < HEATMAP_RETRY_MS.length) {
      const id = videoId;
      heatTimer = setTimeout(() => {
        heatTimer = null;
        if (videoId === id && !heat.length) requestHeatmap(id);
      }, HEATMAP_RETRY_MS[heatAttempt++]);
    }
  });

  // ---------- eventos ----------

  document.addEventListener('timeupdate', (e) => isWatchVideo(e.target) && tick(), true);
  // A decisão "o usuário quis ver este trecho" é tomada no `seeking`, e não no `seeked`:
  // pela especificação do HTML, o `timeupdate` da nova posição dispara ANTES do `seeked`,
  // e o tick() desse `timeupdate` pularia o trecho antes de sabermos que a busca foi do
  // usuário. No `seeking`, currentTime já é a posição de destino.
  document.addEventListener(
    'seeking',
    (e) => {
      if (!isWatchVideo(e.target)) return;
      const agora = e.target.currentTime;
      if (ourSeek) {
        const mine = performance.now() <= ourSeek.until && Math.abs(agora - ourSeek.target) < SEEK_TOLERANCE;
        if (performance.now() > ourSeek.until || mine) ourSeek = null; // expirada ou consumida
        if (mine) return;
      }
      // O usuário buscou um ponto dentro de um trecho: deixar reproduzir (anúncios têm linha do tempo própria, então não nesse caso).
      if (!isAd()) {
        for (const s of skippable()) if (agora >= s.start && agora < s.end) allowed.add(s.uuid);
      }
    },
    true
  );
  document.addEventListener('seeked', (e) => isWatchVideo(e.target) && tick(), true);
  for (const type of ['loadedmetadata', 'durationchange']) {
    document.addEventListener(type, (e) => isWatchVideo(e.target) && renderMarkers(), true);
  }
  document.addEventListener('yt-navigate-finish', () => {
    if (currentId() === videoId) {
      // Mesmo vídeo (load() retornaria cedo): talvez o mapa de calor simplesmente ainda não estivesse pronto antes.
      if (videoId && wanted() && !heat.length) requestHeatmap(videoId);
      return;
    }
    load();
  });
  // A tela cheia troca a linha de ações rápidas do YouTube; reposicionar quando o layout estiver estabilizado.
  document.addEventListener('fullscreenchange', () => setTimeout(layoutOverlay, 300));
  window.addEventListener('resize', layoutOverlay);

  // Primeiro as configurações, para que um usuário que desligou tudo nunca dispare uma consulta.
  chrome.storage.local
    .get('settings')
    .then(({ settings }) => {
      cfg = SK.resolve(settings);
      load();
    })
    .catch(() => {
      /* contexto invalidado: nada a fazer até a aba ser recarregada */
    });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return;
    const wasWanted = wanted();
    cfg = SK.resolve(changes.settings.newValue);
    if (!wasWanted && wanted()) videoId = null; // reativado: buscar para o vídeo atual
    renderMarkers();
    shownSkip = undefined; // forçar os botões a reavaliar
    shownJumpTime = undefined;
    tick();
  });
})();
