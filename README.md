<p align="center">
  <img src="docs/branding/banner.png" alt="ProQueue: uma fila de vídeos persistente e reordenável para o YouTube" width="100%">
</p>

<h1 align="center">
  <img src="docs/branding/icon.svg" alt="" width="40" height="40" align="top">
  ProQueue
</h1>

<p align="center">
  Uma fila de vídeos persistente e reordenável para o YouTube, em forma de extensão do Chrome.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-ff0033" alt="Manifest V3">
  <img src="https://img.shields.io/badge/Chrome-111%2B-4285F4?logo=googlechrome&logoColor=white" alt="Chrome 111+">
  <img src="https://img.shields.io/badge/build-none%20needed-2ea44f" alt="Sem etapa de compilação">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="Licença MIT"></a>
</p>

A fila nativa do YouTube desaparece quando você fecha a guia e existe apenas no miniplayer. O ProQueue oferece uma fila de verdade: ela sobrevive à reinicialização do navegador, fica ao lado do vídeo que você está assistindo e reproduz o próximo vídeo quando o atual termina.

![Painel do ProQueue em uma página de vídeo do YouTube](docs/screenshots/watch-page.png)

## Capturas de tela

| Painel da fila (tema escuro) | Painel da fila (tema claro) |
|---|---|
| ![Painel da fila no tema escuro](docs/screenshots/panel-dark.png) | ![Painel da fila no tema claro](docs/screenshots/panel-light.png) |

**Popup da barra de ferramentas:** gerencie a fila em qualquer guia, com controles de reproduzir/pausar e de avançar para o vídeo atual:

<p align="center">
  <img src="docs/screenshots/popup-in-browser.png" alt="Popup do ProQueue aberto pela barra de ferramentas do Chrome sobre uma página de vídeo do YouTube" width="640">
</p>

**Adicionar à fila** e **Tocar a seguir** (em inglês, *Add to queue* e *Play next*) em qualquer miniatura. Os nomes dos botões se expandem ao passar o mouse:

![Botões Adicionar à fila e Tocar a seguir em uma miniatura](docs/screenshots/thumbnail-buttons.png)

**Pulo de trechos (v2):** os patrocínios são pulados e um cartão mostra a categoria, o tempo economizado e o botão **Desfazer**; os trechos são marcados na barra de progresso e o botão **Avançar** leva você ao destaque do vídeo. Escolha o que pular na aba **Pular** (em inglês, *Skipping*) do popup:

| No player | Configurações de pulo |
|---|---|
| ![Cartão Trecho pulado com a categoria Patrocínio, o tempo economizado e os botões Desfazer e Fechar; marcas coloridas de trechos na barra de progresso e os botões Ir para o destaque e Pular lembrete de interação](docs/screenshots/segment-skip.png) | ![Aba Pular do popup com Auto, Botão e Ignorar para cada categoria](docs/screenshots/skip-settings.png) |

**Opções da fila (v2.2):** contagem antes de avançar, repetição da fila, posição dos novos vídeos, embaralhar, exportar e importar:

| Aba Opções do popup | Contagem antes de avançar |
|---|---|
| ![Aba Opções do popup com as configurações de reprodução, de adição e as ações da fila](docs/screenshots/options.png) | ![Caixa "Próximo da fila em 5 s" sobre o player, com Tocar agora e Cancelar](docs/screenshots/countdown.png) |

## Recursos

- **Adicione de qualquer lugar do YouTube.** Passe o mouse sobre uma miniatura e clique em **Adicionar à fila** ou **Tocar a seguir**. Você também pode usar o menu de contexto (clique com o botão direito) em qualquer link de vídeo ou a opção "Adicionar à fila" do próprio YouTube, que o ProQueue assume.
- **Painel da fila na página do vídeo.** Um painel recolhível fica acima das recomendações e acompanha o estilo e o tema claro/escuro do YouTube. Ele mostra o que está tocando agora e o que vem a seguir.
- **Popup da barra de ferramentas.** Clique no ícone da extensão para ver e gerenciar a fila em qualquer guia. Ele inclui controles de reproduzir/pausar e de avançar para o vídeo que está tocando na guia ativa do YouTube.
- **Arraste para reordenar.** Os cartões se afastam enquanto você arrasta e os números são atualizados em tempo real, de modo que você sempre sabe onde o vídeo ficará.
- **Avanço automático.** Quando um vídeo termina, inclusive quando você pula para o final, o próximo vídeo da fila começa. Para desativar, use a chave **Avançar automaticamente** (em inglês, *Auto-advance*).
- **Assume o "próximo" do YouTube.** Enquanto houver vídeos na fila, o botão ⏭ do player, o atalho `Shift+N` e as teclas de mídia do teclado tocam o próximo vídeo da fila, em vez da recomendação do YouTube. Com a fila vazia, o YouTube funciona normalmente.
- **Persistente.** A fila é salva localmente e sobrevive às reinicializações até que você reproduza, remova ou limpe os vídeos.
- **Compatível com a navegação anônima.** Se você permitir a extensão em janelas anônimas, elas terão uma fila própria e separada, mantida apenas na memória e descartada quando a última janela anônima for fechada.
- **Destaques com a cor da miniatura.** Ao passar o mouse sobre um vídeo da fila, ele é destacado com a cor predominante da miniatura, como o YouTube faz.
- **Pulo de patrocínios e de trechos** *(novidade da v2)*. Os trechos de patrocínio são pulados automaticamente, e um cartão no player informa a categoria e o tempo economizado, com a opção **Desfazer**. A aba **Pular** do popup mostra o total economizado até agora. Introduções, telas finais, lembretes de "curta e inscreva-se" e autopromoção ganham um botão **Pular**, que diz exatamente o que será pulado; trechos sobrepostos ou encostados são pulados juntos, com um só clique ("Pular lembrete de interação e autopromoção"). Marcas coloridas na barra de progresso mostram onde cada trecho está. Cada categoria pode ser configurada como Auto, Botão ou Ignorar.
- **Inglês e português** *(novidade da v2.1)*. A interface acompanha o idioma do navegador: português para qualquer variante (Brasil, Portugal etc.) e inglês para todos os demais.
- **Opções da fila** *(novidade da v2.2)*. Na aba **Opções** do popup: contagem de 3 ou 5 segundos antes de avançar (com **Tocar agora** e **Cancelar** sobre o player), **Repetir a fila** (o vídeo tocado volta ao fim), onde entram os novos vídeos (no fim ou no início), ligar ou desligar o controle do "próximo" do YouTube e os botões nas miniaturas, além de **Embaralhar**, **Exportar** e **Importar** a fila (arquivo JSON).
- **"A seguir" retrátil** *(novidade da v2.2)*. Minimize a lista com um clique no cabeçalho **A seguir**; o próximo vídeo continua indicado e o estado fica salvo. Os botões de ação ficam sempre numa linha só, ocupando toda a largura, e, em espaços estreitos, mostram apenas os ícones.
- **Avançar** *(novidade da v2)*. Como o recurso "Avançar" do YouTube Premium (*Jump ahead*): um botão leva ao destaque do vídeo ou à próxima parte que a maioria das pessoas reassiste.

## Instalação

O ProQueue ainda não está na Chrome Web Store. Instale-o como extensão não empacotada:

1. Baixe o arquivo **ProQueue-vX.Y.Z.zip** da [versão mais recente](https://github.com/RudaGabriel/ProQueue/releases/latest) e descompacte-o. O pacote contém somente os arquivos necessários para a instalação. Ou clone o repositório:
   ```sh
   git clone https://github.com/RudaGabriel/ProQueue.git
   ```
2. Abra `chrome://extensions` no Chrome.
3. Ative o **Modo do desenvolvedor** (canto superior direito).
4. Clique em **Carregar sem compactação** e selecione a pasta descompactada (a que contém o arquivo `manifest.json`).
5. Recarregue as guias do YouTube que já estavam abertas.

Para atualizar, baixe a nova versão (ou execute `git pull`), clique no ícone de recarregar no cartão do ProQueue em `chrome://extensions` e, em seguida, recarregue as guias do YouTube.

É necessário o Chrome 111 ou posterior. Outros navegadores baseados no Chromium, como Edge e Brave, devem funcionar, mas não foram testados.

## Uso

Os nomes dos botões abaixo aparecem em português quando o navegador está em português. Em inglês, são: **Add to queue** (também **Add this video**), **Play next**, **Clear**, **Clear all?**, **Undo**, **Jump to highlight**, **Jump ahead** e a aba **Skipping**.

| Para… | Faça isto |
|---|---|
| Adicionar um vídeo ao final da fila | Passe o mouse sobre a miniatura → **Adicionar à fila**, ou clique com o botão direito no link → **Adicionar ao ProQueue** |
| Fazer um vídeo tocar a seguir | Passe o mouse sobre a miniatura → **Tocar a seguir**, ou clique com o botão direito no link → **Tocar a seguir no ProQueue**. Se ele já estiver na fila, passa para o início. |
| Adicionar o vídeo que você está assistindo | **Adicionar à fila** no painel ou no popup |
| Reproduzir um vídeo específico da fila | Clique nele no painel ou no popup |
| Passar para o próximo vídeo da fila | Botão **Tocar próximo**, o ⏭ do player, `Shift+N`, a tecla de mídia "próxima" ou `Alt+Shift+N` em qualquer guia |
| Reordenar | Arraste um cartão para cima ou para baixo. Pressione `Esc` para cancelar o arrasto. |
| Remover um vídeo | Passe o mouse sobre ele → ✕ e confirme em **Remover?** (o pedido se cancela sozinho em 3 s, com Esc ou com um clique em outro lugar) |
| Limpar tudo | **Limpar** e, depois, **Limpar tudo?** para confirmar |
| Pular um patrocínio ou trecho | Os patrocínios são pulados automaticamente (clique em **Desfazer** para assisti-lo). Para os demais trechos, clique no botão **Pular …** que aparece no player. |
| Assistir a um trecho mesmo assim | Vá você mesmo até ele na barra de progresso: o ProQueue não pula um trecho que você escolheu assistir |
| Ir para a melhor parte | Botão **Ir para o destaque** / **Avançar** no player (aparece junto com os controles) |
| Mudar o que é pulado | Popup da barra de ferramentas → aba **Pular** |
| Ver quanto tempo você economizou | O cartão de cada pulo mostra o tempo daquele trecho e o total no vídeo; a aba **Pular** do popup mostra o total acumulado |
| Minimizar ou restaurar a lista | Clique no cabeçalho **A seguir (N)** no painel ou no popup |
| Esperar alguns segundos antes do próximo vídeo | Aba **Opções** → **Contagem antes de avançar**. No fim do vídeo, use **Tocar agora** ou **Cancelar**. |
| Embaralhar, exportar ou importar a fila | Aba **Opções** → **Embaralhar**, **Exportar** ou **Importar**. A importação abre o popup numa guia própria para você escolher o arquivo. |

Um vídeo é removido da fila assim que começa a ser reproduzido a partir dela. Com **Repetir a fila** ligada, ele volta para o fim da fila.

### Atalhos de teclado

| Atalho | Onde | Ação |
|---|---|---|
| `Shift+N` | Página de vídeo do YouTube | Toca o próximo vídeo da fila (substitui o "próximo" do YouTube) |
| `Alt+Shift+N` | Em qualquer lugar do Chrome | Toca o próximo vídeo da fila na guia atual do YouTube ou em uma nova guia |
| Tecla de mídia "próxima" | Enquanto o YouTube está tocando | Toca o próximo vídeo da fila |

Você pode alterar o atalho `Alt+Shift+N` em `chrome://extensions/shortcuts`.

## Permissões

| Permissão | Por que é necessária |
|---|---|
| `storage` | Salvar a fila e as configurações no seu computador |
| `contextMenus` | As opções **Adicionar ao ProQueue** e **Tocar a seguir no ProQueue** do menu de contexto |
| `www.youtube.com` | Adicionar o painel e os botões às páginas do YouTube e consultar os títulos dos vídeos pelo endpoint público oEmbed do YouTube |
| `i.ytimg.com` | Ler as cores das miniaturas para os destaques coloridos |
| `sponsor.ajay.app` | Consultar no SponsorBlock os horários de patrocínios e de outros trechos |

## Privacidade

O ProQueue não tem servidores, análises de uso nem rastreamento, e não usa sincronização.

- **Onde ficam os seus dados:** a fila permanece no armazenamento local da extensão, no seu navegador. As filas de janelas anônimas ficam apenas na memória.
- **Requisições de rede:** a extensão se comunica com o próprio YouTube, para obter os títulos (`youtube.com/oembed`) e as miniaturas (`i.ytimg.com`) dos vídeos, e com o SponsorBlock (`sponsor.ajay.app`), para obter os horários dos trechos. Todas as requisições são enviadas sem cookies.
- **As consultas ao SponsorBlock são anônimas:** o ProQueue envia apenas os 4 primeiros caracteres de um hash do identificador do vídeo. O SponsorBlock devolve os trechos de todos os vídeos que compartilham esse prefixo e o ProQueue seleciona o correto localmente, de modo que o SponsorBlock nunca sabe qual vídeo você está assistindo. Com o pulo de trechos e o **Avançar** desativados, o ProQueue não faz nenhuma requisição ao SponsorBlock.

## Como funciona

```
background.js        Service worker. It owns every queue change, applied one at a time so they
                     can't collide, plus the toolbar badge, context menu, keyboard shortcut and
                     thumbnail colour extraction.
ui/queue-view.js     The shared queue UI (list, drag-to-reorder, now playing), used by both the
ui/queue-view.css    in-page panel and the popup.
content/content.js   The YouTube-specific parts: thumbnail buttons, mounting the panel,
content/content.css  auto-advance, taking over the ⏭ button and Shift+N, and answering the popup.
content/bridge.js    Runs in the page's own JavaScript context, which it needs to trigger
                     YouTube's in-page navigation, handle media keys, detect when a video ends,
                     and redirect YouTube's native "Add to queue".
content/skip.js      Segment skipping and Jump ahead: skip logic, player buttons, progress-bar marks.
content/skip.css
ui/skip-config.js    Skip categories, colours and defaults, shared with the popup's Skipping tab.
popup/               The toolbar popup (Queue and Skipping tabs).
```

A fila é uma simples lista (array) no `chrome.storage`. Todas as guias abertas do YouTube e o popup monitoram as alterações no armazenamento, e por isso permanecem sincronizados. A interface é construída com métodos do DOM, nunca com `innerHTML`, porque o YouTube exige Trusted Types.

## Limitações conhecidas

- **O YouTube muda seu código com frequência.** Se os botões ou o painel deixarem de aparecer, é provável que os seletores precisem ser atualizados. Todos estão no objeto `SEL`, no início de `content/content.js`, além de alguns em `content/bridge.js`.
- **Somente o site para computador.** `m.youtube.com` e o YouTube Music não são compatíveis.
- **Prévia do botão "próximo".** Ao passar o mouse sobre o ⏭ do player, ainda aparece a sugestão do próprio YouTube, embora o clique toque a sua fila.
- **Listas de reprodução.** Quando você assiste a uma lista de reprodução e a sua fila não está vazia, a fila tem prioridade sobre o próximo vídeo da lista.
- **A cobertura dos trechos depende do SponsorBlock.** Os vídeos populares quase sempre têm trechos registrados; vídeos recém-publicados ou de nicho podem ainda não ter. Qualquer pessoa pode contribuir com trechos pela [extensão SponsorBlock](https://sponsor.ajay.app).
- **Extensão SponsorBlock instalada?** O ProQueue se retira (sem pulos e sem marcas) para que as duas extensões não pulem o mesmo trecho duas vezes, e a aba **Pular** do popup avisa isso. O **Avançar** continua funcionando. Se preferir que o ProQueue pule, ligue **Pular com o ProQueue mesmo assim** nesse aviso (nesse caso, desative os pulos na outra extensão).
- **Botões nas miniaturas e prévias em linha.** Se a prévia em linha do YouTube começar a ser reproduzida sobre uma miniatura, ela pode cobrir os botões do ProQueue. Use, nesse caso, o menu de contexto ou a opção "Adicionar à fila" do próprio YouTube.

## Solução de problemas

- **"O ProQueue foi atualizado. Recarregue esta guia." (em inglês, "ProQueue was updated — reload this tab"):** a extensão foi recarregada ou atualizada enquanto a guia estava aberta. Recarregue a guia.
- **Botões ou painel ausentes após a instalação:** recarregue a guia do YouTube. Os scripts de conteúdo são carregados apenas nas páginas abertas após a instalação.
- **A navegação anônima não mostra nada:** ative **Permitir em modo anônimo** na página de detalhes do ProQueue em `chrome://extensions`.

## Como contribuir

Problemas (issues) e pull requests são bem-vindos. Não há etapa de compilação: basta editar os arquivos e recarregar a extensão para testar.

As verificações automáticas exigem o [Node.js](https://nodejs.org) 20 ou posterior. Execute `npm install` uma vez e, depois, `npm run qualidade`. O comando executa:

- `npm run lint`: o ESLint em todos os arquivos.
- `npm test`: verificações de sintaxe, de `manifest.json`, de `_locales` e de versão, além dos testes de tradução.
- `npm run test:navegador`: carrega a extensão no Chromium com páginas simuladas do YouTube, uma vez em inglês e outra em português, e testa o pulo de trechos, as opções da fila, a lista retrátil e a contagem com um vídeo que toca de verdade. Nada é enviado à internet.

Outros comandos:

- `npm run pacote`: gera em `dist/` o arquivo de instalação `ProQueue-vX.Y.Z.zip`, somente com os arquivos que a extensão usa.
- `npm run icones`: gera os ícones e as imagens de marca a partir dos desenhos em `design/icone/`.
- `npm run capturas`: refaz as capturas de tela de `docs/screenshots/` com páginas simuladas e dados neutros.

**Versões publicadas automaticamente:** quando uma versão nova chega à branch `main` (campo `version` do `manifest.json`), o GitHub Actions confere o projeto (`npm run lint` e `npm test`), gera o pacote e cria a versão (release) com o texto da seção correspondente do `CHANGELOG.md`. Não é preciso criar versões manualmente.

Todos os textos da interface ficam em `ui/i18n.js`, nos dois idiomas, sob a mesma chave. Os testes falham se uma chave estiver ausente em algum dos idiomas. Ao relatar um erro, informe a versão do seu Chrome e a página em que ele ocorreu. O YouTube às vezes testa layouts diferentes em contas diferentes.

## Créditos

Os dados de patrocínios e de trechos vêm do [SponsorBlock](https://sponsor.ajay.app), um projeto colaborativo de Ajay Ramachandran e seus colaboradores. Os dados são licenciados sob a [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). O ProQueue os usa sem modificações e sem fins comerciais. A codificação por cores das categorias de trechos segue os padrões do SponsorBlock.

O ProQueue é derivado do DaQueue, de Abhiram K ([@abhiramkunnath](https://github.com/abhiramkunnath)). O ícone e as imagens de marca do ProQueue são desenhos próprios do projeto, sem elementos de marcas de terceiros (fontes em `design/icone/`).

## Licença

[MIT](LICENSE) © Abhiram K ([@abhiramkunnath](https://github.com/abhiramkunnath))
