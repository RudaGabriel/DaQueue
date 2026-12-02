#!/usr/bin/env node
// ProQueue — ferramentas/gerar-pacote.js
// Gera o ZIP de instalação da extensão (dist/ProQueue-v<versão>.zip) contendo SOMENTE
// os arquivos necessários para instalá-la. Os arquivos são descobertos seguindo as
// referências do manifest.json (não há lista fixa) e o ZIP é escrito em Node puro,
// de forma determinística: o mesmo código gera sempre o mesmo ZIP.
//
// Uso: node ferramentas/gerar-pacote.js [--saida <pasta>] [--origem <pasta>]
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// Data e hora fixas gravadas no ZIP (formato MS-DOS): 01/01/2000 00:00:00.
const DOS_DATA = ((2000 - 1980) << 9) | (1 << 5) | 1;
const DOS_HORA = 0;

class ErroPacote extends Error {}

function falhar(mensagem) {
  throw new ErroPacote(mensagem);
}

// ---------------------------------------------------------------------------
// Leitura de arquivos e caminhos
// ---------------------------------------------------------------------------

function lerJson(caminho, rotulo) {
  let texto;
  try {
    texto = fs.readFileSync(caminho, 'utf8');
  } catch (erro) {
    return falhar(`Não foi possível ler ${rotulo}: ${erro.message}`);
  }
  if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1);
  try {
    return JSON.parse(texto);
  } catch (erro) {
    return falhar(`${rotulo} não é um JSON válido: ${erro.message}`);
  }
}

// Referências externas (http:, data:, //, #...) não são arquivos da extensão.
function ehReferenciaExterna(ref) {
  return /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
}

// Converte uma referência em caminho relativo à origem (separador "/"). Referências
// que começam com "/" são relativas à raiz da extensão. Falha se sair da origem.
function resolver(baseRelativa, ref, contexto) {
  let limpa = String(ref).split('#')[0].split('?')[0];
  try {
    limpa = decodeURI(limpa);
  } catch {
    // Mantém o texto original se a codificação for inválida.
  }
  if (!limpa) falhar(`Referência vazia em ${contexto}.`);
  const juntada = limpa.startsWith('/')
    ? path.posix.normalize(limpa.slice(1))
    : path.posix.normalize(path.posix.join(baseRelativa, limpa));
  if (juntada === '..' || juntada.startsWith('../') || path.posix.isAbsolute(juntada)) {
    falhar(`Referência fora da pasta da extensão em ${contexto}: "${ref}".`);
  }
  return juntada;
}

function caminhoReal(origem, relativo) {
  return path.join(origem, ...relativo.split('/'));
}

function listarPasta(origem, relativo, destino) {
  const entradas = fs.readdirSync(caminhoReal(origem, relativo), { withFileTypes: true });
  for (const entrada of entradas) {
    const filho = `${relativo}/${entrada.name}`;
    if (entrada.isDirectory()) listarPasta(origem, filho, destino);
    else if (entrada.isFile()) destino.add(filho);
  }
}

// ---------------------------------------------------------------------------
// Descoberta dos arquivos de instalação
// ---------------------------------------------------------------------------

function textoDe(caminho, rotulo) {
  try {
    return fs.readFileSync(caminho, 'utf8');
  } catch (erro) {
    return falhar(`Não foi possível ler ${rotulo}: ${erro.message}`);
  }
}

// Valores de atributos HTML (src/href) de <script> e <link>.
function referenciasDoHtml(html) {
  const refs = [];
  const tags = html.match(/<(script|link)\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const nome = tag.slice(1).match(/^[a-z]+/i)[0].toLowerCase();
    const atributo = nome === 'script' ? 'src' : 'href';
    const m = tag.match(new RegExp(`\\s${atributo}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
    if (m) refs.push(m[1] ?? m[2] ?? m[3]);
  }
  return refs;
}

// Argumentos de url(...) em um CSS, sem comentários.
function referenciasDoCss(css) {
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const refs = [];
  const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi;
  let m;
  while ((m = re.exec(semComentarios)) !== null) refs.push((m[1] ?? m[2] ?? m[3] ?? '').trim());
  return refs.filter(Boolean);
}

// Argumentos literais de importScripts('...') em um service worker.
function referenciasDoImportScripts(js) {
  const refs = [];
  const re = /importScripts\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(js)) !== null) {
    const literais = m[1].match(/(["'])(.*?)\1/g) || [];
    for (const literal of literais) refs.push(literal.slice(1, -1));
  }
  return refs;
}

function listarArquivosDeInstalacao(origem) {
  const raiz = path.resolve(origem);
  const arquivos = new Set();

  function exigir(relativo, contexto) {
    let estado;
    try {
      estado = fs.statSync(caminhoReal(raiz, relativo));
    } catch {
      return falhar(`Arquivo inexistente: "${relativo}" (citado em ${contexto}).`);
    }
    if (!estado.isFile()) falhar(`"${relativo}" (citado em ${contexto}) não é um arquivo.`);
    arquivos.add(relativo);
  }

  const caminhoManifest = path.join(raiz, 'manifest.json');
  if (!fs.existsSync(caminhoManifest)) falhar(`manifest.json não encontrado em ${raiz}.`);
  const manifest = lerJson(caminhoManifest, 'manifest.json');
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    falhar('manifest.json inválido: a raiz deve ser um objeto.');
  }
  if (typeof manifest.version !== 'string' || !/^\d+(\.\d+){0,3}$/.test(manifest.version)) {
    falhar(`manifest.json inválido: "version" ausente ou malformada (${JSON.stringify(manifest.version)}).`);
  }
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) {
    falhar('manifest.json inválido: "name" ausente.');
  }
  arquivos.add('manifest.json');

  // Licença: a MIT exige acompanhar as cópias.
  exigir('LICENSE', 'exigência da licença MIT');

  // Service worker e importScripts.
  const sw = manifest.background && manifest.background.service_worker;
  if (sw !== undefined) {
    if (typeof sw !== 'string') falhar('manifest.json inválido: "background.service_worker" deve ser texto.');
    const arquivoSw = resolver('', sw, 'background.service_worker');
    exigir(arquivoSw, 'background.service_worker');
    const baseSw = path.posix.dirname(arquivoSw);
    for (const ref of referenciasDoImportScripts(textoDe(caminhoReal(raiz, arquivoSw), arquivoSw))) {
      if (ehReferenciaExterna(ref)) continue;
      exigir(resolver(baseSw === '.' ? '' : baseSw, ref, `importScripts em ${arquivoSw}`), `importScripts em ${arquivoSw}`);
    }
  }

  // Páginas de extensão e roteiros de conteúdo.
  if (manifest.content_scripts !== undefined && !Array.isArray(manifest.content_scripts)) {
    falhar('manifest.json inválido: "content_scripts" deve ser uma lista.');
  }
  for (const [i, bloco] of (manifest.content_scripts || []).entries()) {
    for (const chave of ['js', 'css']) {
      if (bloco[chave] === undefined) continue;
      if (!Array.isArray(bloco[chave])) falhar(`manifest.json inválido: content_scripts[${i}].${chave} deve ser uma lista.`);
      for (const ref of bloco[chave]) {
        exigir(resolver('', ref, `content_scripts[${i}].${chave}`), `content_scripts[${i}].${chave}`);
      }
    }
  }

  // Popup e seus recursos.
  const acao = manifest.action || manifest.browser_action || manifest.page_action;
  if (acao && acao.default_popup !== undefined) {
    const popup = resolver('', acao.default_popup, 'action.default_popup');
    exigir(popup, 'action.default_popup');
    const basePopup = path.posix.dirname(popup) === '.' ? '' : path.posix.dirname(popup);
    for (const ref of referenciasDoHtml(textoDe(caminhoReal(raiz, popup), popup))) {
      if (ehReferenciaExterna(ref)) continue;
      exigir(resolver(basePopup, ref, popup), popup);
    }
  }

  // Ícones.
  function coletarIcones(valor, contexto) {
    if (valor === undefined) return;
    if (typeof valor === 'string') exigir(resolver('', valor, contexto), contexto);
    else if (valor && typeof valor === 'object') {
      for (const ref of Object.values(valor)) {
        if (typeof ref !== 'string') falhar(`manifest.json inválido: ${contexto} contém valor que não é texto.`);
        exigir(resolver('', ref, contexto), contexto);
      }
    } else falhar(`manifest.json inválido: ${contexto}.`);
  }
  coletarIcones(manifest.icons, 'icons');
  if (acao) coletarIcones(acao.default_icon, 'action.default_icon');

  // Traduções.
  if (manifest.default_locale !== undefined) {
    const pasta = '_locales';
    let estado = null;
    try {
      estado = fs.statSync(caminhoReal(raiz, pasta));
    } catch {
      estado = null;
    }
    if (!estado || !estado.isDirectory()) falhar('"default_locale" definido, mas a pasta _locales não existe.');
    exigir(`${pasta}/${manifest.default_locale}/messages.json`, 'default_locale');
    listarPasta(raiz, pasta, arquivos);
  }

  // Recursos acessíveis pela web (MV3: lista de objetos; MV2: lista de textos).
  if (manifest.web_accessible_resources !== undefined) {
    if (!Array.isArray(manifest.web_accessible_resources)) {
      falhar('manifest.json inválido: "web_accessible_resources" deve ser uma lista.');
    }
    for (const item of manifest.web_accessible_resources) {
      const padroes = typeof item === 'string' ? [item] : (item && item.resources) || [];
      for (const padrao of padroes) {
        if (typeof padrao !== 'string') falhar('manifest.json inválido: web_accessible_resources com item que não é texto.');
        if (/[*?]/.test(padrao)) {
          // Padrão com curinga: inclui os arquivos existentes que o casam.
          const relativo = resolver('', padrao.replace(/[*?].*$/, 'x'), 'web_accessible_resources');
          const pasta = path.posix.dirname(relativo) === '.' ? '' : path.posix.dirname(relativo);
          const todos = new Set();
          if (pasta) {
            try {
              listarPasta(raiz, pasta, todos);
            } catch {
              falhar(`web_accessible_resources: pasta inexistente para "${padrao}".`);
            }
          } else {
            for (const e of fs.readdirSync(raiz, { withFileTypes: true })) if (e.isFile()) todos.add(e.name);
          }
          const sem = padrao.replace(/^\//, '');
          const re = new RegExp(
            `^${sem.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`,
          );
          const casados = [...todos].filter((a) => re.test(a));
          if (!casados.length) falhar(`web_accessible_resources: nenhum arquivo casa com "${padrao}".`);
          casados.forEach((a) => arquivos.add(a));
        } else {
          exigir(resolver('', padrao, 'web_accessible_resources'), 'web_accessible_resources');
        }
      }
    }
  }

  // url(...) relativos dentro dos CSS incluídos (inclusive os descobertos agora).
  const analisados = new Set();
  let pendente = true;
  while (pendente) {
    pendente = false;
    for (const arquivo of [...arquivos]) {
      if (!arquivo.toLowerCase().endsWith('.css') || analisados.has(arquivo)) continue;
      analisados.add(arquivo);
      pendente = true;
      const base = path.posix.dirname(arquivo) === '.' ? '' : path.posix.dirname(arquivo);
      for (const ref of referenciasDoCss(textoDe(caminhoReal(raiz, arquivo), arquivo))) {
        if (ehReferenciaExterna(ref)) continue;
        exigir(resolver(base, ref, arquivo), arquivo);
      }
    }
  }

  return [...arquivos].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Gerador de ZIP mínimo e determinístico
// ---------------------------------------------------------------------------

const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) c = TABELA_CRC[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// entradas: [{ nome: 'pasta/arquivo', dados: Buffer }]. A ordem informada é mantida.
function gerarZip(entradas) {
  if (entradas.length > 0xffff) falhar('Arquivos demais para um ZIP simples.');
  const partes = [];
  const central = [];
  let deslocamento = 0;

  for (const { nome, dados } of entradas) {
    const nomeBuf = Buffer.from(nome, 'utf8');
    if (nomeBuf.length > 0xffff) falhar(`Nome longo demais: ${nome}`);
    if (dados.length > 0x7fffffff) falhar(`Arquivo grande demais: ${nome}`);
    const comprimido = zlib.deflateRawSync(dados, { level: 9 });
    const crc = crc32(dados);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // versão necessária
    local.writeUInt16LE(0x0800, 6); // bit 11: nomes em UTF-8
    local.writeUInt16LE(8, 8); // método: deflate
    local.writeUInt16LE(DOS_HORA, 10);
    local.writeUInt16LE(DOS_DATA, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    local.writeUInt16LE(0, 28);
    partes.push(local, nomeBuf, comprimido);

    const cab = Buffer.alloc(46);
    cab.writeUInt32LE(0x02014b50, 0);
    cab.writeUInt16LE((3 << 8) | 20, 4); // criado em Unix, versão 2.0
    cab.writeUInt16LE(20, 6);
    cab.writeUInt16LE(0x0800, 8);
    cab.writeUInt16LE(8, 10);
    cab.writeUInt16LE(DOS_HORA, 12);
    cab.writeUInt16LE(DOS_DATA, 14);
    cab.writeUInt32LE(crc, 16);
    cab.writeUInt32LE(comprimido.length, 20);
    cab.writeUInt32LE(dados.length, 24);
    cab.writeUInt16LE(nomeBuf.length, 28);
    cab.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // permissões rw-r--r--
    cab.writeUInt32LE(deslocamento, 42);
    central.push(cab, nomeBuf);

    deslocamento += local.length + nomeBuf.length + comprimido.length;
  }

  const diretorio = Buffer.concat(central);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(deslocamento, 16);
  return Buffer.concat([...partes, diretorio, fim]);
}

// ---------------------------------------------------------------------------
// Geração do pacote
// ---------------------------------------------------------------------------

function gerarPacote({ origem, saida }) {
  const raiz = path.resolve(origem);
  const arquivos = listarArquivosDeInstalacao(raiz);
  const manifest = lerJson(path.join(raiz, 'manifest.json'), 'manifest.json');
  const caminhoPackage = path.join(raiz, 'package.json');
  if (!fs.existsSync(caminhoPackage)) falhar(`package.json não encontrado em ${raiz}.`);
  const pacote = lerJson(caminhoPackage, 'package.json');
  if (pacote.version !== manifest.version) {
    falhar(`Versões diferentes: manifest.json (${manifest.version}) e package.json (${pacote.version}).`);
  }

  const entradas = arquivos.map((nome) => ({ nome, dados: fs.readFileSync(caminhoReal(raiz, nome)) }));
  const zip = gerarZip(entradas);
  const pastaSaida = path.resolve(saida);
  fs.mkdirSync(pastaSaida, { recursive: true });
  const destino = path.join(pastaSaida, `ProQueue-v${manifest.version}.zip`);
  const temporario = `${destino}.tmp`;
  fs.writeFileSync(temporario, zip);
  fs.renameSync(temporario, destino);
  return { destino, arquivos, entradas, tamanho: zip.length, versao: manifest.version };
}

function lerArgumentos(argv) {
  const opcoes = { saida: 'dist', origem: path.join(__dirname, '..') };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--saida' || arg === '--origem') {
      const valor = argv[++i];
      if (!valor || valor.startsWith('--')) falhar(`A opção ${arg} exige um valor.`);
      opcoes[arg.slice(2)] = valor;
    } else {
      falhar(`Opção desconhecida: ${arg}\nUso: node ferramentas/gerar-pacote.js [--saida <pasta>] [--origem <pasta>]`);
    }
  }
  return opcoes;
}

function principal() {
  try {
    const opcoes = lerArgumentos(process.argv.slice(2));
    const r = gerarPacote(opcoes);
    console.log(`Arquivos no pacote (${r.arquivos.length}):`);
    for (const e of r.entradas) console.log(`  ${e.nome} (${e.dados.length} bytes)`);
    console.log(`\nPacote gerado: ${r.destino}`);
    console.log(`Tamanho: ${r.tamanho} bytes (${(r.tamanho / 1024).toFixed(1)} KiB)`);
  } catch (erro) {
    console.error(`Erro: ${erro instanceof ErroPacote ? erro.message : erro.stack || erro}`);
    process.exit(1);
  }
}

if (require.main === module) principal();

module.exports = { listarArquivosDeInstalacao, gerarZip, gerarPacote, crc32, ErroPacote };
