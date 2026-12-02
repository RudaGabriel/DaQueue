// Service worker do ProQueue: único responsável por todas as alterações da fila.
//
// Modo anônimo: a extensão roda no modo "spanning" (um único worker para os dois), então a
// fila é mantida por contexto: janelas normais usam storage.local (gravado em disco),
// janelas anônimas usam storage.session (apenas na memória, apagado quando a última
// janela anônima é fechada). As configurações são compartilhadas.

// Textos da interface (pt-BR/en-US) e padrões das configurações: definem ProQueueI18n e ProQueueConfig.
importScripts('ui/i18n.js', 'ui/configuracoes.js');
const { t } = self.ProQueueI18n;

const { normalizar: normalizarConfig, limparAlteracao: cleanSettingsPatch } = self.ProQueueConfig;
const MAX_QUEUE = 1000; // limite de segurança para importações e adições
const ID_RE = /^[\w-]{11}$/;
const YT_ORIGIN = 'https://www.youtube.com';
const FETCH_TIMEOUT_MS = 8000;
const MAX_TEXT = 300; // limite para títulos e canais vindos do DOM da página

// Os content scripts precisam disso para ler a fila anônima em storage.session.
chrome.storage.session
  .setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' })
  .catch((err) => console.warn('[ProQueue] acesso ao storage.session', err));

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanText = (v) => (typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '');

// Um servidor travado nunca pode deixar uma requisição (e quem a aguarda) pendente para sempre.
function fetchWithTimeout(url) {
  return fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
}

function queueArea(incognito) {
  return incognito ? chrome.storage.session : chrome.storage.local;
}

function parseVideoId(url) {
  try {
    const u = new URL(url);
    const id = u.hostname === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
    return ID_RE.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

async function getQueue(incognito) {
  const { queue } = await queueArea(incognito).get('queue');
  // Dados corrompidos ou de outra origem não podem quebrar todos os handlers: mantém apenas os itens bem formados.
  return Array.isArray(queue) ? queue.filter((v) => isObject(v) && ID_RE.test(v.id || '')) : [];
}

// Serializa todo ciclo de leitura e escrita (fila *e* configurações), para que mensagens concorrentes
// não se sobrescrevam. As tarefas nunca devem chamar serialize() por conta própria.
let lock = Promise.resolve();
function serialize(task) {
  const run = lock.then(task);
  lock = run.catch(() => {});
  return run;
}

function mutate(incognito, fn) {
  return serialize(async () => {
    const queue = await getQueue(incognito);
    const result = fn(queue);
    await queueArea(incognito).set({ queue });
    return result;
  });
}

async function fetchMeta(id) {
  try {
    const target = encodeURIComponent(`${YT_ORIGIN}/watch?v=${id}`);
    const res = await fetchWithTimeout(`${YT_ORIGIN}/oembed?format=json&url=${target}`);
    if (!res.ok) return null;
    const json = await res.json();
    return isObject(json) ? json : null;
  } catch {
    return null;
  }
}

// next=true coloca o vídeo no início ("tocar em seguida"); se ele já estiver na fila, é
// movido para o início em vez de duplicado.
async function addVideo(incognito, id, hint, next = false) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return { status: 'invalid' };
  hint = isObject(hint) ? hint : {};
  // "Novos vídeos entram no início" vale para "Adicionar à fila"; "Tocar a seguir" sempre usa o início.
  const atStart = !next && (await getSettings()).addPosition === 'start';
  const existing = await getQueue(incognito);
  const queued = existing.some((v) => v.id === id);
  if (queued && !next) return { status: 'duplicate', length: existing.length };

  const meta = queued ? null : await fetchMeta(id);
  return mutate(incognito, (q) => {
    const i = q.findIndex((v) => v.id === id);
    if (i < 0 && q.length >= MAX_QUEUE) return { status: 'full', length: q.length };
    if (i >= 0) {
      if (!next) return { status: 'duplicate', length: q.length };
      if (i === 0) return { status: 'already-next', length: q.length };
      q.unshift(q.splice(i, 1)[0]);
      return { status: 'moved', length: q.length };
    }
    const item = {
      id,
      title: cleanText(meta?.title) || cleanText(hint.title) || id,
      channel: cleanText(meta?.author_name) || cleanText(hint.channel),
      thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      addedAt: Date.now(),
    };
    if (next || atStart) q.unshift(item);
    else q.push(item);
    return { status: next ? 'added-next' : atStart ? 'added-start' : 'added', length: q.length };
  });
}

function addResultText(res) {
  switch (res?.status) {
    case 'added': return t('fundo.adicionado', { n: res.length });
    case 'added-start': return t('fundo.adicionadoInicio', { n: res.length });
    case 'added-next': return t('fundo.tocaraSeguir');
    case 'full': return t('fundo.filaCheia', { n: res.length });
    case 'moved': return t('fundo.movido');
    case 'already-next': return t('fundo.jaSeguinte');
    case 'duplicate': return t('fundo.duplicado');
    default: return t('fundo.erroAdicionar');
  }
}

// Matiz dominante da miniatura, para os destaques com tom do estilo do YouTube. Feito aqui porque
// o service worker consegue ler os pixels de i.ytimg.com (a permissão de host dispensa o CORS);
// o canvas de um content script ficaria contaminado.
const colorCache = new Map();
const COLOR_CACHE_MAX = 500;

function thumbColor(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (!colorCache.has(id)) {
    if (colorCache.size >= COLOR_CACHE_MAX) colorCache.delete(colorCache.keys().next().value); // mais antigo
    const job = computeThumbColor(id).catch(() => null);
    colorCache.set(id, job);
    // Não guarda falhas (oscilações de rede): a próxima requisição tenta de novo.
    job.then((c) => {
      if (!c && colorCache.get(id) === job) colorCache.delete(id);
    });
  }
  return colorCache.get(id);
}

async function computeThumbColor(id) {
  const res = await fetchWithTimeout(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`);
  if (!res.ok) return null;
  const w = 32, h = 18;
  const bitmap = await createImageBitmap(await res.blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'low' });
  const ctx = new OffscreenCanvas(w, h).getContext('2d');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const { data } = ctx.getImageData(0, 0, w, h);

  // Média circular do matiz, ponderada por saturação² para que cores vivas tenham mais peso.
  let x = 0, y = 0, satSum = 0, count = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (l < 0.08 || l > 0.92 || max === min) continue;
    const d = max - min;
    const s = d / (1 - Math.abs(2 * l - 1));
    const hue =
      max === r ? ((g - b) / d + 6) % 6
      : max === g ? (b - r) / d + 2
      : (r - g) / d + 4;
    const angle = (hue / 6) * 2 * Math.PI;
    x += Math.cos(angle) * s * s;
    y += Math.sin(angle) * s * s;
    satSum += s;
    count++;
  }
  const avgSat = count ? satSum / count : 0;
  if (avgSat < 0.1) return { h: 0, s: 0 }; // miniatura quase em tons de cinza → destaque neutro
  const hueDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { h: Math.round(hueDeg), s: Math.round(Math.min(Math.max(avgSat * 100, 25), 60)) };
}

// ---- Pulo de trechos: consulta ao SponsorBlock ----
// Privacidade: apenas os 4 primeiros caracteres hexadecimais de sha256(videoId) são enviados; o SponsorBlock retorna
// os trechos de todos os vídeos com esse prefixo, e escolhemos os nossos localmente.
// Dados licenciados sob CC BY-NC-SA 4.0: https://sponsor.ajay.app.
const SB_API = 'https://sponsor.ajay.app/api/skipSegments';
const SB_CATEGORIES = ['sponsor', 'selfpromo', 'interaction', 'intro', 'outro', 'preview', 'filler', 'music_offtopic', 'poi_highlight'];
const SEGMENT_TTL = 10 * 60 * 1000;
const SEGMENT_CACHE_MAX = 200;
const segmentCache = new Map(); // id -> { at, segments }
const segmentInflight = new Map(); // id -> Promise (dedupes concurrent lookups)

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Resolve para um array (resposta definitiva, possivelmente vazia) ou null (falha transitória:
// offline, tempo esgotado, 5xx, 429…), para que o chamador saiba que pode tentar de novo.
function getSegments(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) return Promise.resolve([]);
  const hit = segmentCache.get(id);
  if (hit && Date.now() - hit.at < SEGMENT_TTL) return Promise.resolve(hit.segments);
  if (!segmentInflight.has(id)) {
    const job = fetchSegments(id).finally(() => segmentInflight.delete(id));
    segmentInflight.set(id, job);
  }
  return segmentInflight.get(id);
}

async function fetchSegments(id) {
  try {
    const prefix = (await sha256Hex(id)).slice(0, 4);
    const query =
      `categories=${encodeURIComponent(JSON.stringify(SB_CATEGORIES))}` +
      `&actionTypes=${encodeURIComponent(JSON.stringify(['skip', 'poi']))}`;
    const res = await fetchWithTimeout(`${SB_API}/${prefix}?${query}`);
    let segments = [];
    if (res.ok) {
      const body = await res.json();
      const entry = Array.isArray(body) ? body.find((v) => v?.videoID === id) : null;
      segments = (Array.isArray(entry?.segments) ? entry.segments : [])
        .filter((s) => isObject(s) && Array.isArray(s.segment) && s.segment.length === 2)
        .map((s) => ({
          // Única por trecho, mesmo que a API omita o UUID (uma string vazia faria com que
          // uma única escolha de "assistir a este trecho" valesse para todos os trechos sem UUID).
          uuid: typeof s.UUID === 'string' && s.UUID ? s.UUID : `${s.category}:${s.segment[0]}:${s.segment[1]}`,
          category: s.category,
          actionType: s.actionType,
          start: +s.segment[0],
          end: +s.segment[1],
          videoDuration: +s.videoDuration || 0,
        }))
        .filter((s) => Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end >= s.start)
        .sort((a, b) => a.start - b.start);
    } else if (res.status !== 404) {
      return null; // problema no servidor: não guarda em cache, o chamador pode tentar de novo
    }
    if (segmentCache.size >= SEGMENT_CACHE_MAX) segmentCache.delete(segmentCache.keys().next().value);
    segmentCache.set(id, { at: Date.now(), segments });
    return segments;
  } catch {
    return null; // erro de rede / tempo esgotado / JSON inválido
  }
}

// Configurações atuais já validadas (valores inválidos no storage voltam ao padrão).
async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return normalizarConfig(settings);
}

// Embaralhamento de Fisher–Yates com números aleatórios criptográficos (sem viés).
function shuffleInPlace(q) {
  const aleatorios = new Uint32Array(q.length);
  crypto.getRandomValues(aleatorios);
  for (let i = q.length - 1; i > 0; i--) {
    const j = aleatorios[i] % (i + 1);
    [q[i], q[j]] = [q[j], q[i]];
  }
}

// Importação: aceita o arquivo exportado ({ videos: [...] }) ou uma lista simples, com
// itens { id, title, channel } ou só o id. Ignora inválidos e repetidos; adiciona ao fim.
function importItems(incognito, dados) {
  const lista = Array.isArray(dados) ? dados : isObject(dados) && Array.isArray(dados.videos) ? dados.videos : null;
  if (!lista) return Promise.resolve({ status: 'invalid' });
  return mutate(incognito, (q) => {
    const existentes = new Set(q.map((v) => v.id));
    let added = 0;
    let skipped = 0;
    for (const bruto of lista.slice(0, MAX_QUEUE)) {
      const item = typeof bruto === 'string' ? { id: bruto } : isObject(bruto) ? bruto : {};
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!ID_RE.test(id) || existentes.has(id) || q.length >= MAX_QUEUE) {
        skipped++;
        continue;
      }
      existentes.add(id);
      q.push({
        id,
        title: cleanText(item.title) || id,
        channel: cleanText(item.channel),
        thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
        addedAt: Date.now(),
      });
      added++;
    }
    skipped += Math.max(0, lista.length - MAX_QUEUE);
    return { status: 'ok', added, skipped, length: q.length };
  });
}

// "Repetir a fila": o vídeo que sai para tocar volta ao fim da fila.
async function takeFromQueue(incognito, pick) {
  const { repeatQueue } = await getSettings();
  return mutate(incognito, (q) => {
    const i = pick(q);
    if (!Number.isInteger(i) || i < 0 || i >= q.length) return null;
    const [item] = q.splice(i, 1);
    if (repeatQueue) q.push({ ...item, addedAt: Date.now() });
    return item;
  });
}

// Total de tempo economizado pelo pulo de trechos (todas as sessões). Pulos desfeitos chegam
// com valores negativos. Janelas anônimas não gravam nada no disco.
const MAX_SEGUNDOS_POR_REGISTRO = 6 * 3600;
function addSkipStats(m, incognito) {
  if (incognito) return Promise.resolve(null);
  const segundos = Number(m.seconds);
  const trechos = Number(m.count);
  if (!Number.isFinite(segundos) || Math.abs(segundos) > MAX_SEGUNDOS_POR_REGISTRO) return Promise.resolve(null);
  if (!Number.isInteger(trechos) || Math.abs(trechos) > 100) return Promise.resolve(null);
  return serialize(async () => {
    const { stats } = await chrome.storage.local.get('stats');
    const atual = isObject(stats) ? stats : {};
    const proximo = {
      seconds: Math.max(0, (Number.isFinite(atual.seconds) ? atual.seconds : 0) + segundos),
      count: Math.max(0, (Number.isInteger(atual.count) ? atual.count : 0) + trechos),
    };
    await chrome.storage.local.set({ stats: proximo });
    return proximo;
  });
}

function setSettings(patch) {
  return serialize(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    // Normalizar descarta valores corrompidos ou de versões antigas que não existem mais.
    const next = { ...normalizarConfig(settings), ...cleanSettingsPatch(patch) };
    await chrome.storage.local.set({ settings: next });
    return next;
  });
}

// Cada handler recebe (message, incognito); incognito vem da aba do remetente.
const handlers = {
  add: async (m, inc) => {
    const res = await addVideo(inc, m.id, m.hint, !!m.next);
    return { ...res, text: addResultText(res) };
  },
  remove: (m, inc) =>
    mutate(inc, (q) => {
      const i = q.findIndex((v) => v.id === m.id);
      if (i >= 0) q.splice(i, 1);
    }),
  // O id (quando enviado) é determinante: se a fila mudou desde que o remetente
  // calculou `from`, localiza o item arrastado pelo id em vez de mover outro item.
  move: (m, inc) =>
    mutate(inc, (q) => {
      if (!Number.isInteger(m.to)) return;
      let from = m.from;
      if (typeof m.id === 'string' && q[from]?.id !== m.id) from = q.findIndex((v) => v.id === m.id);
      if (!Number.isInteger(from) || from < 0 || from >= q.length) return;
      const [item] = q.splice(from, 1);
      q.splice(Math.max(0, Math.min(m.to, q.length)), 0, item);
    }),
  clear: (_m, inc) => mutate(inc, (q) => void q.splice(0)),
  next: (_m, inc) => takeFromQueue(inc, () => 0),
  take: (m, inc) => takeFromQueue(inc, (q) => q.findIndex((v) => v.id === m.id)),
  shuffle: (_m, inc) => mutate(inc, (q) => (shuffleInPlace(q), q.length)),
  import: (m, inc) => importItems(inc, m.data),
  skipStats: (m, inc) => addSkipStats(m, inc),
  setSettings: (m) => setSettings(m.patch),
  color: (m) => thumbColor(m.id),
  segments: (m) => getSegments(m.id),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // hasOwn: 'constructor', 'toString'… não podem ser resolvidos pela cadeia de protótipos.
  if (!isObject(msg) || typeof msg.type !== 'string' || !Object.hasOwn(handlers, msg.type)) return false;
  const handler = handlers[msg.type];
  // As abas informam o próprio modo; o popup (sem aba) o passa explicitamente.
  const incognito = sender.tab ? !!sender.tab.incognito : !!msg.incognito;
  let result;
  try {
    result = handler(msg, incognito);
  } catch (err) {
    result = Promise.reject(err);
  }
  Promise.resolve(result).then(
    (value) => sendResponse(value === undefined ? null : value),
    (err) => {
      console.warn('[ProQueue]', msg.type, err);
      sendResponse({ error: String(err) });
    }
  );
  return true;
});

// ---- Badge: texto global para janelas normais, substituído por aba nas abas anônimas ----
const badgeText = (queue) => (queue.length ? String(queue.length) : '');

async function updateBadges() {
  const [normal, priv] = await Promise.all([getQueue(false), getQueue(true)]);
  await chrome.action.setBadgeText({ text: badgeText(normal) });
  const tabs = await chrome.tabs.query({});
  for (const aba of tabs) {
    if (aba.incognito) chrome.action.setBadgeText({ tabId: aba.id, text: badgeText(priv) }).catch(() => {});
  }
}

// Agrupa as atualizações: rajadas do storage fariam atualizações sobrepostas rodarem fora de ordem.
let badgeRun = Promise.resolve();
function scheduleBadges() {
  badgeRun = badgeRun.then(updateBadges).catch((err) => console.warn('[ProQueue] contador do ícone', err));
}

chrome.action.setBadgeBackgroundColor({ color: '#cc0000' }).catch(() => {});
scheduleBadges();
chrome.storage.onChanged.addListener((changes, area) => {
  if ((area === 'local' || area === 'session') && changes.queue) scheduleBadges();
});
// Qualquer mudança de status (não só 'complete'): uma aba anônima nova nunca pode mostrar
// nem por um instante a contagem da fila normal.
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!tab?.incognito || !info.status) return;
  try {
    await chrome.action.setBadgeText({ tabId, text: badgeText(await getQueue(true)) });
  } catch {
    /* aba fechada nesse meio tempo */
  }
});

// A fila anônima morre com a sessão anônima (pelo lock, para que uma mutação em
// andamento não a regrave depois).
chrome.windows.onRemoved.addListener(async () => {
  try {
    const windows = await chrome.windows.getAll();
    if (!windows.some((w) => w.incognito)) await mutate(true, (q) => void q.splice(0));
  } catch (err) {
    console.warn('[ProQueue]', err);
  }
});

// ---- Instalação: menus de contexto + configurações padrão ----
// Os menus vêm primeiro e são independentes das configurações: um erro de storage não pode deixar a
// extensão sem os menus até a próxima atualização.
// Cria (ou recria) os menus de contexto; chamada na instalação e a cada início do
// navegador, para refletir uma mudança de idioma.
function criarMenus() {
  const link = { contexts: ['link'], targetUrlPatterns: ['*://www.youtube.com/watch*', '*://youtu.be/*'] };
  const page = { contexts: ['page'], documentUrlPatterns: ['*://www.youtube.com/watch*'] };
  const logError = () => {
    if (chrome.runtime.lastError) console.warn('[ProQueue] menu de contexto', chrome.runtime.lastError.message);
  };
  chrome.contextMenus.removeAll(() => {
    logError();
    chrome.contextMenus.create({ id: 'pq-add-link', title: t('menu.adicionarLink'), ...link }, logError);
    chrome.contextMenus.create({ id: 'pq-next-link', title: t('menu.tocarSeguinteLink'), ...link }, logError);
    chrome.contextMenus.create({ id: 'pq-add-page', title: t('menu.adicionarPagina'), ...page }, logError);
    chrome.contextMenus.create({ id: 'pq-next-page', title: t('menu.tocarSeguintePagina'), ...page }, logError);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  criarMenus();
  setSettings({}).catch((err) => console.warn('[ProQueue] configurações iniciais', err));
});
chrome.runtime.onStartup.addListener(criarMenus);

function notifyTab(tabId, text) {
  if (tabId != null && tabId >= 0) chrome.tabs.sendMessage(tabId, { type: 'toast', text }).catch(() => {});
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const menuId = String(info.menuItemId);
    const url = menuId.endsWith('-link') ? info.linkUrl : info.pageUrl;
    const id = parseVideoId(url);
    if (!id) return;
    const res = await addVideo(!!tab?.incognito, id, {}, menuId.startsWith('pq-next'));
    notifyTab(tab?.id, addResultText(res));
  } catch (err) {
    console.warn('[ProQueue]', err);
    notifyTab(tab?.id, t('fundo.erroAdicionar'));
  }
});

// ---- Atalho de teclado ----
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'play-next') return;
  try {
    tab ??= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
    if (!tab || tab.id == null) return;
    if (tab.url?.startsWith(`${YT_ORIGIN}/`)) {
      try {
        // O content script responde {ok:true}; qualquer outra resposta significa que ele não está lá.
        const ack = await chrome.tabs.sendMessage(tab.id, { type: 'playNext' });
        if (ack?.ok) return;
      } catch {
        // Nenhum content script na aba (ex.: não recarregada após a instalação) — segue pelo fallback.
      }
    }
    const item = await handlers.next(null, !!tab.incognito);
    if (item?.id) await chrome.tabs.create({ windowId: tab.windowId, url: `${YT_ORIGIN}/watch?v=${item.id}` });
  } catch (err) {
    console.warn('[ProQueue] atalho Tocar próximo', err);
  }
});
