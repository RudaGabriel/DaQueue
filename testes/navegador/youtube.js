// ProQueue — testes/navegador/youtube.js
// Simulação fiel do YouTube para os cenários que mais quebram no site real:
// - roteador SPA (ytd-app trata 'yt-navigate' e dispara yt-navigate-start/finish sem recarregar);
// - API do player (#movie_player: seekTo, getVideoData, addEventListener('onStateChange'));
// - reprodução automática do YouTube no fim do vídeo (com botão "Cancelar" ou, no modo hostil,
//   sem botão e mais rápida que o ProQueue);
// - trechos do SponsorBlock sobrepostos e encostados, como nos dados reais.
// O vídeo é um WAV silencioso de 60 s que toca de verdade. Nada sai para a internet.
//
// Uso: npm run test:navegador
'use strict';

const path = require('node:path');
const { chromium } = require('playwright');

const EXT = path.resolve(process.env.DAQUEUE_EXT || path.join(__dirname, '..', '..'));
require(path.join(EXT, 'ui', 'i18n.js'));
const t = globalThis.ProQueueI18n.criarTradutor('pt-BR');

const DURACAO = 60;
const V_TRECHOS = 'TRECHOSREAL'; // trechos sobrepostos (escala de um vídeo real)
const V_SEQUENCIA = 'SEQUENCIA01'; // dois patrocínios encostados
const V_INICIO = 'INICIOAAAA1';
const FILA = ['FILAAAAAAA1', 'FILABBBBBB2', 'FILACCCCCC3'];
const ESCOLHA_YT = 'YTAUTOPLAY1'; // vídeo que a reprodução automática do YouTube escolheria
const ESCOLHA_USUARIO = 'USUARIOAAA1';

// Dados reais (vídeo de 925 s) escalados: interação 862,4–865,0 e autopromoção 864,9–878,5 se
// sobrepõem; o encerramento começa 2,4 s depois. Aqui: 30–32,6 / 32,5–46 / 48,5–59,9.
const SEGMENTOS = {
  [V_TRECHOS]: [
    { segment: [30, 32.6], UUID: 'interacao', category: 'interaction', actionType: 'skip', videoDuration: DURACAO },
    { segment: [32.5, 46], UUID: 'autopromo', category: 'selfpromo', actionType: 'skip', videoDuration: DURACAO },
    { segment: [48.5, 59.9], UUID: 'encerra', category: 'outro', actionType: 'skip', videoDuration: DURACAO },
    { segment: [52, 52], UUID: 'destaque', category: 'poi_highlight', actionType: 'poi', videoDuration: DURACAO },
  ],
  [V_SEQUENCIA]: [
    { segment: [5, 10], UUID: 'patro1', category: 'sponsor', actionType: 'skip', videoDuration: DURACAO },
    { segment: [10.6, 15], UUID: 'patro2', category: 'sponsor', actionType: 'skip', videoDuration: DURACAO },
  ],
};

// Página do YouTube simulada. `modo` controla a reprodução automática: 'cancelavel' (padrão,
// com botão Cancelar e 1,5 s de espera) ou 'hostil' (sem botão, navega 150 ms após o fim).
function pagina(id, modo) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${id} - YouTube</title></head><body>
<ytd-app>
<ytd-watch-flexy><div id="movie_player" class="html5-video-player" style="position:relative;width:640px;height:360px">
<video muted playsinline style="width:640px;height:360px"></video>
<div class="ytp-progress-bar" style="position:absolute;left:0;right:0;bottom:40px;height:5px"></div>
<button class="ytp-next-button">next</button></div>
<div id="secondary-inner" style="width:400px"></div>
<ytd-watch-metadata><h1>Vídeo ${id}</h1></ytd-watch-metadata></ytd-watch-flexy>
<a id="link-usuario" href="/watch?v=${ESCOLHA_USUARIO}">Vídeo escolhido pelo usuário</a>
<ytd-engagement-panel-section-list-renderer><ytd-macro-markers-list-item-renderer>
<a id="capitulo" href="/watch?v=${id}&t=48s"><img src="data:," alt="">Capítulo 1</a></ytd-macro-markers-list-item-renderer>
</ytd-engagement-panel-section-list-renderer>
<ytd-rich-item-renderer><a id="miniatura-outra" href="/watch?v=OUTROVIDEO1"><img src="data:," alt="">Outro vídeo</a></ytd-rich-item-renderer>
</ytd-app>
<script>
(function () {
  const MODO = ${JSON.stringify(modo)};
  const video = document.querySelector('video');
  const player = document.querySelector('#movie_player');
  const titulo = document.querySelector('h1');
  window.__navs = [];
  window.__seeks = [];
  video.addEventListener('seeked', () => window.__seeks.push(+video.currentTime.toFixed(2)));

  function wav(segundos) {
    const taxa = 8000, n = segundos * taxa, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, taxa, true); v.setUint32(28, taxa, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    txt(36, 'data'); v.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }
  const fonte = wav(${DURACAO});
  let idAtual = new URLSearchParams(location.search).get('v');
  function carregar(id) {
    idAtual = id;
    titulo.textContent = 'Vídeo ' + id;
    document.title = id + ' - YouTube';
    video.src = fonte;
    video.play().catch(() => {});
  }
  carregar(idAtual);

  // API do player usada pelo bridge.js.
  const ouvintes = [];
  player.getPlayerState = () => (video.ended ? 0 : video.paused ? 2 : 1);
  player.getVideoData = () => ({ video_id: idAtual });
  player.seekTo = (s) => { video.currentTime = s; };
  const addOriginal = player.addEventListener.bind(player);
  player.addEventListener = (tipo, fn, ...resto) => (tipo === 'onStateChange' ? ouvintes.push(fn) : addOriginal(tipo, fn, ...resto));

  // Roteador SPA: 'yt-navigate' no ytd-app → start → troca de vídeo → finish.
  function navegarSpa(id, origem) {
    window.__navs.push({ id, origem });
    document.dispatchEvent(new CustomEvent('yt-navigate-start'));
    setTimeout(() => {
      history.pushState({}, '', '/watch?v=' + id);
      carregar(id);
      fecharAutoplay();
      document.dispatchEvent(new CustomEvent('yt-navigate-finish', { detail: { response: { response: { currentVideoEndpoint: { watchEndpoint: { videoId: id } } } } } }));
    }, 120);
  }
  document.querySelector('ytd-app').addEventListener('yt-navigate', (e) => {
    const id = e.detail?.endpoint?.watchEndpoint?.videoId;
    if (id) navegarSpa(id, 'proqueue');
  });
  // Clique do usuário num link: o próprio YouTube navega (pela SPA).
  document.getElementById('link-usuario').addEventListener('click', (e) => {
    e.preventDefault();
    navegarSpa(new URL(e.currentTarget.href).searchParams.get('v'), 'usuario');
  });

  // Reprodução automática do YouTube.
  let autoplayTimer = null;
  function fecharAutoplay() {
    clearTimeout(autoplayTimer);
    autoplayTimer = null;
    document.querySelector('.ytp-autonav-endscreen-upnext-cancel-button')?.remove();
  }
  video.addEventListener('ended', () => {
    for (const fn of ouvintes) fn(0);
    if (MODO === 'hostil') {
      autoplayTimer = setTimeout(() => navegarSpa('${ESCOLHA_YT}', 'youtube'), 150);
      return;
    }
    const cancelar = document.createElement('button');
    cancelar.className = 'ytp-autonav-endscreen-upnext-cancel-button';
    cancelar.textContent = 'Cancelar';
    cancelar.addEventListener('click', () => { window.__autoplayCancelado = true; fecharAutoplay(); });
    player.append(cancelar);
    autoplayTimer = setTimeout(() => navegarSpa('${ESCOLHA_YT}', 'youtube'), 1500);
  });
})();
</script></body></html>`;
}

const resultados = [];
const conferir = (nome, ok, detalhe = '') => resultados.push({ nome, ok: !!ok, detalhe: String(detalhe) });
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
async function esperar(fn, ms = 6000, passo = 100) {
  const fim = Date.now() + ms;
  for (;;) {
    const valor = await fn();
    if (valor || Date.now() > fim) return valor;
    await pausa(passo);
  }
}

(async () => {
  let modoAutoplay = 'cancelavel';
  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    locale: 'pt-BR',
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
  });
  const errosJs = [];
  try {
    await ctx.route('https://www.youtube.com/**', (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname === '/oembed') return rota.fulfill({ status: 404, body: '' });
      return rota.fulfill({ contentType: 'text/html', body: pagina(url.searchParams.get('v') || 'inicio', modoAutoplay) });
    });
    await ctx.route('https://i.ytimg.com/**', (rota) => rota.fulfill({ status: 404, body: '' }));
    await ctx.route('https://sponsor.ajay.app/**', (rota) =>
      rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify(Object.entries(SEGMENTOS).map(([videoID, segments]) => ({ videoID, segments }))),
      })
    );

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const urlPopup = `chrome-extension://${new URL(sw.url()).host}/popup/popup.html`;
    const ext = await ctx.newPage();
    ext.on('pageerror', (e) => errosJs.push(`popup: ${e.message}`));
    await ext.goto(urlPopup);
    const msg = (m) => ext.evaluate((x) => chrome.runtime.sendMessage(x), m);
    const fila = async () => (await ext.evaluate(async () => (await chrome.storage.local.get('queue')).queue || [])).map((v) => v.id);
    async function encher() {
      await msg({ type: 'clear' });
      for (const id of FILA) await msg({ type: 'add', id, hint: { title: `Título ${id}` } });
    }

    const yt = await ctx.newPage();
    yt.on('pageerror', (e) => errosJs.push(`youtube: ${e.message}`));
    const idAtual = () => new URL(yt.url()).searchParams.get('v');
    const estado = () =>
      yt.evaluate(() => {
        const v = document.querySelector('video');
        const pular = document.querySelector('.pq-skip-btn:not(.pq-jump-btn)');
        const avancar = document.querySelector('.pq-jump-btn');
        return {
          tempo: v.currentTime,
          pular: pular && !pular.hidden ? pular.textContent.trim() : null,
          cores: pular && !pular.hidden ? pular.querySelectorAll('.pq-skip-cor').length : 0,
          avancar: avancar && !avancar.hidden ? avancar.textContent.trim() : null,
          aviso: document.querySelector('.pq-skip-notice:not([hidden])')?.textContent.trim() || null,
          seeks: window.__seeks.slice(),
          navs: window.__navs.slice(),
        };
      });
    const irPara = (s) => yt.evaluate((x) => { const v = document.querySelector('video'); v.currentTime = x; return v.play().catch(() => {}); }, s);
    const limparSeeks = () => yt.evaluate(() => (window.__seeks.length = 0));
    async function abrir(id) {
      await yt.goto(`https://www.youtube.com/watch?v=${id}`);
      await yt.waitForSelector('#proqueue-panel', { timeout: 6000 }).catch(() => {});
      await esperar(() => yt.evaluate(() => !document.querySelector('video').paused), 5000);
    }

    // ===== 1. Trechos sobrepostos: um único botão com os dois tipos =====
    await msg({ type: 'clear' });
    await abrir(V_TRECHOS);
    await irPara(29.5);
    await limparSeeks();
    const botao = await esperar(async () => (await estado()).pular, 5000);
    const esperadoBotao = t('skip.pularVarios', {
      categorias: new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' }).format([
        t('categoria.interaction.rotulo').toLowerCase(),
        t('categoria.selfpromo.rotulo').toLowerCase(),
      ]),
    });
    conferir('trechos sobrepostos viram um único botão com os dois tipos', botao === esperadoBotao, `${botao} | esperado: ${esperadoBotao}`);
    const e1 = await estado();
    conferir('o botão mostra a cor de cada tipo', e1.cores === 2, e1.cores);
    conferir('com o botão Pular visível, o "Avançar" fica oculto', !e1.avancar, e1.avancar);
    conferir('trecho em modo botão não é pulado sozinho', e1.seeks.length === 0, e1.seeks);
    await yt.click('.pq-skip-btn:not(.pq-jump-btn)');
    const pulouBloco = await esperar(async () => (await estado()).seeks.some((s) => s >= 45.9 && s <= 46.3), 3000);
    const e1b = await estado();
    conferir('um clique pula o bloco inteiro (até 46 s, num único seek)', pulouBloco && e1b.seeks.length === 1, e1b.seeks);
    conferir('o cartão informa os 2 trechos pulados', e1b.aviso?.includes(t('skip.cartaoVarios', { n: 2 })), e1b.aviso);
    await irPara(48);
    const outro = await esperar(async () => (await estado()).pular, 4000);
    conferir('trecho separado por mais de 1 s ganha o seu próprio botão', outro === t('skip.pular', { categoria: t('categoria.outro.rotulo').toLowerCase() }), outro);

    // ===== 2. Patrocínios encostados: um único pulo automático =====
    await abrir(V_SEQUENCIA);
    await irPara(4);
    await limparSeeks();
    const pulouSeq = await esperar(async () => (await estado()).seeks.some((s) => s >= 14.9 && s <= 15.3), 5000);
    const e2 = await estado();
    conferir('patrocínios encostados são pulados de uma vez (até 15 s)', pulouSeq && e2.seeks.length === 1, e2.seeks);
    conferir('o cartão conta os 2 trechos', e2.aviso?.includes(t('skip.cartaoVarios', { n: 2 })), e2.aviso);

    // ===== 3. Fim do vídeo com a reprodução automática do YouTube (cancelável) =====
    await encher();
    await abrir(V_INICIO);
    await irPara(DURACAO - 1.5);
    await esperar(() => idAtual() !== V_INICIO, 8000);
    await pausa(2500); // tempo para a reprodução automática do YouTube agir, se não foi cancelada
    let e3 = await estado();
    conferir('no fim, toca o próximo da FILA (não a escolha do YouTube)', idAtual() === FILA[0], `${idAtual()} | navs=${JSON.stringify(e3.navs)}`);
    conferir('a reprodução automática do YouTube foi cancelada', await yt.evaluate(() => !!window.__autoplayCancelado));
    conferir('o vídeo saiu da fila exatamente uma vez', (await fila()).join(',') === FILA.slice(1).join(','), (await fila()).join(','));

    // ===== 4. Reprodução automática hostil (sem botão, mais rápida): o ProQueue insiste =====
    modoAutoplay = 'hostil';
    await encher();
    await abrir(V_INICIO);
    await irPara(DURACAO - 1.5);
    await esperar(() => idAtual() === FILA[0], 10000);
    await pausa(1500);
    e3 = await estado();
    conferir('com reprodução automática hostil, o ProQueue volta ao vídeo da fila', idAtual() === FILA[0], `${idAtual()} | navs=${JSON.stringify(e3.navs)}`);
    conferir('e não consome outro vídeo da fila', (await fila()).join(',') === FILA.slice(1).join(','), (await fila()).join(','));

    // ===== 5. Clique do usuário logo depois: a escolha dele prevalece =====
    modoAutoplay = 'cancelavel';
    await encher();
    await abrir(V_INICIO);
    // "Tocar próximo" pelo painel (clique por script: não conta como interação do usuário)…
    await yt.evaluate(() => {
      const pilula = [...document.querySelectorAll('#proqueue-panel .pq-pill')].find((b) => /Tocar próximo|Play next/.test(b.textContent));
      pilula?.click();
    });
    await pausa(60);
    await yt.click('#link-usuario'); // clique real (isTrusted) do usuário, logo depois
    await pausa(3000);
    conferir('se o usuário clicar em outro vídeo logo depois, a escolha dele prevalece', idAtual() === ESCOLHA_USUARIO, idAtual());

    // ===== 6. "A seguir" retrátil no painel =====
    await encher();
    await abrir(V_INICIO);
    const cab = '#proqueue-panel .pq-upnext-head';
    await yt.waitForSelector(cab, { timeout: 5000 });
    await yt.click(cab);
    await pausa(500);
    const fechado = await yt.evaluate((s) => {
      const b = document.querySelector(s);
      return { exp: b.getAttribute('aria-expanded'), h: document.getElementById(b.getAttribute('aria-controls')).getBoundingClientRect().height };
    }, cab);
    conferir('"A seguir" minimiza no painel', fechado.exp === 'false' && fechado.h < 2, JSON.stringify(fechado));
    await yt.click(cab);
    await pausa(500);
    conferir('"A seguir" restaura no painel', (await yt.getAttribute(cab, 'aria-expanded')) === 'true');

    // ===== 7. Extensão SponsorBlock presente: aviso no popup e "Pular mesmo assim" =====
    await abrir(V_SEQUENCIA);
    await yt.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { id: 'previewbar' })));
    await irPara(4);
    await limparSeeks();
    await pausa(1500);
    conferir('com a extensão SponsorBlock, o ProQueue não pula', (await estado()).seeks.length === 0, (await estado()).seeks);
    const visto = await esperar(() => ext.evaluate(async () => (await chrome.storage.local.get('sponsorBlockVistoEm')).sponsorBlockVistoEm), 3000);
    conferir('a detecção do SponsorBlock é registrada', Number.isFinite(visto));
    await ext.reload();
    await ext.click('.pq-tab[data-tab="skip"]');
    await pausa(400);
    conferir('a aba Pular mostra o aviso do SponsorBlock', await ext.evaluate(() => !document.querySelector('.pq-aviso-sb').hidden));
    await ext.click('.pq-aviso-sb .pq-toggle');
    await pausa(400);
    await irPara(4);
    await limparSeeks();
    const coexiste = await esperar(async () => (await estado()).seeks.some((s) => s >= 14.9), 5000);
    conferir('"Pular com o ProQueue mesmo assim" volta a pular', coexiste, (await estado()).seeks);

    // ===== 8. Botões só em miniaturas de outros vídeos (não nos capítulos do vídeo atual) =====
    await abrir(V_INICIO);
    await esperar(() => yt.evaluate(() => !!document.querySelector('#miniatura-outra .pq-thumb-actions')), 4000);
    const miniaturas = await yt.evaluate(() => ({
      outra: !!document.querySelector('#miniatura-outra .pq-thumb-actions'),
      capitulo: !!document.querySelector('#capitulo .pq-thumb-actions'),
    }));
    conferir('miniatura de outro vídeo tem os botões de fila', miniaturas.outra);
    conferir('capítulo do vídeo atual NÃO tem botões de fila', !miniaturas.capitulo);

    // ===== 9. Remover da fila: confirmação, cancelamento e animação (popup e painel) =====
    // `reabrir` recarrega a página com a fila já cheia (para conferir que a abertura não anima).
    async function testarRemocao(aba, raizBase, nome, reabrir) {
      const raiz = `${raizBase} .pq-list`;
      await encher();
      await reabrir();
      await pausa(800);
      const remover = (i) => `${raiz} .pq-item:not(.pq-saindo):nth-child(${i}) .pq-remove`;
      const lerLista = () =>
        aba.evaluate((r) => [...document.querySelectorAll(`${r} .pq-item:not(.pq-saindo)`)].map((li) => li.dataset.id + ':' + li.querySelector('.pq-index').textContent), raiz);
      conferir(`${nome}: ao abrir, os itens não são animados`, (await aba.evaluate((r) => document.querySelectorAll(`${r} .pq-entrando`).length, raiz)) === 0);
      await aba.hover(`${raiz} .pq-item:nth-child(1)`);
      await aba.click(remover(1));
      const pedindo = await aba.evaluate((r) => document.querySelector(`${r} .pq-remove.pq-confirmando`)?.textContent || '', raiz);
      conferir(`${nome}: o primeiro clique no ✕ pede confirmação ("Remover?")`, pedindo === t('fila.confirmarRemover') && (await fila()).length === 3, pedindo);
      await pausa(3400);
      conferir(`${nome}: a confirmação expira sozinha sem remover`, (await aba.evaluate((r) => !document.querySelector(`${r} .pq-confirmando`), raiz)) && (await fila()).length === 3);
      await aba.click(remover(1));
      await aba.keyboard.press('Escape');
      conferir(`${nome}: Esc cancela a confirmação`, (await aba.evaluate((r) => !document.querySelector(`${r} .pq-confirmando`), raiz)) && (await fila()).length === 3);
      await aba.click(remover(2));
      await aba.click(`${raiz} .pq-item:nth-child(1) .pq-meta`);
      await pausa(500);
      conferir(`${nome}: clicar em outro item só cancela (não toca nem remove)`, (await fila()).length === 3 && (await aba.evaluate((r) => !document.querySelector(`${r} .pq-confirmando`), raiz)), (await fila()).join(','));
      await aba.click(remover(2));
      await aba.click(remover(2));
      const animou = await esperar(() => aba.evaluate((r) => !!document.querySelector(`${r} .pq-item.pq-saindo`), raiz), 1500, 20);
      conferir(`${nome}: o segundo clique remove com animação de saída`, animou);
      await pausa(600);
      conferir(`${nome}: o item sai da fila e da tela`, (await fila()).join(',') === [FILA[0], FILA[2]].join(',') && (await aba.evaluate((r) => document.querySelectorAll(`${r} .pq-item`).length, raiz)) === 2, (await fila()).join(','));
      conferir(`${nome}: a numeração é refeita`, (await lerLista()).join(',') === `${FILA[0]}:1,${FILA[2]}:2`, (await lerLista()).join(','));
      await msg({ type: 'add', id: FILA[1], hint: { title: 'De volta' } });
      const entrou = await esperar(() => aba.evaluate(([r, id]) => !!document.querySelector(`${r} .pq-item[data-id="${id}"]`)?.classList.contains('pq-entrando'), [raiz, FILA[1]]), 2000, 20);
      conferir(`${nome}: o item adicionado entra com animação`, entrou);
    }
    await testarRemocao(ext, '.pq-popup', 'popup', async () => {
      await ext.reload();
      await ext.click('.pq-tab[data-tab="queue"]');
    });
    await testarRemocao(yt, '#proqueue-panel', 'painel do YouTube', () => abrir(V_INICIO));

    conferir('nenhum erro de JavaScript', errosJs.length === 0, errosJs.join(' | '));
  } finally {
    await ctx.close();
  }

  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} verificações da simulação do YouTube passaram.`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  console.error('Erro ao executar o teste:', erro);
  process.exit(1);
});
