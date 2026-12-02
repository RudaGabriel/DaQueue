#!/usr/bin/env node
// ProQueue — ferramentas/notas-da-versao.js
// Extrai do CHANGELOG.md a seção "## <versão>" (até o próximo "## ") e a imprime.
// Uso: node ferramentas/notas-da-versao.js 2.2.0 [caminho/do/CHANGELOG.md]
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function extrairNotas(texto, versao) {
  const linhas = (texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto).split(/\r?\n/);
  const inicio = linhas.findIndex((l) => l.trim() === `## ${versao}` || l.startsWith(`## ${versao} `));
  if (inicio === -1) return null;
  let fim = linhas.length;
  for (let i = inicio + 1; i < linhas.length; i++) {
    if (/^## /.test(linhas[i])) {
      fim = i;
      break;
    }
  }
  const corpo = linhas.slice(inicio + 1, fim).join('\n').trim();
  return corpo || null;
}

function principal() {
  const versao = (process.argv[2] || '').replace(/^v/, '');
  if (!/^\d+(\.\d+){0,3}$/.test(versao)) {
    console.error('Uso: node ferramentas/notas-da-versao.js <versão> [CHANGELOG.md]');
    process.exit(1);
  }
  const arquivo = process.argv[3] || path.join(__dirname, '..', 'CHANGELOG.md');
  let texto;
  try {
    texto = fs.readFileSync(arquivo, 'utf8');
  } catch (erro) {
    console.error(`Não foi possível ler ${arquivo}: ${erro.message}`);
    process.exit(1);
  }
  const notas = extrairNotas(texto, versao);
  if (!notas) {
    console.error(`A seção "## ${versao}" não existe (ou está vazia) em ${arquivo}.`);
    process.exit(1);
  }
  process.stdout.write(`${notas}\n`);
}

if (require.main === module) principal();

module.exports = { extrairNotas };
