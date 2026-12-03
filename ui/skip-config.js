// Configuração de pulo de trechos compartilhada pelo content script (content/skip.js) e pelo popup.
// Os dados dos trechos vêm do SponsorBlock (https://sponsor.ajay.app), licenciado sob CC BY-NC-SA 4.0.
// Expõe window.ProQueueSkip = { CATEGORIES, HIGHLIGHT, MODES, DEFAULTS, resolve, category }.
(() => {
  'use strict';
  if (window.ProQueueSkip) return;
  const { t } = window.ProQueueI18n; // rótulos e descrições traduzidos (getters: leem o idioma ao usar)

  // As cores correspondem aos padrões do SponsorBlock, para que as marcas sejam familiares aos seus usuários.
  const CATEGORIES = [
    {
      id: 'sponsor',
      get label() { return t('categoria.sponsor.rotulo'); },
      get desc() { return t('categoria.sponsor.desc'); },
      color: '#00d400',
    },
    {
      id: 'selfpromo',
      get label() { return t('categoria.selfpromo.rotulo'); },
      get desc() { return t('categoria.selfpromo.desc'); },
      color: '#ffff00',
    },
    {
      id: 'interaction',
      get label() { return t('categoria.interaction.rotulo'); },
      get desc() { return t('categoria.interaction.desc'); },
      color: '#cc00ff',
    },
    {
      id: 'intro',
      get label() { return t('categoria.intro.rotulo'); },
      get desc() { return t('categoria.intro.desc'); },
      color: '#00ffff',
    },
    {
      id: 'outro',
      get label() { return t('categoria.outro.rotulo'); },
      get desc() { return t('categoria.outro.desc'); },
      color: '#0202ed',
    },
    {
      id: 'preview',
      get label() { return t('categoria.preview.rotulo'); },
      get desc() { return t('categoria.preview.desc'); },
      color: '#008fd6',
    },
    {
      id: 'filler',
      get label() { return t('categoria.filler.rotulo'); },
      get desc() { return t('categoria.filler.desc'); },
      color: '#7300ff',
    },
    {
      id: 'music_offtopic',
      get label() { return t('categoria.music_offtopic.rotulo'); },
      get desc() { return t('categoria.music_offtopic.desc'); },
      color: '#ff9900',
    },
  ];
  const HIGHLIGHT = {
    id: 'poi_highlight',
    get label() { return t('categoria.poi_highlight.rotulo'); },
    color: '#ff1684',
  };

  // auto: pular imediatamente · button: oferecer um botão "Pular" · off: ignorar
  const MODES = ['auto', 'button', 'off'];

  const DEFAULTS = {
    enabled: true,
    jumpAhead: true,
    // Com a extensão SponsorBlock instalada, o ProQueue não pula (evita pulos duplicados),
    // a menos que o usuário escolha "Pular com o ProQueue mesmo assim".
    coexist: false,
    categories: {
      sponsor: 'auto',
      selfpromo: 'button',
      interaction: 'button',
      intro: 'button',
      outro: 'button',
      preview: 'button',
      filler: 'off',
      music_offtopic: 'off',
    },
  };

  // settings.skip é armazenado parcialmente; sempre o leia por meio de resolve().
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  // Qualquer valor malformado ou desconhecido recorre aos padrões.
  function resolve(settings) {
    const s = isObject(settings?.skip) ? settings.skip : {};
    const stored = isObject(s.categories) ? s.categories : {};
    const categories = {};
    for (const id of Object.keys(DEFAULTS.categories)) {
      const m = stored[id];
      categories[id] = typeof m === 'string' && MODES.includes(m) ? m : DEFAULTS.categories[id];
    }
    return {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : DEFAULTS.enabled,
      jumpAhead: typeof s.jumpAhead === 'boolean' ? s.jumpAhead : DEFAULTS.jumpAhead,
      coexist: typeof s.coexist === 'boolean' ? s.coexist : DEFAULTS.coexist,
      categories,
    };
  }

  function category(id) {
    return CATEGORIES.find((c) => c.id === id) || (id === HIGHLIGHT.id ? HIGHLIGHT : null);
  }

  window.ProQueueSkip = { CATEGORIES, HIGHLIGHT, MODES, DEFAULTS, resolve, category };
})();
