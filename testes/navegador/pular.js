// ProQueue — testes/navegador/pular.js
// Teste de ponta a ponta do pulo de trechos (SponsorBlock) e do botão "Avançar", com um
// vídeo que toca de verdade: a página simulada gera um áudio WAV silencioso de 60 s e o
// usa como fonte do <video> (duração finita, seek real). A resposta do SponsorBlock e os
// dados de "mais repetidos" também são simulados; nada sai para a internet.
//
// Uso: npm run test:navegador
'use strict';

const path = require('node:path');
const { chromium } = require('playwright');

const EXT = path.resolve(process.env.DAQUEUE_EXT || path.join(__dirname, '..', '..'));
require(path.join(EXT, 'ui', 'i18n.js'));
const t = globalThis.ProQueueI18n.criarTradutor('pt-BR');

const VIDEO_TRECHOS = 'PULARTESTE1'; // com segmentos do SponsorBlock
const VIDEO_CALOR = 'CALORTESTE1'; // sem destaque; só dados de "mais repetidos"
const DURACAO = 60;

// Segmentos devolvidos pelo SponsorBlock simulado para VIDEO_TRECHOS.
const SEGMENTOS = [
  { segment: [5, 10], UUID: 'patrocinio', category: 'sponsor', actionType: 'skip', videoDuration: DURACAO }, // auto
  { segment: [15, 20], UUID: 'introducao', category: 'intro', actionType: 'skip', videoDuration: DURACAO }, // botão
  { segment: [25, 28], UUID: 'enrolacao', category: 'filler', actionType: 'skip', videoDuration: DURACAO }, // ignorar
  { segment: [30, 33], UUID: 'outra-versao', category: 'sponsor', actionType: 'skip', videoDuration: 120 }, // duração diferente
  { segment: [40, 40], UUID: 'destaque', category: 'poi_highlight', actionType: 'poi', videoDuration: DURACAO },
];

// "Mais repetidos" para VIDEO_CALOR: pico claro aos 30 s.
const CALOR = Array.from({ length: 12 }, (_, i) => ({
  startMillis: String(i * 5000),
  durationMillis: '5000',
  intensityScoreNormalized: i === 6 ? 1 : 0.1,
}));

function paginaSimulada(id) {
  const dadosIniciais =
    id === VIDEO_CALOR
      ? {
          currentVideoEndpoint: { watchEndpoint: { videoId: id } },
          frameworkUpdates: {
            entityBatchUpdate: {
              mutations: [{ payload: { macroMarkersListEntity: { markersList: { markerType: 'MARKER_TYPE_HEATMAP', markers: CALOR } } } }],
            },
          },
        }
      : { currentVideoEndpoint: { watchEndpoint: { videoId: id } } };
  return `<!doctype html><html><head><title>${id} - YouTube</title></head><body>
<ytd-watch-flexy><div id="movie_player" class="html5-video-player" style="position:relative;width:640px;height:360px">
<video muted playsinline style="width:640px;height:360px"></video>
<div class="ytp-progress-bar" style="position:absolute;left:0;right:0;bottom:40px;height:5px"></div></div>
<div id="secondary-inner"></div><ytd-watch-metadata><h1>Vídeo ${id}</h1></ytd-watch-metadata></ytd-watch-flexy>
<script>
  window.ytInitialData = ${JSON.stringify(dadosIniciais)};
  // WAV PCM 8 bits, 8 kHz, mono, silencioso: ${DURACAO} s.
  (function () {
    const taxa = 8000, n = ${DURACAO} * taxa, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, taxa, true); v.setUint32(28, taxa, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    txt(36, 'data'); v.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
    const video = document.querySelector('video');
    video.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    // Registro de seeks para o teste (eventos do DOM são vistos por todos os mundos).
    window.__seeks = [];
    video.addEventListener('seeked', () => window.__seeks.push(+video.currentTime.toFixed(2)));
  })();
</script></body></html>`;
}

const resultados = [];
const conferir = (nome, ok, detalhe = '') => resultados.push({ nome, ok: !!ok, detalhe: String(detalhe) });

async function esperar(fn, ms = 6000, passo = 100) {
  const fim = Date.now() + ms;
  for (;;) {
    const valor = await fn();
    if (valor) return valor;
    if (Date.now() > fim) return valor;
    await new Promise((r) => setTimeout(r, passo));
  }
}

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    locale: 'pt-BR',
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--lang=pt-BR',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const errosJs = [];
  try {
    let pedidosSponsorBlock = 0;
    await ctx.route('https://www.youtube.com/**', (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname === '/oembed') return rota.fulfill({ status: 404, body: '' });
      return rota.fulfill({ contentType: 'text/html', body: paginaSimulada(url.searchParams.get('v') || 'inicio') });
    });
    await ctx.route('https://i.ytimg.com/**', (rota) => rota.fulfill({ status: 404, body: '' }));
    await ctx.route('https://sponsor.ajay.app/**', (rota) => {
      pedidosSponsorBlock++;
      return rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify([{ videoID: VIDEO_TRECHOS, segments: SEGMENTOS }, { videoID: 'outroVideo0', segments: [] }]),
      });
    });

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const idExtensao = new URL(sw.url()).host;

    const yt = await ctx.newPage();
    yt.on('pageerror', (e) => errosJs.push(`youtube: ${e.message}`));

    // ---- utilitários sobre a página ----
    const estado = () =>
      yt.evaluate(() => {
        const v = document.querySelector('video');
        const pular = document.querySelector('.pq-skip-btn:not(.pq-jump-btn)');
        const avancar = document.querySelector('.pq-jump-btn');
        const aviso = document.querySelector('.pq-skip-notice');
        return {
          tempo: v ? v.currentTime : -1,
          tocando: v ? !v.paused : false,
          pular: pular && !pular.hidden ? pular.textContent.trim() : null,
          avancar: avancar && !avancar.hidden ? avancar.textContent.trim() : null,
          aviso: aviso && !aviso.hidden ? aviso.textContent.trim() : null,
          marcas: document.querySelectorAll('.pq-seg-markers .pq-seg').length,
          seeks: window.__seeks.slice(),
        };
      });
    const irPara = (tempo) =>
      yt.evaluate((s) => {
        const v = document.querySelector('video');
        v.currentTime = s;
        return v.play().catch(() => {});
      }, tempo);
    const limparSeeks = () => yt.evaluate(() => (window.__seeks.length = 0));
    async function abrir(id) {
      await yt.goto(`https://www.youtube.com/watch?v=${id}`);
      await yt.evaluate(() => document.querySelector('video').play().catch(() => {}));
      return esperar(async () => (await estado()).tocando, 5000);
    }

    // ===== 1. carregamento, marcas e filtros =====
    const tocou = await abrir(VIDEO_TRECHOS);
    conferir('o vídeo de teste toca (WAV de 60 s)', tocou);
    const comMarcas = await esperar(async () => (await estado()).marcas === 3);
    const e1 = await estado();
    conferir('3 marcas na barra: patrocínio, introdução e destaque (enrolação ignorada, outra versão descartada)', comMarcas, `marcas=${e1.marcas}`);
    conferir('consulta ao SponsorBlock feita', pedidosSponsorBlock >= 1, pedidosSponsorBlock);

    // ===== 2. pulo automático (patrocínio 5–10 s) =====
    await irPara(4);
    await limparSeeks();
    const pulou = await esperar(async () => (await estado()).seeks.some((s) => s >= 9.9 && s <= 10.3), 5000);
    const e2 = await estado();
    conferir('patrocínio pulado automaticamente para 10 s', pulou, `seeks=${e2.seeks} tempo=${e2.tempo.toFixed(2)}`);
    const estatisticas = () => sw.evaluate(async () => (await chrome.storage.local.get('stats')).stats || { seconds: 0, count: 0 });
    conferir(
      'cartão "Trecho pulado" com a categoria, o tempo economizado e Desfazer',
      e2.aviso?.includes(t('skip.cartaoTitulo')) &&
        e2.aviso.includes(t('categoria.sponsor.rotulo')) &&
        e2.aviso.includes(t('skip.economizados', { tempo: '' }).trim()) &&
        e2.aviso.includes(t('skip.desfazer')),
      e2.aviso
    );
    const cor = await yt.evaluate(() => getComputedStyle(document.querySelector('.pq-aviso-cor')).backgroundColor);
    conferir('cartão usa a cor da categoria', cor === 'rgb(0, 212, 0)', cor);
    const st1 = await esperar(async () => ((await estatisticas()).count === 1 ? estatisticas() : null), 3000);
    conferir('tempo economizado é gravado (cerca de 5 s, 1 trecho)', st1 && st1.seconds > 4 && st1.seconds < 6.5, JSON.stringify(st1));
    // Mouse sobre o cartão: a contagem para e ele não fecha sozinho.
    await yt.hover('.pq-skip-notice .pq-aviso-texto');
    await yt.waitForTimeout(7000);
    conferir('com o mouse sobre o cartão, ele não fecha', !!(await estado()).aviso);
    conferir('um único seek por pulo (sem repetição)', e2.seeks.filter((s) => s >= 9.9 && s <= 10.3).length === 1, e2.seeks);

    // ===== 3. Desfazer: volta ao início e não pula de novo =====
    await limparSeeks();
    await yt.click('.pq-skip-undo');
    await esperar(async () => (await estado()).seeks.some((s) => s >= 4.9 && s <= 5.3), 3000);
    await yt.waitForTimeout(2000);
    const e3 = await estado();
    conferir('Desfazer volta para 5 s', e3.seeks.some((s) => s >= 4.9 && s <= 5.3), e3.seeks);
    conferir('depois do Desfazer o patrocínio toca (não pula de novo)', e3.tempo > 5.5 && e3.tempo < 9.5 && !e3.seeks.some((s) => s >= 9.9 && s <= 10.3), `tempo=${e3.tempo.toFixed(2)} seeks=${e3.seeks}`);
    conferir('aviso some após o Desfazer', !e3.aviso, e3.aviso);
    const st2 = await esperar(async () => ((await estatisticas()).count === 0 ? estatisticas() : null), 3000);
    conferir('Desfazer desconta o tempo economizado', st2 && st2.seconds === 0, JSON.stringify(st2));
    await yt.mouse.move(5, 5);

    // ===== 4. modo botão (introdução 15–20 s) =====
    await irPara(14.5);
    await limparSeeks();
    const comBotao = await esperar(async () => (await estado()).pular, 4000);
    const e4 = await estado();
    conferir('botão "Pular introdução" aparece', comBotao === t('skip.pular', { categoria: t('categoria.intro.rotulo').toLowerCase() }), comBotao);
    conferir('introdução não é pulada sozinha', e4.tempo >= 15 && e4.tempo < 20 && !e4.seeks.some((s) => s >= 19.9), `tempo=${e4.tempo.toFixed(2)}`);
    await yt.click('.pq-skip-btn:not(.pq-jump-btn)');
    const clicou = await esperar(async () => (await estado()).seeks.some((s) => s >= 19.9 && s <= 20.3), 3000);
    conferir('clicar em Pular vai para 20 s', clicou, (await estado()).seeks);
    const cartaoBotao = await esperar(async () => (await estado()).aviso, 2000);
    conferir('o pulo pelo botão também mostra o cartão', cartaoBotao?.includes(t('categoria.intro.rotulo')), cartaoBotao);
    await yt.click('.pq-aviso-fechar');
    await yt.waitForTimeout(300);
    conferir('o botão Fechar esconde o cartão', !(await estado()).aviso);

    // ===== 5. "Avançar" para o destaque (40 s) =====
    const comAvancar = await esperar(async () => (await estado()).avancar, 3000);
    conferir('botão "Ir para o destaque" aparece', comAvancar === t('skip.irDestaque'), comAvancar);
    await limparSeeks();
    await yt.click('.pq-jump-btn');
    const foiDestaque = await esperar(async () => (await estado()).seeks.some((s) => s >= 39.9 && s <= 40.3), 3000);
    conferir('"Ir para o destaque" vai para 40 s', foiDestaque, (await estado()).seeks);
    await yt.waitForTimeout(500);
    conferir('o botão some depois de passar do destaque', !(await estado()).avancar, (await estado()).avancar);

    // ===== 6. enrolação (desligada) e segmento de outra versão não são pulados =====
    await irPara(24.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    let e6 = await estado();
    conferir('enrolação (Ignorar) toca normalmente', e6.tempo > 25.3 && e6.seeks.length === 0 && !e6.pular, `tempo=${e6.tempo.toFixed(2)} seeks=${e6.seeks}`);
    await irPara(29.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    e6 = await estado();
    conferir('patrocínio de outra versão do vídeo (duração 120 s) é ignorado', e6.tempo > 30.3 && e6.seeks.length === 0, `tempo=${e6.tempo.toFixed(2)} seeks=${e6.seeks}`);

    // ===== 7. busca do usuário para dentro do patrocínio: deixa tocar =====
    await abrir(VIDEO_TRECHOS); // recarrega: zera o que foi liberado pelo Desfazer
    await esperar(async () => (await estado()).marcas === 3);
    await irPara(6);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    const e7 = await estado();
    conferir('buscar para dentro do patrocínio não pula', e7.tempo > 6.5 && e7.tempo < 9.9 && e7.seeks.length === 0, `tempo=${e7.tempo.toFixed(2)} seeks=${e7.seeks}`);

    // ===== 8. durante anúncio não pula =====
    await abrir(VIDEO_TRECHOS);
    await esperar(async () => (await estado()).marcas === 3);
    await yt.evaluate(() => document.querySelector('#movie_player').classList.add('ad-showing'));
    await irPara(4.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    const e8 = await estado();
    conferir('durante anúncio não há pulo', e8.tempo > 5.3 && e8.seeks.length === 0, `tempo=${e8.tempo.toFixed(2)} seeks=${e8.seeks}`);
    await yt.evaluate(() => document.querySelector('#movie_player').classList.remove('ad-showing'));

    // ===== 9. aba "Pular" do popup =====
    const pop = await ctx.newPage();
    pop.on('pageerror', (e) => errosJs.push(`popup: ${e.message}`));
    await pop.goto(`chrome-extension://${idExtensao}/popup/popup.html`);
    await pop.click('.pq-tab[data-tab="skip"]');
    await pop.waitForTimeout(400);
    const lerSkip = () => pop.evaluate(async () => (await chrome.storage.local.get('settings')).settings?.skip);
    const linha = (rotulo) => `.pq-cat:has(.pq-cat-label:text-is("${rotulo}"))`;
    const pressionado = (rotulo) =>
      pop.evaluate((r) => {
        const l = [...document.querySelectorAll('.pq-cat')].find((x) => x.querySelector('.pq-cat-label')?.textContent === r);
        return l?.querySelector('[aria-pressed="true"]')?.dataset.mode || null;
      }, rotulo);

    const padroes = {
      sponsor: await pressionado(t('categoria.sponsor.rotulo')),
      intro: await pressionado(t('categoria.intro.rotulo')),
      filler: await pressionado(t('categoria.filler.rotulo')),
    };
    const textoEconomia = await pop.textContent('.pq-economia');
    const stAtual = await estatisticas();
    conferir(
      'aba Pular mostra o tempo economizado até agora',
      stAtual.count > 0 ? textoEconomia?.includes(String(stAtual.count)) && /economizado/.test(textoEconomia) : textoEconomia === t('popup.economiaNenhuma'),
      textoEconomia
    );
    conferir('popup mostra os modos padrão (auto, botão, ignorar)', padroes.sponsor === 'auto' && padroes.intro === 'button' && padroes.filler === 'off', JSON.stringify(padroes));

    await pop.click(`${linha(t('categoria.sponsor.rotulo'))} button[data-mode="off"]`);
    await pop.waitForTimeout(300);
    conferir('mudar Patrocínio para Ignorar grava a configuração', (await lerSkip())?.categories?.sponsor === 'off', JSON.stringify(await lerSkip()));
    conferir('o botão Ignorar fica marcado', (await pressionado(t('categoria.sponsor.rotulo'))) === 'off');
    const menosMarcas = await esperar(async () => (await estado()).marcas === 2, 3000);
    conferir('a página reage na hora: marca do patrocínio some', menosMarcas, `marcas=${(await estado()).marcas}`);
    await irPara(4.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    const e9 = await estado();
    conferir('com Ignorar, o patrocínio não é pulado', e9.tempo > 5.3 && e9.seeks.length === 0, `tempo=${e9.tempo.toFixed(2)} seeks=${e9.seeks}`);

    await pop.click(`${linha(t('categoria.intro.rotulo'))} button[data-mode="auto"]`);
    await pop.waitForTimeout(300);
    await irPara(14.5);
    await limparSeeks();
    const introAuto = await esperar(async () => (await estado()).seeks.some((s) => s >= 19.9 && s <= 20.3), 4000);
    conferir('mudar Introdução para Auto passa a pular sozinho', introAuto, (await estado()).seeks);

    // Chave geral desligada: nada de marcas nem pulos; a lista fica esmaecida.
    await pop.click('.pq-settings > .pq-header .pq-toggle');
    await pop.waitForTimeout(300);
    conferir('desligar a chave geral grava enabled=false', (await lerSkip())?.enabled === false, JSON.stringify(await lerSkip()));
    conferir('lista de categorias esmaecida', await pop.evaluate(() => document.querySelector('.pq-settings-body').classList.contains('pq-disabled')));
    const semMarcas = await esperar(async () => (await estado()).marcas === 1, 3000); // só o destaque (Avançar continua ligado)
    conferir('com a chave geral desligada, só fica a marca do destaque (o Avançar é independente)', semMarcas, `marcas=${(await estado()).marcas}`);
    await irPara(14.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    const e10 = await estado();
    conferir('com a chave geral desligada não há pulo nem botão', e10.seeks.length === 0 && !e10.pular, `seeks=${e10.seeks} pular=${e10.pular}`);
    conferir('com a chave geral desligada, o "Avançar" continua', e10.avancar === t('skip.irDestaque'), e10.avancar);

    // Configuração persiste ao reabrir o popup.
    await pop.reload();
    await pop.waitForTimeout(500);
    const persistiu = await pop.evaluate(() => ({
      geral: document.querySelector('.pq-settings > .pq-header input').checked,
      aba: document.querySelector('.pq-tab[aria-selected="true"]')?.dataset.tab,
    }));
    conferir('ao reabrir, o popup volta na aba Pular e mantém a chave desligada', persistiu.aba === 'skip' && persistiu.geral === false, JSON.stringify(persistiu));

    // "Avançar" desligado.
    await pop.click('.pq-settings > .pq-header .pq-toggle'); // religa o geral
    const toggleAvancar = `${linha(t('popup.avancarRotulo'))} .pq-toggle`;
    await pop.click(toggleAvancar);
    await pop.waitForTimeout(300);
    conferir('desligar "Avançar" grava jumpAhead=false', (await lerSkip())?.jumpAhead === false, JSON.stringify(await lerSkip()));
    await irPara(21);
    await yt.waitForTimeout(800);
    conferir('com "Avançar" desligado o botão não aparece', !(await estado()).avancar, (await estado()).avancar);
    await pop.click(toggleAvancar);
    await pop.waitForTimeout(300);

    // Volta tudo ao padrão para as próximas verificações.
    await pop.click(`${linha(t('categoria.sponsor.rotulo'))} button[data-mode="auto"]`);
    await pop.click(`${linha(t('categoria.intro.rotulo'))} button[data-mode="button"]`);
    await pop.waitForTimeout(300);

    // ===== 10. extensão SponsorBlock presente: só o "Avançar" continua =====
    await abrir(VIDEO_TRECHOS);
    await esperar(async () => (await estado()).marcas === 3);
    await yt.evaluate(() => document.body.append(Object.assign(document.createElement('div'), { id: 'previewbar' })));
    await irPara(4.5);
    await limparSeeks();
    await yt.waitForTimeout(1500);
    const e11 = await estado();
    conferir('com a extensão SponsorBlock, o ProQueue não pula', e11.tempo > 5.3 && e11.seeks.length === 0, `tempo=${e11.tempo.toFixed(2)} seeks=${e11.seeks}`);
    conferir('com a extensão SponsorBlock, as marcas somem', e11.marcas === 0, `marcas=${e11.marcas}`);
    conferir('com a extensão SponsorBlock, "Avançar" continua', e11.avancar === t('skip.irDestaque'), e11.avancar);

    // ===== 11. "Avançar" pelos dados de mais repetidos =====
    await abrir(VIDEO_CALOR);
    await irPara(3);
    const comCalor = await esperar(async () => (await estado()).avancar, 6000);
    conferir('"Avançar" aparece pelos mais repetidos', comCalor === t('skip.avancar'), comCalor);
    await limparSeeks();
    if (comCalor) await yt.click('.pq-jump-btn');
    const foiPico = await esperar(async () => (await estado()).seeks.some((s) => s >= 29.9 && s <= 30.3), 3000);
    conferir('"Avançar" vai ao pico (30 s)', foiPico, (await estado()).seeks);

    conferir('nenhum erro de JavaScript', errosJs.length === 0, errosJs.join(' | '));
  } finally {
    await ctx.close();
  }

  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} verificações do pulo de trechos passaram.`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  console.error('Erro ao executar o teste:', erro);
  process.exit(1);
});
