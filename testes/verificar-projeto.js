// ProQueue — testes/verificar-projeto.js
// Verificações rápidas do projeto inteiro, sem dependências:
// - sintaxe de todo arquivo .js (node --check);
// - JSON válido no manifest, no package.json e nos _locales;
// - todo arquivo citado no manifest e no popup.html existe;
// - toda chave __MSG_x__ do manifest existe em todos os _locales;
// - versão igual no manifest, no package.json e no topo do CHANGELOG.md.
// Uso: node testes/verificar-projeto.js  (sai com código 1 se algo falhar)
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const IGNORAR = new Set(['.git', 'node_modules', 'docs']);
const erros = [];
const falha = (mensagem) => erros.push(mensagem);

function listar(dir, extensao, saida = []) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(item.name)) continue;
    const completo = path.join(dir, item.name);
    if (item.isDirectory()) listar(completo, extensao, saida);
    else if (item.name.endsWith(extensao)) saida.push(completo);
  }
  return saida;
}

function lerJson(relativo) {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, relativo), 'utf8'));
  } catch (erro) {
    falha(`${relativo}: JSON inválido (${erro.message})`);
    return null;
  }
}

const existe = (relativo) => fs.existsSync(path.join(RAIZ, relativo));

// 1. Sintaxe de todos os .js
for (const arquivo of listar(RAIZ, '.js')) {
  const r = spawnSync(process.execPath, ['--check', arquivo], { encoding: 'utf8' });
  if (r.status !== 0) falha(`${path.relative(RAIZ, arquivo)}: erro de sintaxe\n${r.stderr}`);
}

// 2. JSON e arquivos citados no manifest
const manifest = lerJson('manifest.json');
const pacote = lerJson('package.json');
if (manifest) {
  const citados = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ].filter(Boolean);
  for (const arquivo of citados) if (!existe(arquivo)) falha(`manifest.json cita um arquivo que não existe: ${arquivo}`);

  // O i18n precisa vir antes de qualquer outro script que use ProQueueI18n.
  const isolado = (manifest.content_scripts || []).find((c) => (c.js || []).includes('ui/queue-view.js'));
  if (isolado && isolado.js[0] !== 'ui/i18n.js') falha('manifest.json: ui/i18n.js deve ser o primeiro content script');

  // 3. Chaves __MSG_x__ presentes em todos os _locales
  const chaves = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1]);
  if (chaves.length && !manifest.default_locale) falha('manifest.json usa __MSG_ mas não define default_locale');
  const pastas = existe('_locales') ? fs.readdirSync(path.join(RAIZ, '_locales')) : [];
  if (manifest.default_locale && !pastas.includes(manifest.default_locale)) {
    falha(`_locales/${manifest.default_locale} (default_locale) não existe`);
  }
  for (const pasta of pastas) {
    const mensagens = lerJson(path.join('_locales', pasta, 'messages.json'));
    if (!mensagens) continue;
    for (const chave of chaves) {
      if (!mensagens[chave]?.message) falha(`_locales/${pasta}/messages.json não tem a chave ${chave}`);
    }
  }
}

// 4. Scripts e estilos citados no popup.html
const popup = fs.readFileSync(path.join(RAIZ, 'popup', 'popup.html'), 'utf8');
const scriptsPopup = [...popup.matchAll(/<(?:script[^>]*src|link[^>]*href)="([^"]+)"/g)].map((m) => m[1]);
for (const ref of scriptsPopup) {
  if (!existe(path.join('popup', ref))) falha(`popup/popup.html cita um arquivo que não existe: ${ref}`);
}
if (scriptsPopup.filter((r) => r.endsWith('.js'))[0] !== '../ui/i18n.js') {
  falha('popup/popup.html: ../ui/i18n.js deve ser o primeiro script');
}

// 5. Versões iguais
const changelog = fs.readFileSync(path.join(RAIZ, 'CHANGELOG.md'), 'utf8');
const versaoChangelog = changelog.match(/^## (\d+\.\d+\.\d+)/m)?.[1];
if (manifest && pacote && manifest.version !== pacote.version) {
  falha(`versões diferentes: manifest.json ${manifest.version}, package.json ${pacote.version}`);
}
if (manifest && versaoChangelog !== manifest.version) {
  falha(`CHANGELOG.md começa pela versão ${versaoChangelog}, mas o manifest.json está na ${manifest.version}`);
}

if (erros.length) {
  console.error(`Falhou (${erros.length}):\n- ${erros.join('\n- ')}`);
  process.exit(1);
}
console.log('Projeto verificado: sintaxe, JSON, arquivos citados, _locales e versões estão corretos.');
