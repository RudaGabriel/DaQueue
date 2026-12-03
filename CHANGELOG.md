# Changelog

## 2.5.0

### Adicionado
- **Confirmação ao remover um vídeo da fila:** o primeiro clique no ✕ o transforma em **Remover?** (vermelho); o segundo clique confirma. A confirmação se cancela sozinha em 3 segundos, com Esc, ou com um clique em outro lugar (que, nesse caso, não toca nenhum vídeo). Vale no popup e no painel do YouTube.
- **Animações na fila:** o vídeo removido desliza e some, e os de baixo sobem suavemente (também quando ele sai da fila por ter sido tocado, pela limpeza da fila ou por uma mudança em outra guia); o vídeo adicionado entra com um realce breve. Abrir o popup ou a página não anima a lista. Respeita a preferência do sistema por movimento reduzido.

### Corrigido
- Os botões **Adicionar à fila** e **Tocar a seguir** não aparecem mais nas miniaturas dos capítulos do painel "Neste vídeo" (eram o próprio vídeo atual, num minuto específico), nem no link do próprio vídeo em reprodução.

## 2.4.0

### Corrigido
- **O próximo da fila agora toca mesmo quando a reprodução automática do YouTube é mais rápida.** Antes, se o YouTube navegasse para a escolha dele logo no fim do vídeo, o ProQueue desistia e o vídeo da fila não tocava. Agora, se o vídeo terminou e houve uma navegação sem clique nem tecla sua, o ProQueue toca o próximo da fila; a reprodução automática do YouTube também é cancelada no avanço imediato. Se a navegação do ProQueue for substituída por outra sem a sua interação, ele insiste no vídeo da fila (até 2 vezes, e depois recarrega a página).
- **Um único botão Pular, que diz exatamente o que será pulado.** Trechos que se sobrepõem ou ficam a até 1 segundo um do outro formam um bloco: o botão mostra todos os tipos ("Pular lembrete de interação e autopromoção"), com a cor de cada um, e um clique pula o bloco inteiro. Antes, aparecia só o primeiro tipo e era preciso clicar de novo ao cair dentro do trecho seguinte. Patrocínios encostados também são pulados de uma vez.
- Enquanto o botão **Pular** aparece, o **Avançar** fica oculto, para nunca haver dois botões disputando o mesmo lugar.

### Adicionado
- **Aviso da extensão SponsorBlock** na aba **Pular**: quando ela é detectada no YouTube, o ProQueue explica que deixou os pulos com ela e oferece **Pular com o ProQueue mesmo assim**.
- Popup aberto numa guia (por exemplo, ao importar a fila): conteúdo centralizado num cartão, com o nome do ProQueue acima e fundo com brilho discreto.
- Barras de rolagem finas e arredondadas no popup e no painel, acompanhando o tema.
- Transições e estados de foco uniformes em botões, abas, chaves e itens da lista.

### Alterado
- Na aba **Pular**, o tempo economizado aparece como uma etiqueta integrada ao cabeçalho.

## 2.3.0

### Adicionado
- **Cartão "Trecho pulado"** sobre o player sempre que um trecho é pulado (automaticamente ou pelo botão **Pular**): mostra a categoria com a cor dela, o tempo economizado por aquele pulo e o total economizado no vídeo, com **Desfazer** e **Fechar**. Pulos seguidos viram um único cartão ("2 trechos pulados"). Uma barra indica quando ele vai fechar, e o mouse sobre o cartão pausa a contagem. Aparece também em tela cheia.
- **Tempo economizado até agora** na aba **Pular** do popup, somando todos os pulos (pulos desfeitos são descontados; janelas anônimas não gravam nada).

### Alterado
- Banner e prévia social refeitos no estilo do banner original do projeto: grade sutil, brilho vermelho, nome em duas cores, recursos em destaque e o painel real em perspectiva.

## 2.2.1

### Alterado
- Os botões **Adicionar à fila**, **Tocar próximo** e **Limpar** agora ocupam toda a largura da linha, sem sobrar espaço, e nunca quebram a linha. Em larguras estreitas, mostram só os ícones, em larguras iguais.

## 2.2.0

### Adicionado
- **Novo nome e ícone: ProQueue.** O ícone é um desenho próprio (uma pilha de cartões de vídeo, com o play e as linhas da lista no cartão da frente), sem elementos de marcas de terceiros. As imagens de marca e as capturas de tela foram refeitas.
- **Aba Opções no popup**, com configurações da fila:
  - **Contagem antes de avançar** (3 ou 5 segundos): no fim do vídeo, uma caixa sobre o player mostra o próximo da fila, com **Tocar agora** e **Cancelar**. Também tenta cancelar a reprodução automática do próprio YouTube durante a contagem.
  - **Repetir a fila:** o vídeo tocado volta para o fim da fila.
  - **Novos vídeos entram no fim ou no início** da fila ("Tocar a seguir" continua colocando no início).
  - **Assumir o "próximo" do YouTube** (botão ⏭, Shift+N e teclas de mídia) pode ser desligado.
  - **Botões nas miniaturas** podem ser escondidos.
  - **Embaralhar**, **Exportar** e **Importar** a fila (arquivo JSON; a importação ignora vídeos inválidos e repetidos).
- **"A seguir" retrátil:** um clique no cabeçalho minimiza ou restaura a lista; minimizada, mostra o próximo vídeo. O estado fica salvo.
- **Versões publicadas automaticamente** no GitHub, com um pacote `ProQueue-vX.Y.Z.zip` que contém somente os arquivos necessários para a instalação.

### Alterado
- Os botões **Adicionar à fila**, **Tocar próximo** e **Limpar** ficam sempre numa linha só: espaçamentos menores e, em larguras estreitas, só os ícones (com o nome ao passar o mouse).
- Ícone também no tamanho de 32 px, para telas de alta densidade.
- Limite de segurança de 1000 vídeos na fila.

### Corrigido
- Configurações gravadas com valores inválidos (ou de versões antigas) voltam ao padrão em vez de causar comportamentos inesperados.

## 2.1.1

### Corrigido
- **Buscar para dentro de um trecho volta a impedir o pulo**, como prometido: antes, ao arrastar a barra para dentro de um patrocínio, ele era pulado mesmo assim, porque o navegador avisa a nova posição (`timeupdate`) antes de avisar que a busca terminou (`seeked`). A decisão agora é tomada no início da busca (`seeking`).
- Com o pulo de trechos desligado na chave geral, a marca do destaque continua na barra de progresso enquanto o **Avançar** estiver ligado (os dois recursos são independentes, como mostra a aba Pular do popup).

### Alterado
- Repositório inteiro em português do Brasil: comentários do código, README e CHANGELOG. A interface continua bilíngue.
- Novo teste de navegador do pulo de trechos (`testes/navegador/pular.js`), com um vídeo que toca de verdade: pulo automático, botão Pular, Desfazer, busca do usuário, anúncios, trechos de outra versão do vídeo, Avançar (destaque e mais repetidos), extensão SponsorBlock presente e todas as opções da aba Pular do popup.

## 2.1.0

### Adicionado
- **Inglês e português.** Toda a interface (painel da fila, popup, botões das miniaturas, botões e avisos de pulo, menus de contexto e mensagens) acompanha o idioma do navegador: português para qualquer variante e inglês para os demais. A descrição da extensão em `chrome://extensions` também está traduzida.
- A opção "Adicionar à fila" do próprio YouTube também passa a ser assumida quando o YouTube está em português, mesmo nos casos em que seus dados não podem ser lidos.
- Verificações automáticas para quem contribui: `npm run qualidade` executa o ESLint, as verificações do projeto, os testes de tradução e um teste de ponta a ponta no navegador nos dois idiomas.

### Corrigido
- Com a extensão SponsorBlock instalada, o **Avançar** (*Jump ahead*) volta a funcionar, como está documentado (apenas o pulo de trechos e as marcas na barra de progresso se retiram). A versão 2.0.2 também o havia ocultado.
- Os menus de contexto são recriados na inicialização do navegador e, assim, acompanham uma mudança do idioma do navegador.

## 2.0.2

### Corrigido
- **A fila não se esvazia mais com entradas repetidas.** Manter pressionado o `Shift+N` ou clicar duas vezes no botão de próximo do player, no **Tocar próximo** do painel ou no do popup retirava vários vídeos da fila e reproduzia apenas o último. Agora cada ação reproduz exatamente um vídeo.
- **A sua própria navegação prevalece.** A alternativa de 3 segundos ("SPA navigation failed", falha na navegação da página) podia levar você de volta ao vídeo da fila depois de você ter clicado em outro. Agora ela só é acionada se nada tiver navegado.
- **Após atualizar o DaQueue**, as guias do YouTube que já estavam abertas não assumem mais indevidamente o botão de próximo, o `Shift+N` e as teclas de mídia (que deixavam de funcionar até a página ser recarregada). Elas devolvem o controle ao YouTube e exibem "Recarregue esta guia".
- **Avanço automático e anúncios:** o fim de um anúncio no início ou no meio do vídeo não avança mais a fila, e um anúncio no final não cancela mais o avanço. Ir até o final com a repetição ativada, ou em uma transmissão ao vivo, também não avança mais.
- **Configurações alteradas ao mesmo tempo** (no painel e no popup) não se perdem mais.
- **Reordenar** enquanto outra guia altera a fila não move mais o vídeo errado.
- **Pulo de trechos:** sem pulos e avisos repetidos enquanto a busca de um pulo se conclui; ir você mesmo até um trecho é sempre respeitado; o **Desfazer** funciona com trechos sobrepostos; as consultas ao SponsorBlock têm limite de tempo e são repetidas após problemas de rede; as marcas não são desenhadas sobre os anúncios; o pulo de trechos e o **Avançar** se retiram mesmo quando a extensão SponsorBlock é carregada tardiamente; os dados de "mais reprisados" são consultados mais algumas vezes.
- Os avisos ficam visíveis em tela cheia.
- O arrasto para reordenar não pode mais travar (alt-tab ou menu de contexto durante o arrasto), e os arrastos por toque na alça não são mais cancelados.
- Os menus de contexto são sempre criados na instalação, mesmo que o salvamento das configurações padrão falhe.

### Alterado
- As requisições de rede (informações do vídeo, cor da miniatura, SponsorBlock) expiram após 8 segundos.
- A fila e as configurações armazenadas são validadas na leitura; valores malformados voltam aos padrões.

## 2.0.1

### Corrigido
- Em tela cheia, os botões **Avançar** / **Pular** sobrepunham a linha de curtir, não curtir, comentar e compartilhar do YouTube. Agora eles (e o aviso "Pulado") ficam acima das sobreposições do próprio YouTube nos cantos inferiores, seja qual for o conteúdo exibido.

### Alterado
- As abas do popup foram redesenhadas no estilo das abas de canal do YouTube: abas de texto com um sublinhado que desliza até a aba selecionada.
- A troca entre **Fila** e **Pular** desliza e faz uma transição suave, e a altura do popup se anima com fluidez entre as duas.
- O popup se ajusta ao conteúdo (compacto quando a fila está vazia), até 580 px; acima disso, apenas a lista da fila rola.
- Sem oscilação de largura ao trocar de aba: o espaço da barra de rolagem fica sempre reservado.
- A aba Pular ficou mais compacta e cabe sem rolagem; as descrições longas foram encurtadas, com o texto completo ao passar o mouse.
- O popup volta a abrir na última aba usada.

## 2.0.0

### Adicionado
- **Pulo de patrocínios e de trechos** com dados do [SponsorBlock](https://sponsor.ajay.app).
  - Os trechos de patrocínio são pulados automaticamente por padrão, com um aviso de **Desfazer** no player.
  - Autopromoção, lembretes de interação, introduções, telas finais e prévias exibem um botão **Pular**.
  - Trechos de enrolação e partes sem música ficam desativados por padrão.
  - Cada categoria pode ser configurada como Auto, Botão ou Ignorar na nova aba **Pular** do popup.
  - Marcas coloridas dos trechos na barra de progresso.
  - Ir você mesmo até um trecho significa que ele não será pulado.
  - Trechos registrados em uma versão diferente de um vídeo (duração diferente em mais de 3 s) são ignorados.
  - O pulo de trechos é desativado automaticamente quando a extensão SponsorBlock está instalada.
- **Avançar** (*Jump ahead*): um botão no player que leva ao destaque do SponsorBlock ou ao próximo pico de "mais reprisados" do mapa de calor do YouTube.
- O popup agora tem as abas **Fila** e **Pular**.

### Privacidade
- As consultas ao SponsorBlock enviam apenas um prefixo de 4 caracteres do hash do identificador do vídeo, nunca o identificador em si.

### Alterado
- Os pulos usam a API do próprio player do YouTube, em vez do elemento `<video>`, o que evita travamentos na reprodução.

## 1.0.0

Versão inicial: fila persistente e reordenável para o YouTube, com painel na página, popup da barra de ferramentas, arrasto para reordenar, avanço automático e controle do botão de próximo do YouTube, do `Shift+N`, das teclas de mídia e da opção nativa "Adicionar à fila".
