// ProQueue — testes/navegador/opcoes.js
// Teste de ponta a ponta da aba "Opções" do popup, da lista "A seguir" retrátil, dos
// botões compactos e da contagem antes de avançar. Usa páginas do YouTube simuladas
// (com um vídeo WAV silencioso que toca de verdade); nada sai para a internet.
//
// Uso: npm run test:navegador
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright');

const EXT = path.resolve(process.env.DAQUEUE_EXT || path.join(__dirname, '..', '..'));
require(path.join(EXT, 'ui', 'i18n.js'));
const t = globalThis.ProQueueI18n.criarTradutor('pt-BR');

const IDS = ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD', 'EEEEEEEEEEE'];
const DURACAO = 20;

// Página de vídeo com um WAV silencioso de DURACAO segundos (duração finita e seek real).
const paginaSimulada = (id) => `<!doctype html><html><head><title>${id} - YouTube</title></head><body>
<ytd-watch-flexy><div id="movie_player" class="html5-video-player" style="position:relative;width:640px;height:360px">
<video muted playsinline style="width:640px;height:360px"></video><button class="ytp-next-button">next</button></div>
<div id="secondary-inner" style="width:400px"></div><ytd-watch-metadata><h1>Vídeo ${id}</h1></ytd-watch-metadata></ytd-watch-flexy>
<a href="/watch?v=BBBBBBBBBBB"><img src="data:," alt="">miniatura</a>
<script>
  (function () {
    const taxa = 8000, n = ${DURACAO} * taxa, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, taxa, true); v.setUint32(28, taxa, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    txt(36, 'data'); v.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
    document.querySelector('video').src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  })();
</script></body></html>`;

const resultados = [];
const conferir = (nome, ok, detalhe = '') => resultados.push({ nome, ok: !!ok, detalhe: String(detalhe) });

async function esperar(fn, ms = 6000, passo = 100) {
  const fim = Date.now() + ms;
  for (;;) {
    const valor = await fn();
    if (valor || Date.now() > fim) return valor;
    await new Promise((r) => setTimeout(r, passo));
  }
}

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    locale: 'pt-BR',
    acceptDownloads: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
  });
  const errosJs = [];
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
    const urlPopup = `chrome-extension://${new URL(sw.url()).host}/popup/popup.html`;

    const pop = await ctx.newPage();
    pop.on('pageerror', (e) => errosJs.push(`popup: ${e.message}`));
    await pop.setViewportSize({ width: 400, height: 700 });
    await pop.goto(urlPopup);
    await pop.waitForTimeout(500);
    const msg = (mensagem) => pop.evaluate((m) => chrome.runtime.sendMessage(m), mensagem);
    const fila = () => pop.evaluate(async () => (await chrome.storage.local.get('queue')).queue || []);
    const config = () => pop.evaluate(async () => (await chrome.storage.local.get('settings')).settings || {});
    const ids = async () => (await fila()).map((v) => v.id);
    async function encher(lista = IDS.slice(0, 3)) {
      await msg({ type: 'clear' });
      for (const id of lista) await msg({ type: 'add', id });
    }
    const abrirAba = async (aba) => {
      await pop.click(`.pq-tab[data-tab="${aba}"]`);
      await pop.waitForTimeout(350);
    };
    const opcao = (nome) => `.pq-cat[data-opcao="${nome}"]`;

    // ===== aba Opções =====
    const abas = await pop.evaluate(() => [...document.querySelectorAll('.pq-tab')].map((b) => b.textContent));
    conferir('popup tem as abas Fila, Pular e Opções', abas.join('|') === [t('popup.abaFila'), t('popup.abaPular'), t('popup.abaOpcoes')].join('|'), abas.join('|'));
    await abrirAba('opcoes');
    conferir('aba Opções mostra o título', (await pop.textContent('.pq-pane:not([hidden]) .pq-title')) === t('opcoes.titulo'));
    const transborda = await pop.evaluate(() =>
      [...document.querySelectorAll('.pq-pane:not([hidden]) .pq-cat')].filter((e) => e.scrollWidth > e.clientWidth + 1).length
    );
    conferir('nenhuma linha da aba Opções transborda em 400 px', transborda === 0, transborda);

    // Novos vídeos no início
    await encher();
    await pop.click(`${opcao('addPosition')} button[data-valor="start"]`);
    await pop.waitForTimeout(200);
    conferir('opção "No início" é gravada', (await config()).addPosition === 'start', JSON.stringify(await config()));
    const resposta = await msg({ type: 'add', id: IDS[3] });
    conferir('com "No início", o vídeo adicionado vai para o começo', (await ids())[0] === IDS[3] && resposta?.text === t('fundo.adicionadoInicio', { n: 4 }), `${(await ids()).join(',')} | ${resposta?.text}`);
    await pop.click(`${opcao('addPosition')} button[data-valor="end"]`);

    // Repetir a fila
    await encher();
    await pop.click(`${opcao('repeatQueue')} .pq-toggle`);
    await pop.waitForTimeout(200);
    conferir('opção "Repetir a fila" é gravada', (await config()).repeatQueue === true);
    const tocado = await msg({ type: 'next' });
    conferir('com repetição, o vídeo tocado volta ao fim', tocado?.id === IDS[0] && (await ids()).join(',') === [IDS[1], IDS[2], IDS[0]].join(','), (await ids()).join(','));
    await pop.click(`${opcao('repeatQueue')} .pq-toggle`);
    await pop.waitForTimeout(200);
    await msg({ type: 'next' });
    conferir('sem repetição, o vídeo tocado sai da fila', (await ids()).length === 2, (await ids()).join(','));

    // Embaralhar
    await encher(IDS);
    const antes = (await ids()).join(',');
    let mudou = false;
    for (let i = 0; i < 6 && !mudou; i++) {
      await pop.click('[data-acao="embaralhar"]');
      await pop.waitForTimeout(150);
      mudou = (await ids()).join(',') !== antes;
    }
    const depois = await ids();
    conferir('embaralhar muda a ordem e mantém os mesmos vídeos', mudou && [...depois].sort().join(',') === [...IDS].sort().join(','), depois.join(','));

    // Exportar
    const [download] = await Promise.all([pop.waitForEvent('download', { timeout: 5000 }), pop.click('[data-acao="exportar"]')]);
    const arquivoExportado = path.join(os.tmpdir(), `proqueue-teste-${process.pid}.json`);
    await download.saveAs(arquivoExportado);
    const exportado = JSON.parse(fs.readFileSync(arquivoExportado, 'utf8'));
    conferir('exportar gera um JSON com todos os vídeos', exportado.formato === 'proqueue-fila' && exportado.videos?.length === IDS.length && /^proqueue-fila-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()), download.suggestedFilename());

    // Importar (o popup aberto como guia usa o seletor de arquivos diretamente)
    await msg({ type: 'clear' });
    await msg({ type: 'add', id: IDS[0] });
    const importacao = {
      formato: 'proqueue-fila',
      videos: [{ id: IDS[0] }, { id: IDS[1], title: 'Título importado' }, 'CCCCCCCCCCC', { id: 'inválido' }, { semId: true }, IDS[1]],
    };
    const arquivoImportado = path.join(os.tmpdir(), `proqueue-importar-${process.pid}.json`);
    fs.writeFileSync(arquivoImportado, JSON.stringify(importacao));
    await pop.setInputFiles('.pq-opcoes input[type="file"]', arquivoImportado);
    const importou = await esperar(async () => (await ids()).length === 3, 4000);
    const filaImportada = await fila();
    conferir('importar adiciona só os válidos e sem repetir', importou && filaImportada.map((v) => v.id).join(',') === [IDS[0], IDS[1], IDS[2]].join(',') && filaImportada[1].title === 'Título importado', filaImportada.map((v) => v.id).join(','));
    fs.writeFileSync(arquivoImportado, '{ isto não é JSON');
    await pop.setInputFiles('.pq-opcoes input[type="file"]', arquivoImportado);
    await pop.waitForTimeout(500);
    conferir('arquivo inválido não altera a fila', (await ids()).length === 3);
    for (const arquivo of [arquivoExportado, arquivoImportado]) fs.rmSync(arquivo, { force: true });

    // ===== página: botões nas miniaturas e "assumir o próximo" =====
    await encher();
    const yt = await ctx.newPage();
    yt.on('pageerror', (e) => errosJs.push(`youtube: ${e.message}`));
    await yt.goto('https://www.youtube.com/watch?v=ZZZZZZZZZZZ');
    await yt.waitForSelector('#proqueue-panel', { timeout: 5000 }).catch(() => {});
    await yt.waitForTimeout(500);

    await pop.click(`${opcao('thumbButtons')} .pq-toggle`);
    await yt.waitForTimeout(400);
    const escondidos = await yt.evaluate(() => {
      const b = document.querySelector('.pq-thumb-actions');
      return document.documentElement.hasAttribute('data-pq-sem-miniaturas') && !!b && getComputedStyle(b).display === 'none';
    });
    conferir('desligar "Botões nas miniaturas" esconde os botões', escondidos);
    await pop.click(`${opcao('thumbButtons')} .pq-toggle`);

    await pop.click(`${opcao('takeover')} .pq-toggle`);
    await yt.waitForTimeout(400);
    const naoInterceptou = await yt.evaluate(() =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'N', shiftKey: true, bubbles: true, cancelable: true }))
    );
    await yt.waitForTimeout(800);
    conferir('com "Assumir o próximo" desligado, o Shift+N fica com o YouTube', naoInterceptou && (await ids()).length === 3, `${naoInterceptou} ${(await ids()).length}`);
    await pop.click(`${opcao('takeover')} .pq-toggle`);
    await yt.waitForTimeout(300);

    // ===== "A seguir" retrátil e botões compactos =====
    // Numa linha só E ocupando a linha inteira (sem sobra à direita: no máximo 2 px).
    const linhaUnica = (pagina, seletor) =>
      pagina.evaluate((s) => {
        const linha = document.querySelector(`${s} .pq-actions`);
        const botoes = [...linha.querySelectorAll(':scope > button')].filter((b) => b.offsetParent);
        const tops = new Set(botoes.map((b) => b.offsetTop));
        const estilo = getComputedStyle(linha);
        const fimConteudo = linha.getBoundingClientRect().right - parseFloat(estilo.paddingRight);
        const sobra = fimConteudo - botoes[botoes.length - 1].getBoundingClientRect().right;
        return botoes.length >= 2 && tops.size === 1 && sobra <= 2;
      }, seletor);
    conferir('painel: botões de ação numa linha só, ocupando a largura toda', await linhaUnica(yt, '#proqueue-panel'));
    await abrirAba('queue');
    conferir('popup: botões de ação numa linha só, ocupando a largura toda', await linhaUnica(pop, '.pq-popup'));
    for (const largura of [380, 340, 300, 260]) {
      await pop.setViewportSize({ width: largura, height: 700 });
      await pop.addStyleTag({ content: 'body{width:auto !important}' });
      await pop.waitForTimeout(250);
      conferir(`popup em ${largura} px: botões numa linha só, ocupando a largura toda`, await linhaUnica(pop, '.pq-popup'));
    }
    await pop.setViewportSize({ width: 400, height: 700 });

    const cabecalho = '#proqueue-panel .pq-upnext-head';
    conferir('cabeçalho "A seguir" mostra a contagem', (await yt.textContent(cabecalho))?.includes(t('fila.aSeguirContagem', { n: 3 })), await yt.textContent(cabecalho));
    await yt.click(cabecalho);
    await yt.waitForTimeout(500);
    const minimizado = await yt.evaluate((s) => {
      const botao = document.querySelector(s);
      const lista = document.getElementById(botao.getAttribute('aria-controls'));
      return { expandido: botao.getAttribute('aria-expanded'), alturaLista: lista.getBoundingClientRect().height };
    }, cabecalho);
    conferir('minimizar "A seguir" recolhe a lista', minimizado.expandido === 'false' && minimizado.alturaLista < 2, JSON.stringify(minimizado));
    conferir('estado minimizado é gravado', (await config()).upNextCollapsed === true);
    conferir('minimizado mostra o próximo vídeo', (await yt.textContent('#proqueue-panel'))?.includes(t('fila.proximoTitulo', { titulo: '' }).trim()));
    await yt.reload();
    await yt.waitForSelector(cabecalho, { timeout: 5000 }).catch(() => {});
    await yt.waitForTimeout(500);
    conferir('continua minimizado após recarregar', (await yt.getAttribute(cabecalho, 'aria-expanded')) === 'false');
    await yt.click(cabecalho);
    await yt.waitForTimeout(500);
    conferir('restaurar mostra a lista de novo', (await yt.getAttribute(cabecalho, 'aria-expanded')) === 'true' && (await config()).upNextCollapsed === false);

    // ===== contagem antes de avançar =====
    await abrirAba('opcoes');
    await pop.click(`${opcao('advanceDelay')} button[data-valor="3"]`);
    await pop.waitForTimeout(200);
    conferir('contagem de 3 s é gravada', (await config()).advanceDelay === 3);
    const irAoFim = () =>
      yt.evaluate((d) => {
        const v = document.querySelector('video');
        v.currentTime = d - 1;
        return v.play().catch(() => {});
      }, DURACAO);
    const urlAntes = yt.url();
    await irAoFim();
    const caixa = await esperar(() => yt.evaluate(() => document.querySelector('.pq-countdown')?.textContent || ''), 5000);
    conferir('no fim do vídeo aparece a contagem com o próximo', caixa.includes(t('pagina.tocarAgora')) && caixa.includes(t('pagina.cancelar')), caixa);
    await yt.click('.pq-countdown-btn:not(.pq-countdown-agora)');
    await yt.waitForTimeout(4500);
    conferir('"Cancelar" impede o avanço', yt.url() === urlAntes && (await ids()).length === 3, yt.url());
    // Tocar de novo desde o começo reativa o avanço.
    await yt.evaluate(() => {
      const v = document.querySelector('video');
      v.currentTime = 2;
      return v.play().catch(() => {});
    });
    await yt.waitForTimeout(600);
    await irAoFim();
    await esperar(() => yt.evaluate(() => !!document.querySelector('.pq-countdown')), 5000);
    await yt.click('.pq-countdown-agora');
    await yt.waitForURL(new RegExp(`v=${IDS[0]}`), { timeout: 8000 }).catch(() => {});
    conferir('"Tocar agora" vai para o próximo da fila', yt.url().includes(`v=${IDS[0]}`), yt.url());

    await pop.click(`${opcao('advanceDelay')} button[data-valor="0"]`);
    await pop.waitForTimeout(200);
    await yt.waitForTimeout(1000);
    await irAoFim();
    await yt.waitForURL(new RegExp(`v=${IDS[1]}`), { timeout: 8000 }).catch(() => {});
    conferir('sem contagem, avança direto no fim do vídeo', yt.url().includes(`v=${IDS[1]}`), yt.url());

    conferir('nenhum erro de JavaScript', errosJs.length === 0, errosJs.join(' | '));
  } finally {
    await ctx.close();
  }

  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  const falhas = resultados.filter((r) => !r.ok).length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} verificações das opções passaram.`);
  process.exit(falhas ? 1 : 0);
})().catch((erro) => {
  for (const r of resultados) console.log(`${r.ok ? 'PASSOU' : 'FALHOU'}  ${r.nome}${!r.ok && r.detalhe ? `  — ${r.detalhe}` : ''}`);
  console.error('Erro ao executar o teste:', erro);
  process.exit(1);
});
