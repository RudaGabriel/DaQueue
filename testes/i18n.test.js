// ProQueue — testes/i18n.test.js
// Dicionário de textos (pt-BR e en-US) e escolha do idioma.
// Uso: node --test  (ou npm test)
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
// No Node, o i18n grava em globalThis (não há window).
require(path.join(RAIZ, 'ui', 'i18n.js'));
const I18N = globalThis.ProQueueI18n;
const PT = I18N.DICIONARIOS['pt-BR'];
const EN = I18N.DICIONARIOS['en-US'];

test('o dicionário não está vazio', () => {
  assert.ok(Object.keys(PT).length > 0);
});

test('os dois idiomas têm exatamente as mesmas chaves', () => {
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(PT).sort());
});

test('todo texto é uma string não vazia', () => {
  for (const [idioma, dicionario] of Object.entries(I18N.DICIONARIOS)) {
    for (const [chave, texto] of Object.entries(dicionario)) {
      assert.ok(typeof texto === 'string' && texto.trim(), `${idioma}: ${chave} vazio`);
    }
  }
});

test('cada texto traz os mesmos marcadores {x} nos dois idiomas', () => {
  const marcadores = (texto) => (texto.match(/\{\w+\}/g) || []).sort().join(',');
  for (const chave of Object.keys(PT)) {
    assert.equal(marcadores(EN[chave]), marcadores(PT[chave]), `marcadores diferentes em ${chave}`);
  }
});

test('nenhum texto em inglês contém acentos do português', () => {
  for (const [chave, texto] of Object.entries(EN)) {
    assert.doesNotMatch(texto, /[ãõçáéíóúâêôàÃÕÇÁÉÍÓÚÂÊÔÀ]/, `acento em ${chave}`);
  }
});

test('português em qualquer variante escolhe pt-BR', () => {
  for (const preferencias of [['pt-BR'], ['pt-PT'], ['pt'], ['pt_BR'], ['PT-br', 'en-US'], ['', 'pt-BR'], 'pt-BR']) {
    assert.equal(I18N.idiomaDoUsuario(preferencias), 'pt-BR', JSON.stringify(preferencias));
  }
});

test('os demais idiomas e a ausência de dados escolhem en-US', () => {
  const casos = [['en-GB'], ['es-MX'], ['fr'], ['ptx'], ['pt.BR'], [], [''], undefined, null, 42, [null], ['en-US', 'pt-BR']];
  for (const preferencias of casos) {
    assert.equal(I18N.idiomaDoUsuario(preferencias), 'en-US', JSON.stringify(preferencias));
  }
});

test('o tradutor preenche os marcadores e mantém os que não recebeu', () => {
  const [chave] = Object.keys(PT).filter((k) => /\{\w+\}/.test(PT[k]));
  assert.ok(chave, 'nenhuma chave com marcador para testar');
  const [marcador] = PT[chave].match(/\{(\w+)\}/).slice(1);
  const pt = I18N.criarTradutor('pt-BR');
  assert.ok(pt(chave, { [marcador]: 'XYZ' }).includes('XYZ'));
  assert.ok(pt(chave, {}).includes(`{${marcador}}`));
  assert.ok(pt(chave).includes(`{${marcador}}`));
});

test('chave desconhecida volta como está e idioma inválido usa en-US', () => {
  const [qualquer] = Object.keys(EN);
  assert.equal(I18N.criarTradutor('pt-BR')('chave.inexistente'), 'chave.inexistente');
  assert.equal(I18N.criarTradutor('xx-YY')(qualquer), EN[qualquer]);
  assert.equal(I18N.criarTradutor(undefined)(qualquer), EN[qualquer]);
  assert.equal(I18N.idiomaValido('xx-YY'), 'en-US');
  assert.equal(I18N.idiomaValido('pt-BR'), 'pt-BR');
});

test('marcadores não são lidos do protótipo', () => {
  const [chave] = Object.keys(PT).filter((k) => /\{\w+\}/.test(PT[k]));
  const [marcador] = PT[chave].match(/\{(\w+)\}/).slice(1);
  const herdado = Object.create({ [marcador]: 'HERDADO' });
  assert.ok(!I18N.criarTradutor('pt-BR')(chave, herdado).includes('HERDADO'));
});

test('toda chave do dicionário é usada no código', () => {
  const arquivos = ['background.js', 'content/content.js', 'content/skip.js', 'ui/queue-view.js', 'ui/skip-config.js', 'popup/popup.js', 'popup/opcoes.js'];
  const codigo = arquivos.map((a) => fs.readFileSync(path.join(RAIZ, a), 'utf8')).join('\n');
  for (const chave of Object.keys(PT)) {
    // Chaves de categoria são montadas a partir do id (categoria.<id>.rotulo/desc).
    const dinamica = /^categoria\.[\w]+\.(rotulo|desc)$/.test(chave);
    // Chaves de duração são usadas por formatarDuracao(), no próprio ui/i18n.js.
    if (/^tempo\./.test(chave)) {
      assert.ok(String(I18N.formatarDuracao).includes(`'${chave}'`), `chave sem uso no código: ${chave}`);
      continue;
    }
    const usada = dinamica || codigo.includes(`'${chave}'`) || codigo.includes(`"${chave}"`);
    assert.ok(usada, `chave sem uso no código: ${chave}`);
  }
});

test('toda chave citada no código existe no dicionário', () => {
  const arquivos = ['background.js', 'content/content.js', 'content/skip.js', 'ui/queue-view.js', 'ui/skip-config.js', 'popup/popup.js', 'popup/opcoes.js'];
  for (const arquivo of arquivos) {
    const codigo = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
    for (const [, chave] of codigo.matchAll(/\bt\(\s*'([\w.]+)'/g)) {
      assert.ok(Object.prototype.hasOwnProperty.call(PT, chave), `${arquivo}: chave inexistente ${chave}`);
    }
  }
});

test('toda categoria de segmento tem rótulo e descrição nos dois idiomas', () => {
  globalThis.window = globalThis; // skip-config.js grava em window
  delete globalThis.ProQueueSkip;
  require(path.join(RAIZ, 'ui', 'skip-config.js'));
  const SK = globalThis.ProQueueSkip;
  for (const cat of SK.CATEGORIES) {
    for (const sufixo of ['rotulo', 'desc']) {
      const chave = `categoria.${cat.id}.${sufixo}`;
      assert.ok(Object.prototype.hasOwnProperty.call(PT, chave), `falta ${chave}`);
    }
  }
  assert.ok(Object.prototype.hasOwnProperty.call(PT, `categoria.${SK.HIGHLIGHT.id}.rotulo`), 'falta o rótulo do destaque');
});

test('formatarDuracao escreve durações legíveis nos dois idiomas', () => {
  const pt = I18N.criarTradutor('pt-BR');
  const en = I18N.criarTradutor('en-US');
  const casos = [
    [0, '0 s', '0s'],
    [7.4, '7 s', '7s'],
    [59.6, '1 min', '1m'],
    [72, '1 min 12 s', '1m 12s'],
    [3600, '1 h 0 min', '1h 0m'],
    [7500, '2 h 5 min', '2h 5m'],
    [-5, '0 s', '0s'],
    [NaN, '0 s', '0s'],
    [Infinity, '0 s', '0s'],
  ];
  for (const [segundos, esperadoPt, esperadoEn] of casos) {
    assert.equal(I18N.formatarDuracao(segundos, pt), esperadoPt, `pt ${segundos}`);
    assert.equal(I18N.formatarDuracao(segundos, en), esperadoEn, `en ${segundos}`);
  }
});
