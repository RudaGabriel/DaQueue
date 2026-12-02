// ProQueue — ui/configuracoes.js
// Fonte única dos padrões e da validação das configurações gerais (as do pulo de
// trechos ficam em settings.skip e são validadas por ui/skip-config.js).
// Carregado pelo service worker (importScripts), pelos content scripts e pelo popup.
// Também roda no Node, para os testes.
// Expõe ProQueueConfig = { PADROES, ATRASOS, POSICOES, normalizar, limparAlteracao }.
(function (escopo) {
  'use strict';
  if (escopo.ProQueueConfig) return;

  const PADROES = Object.freeze({
    autoAdvance: true, // tocar o próximo da fila quando o vídeo termina
    collapsed: false, // painel da página recolhido
    upNextCollapsed: false, // lista "A seguir" minimizada
    advanceDelay: 0, // segundos de contagem antes de avançar
    addPosition: 'end', // onde entram os vídeos adicionados: 'end' (fim) ou 'start' (início)
    repeatQueue: false, // o vídeo tocado volta ao fim da fila
    takeover: true, // assumir o "próximo" do YouTube (botão ⏭, Shift+N e teclas de mídia)
    thumbButtons: true, // botões nas miniaturas
  });
  const BOOLEANAS = Object.freeze(['autoAdvance', 'collapsed', 'upNextCollapsed', 'repeatQueue', 'takeover', 'thumbButtons']);
  const ATRASOS = Object.freeze([0, 3, 5]);
  const POSICOES = Object.freeze(['end', 'start']);

  const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  // Só as chaves conhecidas, com tipo e valor válidos; o restante é descartado.
  // `skip` é mantido como objeto e validado na leitura por ProQueueSkip.resolve().
  function limparAlteracao(alteracao) {
    const saida = {};
    if (!ehObjeto(alteracao)) return saida;
    // Só propriedades próprias: nada herdado do protótipo do objeto conta como configuração.
    const ler = (chave) => (Object.prototype.hasOwnProperty.call(alteracao, chave) ? alteracao[chave] : undefined);
    for (const chave of BOOLEANAS) if (typeof ler(chave) === 'boolean') saida[chave] = ler(chave);
    if (ATRASOS.includes(ler('advanceDelay'))) saida.advanceDelay = ler('advanceDelay');
    if (POSICOES.includes(ler('addPosition'))) saida.addPosition = ler('addPosition');
    if (ehObjeto(ler('skip'))) saida.skip = ler('skip');
    return saida;
  }

  // Configurações completas a partir do que estiver no storage (inclusive vazio ou corrompido).
  function normalizar(configuracoes) {
    return { ...PADROES, ...limparAlteracao(configuracoes) };
  }

  escopo.ProQueueConfig = Object.freeze({ PADROES, ATRASOS, POSICOES, normalizar, limparAlteracao });
})(typeof window !== 'undefined' ? window : globalThis);
