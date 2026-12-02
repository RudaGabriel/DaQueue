// ProQueue — testes/configuracoes.test.js
// Padrões e validação das configurações gerais (ui/configuracoes.js).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '..', 'ui', 'configuracoes.js'));
const C = globalThis.ProQueueConfig;

test('sem dados (ou com lixo), todas as configurações ficam no padrão', () => {
  for (const entrada of [undefined, null, 42, 'texto', [], [1, 2], {}]) {
    assert.deepEqual(C.normalizar(entrada), { ...C.PADROES }, JSON.stringify(entrada));
  }
});

test('valores válidos são mantidos', () => {
  const cfg = C.normalizar({ autoAdvance: false, advanceDelay: 5, addPosition: 'start', repeatQueue: true, takeover: false, thumbButtons: false, upNextCollapsed: true });
  assert.equal(cfg.autoAdvance, false);
  assert.equal(cfg.advanceDelay, 5);
  assert.equal(cfg.addPosition, 'start');
  assert.equal(cfg.repeatQueue, true);
  assert.equal(cfg.takeover, false);
  assert.equal(cfg.thumbButtons, false);
  assert.equal(cfg.upNextCollapsed, true);
});

test('valores inválidos voltam ao padrão, e chaves desconhecidas são descartadas', () => {
  const cfg = C.normalizar({ autoAdvance: 'sim', advanceDelay: 7, addPosition: 'meio', takeover: 1, desconhecida: true, __proto__: { repeatQueue: true } });
  assert.equal(cfg.autoAdvance, C.PADROES.autoAdvance);
  assert.equal(cfg.advanceDelay, C.PADROES.advanceDelay);
  assert.equal(cfg.addPosition, C.PADROES.addPosition);
  assert.equal(cfg.takeover, C.PADROES.takeover);
  assert.equal(cfg.repeatQueue, C.PADROES.repeatQueue, 'não lê valores do protótipo');
  assert.ok(!('desconhecida' in cfg));
});

test('limparAlteracao mantém só o que foi alterado e é válido', () => {
  assert.deepEqual(C.limparAlteracao({ advanceDelay: 3, addPosition: 'x' }), { advanceDelay: 3 });
  assert.deepEqual(C.limparAlteracao({ skip: { enabled: false } }), { skip: { enabled: false } });
  assert.deepEqual(C.limparAlteracao({ skip: [] }), {});
  assert.deepEqual(C.limparAlteracao(null), {});
});

test('os padrões não podem ser alterados por engano', () => {
  assert.ok(Object.isFrozen(C.PADROES));
  assert.throws(() => {
    'use strict';
    C.PADROES.autoAdvance = false;
  });
});
