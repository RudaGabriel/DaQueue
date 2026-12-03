// ProQueue — ui/i18n.js
// Textos da interface em pt-BR e en-US. O idioma é escolhido pela primeira
// preferência do navegador: português (qualquer variante) resulta em pt-BR; os
// demais idiomas, em en-US.
//
// Carregado pelo service worker (importScripts), pelos content scripts e pelo popup,
// antes de qualquer outro script. Também roda no Node, para os testes.
// Expõe ProQueueI18n = { IDIOMAS, DICIONARIOS, idiomaDoUsuario, idiomaValido,
// preferenciasDoNavegador, criarTradutor, idioma, t, formatarDuracao, duracao }.
(function (escopo) {
  'use strict';
  if (escopo.ProQueueI18n) return;

  // Cada chave existe nos dois idiomas, com os mesmos marcadores {x}
  // (o teste testes/i18n.test.js confere isso).
  const DICIONARIOS = {
    'pt-BR': {
      // Fila (ui/queue-view.js)
      'fila.avancoAutomatico': 'Avançar automaticamente',
      'fila.avancoAutomaticoDica': 'Tocar o próximo vídeo da fila quando o atual terminar',
      'fila.adicionarEste': 'Adicionar à fila',
      'fila.tocarSeguinte': 'Tocar próximo',
      'fila.limpar': 'Limpar',
      'fila.limparTudo': 'Limpar tudo?',
      'fila.aSeguir': 'A seguir',
      'fila.aSeguirContagem': '({n})',
      'fila.minimizarSeguir': 'Minimizar a lista',
      'fila.restaurarSeguir': 'Restaurar a lista',
      'fila.proximoTitulo': 'Próximo: {titulo}',
      'fila.tocandoAgora': 'Tocando agora',
      'fila.vazioMensagem': 'A fila está vazia. Passe o mouse sobre uma miniatura no YouTube e clique no botão da fila para adicionar vídeos.',
      'fila.remover': 'Remover da fila',
      'fila.confirmarRemover': 'Remover?',
      'fila.confirmarRemoverDica': 'Clique de novo para remover da fila',
      'fila.tocarSeguinteFila': 'Tocar o próximo da fila',
      'fila.reproduzir': 'Reproduzir',
      'fila.pausar': 'Pausar',
      'fila.expandir': 'Expandir fila',
      'fila.recolher': 'Recolher fila',
      'fila.vazia': 'Vazia',
      'fila.videos1': '1 vídeo',
      'fila.videosN': '{n} vídeos',
      'fila.contagemProximo': '{contagem} · A seguir: {titulo}',

      // Página do YouTube (content/content.js)
      'pagina.atualizada': 'O ProQueue foi atualizado. Recarregue esta guia.',
      'pagina.erroAdicionar': 'Não foi possível adicionar o vídeo',
      'pagina.filaVazia': 'A fila está vazia',
      'pagina.erroProximo': 'Não foi possível tocar o próximo vídeo',
      'pagina.adicionarFila': 'Adicionar à fila',
      'pagina.tocarSeguinte': 'Tocar a seguir',

      // Pular trechos na página (content/skip.js)
      'skip.pular': 'Pular {categoria}',
      'skip.desfazer': 'Desfazer',
      // Cartão de trecho pulado e tempo economizado (content/skip.js, popup/popup.js)
      'skip.cartaoTitulo': 'Trecho pulado',
      'skip.cartaoVarios': '{n} trechos pulados',
      'skip.economizados': '{tempo} economizados',
      'skip.noVideo': '{tempo} neste vídeo',
      'skip.fechar': 'Fechar',
      'popup.economiaTotal': 'Tempo economizado até agora: {tempo} em {n} trecho(s)',
      'popup.economiaNenhuma': 'Nenhum trecho pulado ainda',
      'popup.sbDetectado': 'A extensão SponsorBlock foi detectada no YouTube. Para não pular os trechos duas vezes, o ProQueue deixa os pulos e as marcas com ela; o Avançar continua funcionando.',
      'popup.sbPularMesmoAssim': 'Pular com o ProQueue mesmo assim',
      'skip.pularVarios': 'Pular {categorias}',
      'tempo.segundos': '{s} s',
      'tempo.minutos': '{m} min {s} s',
      'tempo.minutosExatos': '{m} min',
      'tempo.horas': '{h} h {m} min',
      'skip.irDestaque': 'Ir para o destaque',
      'skip.avancar': 'Avançar',
      'skip.segmento': 'trecho',

      // Categorias (ui/skip-config.js)
      'categoria.sponsor.rotulo': 'Patrocínio',
      'categoria.sponsor.desc': 'Promoções pagas e menções patrocinadas',
      'categoria.selfpromo.rotulo': 'Autopromoção',
      'categoria.selfpromo.desc': 'Produtos, Patreon e outras ofertas do próprio criador',
      'categoria.interaction.rotulo': 'Lembrete de interação',
      'categoria.interaction.desc': '“Curta e inscreva-se”, “comente abaixo”',
      'categoria.intro.rotulo': 'Introdução',
      'categoria.intro.desc': 'Animações e pausas de introdução',
      'categoria.outro.rotulo': 'Telas finais / créditos',
      'categoria.outro.desc': 'Telas finais e créditos',
      'categoria.preview.rotulo': 'Prévia / recapitulação',
      'categoria.preview.desc': 'Trechos do que vem a seguir ou do que já aconteceu',
      'categoria.filler.rotulo': 'Tangente / enrolação',
      'categoria.filler.desc': 'Piadas e digressões fora do assunto',
      'categoria.music_offtopic.rotulo': 'Trecho sem música',
      'categoria.music_offtopic.desc': 'Partes faladas de videoclipes',
      'categoria.poi_highlight.rotulo': 'Destaque',

      // Popup (popup/popup.js)
      'popup.abrirYouTube': 'Abrir o YouTube',
      'popup.erroReproduzir': 'Não foi possível reproduzir o vídeo',
      'popup.filaVazia': 'A fila está vazia',
      'popup.erroProximo': 'Não foi possível tocar o próximo vídeo',
      'popup.abaFila': 'Fila',
      'popup.abaPular': 'Pular',
      'popup.skipTitulo': 'Pular trechos',
      'popup.skipSubtitulo': 'Patrocínios, introduções e mais',
      'popup.skipAtivarDica': 'Ativar ou desativar o pulo de trechos',
      'popup.modoAuto': 'Auto',
      'popup.modoBotao': 'Botão',
      'popup.modoDesligado': 'Ignorar',
      'popup.avancarRotulo': 'Avançar',
      'popup.avancarDesc': 'Botão para ir ao destaque ou à parte mais repetida',
      'popup.creditoAntes': 'Dados dos trechos fornecidos pelo ',
      'popup.creditoDepois': ' (CC BY-NC-SA 4.0), com contribuição coletiva de sua comunidade.',
      'popup.erroCarregar': 'Não foi possível carregar o ProQueue. Feche e abra este popup novamente.',

      // Menus de contexto (background.js)
      'menu.adicionarLink': 'Adicionar ao ProQueue',
      'menu.tocarSeguinteLink': 'Tocar a seguir no ProQueue',
      'menu.adicionarPagina': 'Adicionar este vídeo ao ProQueue',
      'menu.tocarSeguintePagina': 'Tocar este vídeo a seguir no ProQueue',

      // Mensagens do service worker (background.js)
      'fundo.adicionado': 'Adicionado à fila ({n})',
      'fundo.tocaraSeguir': 'Será tocado a seguir',
      'fundo.movido': 'Movido para o início da fila',
      'fundo.jaSeguinte': 'Já é o próximo da fila',
      'fundo.duplicado': 'Já está na fila',
      'fundo.erroAdicionar': 'Não foi possível adicionar o vídeo',

      // Opções da fila e contagem (popup/opcoes.js, content.js, background.js)
      'fundo.adicionadoInicio': 'Adicionado ao início da fila ({n})',
      'fundo.filaCheia': 'A fila está cheia ({n} vídeos)',
      'pagina.tocarAgora': 'Tocar agora',
      'pagina.cancelar': 'Cancelar',
      'pagina.contagem': 'Próximo da fila em {s} s: {titulo}',
      'popup.abaOpcoes': 'Opções',
      'opcoes.titulo': 'Opções da fila',
      'opcoes.subtitulo': 'Reprodução, adição e organização',
      'opcoes.secaoReproducao': 'Reprodução',
      'opcoes.avancarRotulo': 'Avançar automaticamente',
      'opcoes.avancarDesc': 'Tocar o próximo da fila quando o vídeo terminar',
      'opcoes.contagemRotulo': 'Contagem antes de avançar',
      'opcoes.contagemDesc': 'Mostra o próximo vídeo, com a opção de cancelar',
      'opcoes.contagemNao': 'Não',
      'opcoes.segundos': '{s} s',
      'opcoes.repetirRotulo': 'Repetir a fila',
      'opcoes.repetirDesc': 'O vídeo tocado volta para o fim da fila',
      'opcoes.assumirRotulo': 'Assumir o “próximo” do YouTube',
      'opcoes.assumirDesc': 'Botão ⏭, Shift+N e teclas de mídia tocam a fila',
      'opcoes.secaoAdicionar': 'Ao adicionar',
      'opcoes.posicaoRotulo': 'Novos vídeos entram',
      'opcoes.posicaoDesc': '“Tocar a seguir” sempre coloca no início',
      'opcoes.posicaoFim': 'No fim',
      'opcoes.posicaoInicio': 'No início',
      'opcoes.miniaturasRotulo': 'Botões nas miniaturas',
      'opcoes.miniaturasDesc': '“Adicionar à fila” e “Tocar a seguir” ao passar o mouse',
      'opcoes.secaoFila': 'Fila',
      'opcoes.embaralhar': 'Embaralhar',
      'opcoes.exportar': 'Exportar',
      'opcoes.importar': 'Importar',
      'opcoes.importarDica': 'Exporte e importe a fila em um arquivo JSON. A importação adiciona ao fim, sem repetir vídeos.',
      'opcoes.importarNaAba': 'Clique em Importar para escolher o arquivo',
      'opcoes.embaralhada': 'Fila embaralhada',
      'opcoes.poucosVideos': 'Adicione ao menos 2 vídeos para embaralhar',
      'opcoes.nadaExportar': 'A fila está vazia',
      'opcoes.exportada': 'Fila exportada ({n} vídeos)',
      'opcoes.importada': '{n} vídeo(s) importado(s); {ignorados} ignorado(s)',
      'opcoes.arquivoInvalido': 'Arquivo inválido: escolha um JSON exportado pelo ProQueue',
      'opcoes.erro': 'Não foi possível concluir a ação',
    },
    'en-US': {
      // Fila (ui/queue-view.js)
      'fila.avancoAutomatico': 'Auto-advance',
      'fila.avancoAutomaticoDica': 'Play the next queued video when the current one ends',
      'fila.adicionarEste': 'Add this video',
      'fila.tocarSeguinte': 'Play next',
      'fila.limpar': 'Clear',
      'fila.limparTudo': 'Clear all?',
      'fila.aSeguir': 'Up next',
      'fila.aSeguirContagem': '({n})',
      'fila.minimizarSeguir': 'Collapse list',
      'fila.restaurarSeguir': 'Expand list',
      'fila.proximoTitulo': 'Next: {titulo}',
      'fila.tocandoAgora': 'Now playing',
      'fila.vazioMensagem': 'Queue is empty. Hover a thumbnail on YouTube and click the queue button to add videos.',
      'fila.remover': 'Remove from queue',
      'fila.confirmarRemover': 'Remove?',
      'fila.confirmarRemoverDica': 'Click again to remove from the queue',
      'fila.tocarSeguinteFila': 'Play next in queue',
      'fila.reproduzir': 'Play',
      'fila.pausar': 'Pause',
      'fila.expandir': 'Expand queue',
      'fila.recolher': 'Collapse queue',
      'fila.vazia': 'Empty',
      'fila.videos1': '1 video',
      'fila.videosN': '{n} videos',
      'fila.contagemProximo': '{contagem} · Next: {titulo}',

      // Página do YouTube (content/content.js)
      'pagina.atualizada': 'ProQueue was updated — reload this tab',
      'pagina.erroAdicionar': 'Could not add video',
      'pagina.filaVazia': 'Queue is empty',
      'pagina.erroProximo': 'Could not play next video',
      'pagina.adicionarFila': 'Add to queue',
      'pagina.tocarSeguinte': 'Play next',

      // Pular trechos na página (content/skip.js)
      'skip.pular': 'Skip {categoria}',
      'skip.desfazer': 'Undo',
      // Cartão de trecho pulado e tempo economizado (content/skip.js, popup/popup.js)
      'skip.cartaoTitulo': 'Segment skipped',
      'skip.cartaoVarios': '{n} segments skipped',
      'skip.economizados': '{tempo} saved',
      'skip.noVideo': '{tempo} in this video',
      'skip.fechar': 'Close',
      'popup.economiaTotal': 'Time saved so far: {tempo} across {n} segment(s)',
      'popup.economiaNenhuma': 'No segments skipped yet',
      'popup.sbDetectado': 'The SponsorBlock extension was detected on YouTube. To avoid skipping segments twice, ProQueue leaves skipping and progress-bar marks to it; Jump ahead keeps working.',
      'popup.sbPularMesmoAssim': 'Skip with ProQueue anyway',
      'skip.pularVarios': 'Skip {categorias}',
      'tempo.segundos': '{s}s',
      'tempo.minutos': '{m}m {s}s',
      'tempo.minutosExatos': '{m}m',
      'tempo.horas': '{h}h {m}m',
      'skip.irDestaque': 'Jump to highlight',
      'skip.avancar': 'Jump ahead',
      'skip.segmento': 'segment',

      // Categorias (ui/skip-config.js)
      'categoria.sponsor.rotulo': 'Sponsor',
      'categoria.sponsor.desc': 'Paid promotions and sponsored reads',
      'categoria.selfpromo.rotulo': 'Self-promotion',
      'categoria.selfpromo.desc': 'Merch, Patreon, the creator’s own products',
      'categoria.interaction.rotulo': 'Interaction reminder',
      'categoria.interaction.desc': '“Like and subscribe”, “comment below”',
      'categoria.intro.rotulo': 'Intro',
      'categoria.intro.desc': 'Intro animations and pauses',
      'categoria.outro.rotulo': 'Endcards / credits',
      'categoria.outro.desc': 'End screens and credits',
      'categoria.preview.rotulo': 'Preview / recap',
      'categoria.preview.desc': 'Clips of what’s coming or what happened',
      'categoria.filler.rotulo': 'Filler tangent',
      'categoria.filler.desc': 'Off-topic jokes and tangents',
      'categoria.music_offtopic.rotulo': 'Non-music section',
      'categoria.music_offtopic.desc': 'Talking parts of music videos',
      'categoria.poi_highlight.rotulo': 'Highlight',

      // Popup (popup/popup.js)
      'popup.abrirYouTube': 'Open YouTube',
      'popup.erroReproduzir': 'Could not play video',
      'popup.filaVazia': 'Queue is empty',
      'popup.erroProximo': 'Could not play next video',
      'popup.abaFila': 'Queue',
      'popup.abaPular': 'Skipping',
      'popup.skipTitulo': 'Segment skipping',
      'popup.skipSubtitulo': 'Sponsors, intros and more',
      'popup.skipAtivarDica': 'Turn segment skipping on or off',
      'popup.modoAuto': 'Auto',
      'popup.modoBotao': 'Button',
      'popup.modoDesligado': 'Off',
      'popup.avancarRotulo': 'Jump ahead',
      'popup.avancarDesc': 'Button to jump to the highlight or the most-replayed part',
      'popup.creditoAntes': 'Segment data from ',
      'popup.creditoDepois': ' (CC BY-NC-SA 4.0), crowdsourced by its community.',
      'popup.erroCarregar': 'ProQueue could not load. Close and reopen this popup.',

      // Menus de contexto (background.js)
      'menu.adicionarLink': 'Add to ProQueue',
      'menu.tocarSeguinteLink': 'Play next in ProQueue',
      'menu.adicionarPagina': 'Add this video to ProQueue',
      'menu.tocarSeguintePagina': 'Play this video next in ProQueue',

      // Mensagens do service worker (background.js)
      'fundo.adicionado': 'Added to queue ({n})',
      'fundo.tocaraSeguir': 'Will play next',
      'fundo.movido': 'Moved to play next',
      'fundo.jaSeguinte': 'Already playing next',
      'fundo.duplicado': 'Already in queue',
      'fundo.erroAdicionar': 'Could not add video',

      // Opções da fila e contagem (popup/opcoes.js, content.js, background.js)
      'fundo.adicionadoInicio': 'Added to the front of the queue ({n})',
      'fundo.filaCheia': 'The queue is full ({n} videos)',
      'pagina.tocarAgora': 'Play now',
      'pagina.cancelar': 'Cancel',
      'pagina.contagem': 'Next in queue in {s}s: {titulo}',
      'popup.abaOpcoes': 'Options',
      'opcoes.titulo': 'Queue options',
      'opcoes.subtitulo': 'Playback, adding and organizing',
      'opcoes.secaoReproducao': 'Playback',
      'opcoes.avancarRotulo': 'Auto-advance',
      'opcoes.avancarDesc': 'Play the next queued video when the current one ends',
      'opcoes.contagemRotulo': 'Countdown before advancing',
      'opcoes.contagemDesc': 'Shows the next video, with an option to cancel',
      'opcoes.contagemNao': 'Off',
      'opcoes.segundos': '{s}s',
      'opcoes.repetirRotulo': 'Repeat queue',
      'opcoes.repetirDesc': 'Played videos go back to the end of the queue',
      'opcoes.assumirRotulo': 'Take over YouTube’s “next”',
      'opcoes.assumirDesc': 'The ⏭ button, Shift+N and media keys play the queue',
      'opcoes.secaoAdicionar': 'Adding videos',
      'opcoes.posicaoRotulo': 'New videos go',
      'opcoes.posicaoDesc': '“Play next” always puts them first',
      'opcoes.posicaoFim': 'Last',
      'opcoes.posicaoInicio': 'First',
      'opcoes.miniaturasRotulo': 'Thumbnail buttons',
      'opcoes.miniaturasDesc': '“Add to queue” and “Play next” on hover',
      'opcoes.secaoFila': 'Queue',
      'opcoes.embaralhar': 'Shuffle',
      'opcoes.exportar': 'Export',
      'opcoes.importar': 'Import',
      'opcoes.importarDica': 'Export and import the queue as a JSON file. Importing adds to the end, without duplicates.',
      'opcoes.importarNaAba': 'Click Import to choose the file',
      'opcoes.embaralhada': 'Queue shuffled',
      'opcoes.poucosVideos': 'Add at least 2 videos to shuffle',
      'opcoes.nadaExportar': 'The queue is empty',
      'opcoes.exportada': 'Queue exported ({n} videos)',
      'opcoes.importada': '{n} video(s) imported; {ignorados} skipped',
      'opcoes.arquivoInvalido': 'Invalid file: choose a JSON exported by ProQueue',
      'opcoes.erro': 'Could not complete the action',
    },
  };

  const IDIOMAS = Object.freeze(['pt-BR', 'en-US']);
  const temChave = (objeto, chave) => Object.prototype.hasOwnProperty.call(objeto, chave);

  // Português, em qualquer variante (pt, pt-BR, pt-PT, pt_BR), resulta em pt-BR;
  // qualquer outro valor (inclusive vazio ou inválido), em en-US.
  function idiomaDoUsuario(preferencias) {
    const lista = Array.isArray(preferencias) ? preferencias : [preferencias];
    const primeiro = lista.find((item) => typeof item === 'string' && item.trim()) || '';
    return /^pt(?:[-_]|$)/i.test(primeiro.trim()) ? 'pt-BR' : 'en-US';
  }

  function idiomaValido(idioma) {
    return IDIOMAS.includes(idioma) ? idioma : 'en-US';
  }

  // Lista de idiomas preferidos do navegador; funciona na página, no popup e no
  // service worker. Sem navigator (Node), devolve lista vazia.
  function preferenciasDoNavegador() {
    try {
      const nav = escopo.navigator;
      if (!nav) return [];
      if (Array.isArray(nav.languages) && nav.languages.length) return nav.languages;
      return nav.language ? [nav.language] : [];
    } catch {
      return [];
    }
  }

  // Devolve t(chave, parâmetros). Chave ausente no idioma usa en-US; chave
  // inexistente nos dois volta como está (fica visível nos testes). Marcador sem
  // valor continua visível ({n}).
  function criarTradutor(idioma) {
    const principal = DICIONARIOS[idiomaValido(idioma)];
    const reserva = DICIONARIOS['en-US'];
    return function t(chave, parametros) {
      let texto = temChave(principal, chave) ? principal[chave] : temChave(reserva, chave) ? reserva[chave] : String(chave);
      if (parametros && typeof parametros === 'object') {
        texto = texto.replace(/\{(\w+)\}/g, (trecho, nome) => (temChave(parametros, nome) ? String(parametros[nome]) : trecho));
      }
      return texto;
    };
  }

  // Duração legível ("45 s", "1 min 12 s", "2 h 5 min") no idioma do tradutor informado.
  // Valores inválidos ou negativos contam como zero; arredonda para o segundo mais próximo.
  function formatarDuracao(segundos, tradutor) {
    const total = Math.max(0, Math.round(Number.isFinite(segundos) ? segundos : 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return tradutor('tempo.horas', { h, m });
    if (m > 0) return s ? tradutor('tempo.minutos', { m, s }) : tradutor('tempo.minutosExatos', { m });
    return tradutor('tempo.segundos', { s });
  }

  const idioma = idiomaDoUsuario(preferenciasDoNavegador());

  escopo.ProQueueI18n = Object.freeze({
    IDIOMAS,
    DICIONARIOS,
    idiomaDoUsuario,
    idiomaValido,
    preferenciasDoNavegador,
    criarTradutor,
    idioma,
    t: criarTradutor(idioma),
    formatarDuracao,
    duracao: (segundos) => formatarDuracao(segundos, criarTradutor(idioma)),
  });
})(typeof window !== 'undefined' ? window : globalThis);
