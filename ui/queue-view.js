// Interface compartilhada da fila — usada pelo painel na própria página do YouTube (content script) e pelo
// popup da barra de ferramentas, para que ambos tenham aparência e comportamento idênticos.
// Expõe window.ProQueueUI = { el, icon, toast, createQueueView }.
// Não usa innerHTML em nenhum ponto: o YouTube aplica Trusted Types.
(() => {
  'use strict';
  if (window.ProQueueUI) return;

  // ---------- auxiliares do DOM ----------

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) if (child) node.append(child);
    return node;
  }

  const ICON_PATHS = {
    queueAdd:
      'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12zm-5-7v2h-3v3h-2v-3H8v-2h3V7h2v3h3z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
    next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
    play: 'M8 5v14l11-7z',
    fastForward: 'M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z',
    pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    playNext:
      'M21 3H3c-1.11 0-2 .89-2 2v12c0 1.1.89 2 2 2h5v2h8v-2h2v-2H3V5h18v8h2V5c0-1.11-.9-2-2-2zm-8 7V7h-2v3H8v2h3v3h2v-3h3v-2h-3zm11 8l-4.5 4.5L18 21l3-3-3-3 1.5-1.5L24 18z',
    delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    close:
      'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    chevron: 'M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z',
    drag:
      'M9 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM9 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM9 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  };

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'pq-svg');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICON_PATHS[name]);
    svg.append(path);
    return svg;
  }

  let toastEl;
  let toastTimer;
  // Em tela cheia, somente a subárvore do elemento em tela cheia é renderizada, então o toast
  // precisa estar dentro dele para ser visto.
  function toastHost() {
    const fs = document.fullscreenElement;
    return fs && !(fs instanceof HTMLMediaElement) ? fs : document.body || document.documentElement;
  }
  function toast(text) {
    if (!toastEl) toastEl = el('div', { class: 'pq-toast', role: 'status' });
    const host = toastHost();
    if (toastEl.parentNode !== host) host.append(toastEl);
    toastEl.textContent = String(text ?? '');
    toastEl.classList.add('pq-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('pq-show'), 2500);
  }

  // ---------- visualização da fila ----------
  //
  // opções:
  //   mode          'panel' (recolhível, no YouTube) | 'popup' (sempre expandido)
  //   send(msg)     envia a mensagem ao service worker; retorna uma promise
  //   onPlayItem(id), onPlayNext()
  //   onAddCurrent()  opcional — exibe a pílula "Adicionar este vídeo" (habilitada quando algo está tocando)
  //   onTogglePlay()  opcional — exibe os mini controles de reproduzir/pausar e próximo na linha do vídeo em reprodução
  //   emptyExtra    elemento opcional anexado à mensagem de fila vazia
  //
  // retorna { el, setState({ queue, settings }), setNowPlaying(now | null), setPaused(bool) }

  // Contador para ids únicos (aria-controls), caso uma página tenha mais de uma vista.
  let viewSeq = 0;

  function createQueueView(opts) {
    const { t } = window.ProQueueI18n;
    const { mode = 'panel', send, onPlayItem, onPlayNext, onAddCurrent, onTogglePlay, emptyExtra } = opts;
    const isPanel = mode === 'panel';

    let queue = [];
    let settings = {};
    let now = null;
    let nowKey = '';
    let paused = true;
    let clearTimer;

    // ---- construção ----

    const subEl = el('div', { class: 'pq-sub' });
    const heading = el('div', { class: 'pq-heading' }, [el('div', { class: 'pq-title', text: 'ProQueue' }), subEl]);
    const collapseBtn = isPanel ? el('button', { class: 'pq-icon-btn pq-collapse', type: 'button' }, icon('chevron')) : null;

    const autoInput = el('input', { type: 'checkbox' });
    const toggle = el(
      'label',
      { class: 'pq-toggle', title: t('fila.avancoAutomaticoDica') },
      [el('span', { text: t('fila.avancoAutomatico') }), autoInput, el('span', { class: 'pq-switch' })]
    );
    const header = el('div', { class: 'pq-header' }, [collapseBtn, heading, toggle]);

    // O rótulo fica sempre no DOM: em larguras pequenas o CSS o oculta visualmente (só ícone) e o
    // title mostra o texto ao passar o mouse.
    const pill = (iconName, label, extraClass = '') =>
      el('button', { class: `pq-pill ${extraClass}`, type: 'button', title: label }, [
        icon(iconName),
        el('span', { class: 'pq-pill-label', text: label }),
      ]);
    const addBtn = onAddCurrent ? pill('add', t('fila.adicionarEste')) : null;
    const nextBtn = pill('next', t('fila.tocarSeguinte'));
    const clearBtn = pill('delete', t('fila.limpar'), 'pq-clear');
    const actions = el('div', { class: 'pq-actions' }, [addBtn, nextBtn, clearBtn]);

    const nowEl = el('div', { class: 'pq-now' });
    const listId = `pq-list-${++viewSeq}`;
    const upNextCountEl = el('span', { class: 'pq-upnext-count' });
    const upNextEl = el('button', { class: 'pq-upnext-head', type: 'button', 'aria-expanded': 'true', 'aria-controls': listId }, [
      icon('chevron'),
      el('span', { class: 'pq-upnext-label', text: t('fila.aSeguir') }),
      upNextCountEl,
    ]);
    const peekEl = el('div', { class: 'pq-peek' });
    const listEl = el('ol', { class: 'pq-list', id: listId });
    // Contêiner que anima a abertura e o fechamento da lista (grid-template-rows 1fr -> 0fr).
    const foldEl = el('div', { class: 'pq-fold' }, listEl);
    const emptyEl = el('div', { class: 'pq-empty' }, [
      el('div', { text: t('fila.vazioMensagem') }),
      emptyExtra,
    ]);

    const root = el('div', { id: 'proqueue-panel', class: `pq-${mode}` }, [
      header,
      el('div', { class: 'pq-body' }, [actions, nowEl, upNextEl, peekEl, foldEl, emptyEl]),
    ]);

    let playPauseBtn = null;
    let ctrlNextBtn = null;

    // ---- comportamento ----

    function updateSettings(patch) {
      settings = { ...settings, ...patch };
      render();
      send({ type: 'setSettings', patch });
    }

    if (collapseBtn) {
      const toggleCollapse = () => updateSettings({ collapsed: !settings.collapsed });
      collapseBtn.addEventListener('click', toggleCollapse);
      heading.addEventListener('click', toggleCollapse);
    }
    upNextEl.addEventListener('click', () => {
      // Um arrasto em andamento é cancelado antes de a lista ser minimizada.
      if (drag) endDrag(true);
      updateSettings({ upNextCollapsed: !settings.upNextCollapsed });
    });
    autoInput.addEventListener('change', () => updateSettings({ autoAdvance: autoInput.checked }));
    addBtn?.addEventListener('click', () => onAddCurrent());
    nextBtn.addEventListener('click', () => onPlayNext());
    clearBtn.addEventListener('click', onClear);

    function onClear() {
      if (!queue.length) return;
      const label = clearBtn.querySelector('.pq-pill-label');
      if (clearBtn.classList.contains('pq-confirm')) {
        clearTimeout(clearTimer);
        clearBtn.classList.remove('pq-confirm');
        label.textContent = clearBtn.title = t('fila.limpar');
        send({ type: 'clear' });
        return;
      }
      clearBtn.classList.add('pq-confirm');
      label.textContent = clearBtn.title = t('fila.limparTudo');
      clearTimer = setTimeout(() => {
        clearBtn.classList.remove('pq-confirm');
        label.textContent = clearBtn.title = t('fila.limpar');
      }, 3000);
    }

    // Matiz da miniatura → variáveis CSS; a folha de estilos define a luminosidade de cada tema.
    const TINT_CACHE_MAX = 300;
    const tintCache = new Map();
    function applyTint(node, id) {
      if (!tintCache.has(id)) {
        if (tintCache.size >= TINT_CACHE_MAX) tintCache.delete(tintCache.keys().next().value);
        const job = Promise.resolve()
          .then(() => send({ type: 'color', id }))
          .catch(() => null);
        tintCache.set(id, job);
        // Falhas (service worker inativo, rede) não são memorizadas: a próxima renderização tenta novamente.
        job.then((c) => {
          if ((!c || c.error) && tintCache.get(id) === job) tintCache.delete(id);
        });
      }
      tintCache.get(id).then((c) => {
        if (!c || c.error || !Number.isFinite(c.h) || !Number.isFinite(c.s)) return;
        node.style.setProperty('--pq-h', String(c.h));
        node.style.setProperty('--pq-s', String(c.s));
        node.classList.add('pq-tinted');
      });
    }

    // ---- lista (com chave: os nós são reutilizados, então reordenações não recarregam as miniaturas) ----

    const itemNodes = new Map(); // id do vídeo -> <li>
    const ENTRADA_MS = 1200; // duração do realce de um item recém-adicionado
    const SAIDA_MS = 260; // duração da animação de saída
    const CONFIRMAR_MS = 3000; // tempo para confirmar a remoção antes de o botão voltar ao normal
    const movimentoReduzido = () => {
      try {
        return matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch {
        return false;
      }
    };
    // Só anima entradas depois da primeira fila recebida: abrir o popup ou a página não anima tudo.
    let filasRecebidas = 0;
    // Itens que estão saindo (animação de saída) ficam fora da numeração, da ordem e do arrasto.
    const vivos = () => [...listEl.children].filter((n) => !n.classList.contains('pq-saindo'));

    function createItem(video) {
      const li = el('li', { class: 'pq-item', title: video.title }, [
        el('span', { class: 'pq-grip' }, [el('span', { class: 'pq-index' }), icon('drag')]),
        el('img', { class: 'pq-thumb', src: video.thumb, alt: '', loading: 'lazy', draggable: 'false' }),
        el('div', { class: 'pq-meta' }, [
          el('div', { class: 'pq-item-title', text: video.title }),
          el('div', { class: 'pq-item-channel', text: video.channel }),
        ]),
        el('button', { class: 'pq-icon-btn pq-remove', type: 'button', title: t('fila.remover'), 'aria-label': t('fila.remover') }, icon('close')),
      ]);
      li.dataset.id = video.id;
      applyTint(li, video.id);
      return li;
    }

    function renderList() {
      const animar = filasRecebidas > 1 && !movimentoReduzido();
      const nodes = queue.map((video, i) => {
        let li = itemNodes.get(video.id);
        if (!li) {
          itemNodes.set(video.id, (li = createItem(video)));
          if (animar) animarEntrada(li);
        }
        li.dataset.index = i;
        li.querySelector('.pq-index').textContent = String(i + 1);
        return li;
      });
      const live = new Set(queue.map((v) => v.id));
      // Quem saiu da fila (removido, tocado, limpo, ou mudado em outra aba) sai com animação.
      for (const [id, li] of itemNodes) {
        if (live.has(id)) continue;
        itemNodes.delete(id);
        animarSaida(li);
      }
      // Move os nós vivos para a ordem correta (os que estão saindo são ignorados).
      nodes.forEach((li, i) => {
        const atual = vivos()[i];
        if (atual !== li) listEl.insertBefore(li, atual || null);
      });
      // Segurança: qualquer nó vivo que sobrou (não deveria haver) é descartado.
      for (const n of vivos().slice(nodes.length)) n.remove();
    }

    function animarEntrada(li) {
      li.classList.add('pq-entrando');
      setTimeout(() => li.classList.remove('pq-entrando'), ENTRADA_MS);
    }

    function animarSaida(li) {
      if (!li.isConnected) return;
      if (li === confirmando?.li) cancelarConfirmacao();
      if (movimentoReduzido()) {
        li.remove();
        return;
      }
      // Fixa a altura atual para a transição até zero.
      li.style.maxHeight = `${li.offsetHeight}px`;
      li.classList.add('pq-saindo');
      li.setAttribute('aria-hidden', 'true');
      void li.offsetHeight;
      li.classList.add('pq-saindo-ativo');
      setTimeout(() => li.remove(), SAIDA_MS + 40);
    }

    // ---- confirmação de remoção: o ✕ vira "Remover?"; o segundo clique confirma ----
    let confirmando = null; // { li, botao, timer }

    function pedirConfirmacao(li, botao) {
      cancelarConfirmacao();
      botao.classList.add('pq-confirmando');
      botao.replaceChildren(el('span', { text: t('fila.confirmarRemover') }));
      botao.setAttribute('aria-label', t('fila.confirmarRemoverDica'));
      botao.title = t('fila.confirmarRemoverDica');
      li.classList.add('pq-confirmando-item');
      confirmando = { li, botao, timer: setTimeout(cancelarConfirmacao, CONFIRMAR_MS) };
    }

    function cancelarConfirmacao() {
      if (!confirmando) return;
      const { li, botao, timer } = confirmando;
      confirmando = null;
      clearTimeout(timer);
      botao.classList.remove('pq-confirmando');
      botao.replaceChildren(icon('close'));
      botao.setAttribute('aria-label', t('fila.remover'));
      botao.title = t('fila.remover');
      li.classList.remove('pq-confirmando-item');
    }

    async function confirmarRemocao(li) {
      const id = li.dataset.id;
      cancelarConfirmacao();
      li.classList.add('pq-removendo'); // retorno visual imediato; a saída vem com a atualização da fila
      const resposta = await send({ type: 'remove', id });
      // Falhou (extensão recarregada, por exemplo)? O item continua na fila: desfaz o estado visual.
      if (resposta === undefined && li.isConnected && itemNodes.get(id) === li) li.classList.remove('pq-removendo');
    }

    // ---- arrastar para reordenar (pointer events, com animação) ----
    // O DnD nativo do HTML5 não anima os irmãos; por isso, o cartão agarrado acompanha o ponteiro
    // via transform, os irmãos saem do caminho com transições CSS e, ao soltar,
    // o cartão se encaixa no seu lugar antes que o DOM seja de fato reordenado.

    const DRAG_THRESHOLD = 5;
    const SETTLE_MS = 200;
    let drag = null;
    let renderPending = false;
    let suppressClick = false;

    function onPointerDown(e) {
      if (e.button !== 0 || drag) return;
      const li = e.target.closest('.pq-item');
      if (!li || e.target.closest('.pq-remove')) return;
      // O mouse pode agarrar em qualquer ponto do cartão; toque/caneta somente pela alça, para que a lista ainda possa rolar.
      if (e.pointerType !== 'mouse' && !e.target.closest('.pq-grip')) return;
      if (e.pointerType === 'mouse') e.preventDefault(); // sem seleção de texto durante o arrasto
      drag = {
        li,
        pointerId: e.pointerId,
        startY: e.clientY,
        y: e.clientY,
        startScroll: listEl.scrollTop,
        active: false,
        // Ordem da fila quando o arrasto começou: a soltura só é aplicada se ela não tiver mudado.
        snapshot: queue.map((v) => v.id).join('\n'),
      };
      try {
        li.setPointerCapture(e.pointerId);
      } catch {
        /* o ponteiro já havia saído */
      }
    }

    function onPointerMove(e) {
      if (!drag || drag.settling || e.pointerId !== drag.pointerId) return;
      drag.y = e.clientY;
      if (!drag.active) {
        if (Math.abs(drag.y - drag.startY) < DRAG_THRESHOLD) return;
        startDrag();
      }
      updateDrag();
    }

    function startDrag() {
      cancelarConfirmacao();
      const items = vivos();
      Object.assign(drag, {
        active: true,
        items,
        from: items.indexOf(drag.li),
        gap: parseFloat(getComputedStyle(listEl).rowGap) || 0,
        tops: items.map((n) => n.offsetTop),
        heights: items.map((n) => n.offsetHeight),
      });
      drag.to = drag.from;
      root.classList.add('pq-sorting');
      drag.li.classList.add('pq-lifted');
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function updateDrag() {
      const { li, items, from, tops, heights, gap } = drag;
      const last = items.length - 1;
      const rawDy = drag.y - drag.startY + (listEl.scrollTop - drag.startScroll);
      const minDy = tops[0] - tops[from];
      const maxDy = tops[last] + heights[last] - (tops[from] + heights[from]);
      const dy = Math.min(Math.max(rawDy, minDy), maxDy);
      li.style.transform = `translateY(${dy}px) scale(1.02)`;

      // Troca de posição quando a borda frontal do cartão arrastado cruza o ponto médio de um irmão.
      // (Centro contra centro não alcança as extremidades: o limite faz o cartão parar exatamente
      // no centro do último cartão quando as alturas são iguais.)
      const top = tops[from] + dy;
      const bottom = top + heights[from];
      const shift = heights[from] + gap;
      let to = from;
      items.forEach((item, i) => {
        if (i === from) return;
        const mid = tops[i] + heights[i] / 2;
        let offset = 0;
        if (i > from && bottom > mid) {
          offset = -shift;
          to = Math.max(to, i);
        } else if (i < from && top < mid) {
          offset = shift;
          to = Math.min(to, i);
        }
        item.style.transform = offset ? `translateY(${offset}px)` : '';
      });
      if (to !== drag.to) renumber(from, to);
      drag.to = to;
    }

    // Numeração em tempo real, para que a ordem vista pelo usuário sempre corresponda ao lugar onde os itens vão parar.
    function renumber(from, to) {
      drag.items.forEach((item, i) => {
        let pos = i;
        if (i === from) pos = to;
        else if (from < to && i > from && i <= to) pos = i - 1;
        else if (to < from && i >= to && i < from) pos = i + 1;
        item.querySelector('.pq-index').textContent = String(pos + 1);
      });
    }

    // Rola a lista enquanto o ponteiro estiver pressionado perto da borda superior ou inferior.
    function autoScroll() {
      if (!drag?.active || drag.settling) return;
      const rect = listEl.getBoundingClientRect();
      const edge = 40;
      let speed = 0;
      if (drag.y < rect.top + edge) speed = -(rect.top + edge - drag.y) / 4;
      else if (drag.y > rect.bottom - edge) speed = (drag.y - (rect.bottom - edge)) / 4;
      if (speed) {
        const before = listEl.scrollTop;
        listEl.scrollTop += Math.max(-12, Math.min(12, speed));
        if (listEl.scrollTop !== before) updateDrag();
      }
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function releaseCapture(d) {
      try {
        if (d.li.hasPointerCapture?.(d.pointerId)) d.li.releasePointerCapture(d.pointerId);
      } catch {
        /* já liberado */
      }
    }

    // Idempotente: pointerup, pointercancel, lostpointercapture, blur e Escape podem
    // chegar todos para o mesmo arrasto; só o primeiro conta.
    function endDrag(cancel) {
      if (!drag || drag.settling) return;
      const d = drag;
      if (!d.active) {
        drag = null; // clique simples — deixa o manipulador de clique reproduzir o item
        releaseCapture(d);
        if (renderPending) render();
        return;
      }
      d.settling = true; // antes de liberar: lostpointercapture pode reentrar em endDrag
      releaseCapture(d);
      cancelAnimationFrame(d.raf);
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 0);

      const { from, tops, heights } = d;
      const to = cancel ? from : d.to;
      if (cancel) {
        for (const item of d.items) if (item !== d.li) item.style.transform = '';
        renumber(from, from);
      }
      const finalOffset =
        to > from ? tops[to] + heights[to] - heights[from] - tops[from]
        : to < from ? tops[to] - tops[from]
        : 0;
      d.li.classList.add('pq-settling');
      d.li.style.transform = `translateY(${finalOffset}px)`;

      setTimeout(() => {
        // Encaixe: remove os transforms sem animação e reordena o DOM para corresponder.
        listEl.classList.add('pq-no-anim');
        for (const item of d.items) item.style.transform = '';
        d.li.classList.remove('pq-lifted', 'pq-settling');
        root.classList.remove('pq-sorting');
        drag = null;
        // Ignora se a fila mudou durante o arrasto (os índices estariam obsoletos).
        // O id vai junto para que o service worker possa verificar se move o item correto.
        const unchanged = queue.map((v) => v.id).join('\n') === d.snapshot;
        if (to !== from && unchanged && queue[from]?.id === d.li.dataset.id) {
          const [moved] = queue.splice(from, 1);
          queue.splice(to, 0, moved);
          send({ type: 'move', id: moved.id, from, to });
        }
        render();
        void listEl.offsetHeight; // aplica os estilos pendentes antes de reativar as transições
        listEl.classList.remove('pq-no-anim');
      }, SETTLE_MS);
    }

    listEl.addEventListener('click', (e) => {
      if (suppressClick) return;
      const li = e.target.closest('.pq-item');
      if (!li || li.classList.contains('pq-saindo') || li.classList.contains('pq-removendo')) return;
      const botao = e.target.closest('.pq-remove');
      if (botao) {
        if (confirmando?.botao === botao) confirmarRemocao(li);
        else pedirConfirmacao(li, botao);
        return;
      }
      // Com uma confirmação aberta, o primeiro clique fora dela só a cancela (não toca nada).
      if (confirmando) {
        cancelarConfirmacao();
        return;
      }
      onPlayItem(li.dataset.id);
    });
    // Clique fora da lista cancela uma confirmação aberta (dentro dela, o handler de clique decide).
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (confirmando && !listEl.contains(e.target)) cancelarConfirmacao();
      },
      true
    );
    listEl.addEventListener('pointerdown', onPointerDown);
    listEl.addEventListener('pointermove', onPointerMove);
    listEl.addEventListener('pointerup', (e) => drag && e.pointerId === drag.pointerId && endDrag(false));
    listEl.addEventListener('pointercancel', () => endDrag(true));
    // Um pointerup perdido (alt-tab, menu de contexto, captura roubada) não pode deixar a
    // lista presa no modo de arrasto, com renderizações adiadas para sempre.
    listEl.addEventListener('lostpointercapture', () => endDrag(true));
    window.addEventListener('blur', () => endDrag(true));
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && drag?.active && !drag.settling) {
          e.stopPropagation();
          endDrag(true);
        } else if (e.key === 'Escape' && confirmando) {
          e.stopPropagation();
          cancelarConfirmacao();
        }
      },
      true
    );

    // ---- reproduzindo agora ----

    function renderNow() {
      const key = now ? `${now.id}|${now.title}|${now.channel}` : '';
      if (key === nowKey) return;
      nowKey = key;
      nowEl.hidden = !now;
      if (addBtn) addBtn.disabled = !now;
      playPauseBtn = ctrlNextBtn = null;
      if (!now) {
        nowEl.replaceChildren();
        return;
      }
      const bars = el('span', { class: 'pq-eq', 'aria-hidden': 'true' }, [el('span'), el('span'), el('span')]);
      let controls = null;
      if (onTogglePlay) {
        playPauseBtn = el('button', { class: 'pq-icon-btn pq-ctrl', type: 'button' });
        ctrlNextBtn = el('button', { class: 'pq-icon-btn pq-ctrl', type: 'button', title: t('fila.tocarSeguinteFila'), 'aria-label': t('fila.tocarSeguinteFila') }, icon('next'));
        playPauseBtn.addEventListener('click', () => onTogglePlay());
        ctrlNextBtn.addEventListener('click', () => onPlayNext());
        controls = el('div', { class: 'pq-ctrls' }, [playPauseBtn, ctrlNextBtn]);
      }
      const row = el('div', { class: 'pq-item pq-now-item', title: now.title }, [
        el('span', { class: 'pq-grip' }, bars),
        el('img', { class: 'pq-thumb', src: `https://i.ytimg.com/vi/${now.id}/mqdefault.jpg`, alt: '', draggable: 'false' }),
        el('div', { class: 'pq-meta' }, [
          el('div', { class: 'pq-item-title', text: now.title }),
          el('div', { class: 'pq-item-channel', text: now.channel }),
        ]),
        controls,
      ]);
      applyTint(row, now.id);
      nowEl.replaceChildren(el('div', { class: 'pq-section', text: t('fila.tocandoAgora') }), row);
      renderPaused();
      renderControls();
    }

    function renderPaused() {
      root.classList.toggle('pq-paused', paused);
      if (playPauseBtn) {
        const label = paused ? t('fila.reproduzir') : t('fila.pausar');
        playPauseBtn.replaceChildren(icon(paused ? 'play' : 'pause'));
        playPauseBtn.title = label;
        playPauseBtn.setAttribute('aria-label', label);
      }
    }

    function renderControls() {
      if (ctrlNextBtn) ctrlNextBtn.disabled = !queue.length;
    }

    // ---- renderização ----

    // Cabeçalho "A seguir" retrátil: estado, textos, linha "Próximo" e acessibilidade.
    function renderUpNext() {
      const n = queue.length;
      const collapsed = !!settings.upNextCollapsed && n > 0;
      const action = collapsed ? t('fila.restaurarSeguir') : t('fila.minimizarSeguir');
      upNextEl.hidden = !n;
      foldEl.hidden = !n;
      upNextEl.setAttribute('aria-expanded', String(!collapsed));
      upNextEl.title = action;
      upNextCountEl.textContent = n ? t('fila.aSeguirContagem', { n }) : '';
      root.classList.toggle('pq-upnext-collapsed', collapsed);
      // inert impede o foco e a leitura dos itens enquanto a lista está recolhida.
      foldEl.inert = collapsed;
      peekEl.hidden = !collapsed;
      peekEl.textContent = collapsed ? t('fila.proximoTitulo', { titulo: queue[0]?.title ?? '' }) : '';
      peekEl.title = collapsed ? peekEl.textContent : '';
    }

    function render() {
      // Atualizações do storage durante o arrasto deslocariam os nós; aplique-as depois da soltura.
      if (drag) {
        renderPending = true;
        return;
      }
      renderPending = false;
      const n = queue.length;
      const collapsed = isPanel && !!settings.collapsed;
      root.classList.toggle('pq-collapsed', collapsed);
      if (collapseBtn) {
        collapseBtn.setAttribute('aria-expanded', String(!collapsed));
        collapseBtn.title = collapsed ? t('fila.expandir') : t('fila.recolher');
      }
      autoInput.checked = !!settings.autoAdvance;
      const contagem = n === 1 ? t('fila.videos1') : t('fila.videosN', { n });
      subEl.textContent = !n
        ? t('fila.vazia')
        : collapsed
          ? t('fila.contagemProximo', { contagem, titulo: queue[0].title })
          : contagem;
      nextBtn.disabled = !n;
      clearBtn.disabled = !n;
      emptyEl.hidden = n > 0;
      listEl.hidden = !n;
      renderUpNext();
      renderList();
      renderControls();
    }

    nowEl.hidden = true;
    if (addBtn) addBtn.disabled = true;
    render();
    renderPaused();

    return {
      el: root,
      setState(state) {
        if (state.queue) {
          queue = [...state.queue];
          filasRecebidas++;
        }
        if (state.settings) settings = { ...state.settings };
        render();
      },
      setNowPlaying(next) {
        now = next;
        renderNow();
      },
      setPaused(value) {
        if (paused === !!value) return;
        paused = !!value;
        renderPaused();
      },
    };
  }

  window.ProQueueUI = { el, icon, toast, createQueueView };
})();
