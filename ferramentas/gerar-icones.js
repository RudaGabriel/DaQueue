// ProQueue — ferramentas/gerar-icones.js
// Gera os ícones PNG da extensão e as imagens de marca a partir dos desenhos-fonte em
// design/icone/ (SVG), renderizados pelo Chromium do Playwright.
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

// Banner e prévia social: ícone, nome e frase em pt-BR, num fundo escuro neutro.
const paginaMarca = (largura, altura) => {
  const lado = Math.round(altura * 0.46);
  return `<!doctype html><html><head><style>
    body{margin:0;width:${largura}px;height:${altura}px;display:flex;align-items:center;justify-content:center;
      background:radial-gradient(120% 140% at 20% 0%,#2a0a10 0%,#120709 55%,#0b0b0d 100%);
      font-family:"Roboto","Segoe UI","Helvetica Neue",Arial,sans-serif;color:#fff;overflow:hidden}
    .grupo{display:flex;align-items:center;gap:${Math.round(altura * 0.07)}px}
    .nome{font-size:${Math.round(altura * 0.2)}px;font-weight:700;letter-spacing:-0.02em;line-height:1}
    .nome span{color:#ff4b45}
    .frase{margin-top:${Math.round(altura * 0.035)}px;font-size:${Math.round(altura * 0.058)}px;color:#d9d2d4;font-weight:400}
  </style></head><body><div class="grupo">
    <div style="width:${lado}px;height:${lado}px">${ICONE.replace(/width="\d+" height="\d+"/, `width="${lado}" height="${lado}"`)}</div>
    <div><div class="nome">Pro<span>Queue</span></div>
    <div class="frase">Fila de vídeos persistente para o YouTube</div></div>
  </div></body></html>`;
};

(async () => {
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
    for (const [nome, largura, altura] of [['banner.png', 2560, 800], ['social-preview.png', 1280, 640]]) {
      await pagina.setViewportSize({ width: largura, height: altura });
      await pagina.setContent(paginaMarca(largura, altura));
      await pagina.screenshot({ path: path.join(RAIZ, 'docs', 'branding', nome) });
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
