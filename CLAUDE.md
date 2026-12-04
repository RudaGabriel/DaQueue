# Regras do projeto (para o assistente de código)

Projeto: **ProQueue**, extensão do Chrome (Manifest V3, sem etapa de build) com fila de
vídeos persistente e reordenável para o YouTube, opções da fila, pulo de patrocínios e
outros trechos (dados do SponsorBlock) e botão para avançar ao destaque do vídeo.
Derivado do DaQueue, de abhiramkunnath (autor original). Edição, análise e manutenção:
Ruda Gabriel. Repositório: `RudaGabriel/ProQueue` (antes chamado `DaQueue`).

## Ciclo de verificação

Antes de entregar qualquer tarefa:

1. Rode `npm install` (quando necessário) e depois `npm run qualidade`, que executa:
   - `npm run lint`: ESLint em todos os arquivos (inclui `no-shadow`: nenhuma variável
     pode esconder outra, como um parâmetro `t` escondendo a função de tradução `t()`);
   - `npm test`: `testes/verificar-projeto.js` (sintaxe de todos os `.js`, JSON, arquivos
     citados no manifest e no popup, `_locales`, versões) e os testes `testes/*.test.js`;
   - `npm run test:navegador`: carrega a extensão no Chromium com páginas do YouTube
     simuladas, em inglês e em português (`testes/navegador/e2e.js`), e testa o pulo de
     trechos e a aba Pular do popup com um vídeo que toca de verdade
     (`testes/navegador/pular.js`), e as opções da fila, a lista "A seguir" retrátil e a
     contagem antes de avançar (`testes/navegador/opcoes.js`), e uma simulação fiel do
     YouTube (`testes/navegador/youtube.js`: roteador SPA, API do player, reprodução
     automática do YouTube cancelável e hostil, trechos sobrepostos, clique do usuário,
     extensão SponsorBlock presente). Mudou um desses recursos? Acrescente o cenário no
     teste correspondente. O YouTube real bloqueia acessos automatizados a partir de
     servidores, então a simulação é a referência para o comportamento do site.
2. Releia o que mudou e compare, ponto por ponto, com o pedido original.
3. Se algo falhar, corrija a causa (não apenas o sintoma) e verifique novamente.
4. Só entregue quando tudo passar, com um resumo do que foi conferido e do que ficou
   pendente. O que depende do YouTube real (anúncios, layout em tela cheia, dados de
   "mais repetidos") não é coberto pelos testes: diga isso explicitamente.

Não declare sucesso sem ter executado a verificação. A skill `verificar`
(`.claude/skills/verificar/SKILL.md`) reúne estes passos.

## Agentes e delegação de tarefas (regra do dono do repositório)

Divisão do trabalho entre os modelos (Claude):

| Tipo de tarefa | Quem faz |
|---|---|
| Simples e bem definida: buscas, leituras, levantamentos, edições mecânicas, traduções de comentários | **Haiku**, pelo agente `executor` |
| Moderada, que pensa um pouco mas não exige muito: implementar algo bem especificado, CSS/visual, testes, documentação, capturas | **Sonnet**, pelo agente `executor` |
| Exige mais raciocínio: planejamento, arquitetura, concorrência, bugs difíceis, decisões de produto | **o modelo principal** (o da sessão) |
| Revisão de todo trabalho delegado, antes do commit | **o modelo principal** (ou o agente `revisor`, somente leitura) |

- Na dúvida entre o modelo principal e o Sonnet: se a tarefa não exigir muito raciocínio,
  vai para o **Sonnet**.
- O modelo de cada agente é escolhido na chamada (`model: haiku` ou `model: sonnet`).
- Vários agentes podem rodar em paralelo, desde que **cada um edite arquivos
  diferentes**; diga a cada um quais arquivos ele pode tocar.
- O pedido ao agente traz contexto suficiente (arquivos, contrato, o que não pode mudar
  e como verificar); a resposta dele é conferida pelo modelo principal (diff, lint e
  testes) antes de entrar num commit.
- Agentes: `executor` (`.claude/agents/executor.md`) e `revisor`
  (`.claude/agents/revisor.md`).

## Regras gerais

- **Idioma:** o repositório (código, comentários, documentação, commits e PRs) é
  sempre pt-BR. A extensão é bilíngue: a interface tem textos em pt-BR e en-US,
  escolhidos pela primeira preferência de idioma do navegador (português, em qualquer
  variante, resulta em pt-BR; os demais, em en-US). O dicionário fica em `ui/i18n.js`
  e o nome e a descrição do manifest, em `_locales/`. Todo texto novo da interface
  entra nos dois idiomas, com a mesma chave e os mesmos marcadores `{x}`; o teste
  `testes/i18n.test.js` confere isso. O inglês não leva acentos.
- **Código à prova de erros:** antes de entregar, procurar bugs e cenários de erro no
  próprio diff e corrigir: entradas inválidas, storage corrompido, rede caindo ou
  lenta, service worker encerrado, aba fechada no meio, extensão atualizada com abas
  abertas (contexto invalidado), navegação SPA do YouTube, anúncios, transmissões ao
  vivo, cliques repetidos e várias abas ao mesmo tempo.
- **Sem `innerHTML`:** o YouTube aplica Trusted Types. Crie elementos com o helper
  `el()` de `ui/queue-view.js` e use `textContent`.
- **Seletores do YouTube:** ficam centralizados nos objetos `SEL` de cada arquivo; a
  marcação do YouTube muda com frequência.
- **Privacidade:** nenhum dado do usuário sai do navegador, exceto o necessário: o
  oEmbed do YouTube (título do vídeo) e os 4 primeiros caracteres do SHA-256 do id do
  vídeo para o SponsorBlock. Sem telemetria nem servidores próprios.
- **SponsorBlock:** os dados são licenciados como CC BY-NC-SA 4.0; o crédito no popup
  e no README não pode ser removido.
- **Versões e changelog:** toda mudança que o usuário perceba sobe a versão no
  `manifest.json` e no `package.json` (sempre iguais) e ganha uma entrada no topo do
  `CHANGELOG.md`. O `testes/verificar-projeto.js` confere isso.
- **README sempre atualizado:** recurso novo, opção, atalho, permissão ou mudança de
  comportamento atualiza o `README.md` no mesmo PR, explicado de forma clara para quem
  não é técnico.
- **Informações sempre atuais:** a cada mudança, procurar e corrigir no projeto inteiro
  o que ficou desatualizado (README, CHANGELOG, comentários que citem arquivos,
  funções ou comportamentos que não existem mais). Nada pode descrever o sistema como
  ele era antes.
- **Exemplos neutros:** testes e documentação sem nomes de pessoas, canais ou marcas;
  ids de vídeo de teste como `AAAAAAAAAAA`.
- **Ortografia e tom formal:** revisar ortografia, acentuação, pontuação e
  concordância de todo texto tocado (interface, README, CHANGELOG, comentários,
  commits e PRs), em português do Brasil formal, sem gírias.
- **Configurações:** padrões e validação ficam somente em `ui/configuracoes.js` (usado
  pelo service worker, pela página e pelo popup). Configuração nova entra ali, na aba
  Opções (`popup/opcoes.js`), nos dois idiomas e nos testes.
- **Releases:** são automáticas (`.github/workflows/release.yml`), criadas quando uma
  versão nova chega à `main`, com o pacote gerado por `npm run pacote` (somente os
  arquivos de instalação, descobertos pelas referências do manifest). Nunca crie uma
  release manualmente. Antes de subir a versão, escreva a seção dela no `CHANGELOG.md`:
  ela se torna o texto da release.
- **Ícone e capturas:** os desenhos-fonte ficam em `design/icone/` e os PNG são gerados
  com `npm run icones`; não use logotipos nem elementos de marcas de terceiros. Mudou a
  interface? Refaça as capturas com `npm run capturas` (páginas simuladas, dados neutros).
- **Pull requests:** depois de abrir o PR e com a verificação passando, **fazer o
  merge automaticamente** (autorizado pelo dono do repositório). Nunca fazer merge
  com verificação falhando.
