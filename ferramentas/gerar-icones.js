// ProQueue — ferramentas/gerar-icones.js
// Gera os ícones PNG da extensão e as imagens de marca a partir dos desenhos-fonte em
// design/icone/ (SVG), renderizados pelo Chromium do Playwright.
//
// Dependência: o banner e a prévia social embutem a captura real do painel,
// docs/screenshots/panel-dark.png; rode `npm run capturas` antes se ela não existir
// (o script falha com mensagem clara nesse caso).
//
// Uso: npm run icones   (requer npm install)
// Saídas: icons/icon16.png, icon32.png, icon48.png, icon128.png,
//         docs/branding/icon.svg, docs/branding/banner.png (2560×800) e
//         docs/branding/social-preview.png (1280×640).
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const RAIZ = path.join(__dirname, '..');
const ICONE = fs.readFileSync(path.join(RAIZ, 'design', 'icone', 'proqueue.svg'), 'utf8');
const ICONE_16 = fs.readFileSync(path.join(RAIZ, 'design', 'icone', 'proqueue-16.svg'), 'utf8');

// Página só com o SVG no tamanho pedido, fundo transparente.
const paginaIcone = (svg, tamanho) =>
  `<!doctype html><html><body style="margin:0;background:transparent">
   <div style="width:${tamanho}px;height:${tamanho}px">${svg.replace(/width="\d+" height="\d+"/, `width="${tamanho}" height="${tamanho}"`)}</div>
   </body></html>`;

// Painel real da extensão (captura gerada por `npm run capturas`), embutido na marca.
const CAPTURA = path.join(RAIZ, 'docs', 'screenshots', 'panel-dark.png');
const lerCaptura = () => {
  if (!fs.existsSync(CAPTURA)) {
    throw new Error('docs/screenshots/panel-dark.png não existe: rode npm run capturas antes.');
  }
  return `data:image/png;base64,${fs.readFileSync(CAPTURA).toString('base64')}`;
};

// Banner e prévia social: ícone, nome, frase e chips em pt-BR, grade sutil, brilhos
// vermelhos e o painel real em perspectiva, cortado pela borda. `p` ajusta cada formato.
const paginaMarca = (largura, altura, p, captura) => {
  const icone = ICONE.replace(/width="\d+" height="\d+"/, `width="${p.icone}" height="${p.icone}"`);
  const chips = p.chips.map((c) => `<span class="chip">${c}</span>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}
    html,body{margin:0}
    body{width:${largura}px;height:${altura}px;position:relative;overflow:hidden;background:transparent;
      font-family:"Inter","Roboto","Segoe UI",Arial,sans-serif;color:#fff;-webkit-font-smoothing:antialiased}
    .cartao{position:absolute;inset:0;overflow:hidden;border-radius:${p.raio}px;background:#0e0e10;
      border:${p.borda}px solid rgba(255,255,255,.08);
      background-image:
        radial-gradient(60% 90% at 0% 0%,rgba(255,46,77,.16),transparent 70%),
        radial-gradient(55% 80% at 100% 100%,rgba(255,46,77,.30),transparent 70%),
        radial-gradient(40% 60% at 75% 0%,rgba(255,46,77,.10),transparent 70%)}
    .grade{position:absolute;inset:0;
      background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);
      background-size:${p.grade}px ${p.grade}px}
    .esq{position:absolute;left:${p.esqX}px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
    .marca{display:flex;align-items:center;gap:${p.gap}px}
    .icone{position:relative;width:${p.icone}px;height:${p.icone}px;flex:none}
    .icone::before{content:"";position:absolute;inset:-18%;border-radius:50%;
      background:radial-gradient(closest-side,rgba(255,46,77,.55),transparent);filter:blur(${p.blur}px)}
    .icone svg{position:relative;display:block}
    .nome{font-size:${p.nome}px;font-weight:800;letter-spacing:-0.045em;line-height:1;color:#f7f7f8}
    .nome span{color:#ff2e4d}
    .frase{margin-top:${p.fraseTopo}px;font-size:${p.frase}px;line-height:1.35;font-weight:400;color:#b4b4bb;letter-spacing:-0.01em}
    .frase b{color:#fff;font-weight:600}
    .chips{margin-top:${p.chipsTopo}px;display:flex;flex-wrap:wrap;gap:${p.chipGap}px;max-width:${p.chipsMax}px}
    .chip{font-size:${p.chip}px;font-weight:600;color:#e6e6ea;padding:${p.chipPadV}px ${p.chipPadH}px;border-radius:999px;
      background:rgba(255,255,255,.06);border:${p.chipBorda}px solid rgba(255,255,255,.12);white-space:nowrap}
    .painel{position:absolute;left:${p.pX}px;top:${p.pY}px;width:${p.pL}px;
      transform:perspective(${p.persp}px) rotateY(-14deg) rotateX(5deg) rotateZ(1.5deg);transform-origin:0 0}
    .painel img{display:block;width:100%;border-radius:${p.pRaio}px;
      box-shadow:0 ${p.sombra}px ${p.sombra * 2}px rgba(0,0,0,.65),0 0 0 ${p.chipBorda}px rgba(255,255,255,.10),0 0 ${p.sombra * 3}px rgba(255,46,77,.18)}
  </style></head><body><div class="cartao"><div class="grade"></div>
    <div class="esq">
      <div class="marca"><div class="icone">${icone}</div><div class="nome">Pro<span>Queue</span></div></div>
      <div class="frase">Uma fila de vídeos <b>persistente</b> e <b>reordenável</b><br>para o YouTube.</div>
      <div class="chips">${chips}</div>
    </div>
    <div class="painel"><img src="${captura}" alt=""></div>
  </div></body></html>`;
};

const FORMATOS = [
  ['banner.png', 2560, 800, {
    raio: 56, borda: 2, grade: 64, esqX: 170, gap: 48, icone: 200, blur: 40, nome: 200,
    fraseTopo: 44, frase: 54, chipsTopo: 52, chipGap: 18, chipsMax: 1440, chip: 27, chipPadV: 14, chipPadH: 28,
    chipBorda: 2, pX: 1690, pY: 70, pL: 760, persp: 2600, pRaio: 36, sombra: 50,
    chips: ['Sobrevive ao reinício', 'Arraste para reordenar', 'Avanço automático', 'Pula patrocínios'],
  }],
  ['social-preview.png', 1280, 640, {
    raio: 0, borda: 0, grade: 40, esqX: 64, gap: 26, icone: 104, blur: 22, nome: 108,
    fraseTopo: 30, frase: 29, chipsTopo: 32, chipGap: 10, chipsMax: 640, chip: 18, chipPadV: 9, chipPadH: 18,
    chipBorda: 1, pX: 800, pY: 44, pL: 400, persp: 1500, pRaio: 20, sombra: 26,
    chips: ['Sobrevive ao reinício', 'Arraste para reordenar', 'Avanço automático', 'Pula patrocínios'],
  }],
];

(async () => {
  const captura = lerCaptura();
  const navegador = await chromium.launch();
  try {
    const pagina = await navegador.newPage({ deviceScaleFactor: 1 });
    for (const tamanho of [16, 32, 48, 128]) {
      await pagina.setViewportSize({ width: tamanho, height: tamanho });
      await pagina.setContent(paginaIcone(tamanho === 16 ? ICONE_16 : ICONE, tamanho));
      const destino = path.join(RAIZ, 'icons', `icon${tamanho}.png`);
      await pagina.screenshot({ path: destino, omitBackground: true, clip: { x: 0, y: 0, width: tamanho, height: tamanho } });
      console.log(`icons/icon${tamanho}.png`);
    }
    for (const [nome, largura, altura, ajustes] of FORMATOS) {
      await pagina.setViewportSize({ width: largura, height: altura });
      await pagina.setContent(paginaMarca(largura, altura, ajustes, captura));
      await pagina.screenshot({ path: path.join(RAIZ, 'docs', 'branding', nome), omitBackground: true });
      console.log(`docs/branding/${nome}`);
    }
    fs.copyFileSync(path.join(RAIZ, 'design', 'icone', 'proqueue.svg'), path.join(RAIZ, 'docs', 'branding', 'icon.svg'));
    console.log('docs/branding/icon.svg');
  } finally {
    await navegador.close();
  }
})().catch((erro) => {
  console.error('Falha ao gerar os ícones:', erro);
  process.exit(1);
});
