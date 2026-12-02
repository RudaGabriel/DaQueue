// ProQueue — testes/pacote.test.js
// Confere o pacote de instalação gerado por ferramentas/gerar-pacote.js.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { gerarPacote, listarArquivosDeInstalacao, crc32 } = require('../ferramentas/gerar-pacote.js');

const RAIZ = path.join(__dirname, '..');

function pastaTemporaria() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'proqueue-pacote-'));
}

// Leitor mínimo: percorre o diretório central e devolve { nome, crc, dados, utf8 }.
function lerZip(buffer) {
  let fim = -1;
  for (let i = buffer.length - 22; i >= 0; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  assert.ok(fim >= 0, 'diretório central não encontrado');
  const total = buffer.readUInt16LE(fim + 10);
  let pos = buffer.readUInt32LE(fim + 16);
  const entradas = [];
  for (let n = 0; n < total; n++) {
    assert.equal(buffer.readUInt32LE(pos), 0x02014b50);
    const flags = buffer.readUInt16LE(pos + 8);
    const metodo = buffer.readUInt16LE(pos + 10);
    const crc = buffer.readUInt32LE(pos + 16);
    const tamComp = buffer.readUInt32LE(pos + 20);
    const tamOrig = buffer.readUInt32LE(pos + 24);
    const tamNome = buffer.readUInt16LE(pos + 28);
    const tamExtra = buffer.readUInt16LE(pos + 30);
    const tamComentario = buffer.readUInt16LE(pos + 32);
    const deslocamento = buffer.readUInt32LE(pos + 42);
    const nome = buffer.toString('utf8', pos + 46, pos + 46 + tamNome);
    assert.equal(buffer.readUInt32LE(deslocamento), 0x04034b50);
    const nomeLocal = buffer.readUInt16LE(deslocamento + 26);
    const extraLocal = buffer.readUInt16LE(deslocamento + 28);
    const inicio = deslocamento + 30 + nomeLocal + extraLocal;
    const comprimido = buffer.subarray(inicio, inicio + tamComp);
    assert.equal(metodo, 8, `${nome}: método deve ser deflate`);
    const dados = zlib.inflateRawSync(comprimido);
    assert.equal(dados.length, tamOrig, `${nome}: tamanho`);
    entradas.push({ nome, crc, dados, utf8: (flags & 0x0800) !== 0 });
    pos += 46 + tamNome + tamExtra + tamComentario;
  }
  return entradas;
}

const PROIBIDOS = [
  'testes/', 'docs/', 'node_modules/', '.claude/', '.github/', 'ferramentas/', 'dist/',
  'README.md', 'CHANGELOG.md', 'CLAUDE.md', 'package.json', 'package-lock.json',
  'eslint.config.mjs', '.gitignore',
];

test('o pacote contém manifest.json na raiz e todos os arquivos referenciados', () => {
  const saida = pastaTemporaria();
  try {
    const r = gerarPacote({ origem: RAIZ, saida });
    const entradas = lerZip(fs.readFileSync(r.destino));
    const nomes = entradas.map((e) => e.nome);
    assert.ok(nomes.includes('manifest.json'));
    assert.ok(nomes.includes('LICENSE'));
    assert.deepEqual(nomes, [...nomes].sort(), 'ordem alfabética');
    assert.equal(path.basename(r.destino), `ProQueue-v${r.versao}.zip`);

    const manifest = JSON.parse(fs.readFileSync(path.join(RAIZ, 'manifest.json'), 'utf8'));
    const esperados = [
      manifest.background.service_worker,
      manifest.action.default_popup,
      ...Object.values(manifest.icons),
      ...Object.values(manifest.action.default_icon),
    ];
    for (const bloco of manifest.content_scripts) esperados.push(...(bloco.js || []), ...(bloco.css || []));
    for (const arquivo of esperados) assert.ok(nomes.includes(arquivo), `faltando: ${arquivo}`);
    assert.ok(nomes.includes('_locales/en/messages.json'));
    assert.ok(nomes.includes('popup/popup.js'), 'script citado no HTML do popup');
    assert.ok(nomes.includes('ui/i18n.js'), 'importScripts do service worker');
    assert.ok(entradas.every((e) => e.utf8), 'flag UTF-8 em todas as entradas');
  } finally {
    fs.rmSync(saida, { recursive: true, force: true });
  }
});

test('o pacote não contém arquivos de desenvolvimento', () => {
  const saida = pastaTemporaria();
  try {
    const r = gerarPacote({ origem: RAIZ, saida });
    const nomes = lerZip(fs.readFileSync(r.destino)).map((e) => e.nome);
    for (const nome of nomes) {
      for (const proibido of PROIBIDOS) {
        const casa = proibido.endsWith('/') ? nome.startsWith(proibido) : nome === proibido;
        assert.ok(!casa, `não deveria estar no pacote: ${nome}`);
      }
    }
  } finally {
    fs.rmSync(saida, { recursive: true, force: true });
  }
});

test('CRC e conteúdo de cada entrada batem com o arquivo original', () => {
  const saida = pastaTemporaria();
  try {
    const r = gerarPacote({ origem: RAIZ, saida });
    for (const e of lerZip(fs.readFileSync(r.destino))) {
      const original = fs.readFileSync(path.join(RAIZ, ...e.nome.split('/')));
      assert.equal(e.crc, crc32(original), `${e.nome}: CRC`);
      assert.ok(e.dados.equals(original), `${e.nome}: conteúdo`);
    }
  } finally {
    fs.rmSync(saida, { recursive: true, force: true });
  }
});

test('dois pacotes seguidos são idênticos byte a byte', () => {
  const a = pastaTemporaria();
  const b = pastaTemporaria();
  try {
    const ra = gerarPacote({ origem: RAIZ, saida: a });
    const rb = gerarPacote({ origem: RAIZ, saida: b });
    assert.ok(fs.readFileSync(ra.destino).equals(fs.readFileSync(rb.destino)));
  } finally {
    fs.rmSync(a, { recursive: true, force: true });
    fs.rmSync(b, { recursive: true, force: true });
  }
});

function criarExtensaoFalsa(manifest, extras = {}) {
  const pasta = pastaTemporaria();
  fs.writeFileSync(path.join(pasta, 'manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(pasta, 'LICENSE'), 'MIT');
  fs.writeFileSync(path.join(pasta, 'package.json'), JSON.stringify({ version: manifest.version }));
  for (const [nome, conteudo] of Object.entries(extras)) {
    fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true });
    fs.writeFileSync(path.join(pasta, nome), conteudo);
  }
  return pasta;
}

test('referência inexistente gera erro', () => {
  const pasta = criarExtensaoFalsa({
    manifest_version: 3, name: 'Falsa', version: '1.0.0',
    content_scripts: [{ matches: ['*://*/*'], js: ['nao-existe.js'] }],
  });
  try {
    assert.throws(() => listarArquivosDeInstalacao(pasta), /nao-existe\.js/);
    assert.throws(() => gerarPacote({ origem: pasta, saida: path.join(pasta, 'dist') }), /nao-existe\.js/);
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true });
  }
});

test('manifest inválido e versões diferentes geram erro', () => {
  const ruim = criarExtensaoFalsa({ manifest_version: 3, name: 'Falsa', version: '1.0.0' });
  try {
    fs.writeFileSync(path.join(ruim, 'manifest.json'), '{ não é json');
    assert.throws(() => listarArquivosDeInstalacao(ruim), /JSON/);
    fs.writeFileSync(path.join(ruim, 'manifest.json'), JSON.stringify({ name: 'Falsa' }));
    assert.throws(() => listarArquivosDeInstalacao(ruim), /version/);
    fs.writeFileSync(path.join(ruim, 'manifest.json'), JSON.stringify({ name: 'Falsa', version: '1.0.0' }));
    fs.writeFileSync(path.join(ruim, 'package.json'), JSON.stringify({ version: '9.9.9' }));
    assert.throws(() => gerarPacote({ origem: ruim, saida: path.join(ruim, 'dist') }), /Versões diferentes/);
  } finally {
    fs.rmSync(ruim, { recursive: true, force: true });
  }
});

test('segue url() dos CSS, referências fora da pasta falham e URLs externas são ignoradas', () => {
  const ok = criarExtensaoFalsa(
    { manifest_version: 3, name: 'Falsa', version: '1.0.0', content_scripts: [{ matches: ['*://*/*'], css: ['a.css'] }] },
    { 'a.css': 'a{background:url("img/x.png")} b{background:url(https://exemplo.invalid/y.png)}', 'img/x.png': 'x' },
  );
  const fora = criarExtensaoFalsa({ manifest_version: 3, name: 'Falsa', version: '1.0.0', icons: { 16: '../fora.png' } });
  try {
    assert.deepEqual(listarArquivosDeInstalacao(ok), ['LICENSE', 'a.css', 'img/x.png', 'manifest.json']);
    assert.throws(() => listarArquivosDeInstalacao(fora), /fora da pasta/);
  } finally {
    fs.rmSync(ok, { recursive: true, force: true });
    fs.rmSync(fora, { recursive: true, force: true });
  }
});
