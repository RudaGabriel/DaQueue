// ProQueue — testes/navegador/e2e.js
// Teste de ponta a ponta: carrega a extensão no Chromium (Playwright) com páginas do
// YouTube simuladas (as requisições a youtube.com, i.ytimg.com e sponsor.ajay.app são
// interceptadas; nada sai para a internet) e exercita a fila, o popup e o idioma.
// Roda duas vezes: navegador em inglês e em português.
//
// Uso: npm run test:navegador   (requer npm install; o Chromium vem do Playwright)
// Variáveis opcionais: DAQUEUE_EXT (pasta da extensão, padrão: raiz do repositório),
// PLAYWRIGHT_CHROMIUM (caminho de um Chromium já instalado).
'use strict';

const path = require('node:path');
const { chromium } = require('playwright');

const EXT = path.resolve(process.env.DAQUEUE_EXT || path.join(__dirname, '..', '..'));
require(path.join(EXT, 'ui', 'i18n.js'));
const I18N = globalThis.ProQueueI18n;

const IDS = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'];

// Página de vídeo mínima com os elementos que a extensão procura.
const paginaSimulada = (id) => `<!doctype html><html><head><title>Vídeo ${id} - YouTube</title></head><body>
<ytd-watch-flexy><div id="movie_player" class="html5-video-player"><video></video>
<div class="ytp-progress-bar"></div><button class="ytp-next-button">next</button></div>
<div id="secondary-inner"></div><ytd-watch-metadata><h1>Título ${id}</h1></ytd-watch-metadata></ytd-watch-flexy>
<a href="/watch?v=BBBBBBBBBBB"><img src="data:," alt="">miniatura</a></body></html>`;

async function rodar(idiomaNavegador) {
  const resultados = [];
  const conferir = (nome, ok, detalhe = '') =>
    resultados.push({ nome: `[${idiomaNavegador}] ${nome}`, ok: !!ok, detalhe: String(detalhe) });
  const esperado = I18N.idiomaDoUsuario([idiomaNavegador]);
  const t = I18N.criarTradutor(esperado);

  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium', // headless novo: o headless shell não carrega extensões
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    locale: idiomaNavegador,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, `--lang=${idiomaNavegador}`],
  });
  try {
    await ctx.route('https://www.youtube.com/**', (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname === '/oembed') return rota.fulfill({ status: 404, body: '' });
      return rota.fulfill({ contentType: 'text/html', body: paginaSimulada(url.searchParams.get('v') || 'inicio') });
    });
    await ctx.route('https://i.ytimg.com/**', (rota) => rota.fulfill({ status: 404, body: '' }));
    await ctx.route('https://sponsor.ajay.app/**', (rota) => rota.fulfill({ status: 404, body: '' }));

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const idExtensao = new URL(sw.url()).host;
    const errosJs = [];
    const urlPopup = `chrome-extension://${idExtensao}/popup/popup.html`;

    const ext = await ctx.newPage();
    ext.on('pageerror', (e) => errosJs.push(`popup: ${e.message}`));
    await ext.goto(urlPopup);
    await ext.waitForTimeout(500);
    const msg = (mensagem) => ext.evaluate((m) => chrome.runtime.sendMessage(m), mensagem);
    const fila = () => ext.evaluate(async () => (await chrome.storage.local.get('queue')).queue || []);
    const ids = (q) => q.map((v) => v.id).join(',');

    // ---- idioma ----
    conferir('idioma do popup', (await ext.evaluate(() => document.documentElement.lang)) === esperado,
      await ext.evaluate(() => document.documentElement.lang));
    const abas = await ext.evaluate(() => [...document.querySelectorAll('.pq-tab')].map((b) => b.textContent));
    conferir('abas do popup traduzidas', abas[0] === t('popup.abaFila'), abas.join(' | '));
    const idiomaSw = await sw.evaluate(() => self.ProQueueI18n.idioma);
    conferir('idioma do service worker', idiomaSw === esperado, idiomaSw);
    const resposta = await msg({ type: 'add', id: IDS[0] });
    conferir('mensagem do service worker traduzida', resposta?.text === t('fundo.adicionado', { n: resposta?.length }), resposta?.text);

    // ---- fila e mensagens ----
    await msg({ type: 'clear' });
    await Promise.all(IDS.map((id) => msg({ type: 'add', id })));
    conferir('4 adições simultâneas sem perda', (await fila()).length === 4, ids(await fila()));
    conferir('duplicado recusado', (await msg({ type: 'add', id: IDS[0] }))?.status === 'duplicate');
    conferir('id inválido recusado', (await msg({ type: 'add', id: 'x' }))?.status === 'invalid');
    conferir('hint nulo não quebra', ['added', 'duplicate'].includes((await msg({ type: 'add', id: 'EEEEEEEEEEE', hint: null }))?.status));
    await msg({ type: 'remove', id: 'EEEEEEEEEEE' });
    conferir("tipo 'constructor' ignorado", (await msg({ type: 'constructor' })) === undefined);
    await msg({ type: 'move', id: IDS[2], from: 0, to: 0 });
    conferir('move usa o id mesmo com índice defasado', (await fila())[0]?.id === IDS[2], ids(await fila()));

    await Promise.all([
      msg({ type: 'setSettings', patch: { autoAdvance: false } }),
      msg({ type: 'setSettings', patch: { skip: { enabled: false } } }),
      msg({ type: 'setSettings', patch: { collapsed: true } }),
    ]);
    const cfg = await ext.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
    conferir('3 configurações simultâneas preservadas', cfg.autoAdvance === false && cfg.skip?.enabled === false && cfg.collapsed === true, JSON.stringify(cfg));
    conferir('configuração inválida descartada', !('invalida' in (await msg({ type: 'setSettings', patch: { invalida: 1, autoAdvance: 'sim' } }))));
    await msg({ type: 'setSettings', patch: { autoAdvance: true, collapsed: false, skip: { enabled: true } } });
    const seg = await msg({ type: 'segments', id: IDS[0] });
    conferir('segmentos: 404 vira lista vazia', Array.isArray(seg) && seg.length === 0, JSON.stringify(seg));

    // ---- página do YouTube ----
    await msg({ type: 'clear' });
    for (const id of IDS) await msg({ type: 'add', id });
    const yt = await ctx.newPage();
    yt.on('pageerror', (e) => errosJs.push(`youtube: ${e.message}`));
    await yt.goto('https://www.youtube.com/watch?v=ZZZZZZZZZZZ');
    await yt.waitForSelector('#proqueue-panel', { timeout: 5000 }).catch(() => {});
    conferir('painel montado na página', await yt.evaluate(() => !!document.querySelector('#proqueue-panel')));
    conferir('botões na miniatura', await yt.evaluate(() => !!document.querySelector('.pq-thumb-actions')));
    const textoPainel = await yt.evaluate(() => document.querySelector('#proqueue-panel')?.textContent || '');
    conferir('painel traduzido', textoPainel.includes(t('fila.aSeguir')) && textoPainel.includes(t('fila.limpar')), textoPainel.slice(0, 120));
    const rotuloMiniatura = await yt.evaluate(() => document.querySelector('.pq-add-btn')?.getAttribute('aria-label'));
    conferir('botão da miniatura traduzido', rotuloMiniatura === t('pagina.adicionarFila'), rotuloMiniatura);

    await yt.evaluate(() => {
      const tecla = (repeat) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', shiftKey: true, repeat, bubbles: true }));
      tecla(false);
      for (let i = 0; i < 6; i++) tecla(true);
    });
    await yt.waitForTimeout(1500);
    conferir('Shift+N segurado tira só 1 vídeo', (await fila()).length === 3, ids(await fila()));
    await yt.waitForURL(new RegExp(`v=${IDS[0]}`), { timeout: 8000 }).catch(() => {});
    conferir('navegou para o vídeo da fila', yt.url().includes(`v=${IDS[0]}`), yt.url());
    await yt.waitForTimeout(1500);
    await yt.evaluate(() => {
      const botao = document.querySelector('.ytp-next-button');
      botao.click();
      botao.click();
      botao.click();
    });
    await yt.waitForTimeout(1500);
    conferir('triplo clique no próximo tira só 1 vídeo', (await fila()).length === 2, ids(await fila()));

    // ---- popup: duplo clique em "Tocar a seguir" ----
    await yt.waitForTimeout(4000); // trava de navegação da página expira
    const pop = await ctx.newPage();
    pop.on('pageerror', (e) => errosJs.push(`popup: ${e.message}`));
    await pop.goto(urlPopup);
    await pop.waitForTimeout(800);
    const antes = (await fila()).length;
    const rotuloProximo = t('fila.tocarSeguinte');
    const clicou = await pop.evaluate((rotulo) => {
      const botao = [...document.querySelectorAll('.pq-pill')].find((b) => b.textContent.trim() === rotulo);
      if (!botao) return false;
      botao.click();
      botao.click();
      return true;
    }, rotuloProximo);
    await pop.waitForTimeout(1500);
    conferir('popup: duplo clique tira só 1 vídeo', clicou && (await fila()).length === antes - 1, `${antes} -> ${(await fila()).length}`);

    conferir('nenhum erro de JavaScript', errosJs.length === 0, errosJs.join(' | '));
  } finally {
    await ctx.close();
  }
  return resultados;
}

(async () => {
  const todos = [];
  for (const idioma of ['en-US', 'pt-BR']) todos.push(...(await rodar(idioma)));
  for (const r of todos) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${r.detalhe && !r.ok ? `  — ${r.detalhe}` : ''}`);
  const falhas = todos.filter((r) => !r.ok).length;
  console.log(`\n${todos.length - falhas}/${todos.length} verificações passaram.`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  console.error('Erro ao executar o teste:', erro);
  process.exit(1);
});
