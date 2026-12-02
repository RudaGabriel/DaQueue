// ProQueue — ferramentas/gerar-capturas.js
// Regera as capturas de tela de docs/screenshots/ com a extensão REAL carregada no Chromium
// do Playwright, sobre páginas SIMULADAS no estilo do YouTube e com dados neutros (nenhuma
// conexão com a internet; nenhum nome de pessoa, canal ou marca). O vídeo toca de verdade
// (WAV silencioso gerado na página), o que permite mostrar o pulo de trechos e a contagem.
//
// Uso: npm run capturas   (requer npm install)
// Saídas (em docs/screenshots/): watch-page.png, panel-dark.png, panel-light.png,
//   popup-queue.png, skip-settings.png, options.png, popup-in-browser.png,
//   thumbnail-buttons.png, segment-skip.png e countdown.png.
/* global document, chrome */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const EXT = path.resolve(process.env.DAQUEUE_EXT || RAIZ);
const SAIDA = path.join(RAIZ, 'docs', 'screenshots');

const DURACAO = 60; // s — duração do vídeo simulado
const ATUAL = 'AAAAAAAAAAA'; // vídeo aberto na página (não está na fila)

// Vídeos simulados: o primeiro é o da página; os demais alimentam a fila e a página inicial.
const VIDEOS = [
  { id: ATUAL, titulo: 'Vídeo de exemplo', canal: 'Canal de exemplo', matiz: 215, duracao: '1:00' },
  { id: 'BBBBBBBBBBB', titulo: 'Receita de pão caseiro', canal: 'Cozinha de exemplo', matiz: 28, duracao: '12:08' },
  { id: 'CCCCCCCCCCC', titulo: 'Como organizar a mesa de trabalho', canal: 'Escritório de exemplo', matiz: 160, duracao: '8:41' },
  { id: 'DDDDDDDDDDD', titulo: 'Passeio de bicicleta no parque', canal: 'Aventuras de exemplo', matiz: 120, duracao: '15:20' },
  { id: 'EEEEEEEEEEE', titulo: 'Introdução à fotografia', canal: 'Estúdio de exemplo', matiz: 275, duracao: '21:05' },
  { id: 'FFFFFFFFFFF', titulo: 'Música ambiente para estudar', canal: 'Música de exemplo', matiz: 330, duracao: '1:02:10' },
  { id: 'GGGGGGGGGGG', titulo: 'Dicas para plantar ervas em casa', canal: 'Jardim de exemplo', matiz: 95, duracao: '9:32' },
  { id: 'HHHHHHHHHHH', titulo: 'Tour por uma cidade histórica', canal: 'Viagens de exemplo', matiz: 45, duracao: '17:44' },
  { id: 'IIIIIIIIIII', titulo: 'Treino rápido de alongamento', canal: 'Saúde de exemplo', matiz: 190, duracao: '6:15' },
  { id: 'JJJJJJJJJJJ', titulo: 'Como montar um aquário simples', canal: 'Aquários de exemplo', matiz: 200, duracao: '11:50' },
  { id: 'KKKKKKKKKKK', titulo: 'Aquarela para iniciantes', canal: 'Arte de exemplo', matiz: 350, duracao: '24:30' },
];
const FILA = VIDEOS.slice(1, 5);
const RELACIONADOS = VIDEOS.slice(5, 10);

// Trechos do SponsorBlock simulado para o vídeo da página.
const SEGMENTOS = [
  { segment: [12, 20], UUID: 'seg-patrocinio', category: 'sponsor', actionType: 'skip', videoDuration: DURACAO },
  { segment: [20.6, 27], UUID: 'seg-interacao', category: 'interaction', actionType: 'skip', videoDuration: DURACAO },
  { segment: [33, 37], UUID: 'seg-autopromocao', category: 'selfpromo', actionType: 'skip', videoDuration: DURACAO },
  { segment: [44, 44], UUID: 'seg-destaque', category: 'poi_highlight', actionType: 'poi', videoDuration: DURACAO },
  { segment: [52, 58], UUID: 'seg-final', category: 'outro', actionType: 'skip', videoDuration: DURACAO },
];

// Textos da interface, do próprio dicionário da extensão.
require(path.join(EXT, 'ui', 'i18n.js'));
const t = globalThis.ProQueueI18n.criarTradutor('pt-BR');

// ---------- páginas simuladas ----------

const CSS_BASE = `
  :root { --fundo:#fff; --texto:#0f0f0f; --suave:#606060; --cartao:#f2f2f2; --linha:#e5e5e5; --marca:#3b6fe0; }
  html[dark] { --fundo:#0f0f0f; --texto:#f1f1f1; --suave:#aaa; --cartao:#272727; --linha:#303030; --marca:#6b97ff; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--fundo); color:var(--texto); font:400 14px/20px "Roboto","Arial",sans-serif; overflow:hidden; }
  ytd-watch-flexy, ytd-rich-grid-renderer, ytd-watch-metadata, ytd-channel-name { display:block; }
  a { color:inherit; text-decoration:none; }
  #cabecalho { height:56px; display:flex; align-items:center; gap:16px; padding:0 20px; border-bottom:1px solid var(--linha); }
  .menu { width:20px; height:14px; border-top:2px solid var(--texto); border-bottom:2px solid var(--texto); position:relative; }
  .menu::after { content:""; position:absolute; left:0; right:0; top:4px; border-top:2px solid var(--texto); }
  .logo { display:flex; align-items:center; gap:6px; font-weight:700; font-size:18px; letter-spacing:-0.3px; }
  .logo i { width:30px; height:21px; border-radius:6px; background:var(--marca); position:relative; display:block; }
  .logo i::after { content:""; position:absolute; left:11px; top:5px; border-left:9px solid #fff; border-top:5.5px solid transparent; border-bottom:5.5px solid transparent; }
  .busca { flex:0 1 560px; margin:0 auto; height:38px; border:1px solid var(--linha); border-radius:19px; padding:9px 18px; color:var(--suave); }
  .avatar { width:32px; height:32px; border-radius:50%; flex:none; background:linear-gradient(135deg,#8f6bff,#3bb6e0); }
  .avatar.verde { background:linear-gradient(135deg,#46c28e,#2f8f6a); }
`;

const LOGO = '<div class="logo"><i></i>VídeoTube</div>';
const CABECALHO = `<div id="cabecalho"><div class="menu"></div>${LOGO}<div class="busca">Pesquisar</div><div class="avatar"></div></div>`;

// WAV PCM 8 bits, mono, silencioso: duração finita e busca real no <video>.
const SCRIPT_VIDEO = `
  (function () {
    const taxa = 8000, n = ${DURACAO} * taxa, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + n, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, taxa, true); v.setUint32(28, taxa, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
    txt(36, 'data'); v.setUint32(40, n, true); new Uint8Array(buf, 44).fill(128);
    const video = document.querySelector('video');
    video.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const preenchimento = document.querySelector('.preenchimento');
    const tempo = document.querySelector('.tempo');
    const fmt = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
    const atualizar = () => {
      const d = video.duration || ${DURACAO};
      preenchimento.style.width = (100 * video.currentTime / d) + '%';
      tempo.textContent = fmt(video.currentTime) + ' / ' + fmt(d);
    };
    video.addEventListener('timeupdate', atualizar);
    video.addEventListener('seeked', atualizar);
    atualizar();
  })();
`;

const CENA = `<svg class="cena" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c4a8f"/><stop offset="0.6" stop-color="#e58a6c"/><stop offset="1" stop-color="#f6c58b"/></linearGradient>
    <linearGradient id="morro1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3f6d73"/><stop offset="1" stop-color="#1f3d4a"/></linearGradient>
    <linearGradient id="morro2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a4e5a"/><stop offset="1" stop-color="#14272f"/></linearGradient>
  </defs>
  <rect width="1600" height="900" fill="url(#ceu)"/>
  <circle cx="1130" cy="420" r="120" fill="#fff4d6" opacity="0.92"/>
  <circle cx="1130" cy="420" r="190" fill="#fff4d6" opacity="0.14"/>
  <path d="M0 640 C260 520 480 600 720 540 C980 470 1240 590 1600 500 L1600 900 L0 900 Z" fill="url(#morro1)"/>
  <path d="M0 760 C300 660 560 740 860 690 C1120 650 1360 740 1600 680 L1600 900 L0 900 Z" fill="url(#morro2)"/>
  <ellipse cx="360" cy="250" rx="150" ry="26" fill="#fff" opacity="0.22"/>
  <ellipse cx="520" cy="300" rx="190" ry="22" fill="#fff" opacity="0.16"/>
</svg>`;

const CSS_PLAYER = `
  #movie_player { position:relative; width:100%; aspect-ratio:16/9; background:#000; border-radius:12px; overflow:hidden; }
  #movie_player video { position:absolute; inset:0; width:100%; height:100%; z-index:0; }
  .cena { position:absolute; inset:0; width:100%; height:100%; z-index:1; pointer-events:none; }
  .controles { position:absolute; left:0; right:0; bottom:0; height:96px; z-index:30; background:linear-gradient(transparent, rgba(0,0,0,.75)); pointer-events:none; }
  .ytp-progress-bar { position:absolute; left:12px; right:12px; bottom:46px; height:5px; z-index:31; background:rgba(255,255,255,.3); border-radius:2px; }
  .preenchimento { position:absolute; left:0; top:0; bottom:0; width:0; background:#ff5a36; border-radius:2px; }
  .linha-controles { position:absolute; left:14px; right:14px; bottom:10px; height:32px; z-index:31; display:flex; align-items:center; gap:14px; color:#fff; font:500 13px/1 "Roboto","Arial",sans-serif; pointer-events:none; }
  .tocar { width:0; height:0; border-left:14px solid #fff; border-top:9px solid transparent; border-bottom:9px solid transparent; }
  .espaco { flex:1; }
  .ponto { width:18px; height:18px; border:2px solid #fff; border-radius:50%; opacity:.9; }
  .quadro { width:20px; height:14px; border:2px solid #fff; border-radius:3px; opacity:.9; }
`;

function paginaVideo() {
  const v = VIDEOS[0];
  const relacionados = RELACIONADOS.map(
    (r) => `<ytd-compact-video-renderer class="rel"><a class="rel-thumb" href="/watch?v=${r.id}"><img src="https://i.ytimg.com/vi/${r.id}/mqdefault.jpg" alt=""><span class="dur">${r.duracao}</span></a>
      <div class="rel-info"><a id="video-title" href="/watch?v=${r.id}">${r.titulo}</a><div class="suave">${r.canal}</div><div class="suave">${(r.matiz % 90) + 12} mil visualizações</div></div></ytd-compact-video-renderer>`
  ).join('');
  return `<!doctype html><html lang="pt-BR" dark><head><meta charset="utf-8"><title>${v.titulo} - VídeoTube</title><style>
  ${CSS_BASE}${CSS_PLAYER}
  ytd-watch-flexy { display:flex; gap:24px; padding:24px 24px 0; }
  #primary { flex:1; min-width:0; }
  #secondary { width:400px; flex:none; }
  ytd-compact-video-renderer { display:flex; gap:8px; margin-top:8px; }
  .rel-thumb { position:relative; width:168px; flex:none; border-radius:8px; overflow:hidden; aspect-ratio:16/9; background:#222; }
  .rel-thumb img { width:100%; height:100%; display:block; }
  .dur { position:absolute; right:4px; bottom:4px; background:rgba(0,0,0,.8); color:#fff; font-size:12px; line-height:14px; font-weight:500; padding:1px 4px; border-radius:4px; }
  .rel-info { min-width:0; } .rel-info #video-title { font-weight:500; display:block; }
  .suave { color:var(--suave); font-size:12px; line-height:18px; }
  ytd-watch-metadata h1 { margin:12px 0 8px; font:700 20px/28px "Roboto","Arial",sans-serif; }
  #owner { display:flex; align-items:center; gap:12px; }
  #owner .nome { font-weight:500; } .inscrever { margin-left:8px; padding:0 16px; height:36px; line-height:36px; border-radius:18px; background:var(--texto); color:var(--fundo); font-weight:500; }
  .acoes { margin-left:auto; display:flex; gap:8px; } .pilula { padding:0 16px; height:36px; line-height:36px; border-radius:18px; background:var(--cartao); font-weight:500; }
  .descricao { margin-top:12px; padding:12px; border-radius:12px; background:var(--cartao); }
  </style></head><body>
  ${CABECALHO}
  <ytd-watch-flexy>
    <div id="primary">
      <div id="movie_player" class="html5-video-player">
        <video muted playsinline></video>${CENA}
        <div class="controles"></div>
        <div class="ytp-progress-bar"><div class="preenchimento"></div></div>
        <div class="linha-controles"><span class="tocar"></span><span class="tempo">0:00 / 1:00</span><span class="espaco"></span><span class="ponto"></span><span class="quadro"></span></div>
      </div>
      <ytd-watch-metadata>
        <h1>${v.titulo}</h1>
        <div id="owner"><div class="avatar verde"></div><ytd-channel-name><a href="/@exemplo" class="nome">${v.canal}</a><div class="suave">12 mil inscritos</div></ytd-channel-name><span class="inscrever">Inscrever-se</span>
          <div class="acoes"><span class="pilula">Gostei</span><span class="pilula">Compartilhar</span></div></div>
        <div class="descricao"><b>48 mil visualizações · há 3 dias</b><br>Descrição de exemplo para a página simulada do vídeo.</div>
      </ytd-watch-metadata>
    </div>
    <div id="secondary"><div id="secondary-inner">${relacionados}</div></div>
  </ytd-watch-flexy>
  <script>${SCRIPT_VIDEO}</script></body></html>`;
}

function paginaInicio() {
  const itens = VIDEOS.slice(1)
    .concat(VIDEOS.slice(1, 1))
    .map(
      (r, i) => `<ytd-rich-item-renderer>
      <a class="miniatura" href="/watch?v=${r.id}"><img src="https://i.ytimg.com/vi/${r.id}/mqdefault.jpg" alt=""><span class="dur">${r.duracao}</span></a>
      <div class="meta"><div class="avatar${i % 2 ? ' verde' : ''}"></div><div><a id="video-title" href="/watch?v=${r.id}">${r.titulo}</a>
      <div class="suave">${r.canal}</div><div class="suave">${(r.matiz % 90) + 12} mil visualizações · há ${(i % 5) + 2} dias</div></div></div></ytd-rich-item-renderer>`
    )
    .join('');
  return `<!doctype html><html lang="pt-BR" dark><head><meta charset="utf-8"><title>VídeoTube</title><style>
  ${CSS_BASE}
  ytd-rich-grid-renderer { display:grid; grid-template-columns:repeat(5, 1fr); gap:20px 16px; padding:20px 24px; }
  ytd-rich-item-renderer { display:block; min-width:0; }
  .miniatura { position:relative; display:block; aspect-ratio:16/9; border-radius:12px; overflow:hidden; background:#222; }
  .miniatura img { width:100%; height:100%; display:block; }
  .dur { position:absolute; right:6px; bottom:6px; background:rgba(0,0,0,.8); color:#fff; font-size:12px; line-height:14px; font-weight:500; padding:1px 4px; border-radius:4px; }
  .meta { display:flex; gap:12px; margin-top:12px; } #video-title { font-weight:500; font-size:16px; line-height:22px; display:block; }
  .suave { color:var(--suave); font-size:14px; line-height:20px; }
  </style></head><body>${CABECALHO}<ytd-rich-grid-renderer>${itens}</ytd-rich-grid-renderer></body></html>`;
}

// ---------- miniaturas (PNG, para o createImageBitmap da extensão calcular a cor) ----------

async function gerarMiniaturas(ctx) {
  const pagina = await ctx.newPage();
  const lista = await pagina.evaluate(
    (videos) =>
      videos.map(({ id, matiz }, i) => {
        const c = document.createElement('canvas');
        c.width = 320;
        c.height = 180;
        const g = c.getContext('2d');
        const fundo = g.createLinearGradient(0, 0, 320, 180);
        fundo.addColorStop(0, `hsl(${matiz} 72% 58%)`);
        fundo.addColorStop(1, `hsl(${(matiz + 55) % 360} 66% 26%)`);
        g.fillStyle = fundo;
        g.fillRect(0, 0, 320, 180);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.beginPath();
        g.arc(70 + ((i * 53) % 190), 62 + ((i * 17) % 40), 34 + (i % 3) * 10, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = `hsla(${(matiz + 20) % 360} 60% 20% / 0.55)`;
        g.beginPath();
        g.moveTo(0, 180);
        g.lineTo(0, 128 - (i % 4) * 8);
        g.bezierCurveTo(90, 90 + (i % 3) * 12, 180, 150, 320, 112 + (i % 5) * 6);
        g.lineTo(320, 180);
        g.closePath();
        g.fill();
        return { id, base64: c.toDataURL('image/png').split(',')[1] };
      }),
    VIDEOS.map(({ id, matiz }) => ({ id, matiz }))
  );
  await pagina.close();
  return new Map(lista.map((m) => [m.id, Buffer.from(m.base64, 'base64')]));
}

// ---------- utilitários ----------

const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

function guardar(nome, buffer) {
  fs.mkdirSync(SAIDA, { recursive: true });
  fs.writeFileSync(path.join(SAIDA, nome), buffer);
  console.log(`gerado: docs/screenshots/${nome}`);
}

(async () => {
  const ctx = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
    locale: 'pt-BR',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--lang=pt-BR', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const miniaturas = await gerarMiniaturas(ctx);
    await ctx.route('https://www.youtube.com/**', (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname === '/oembed') return rota.fulfill({ status: 404, body: '' }); // vale a dica {title, channel}
      if (url.pathname === '/watch') return rota.fulfill({ contentType: 'text/html', body: paginaVideo() });
      if (url.pathname === '/') return rota.fulfill({ contentType: 'text/html', body: paginaInicio() });
      return rota.fulfill({ status: 404, body: '' });
    });
    await ctx.route('https://i.ytimg.com/**', (rota) => {
      const id = new URL(rota.request().url()).pathname.split('/')[2];
      const png = miniaturas.get(id);
      return png ? rota.fulfill({ contentType: 'image/png', body: png }) : rota.fulfill({ status: 404, body: '' });
    });
    await ctx.route('https://sponsor.ajay.app/**', (rota) =>
      rota.fulfill({ contentType: 'application/json', body: JSON.stringify([{ videoID: ATUAL, segments: SEGMENTOS }]) })
    );

    let [sw] = ctx.serviceWorkers();
    if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    const urlPopup = `chrome-extension://${new URL(sw.url()).host}/popup/popup.html`;

    // Página da extensão usada só para enviar mensagens ao service worker.
    const ext = await ctx.newPage();
    await ext.goto(urlPopup);
    const msg = (mensagem) => ext.evaluate((m) => chrome.runtime.sendMessage(m), mensagem);
    const padroes = { autoAdvance: true, collapsed: false, upNextCollapsed: false, advanceDelay: 0, addPosition: 'end', repeatQueue: false, takeover: true, thumbButtons: true, skip: {} };
    await msg({ type: 'setSettings', patch: padroes });
    await msg({ type: 'clear' });
    for (const v of FILA) await msg({ type: 'add', id: v.id, hint: { title: v.titulo, channel: v.canal } });

    // ===== página de vídeo, tema escuro =====
    const yt = await ctx.newPage();
    const erros = [];
    yt.on('pageerror', (e) => erros.push(e.message));
    const abrirVideo = async () => {
      await yt.goto(`https://www.youtube.com/watch?v=${ATUAL}`);
      await yt.waitForSelector('#proqueue-panel .pq-item', { timeout: 8000 });
      await yt.waitForSelector('#proqueue-panel .pq-now-item img', { timeout: 8000 }).catch(() => {});
      await yt.waitForFunction(() => [...document.images].every((i) => i.complete));
      await esperar(700); // cores das miniaturas e animações do painel
    };
    await yt.setViewportSize({ width: 1440, height: 900 });
    await abrirVideo();
    guardar('watch-page.png', await yt.screenshot());
    guardar('panel-dark.png', await yt.locator('#proqueue-panel').screenshot());
    await yt.evaluate(() => document.documentElement.removeAttribute('dark'));
    await esperar(500);
    guardar('panel-light.png', await yt.locator('#proqueue-panel').screenshot());
    await yt.evaluate(() => document.documentElement.setAttribute('dark', ''));
    await esperar(500);

    // ===== popup (aberto em segundo plano: a aba ativa continua sendo a do vídeo) =====
    async function capturarPopup(aba, nomeArquivo) {
      const [pop] = await Promise.all([
        ctx.waitForEvent('page'),
        ext.evaluate((url) => chrome.tabs.create({ url, active: false }), `${urlPopup}?aba=${aba}`),
      ]);
      pop.on('pageerror', (e) => erros.push(`popup: ${e.message}`));
      await pop.setViewportSize({ width: 400, height: 580 });
      await pop.waitForLoadState('load');
      await esperar(1800); // "Tocando agora" (consulta à aba ativa) e miniaturas
      await pop
        .waitForFunction(() => [...document.images].filter((i) => i.offsetParent).every((i) => i.complete), null, { timeout: 5000 })
        .catch(() => {});
      const png = await pop.locator('body').screenshot();
      if (nomeArquivo) guardar(nomeArquivo, png);
      await pop.close();
      return png;
    }
    const popupFila = await capturarPopup('queue', 'popup-queue.png');
    await capturarPopup('skip', 'skip-settings.png');
    await capturarPopup('opcoes', 'options.png');

    // ===== montagem: popup aberto pela barra de ferramentas =====
    await yt.setViewportSize({ width: 1350, height: 1036 });
    await esperar(600);
    // O painel fica escondido: o popup cobre exatamente esse canto, e dois painéis iguais confundiriam.
    await yt.addStyleTag({ content: '#proqueue-panel { display: none !important; }' });
    await esperar(300);
    const paginaMontagem = await yt.screenshot();
    const icone = fs.readFileSync(path.join(RAIZ, 'icons', 'icon32.png')).toString('base64');
    const montagem = await ctx.newPage();
    await montagem.setViewportSize({ width: 1350, height: 1100 });
    await montagem.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
      * { box-sizing:border-box; } body { margin:0; width:1350px; height:1100px; position:relative; overflow:hidden; background:#1f1f1f; font:13px "Roboto","Arial",sans-serif; }
      .barra { height:64px; display:flex; align-items:center; gap:12px; padding:0 16px; background:#2b2b2e; border-bottom:1px solid #3c3c40; color:#c9c9cc; }
      .seta { width:14px; height:14px; border-left:2px solid #8a8a8e; border-bottom:2px solid #8a8a8e; transform:rotate(45deg); margin-right:10px; }
      .endereco { flex:1; height:36px; border-radius:18px; background:#1b1b1d; padding:0 18px; line-height:36px; }
      .ext { width:36px; height:36px; border-radius:50%; background:#44444a; display:flex; align-items:center; justify-content:center; }
      .ext img { width:22px; height:22px; } .avatar { width:28px; height:28px; border-radius:50%; background:linear-gradient(135deg,#8f6bff,#3bb6e0); }
      .pagina { display:block; width:1350px; height:1036px; }
      .popup { position:absolute; top:70px; right:16px; width:400px; border-radius:12px; overflow:hidden; box-shadow:0 12px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.12); }
      .popup img { display:block; width:400px; }
    </style></head><body>
      <div class="barra"><span class="seta"></span><div class="endereco">videotube.example/watch</div><div class="ext"><img src="data:image/png;base64,${icone}" alt=""></div><div class="avatar"></div></div>
      <img class="pagina" src="data:image/png;base64,${paginaMontagem.toString('base64')}" alt="">
      <div class="popup"><img src="data:image/png;base64,${popupFila.toString('base64')}" alt=""></div>
    </body></html>`);
    await montagem.waitForFunction(() => [...document.images].every((i) => i.complete));
    guardar('popup-in-browser.png', await montagem.screenshot());
    await montagem.close();

    // ===== página inicial: botões nas miniaturas =====
    await yt.setViewportSize({ width: 1848, height: 610 });
    await yt.goto('https://www.youtube.com/');
    await yt.waitForSelector('.pq-thumb-actions', { state: 'attached', timeout: 8000 });
    await yt.waitForFunction(() => [...document.images].every((i) => i.complete));
    const alvo = yt.locator('ytd-rich-item-renderer').nth(1).locator('a.miniatura');
    await alvo.hover({ position: { x: 150, y: 120 } });
    await yt.locator('ytd-rich-item-renderer').nth(1).locator('.pq-add-btn[data-action="add"]').hover();
    await esperar(600);
    guardar('thumbnail-buttons.png', await yt.screenshot());

    // ===== player: pulo de trechos =====
    await yt.setViewportSize({ width: 1344, height: 900 });
    await abrirVideo();
    await yt.waitForFunction(() => document.querySelectorAll('.pq-seg-markers .pq-seg').length >= 5, null, { timeout: 8000 });
    await yt.evaluate(() => {
      const video = document.querySelector('video');
      video.currentTime = 10.5;
      return video.play().catch(() => {});
    });
    await yt.waitForFunction(
      () => {
        const botao = document.querySelector('.pq-skip-btn:not(.pq-jump-btn)');
        const aviso = document.querySelector('.pq-skip-notice');
        return botao && !botao.hidden && aviso && !aviso.hidden;
      },
      null,
      { timeout: 10000, polling: 100 }
    );
    await esperar(150);
    guardar('segment-skip.png', await yt.locator('#movie_player').screenshot());

    // ===== player: contagem antes de avançar =====
    await msg({ type: 'setSettings', patch: { advanceDelay: 5 } });
    await abrirVideo();
    await yt.evaluate((fim) => {
      const video = document.querySelector('video');
      video.currentTime = fim - 1.2;
      return video.play().catch(() => {});
    }, DURACAO);
    await yt.waitForSelector('.pq-countdown', { timeout: 15000 });
    await esperar(200);
    guardar('countdown.png', await yt.locator('#movie_player').screenshot());

    // Devolve a configuração ao padrão.
    await msg({ type: 'setSettings', patch: { advanceDelay: 0 } });
    await msg({ type: 'clear' });
    if (erros.length) console.warn('Erros de JavaScript nas páginas:', erros.join(' | '));
    console.log(`Texto de referência da contagem: ${t('pagina.contagem', { s: 5, titulo: FILA[0].titulo })}`);
  } finally {
    await ctx.close();
  }
})().catch((erro) => {
  console.error('Erro ao gerar as capturas:', erro);
  process.exit(1);
});
