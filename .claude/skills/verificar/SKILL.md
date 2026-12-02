---
name: verificar
description: Ciclo de verificação obrigatório antes de entregar qualquer tarefa
---

# Verificar antes de entregar

Use esta skill antes de dar qualquer tarefa por concluída.

## Passos

1. Rode `npm install` (quando necessário) e depois `npm run lint` (ESLint; proíbe variáveis
   não definidas e variáveis que escondem outras) e `npm test`: verifica sintaxe, JSON,
   arquivos citados no manifest e no popup, `_locales`, versões e o dicionário de textos.
2. Rode `npm run test:navegador`: carrega a extensão no Chromium, em inglês e em
   português, com páginas do YouTube simuladas, e testa o pulo de trechos com um vídeo
   que toca de verdade.
3. Para conferir tudo de uma vez, rode `npm run qualidade` (lint, testes e navegador).
4. Releia cada arquivo alterado e compare com o pedido original, ponto por ponto.
5. Se algo falhar, corrija a causa (não só o sintoma) e volte ao passo 1.
6. Só entregue quando tudo passar. Inclua um resumo do que foi conferido e do que ficou
   pendente, inclusive o que só pode ser conferido no YouTube real.

## Checagens extras

- Procure erros de sintaxe, variáveis não definidas, caminhos errados e casos de borda
  (vazio, nulo, zero, valor muito grande, storage corrompido).
- Texto novo na interface: existe nos dois idiomas em `ui/i18n.js`, com os mesmos
  marcadores, e o inglês não tem acentos.
- Versão igual no `manifest.json`, no `package.json` e no topo do `CHANGELOG.md`.
- Não declare sucesso sem ter executado a verificação.

## Manutenção

Se um mesmo erro se repetir, atualize esta skill com a verificação que teria evitado o erro.
