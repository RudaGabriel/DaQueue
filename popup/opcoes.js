// ProQueue — popup/opcoes.js
// Aba "Opções" do popup: configurações da fila (reprodução e adição) e ações sobre a
// fila (embaralhar, exportar e importar). As configurações são validadas por
// ui/configuracoes.js e gravadas pelo service worker (mensagem setSettings).
// Expõe window.ProQueueOpcoes = { criar }.
(() => {
  'use strict';
  if (window.ProQueueOpcoes) return;

  const { el } = window.ProQueueUI;

  // Ícones próprios desta aba (traçados no padrão Material, 24×24).
  const ICONES = {
    shuffle:
      'M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z',
    download: 'M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z',
    upload: 'M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z',
  };
  function icon(nome) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'pq-svg');
    const caminho = document.createElementNS(ns, 'path');
    caminho.setAttribute('d', ICONES[nome] || '');
    svg.append(caminho);
    return svg;
  }
  const { t } = window.ProQueueI18n;
  const Config = window.ProQueueConfig;

  const FORMATO_EXPORTACAO = 'proqueue-fila';
  const TAMANHO_MAXIMO_IMPORTACAO = 2 * 1024 * 1024; // 2 MB: muito acima de 1000 vídeos

  // opts: { send(msg), toast(texto), lerFila() → Promise<array>, emAba: boolean }
  function criar({ send, toast, lerFila, emAba }) {
    let cfg = Config.normalizar();
    const atualizadores = [];

    function salvar(alteracao) {
      cfg = { ...cfg, ...alteracao };
      render(cfg);
      send({ type: 'setSettings', patch: alteracao });
    }

    const texto = (rotulo, descricao) =>
      el('div', { class: 'pq-cat-text' }, [
        el('div', { class: 'pq-cat-label', text: rotulo }),
        el('div', { class: 'pq-cat-desc', title: descricao, text: descricao }),
      ]);

    // Linha com chave liga/desliga para uma configuração booleana.
    function chave(nome, rotulo, descricao) {
      const entrada = el('input', { type: 'checkbox', 'aria-label': rotulo });
      entrada.addEventListener('change', () => salvar({ [nome]: entrada.checked }));
      atualizadores.push(() => (entrada.checked = !!cfg[nome]));
      return el('div', { class: 'pq-cat', 'data-opcao': nome }, [
        texto(rotulo, descricao),
        el('label', { class: 'pq-toggle' }, [entrada, el('span', { class: 'pq-switch' })]),
      ]);
    }

    // Linha com controle segmentado para uma configuração de valores fixos.
    function segmentado(nome, rotulo, descricao, opcoes) {
      const botoes = opcoes.map(([valor, rotuloValor]) => {
        const botao = el('button', { type: 'button', 'data-valor': String(valor), text: rotuloValor });
        botao.addEventListener('click', () => salvar({ [nome]: valor }));
        return { botao, valor };
      });
      atualizadores.push(() => {
        for (const { botao, valor } of botoes) botao.setAttribute('aria-pressed', String(cfg[nome] === valor));
      });
      return el('div', { class: 'pq-cat', 'data-opcao': nome }, [
        texto(rotulo, descricao),
        el('div', { class: 'pq-seg-ctl', role: 'radiogroup', 'aria-label': rotulo }, botoes.map((b) => b.botao)),
      ]);
    }

    const secao = (titulo) => el('div', { class: 'pq-opcoes-secao', text: titulo });

    function acao(nomeIcone, rotulo, aoClicar, nome) {
      const botao = el('button', { class: 'pq-pill', type: 'button', 'data-acao': nome }, [icon(nomeIcone), el('span', { text: rotulo })]);
      let ocupado = false;
      botao.addEventListener('click', async () => {
        if (ocupado) return; // cliques repetidos não executam a ação duas vezes
        ocupado = true;
        try {
          await aoClicar();
        } catch (erro) {
          console.warn('[ProQueue] opções', erro);
          toast(t('opcoes.erro'));
        } finally {
          ocupado = false;
        }
      });
      return botao;
    }

    // ---- ações ----

    async function embaralhar() {
      const fila = await lerFila();
      if (fila.length < 2) {
        toast(t('opcoes.poucosVideos'));
        return;
      }
      const resposta = await send({ type: 'shuffle' });
      toast(Number.isInteger(resposta) ? t('opcoes.embaralhada') : t('opcoes.erro'));
    }

    async function exportar() {
      const fila = await lerFila();
      if (!fila.length) {
        toast(t('opcoes.nadaExportar'));
        return;
      }
      const dados = {
        formato: FORMATO_EXPORTACAO,
        versao: 1,
        exportadoEm: new Date().toISOString(),
        videos: fila.map(({ id, title, channel }) => ({ id, title, channel })),
      };
      const data = new Date().toISOString().slice(0, 10);
      const link = el('a', {
        href: `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(dados, null, 2))}`,
        download: `proqueue-fila-${data}.json`,
      });
      document.body.append(link);
      link.click();
      link.remove();
      toast(t('opcoes.exportada', { n: fila.length }));
    }

    // Escolher arquivo dentro do popup faria o Chrome fechá-lo antes da leitura; por isso a
    // importação abre o popup numa guia própria, onde o seletor de arquivos funciona.
    const seletor = el('input', { type: 'file', accept: '.json,application/json', hidden: '' });
    seletor.addEventListener('change', async () => {
      const arquivo = seletor.files?.[0];
      seletor.value = '';
      if (!arquivo) return;
      if (arquivo.size > TAMANHO_MAXIMO_IMPORTACAO) {
        toast(t('opcoes.arquivoInvalido'));
        return;
      }
      let dados;
      try {
        dados = JSON.parse(await arquivo.text());
      } catch {
        toast(t('opcoes.arquivoInvalido'));
        return;
      }
      const resposta = await send({ type: 'import', data: dados });
      if (resposta?.status !== 'ok') toast(t('opcoes.arquivoInvalido'));
      else toast(t('opcoes.importada', { n: resposta.added, ignorados: resposta.skipped }));
    });

    async function importar() {
      if (emAba) {
        seletor.click();
        return;
      }
      await chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html?aba=opcoes&importar=1') });
      window.close();
    }

    // ---- montagem ----

    const cabecalho = el('div', { class: 'pq-header' }, [
      el('div', { class: 'pq-heading' }, [
        el('div', { class: 'pq-title', text: t('opcoes.titulo') }),
        el('div', { class: 'pq-sub', text: t('opcoes.subtitulo') }),
      ]),
    ]);

    const corpo = el('div', { class: 'pq-settings-body pq-opcoes' }, [
      secao(t('opcoes.secaoReproducao')),
      chave('autoAdvance', t('opcoes.avancarRotulo'), t('opcoes.avancarDesc')),
      segmentado('advanceDelay', t('opcoes.contagemRotulo'), t('opcoes.contagemDesc'), [
        [0, t('opcoes.contagemNao')],
        [3, t('opcoes.segundos', { s: 3 })],
        [5, t('opcoes.segundos', { s: 5 })],
      ]),
      chave('repeatQueue', t('opcoes.repetirRotulo'), t('opcoes.repetirDesc')),
      chave('takeover', t('opcoes.assumirRotulo'), t('opcoes.assumirDesc')),
      secao(t('opcoes.secaoAdicionar')),
      segmentado('addPosition', t('opcoes.posicaoRotulo'), t('opcoes.posicaoDesc'), [
        ['end', t('opcoes.posicaoFim')],
        ['start', t('opcoes.posicaoInicio')],
      ]),
      chave('thumbButtons', t('opcoes.miniaturasRotulo'), t('opcoes.miniaturasDesc')),
      secao(t('opcoes.secaoFila')),
      el('div', { class: 'pq-opcoes-acoes' }, [
        acao('shuffle', t('opcoes.embaralhar'), embaralhar, 'embaralhar'),
        acao('download', t('opcoes.exportar'), exportar, 'exportar'),
        acao('upload', t('opcoes.importar'), importar, 'importar'),
      ]),
      el('div', { class: 'pq-opcoes-dica', text: t('opcoes.importarDica') }),
      seletor,
    ]);

    const raiz = el('div', { class: 'pq-settings' }, [cabecalho, corpo]);

    function render(proximo) {
      cfg = Config.normalizar(proximo);
      for (const atualizar of atualizadores) atualizar();
    }
    render(cfg);

    return { el: raiz, render };
  }

  window.ProQueueOpcoes = { criar };
})();
