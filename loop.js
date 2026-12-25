// Loop A-B no vídeo do YouTube: marca início e fim e repete o trecho.
// Controlado pelo popup (mensagens) e por atalhos na página: [  ]  \
(() => {
  const MIN_LENGTH = 0.2; // segundos
  const loop = { a: null, b: null, on: false };
  let pageKey = null;
  let timer = null;
  let lastPlayed = null;
  let toastEl = null;
  let toastTimer = null;

  function currentKey() {
    return location.pathname + '?' + (new URLSearchParams(location.search).get('v') || '');
  }

  function video() {
    const main = document.querySelector('#movie_player video');
    if (main && location.pathname === '/watch') return main;
    if (lastPlayed && lastPlayed.isConnected) return lastPlayed;
    return main || document.querySelector('video');
  }

  function adPlaying() {
    return !!document.querySelector('#movie_player.ad-showing');
  }

  // Trocar de vídeo descarta o loop do vídeo anterior.
  function syncPage() {
    const key = currentKey();
    if (key === pageKey) return;
    pageKey = key;
    loop.a = loop.b = null;
    loop.on = false;
    schedule();
  }

  function ready() {
    return loop.a !== null && loop.b !== null && loop.b - loop.a >= MIN_LENGTH;
  }

  function schedule() {
    const want = loop.on && ready();
    if (want && !timer) timer = setInterval(tick, 30);
    if (!want && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function tick() {
    syncPage();
    if (!loop.on || !ready() || adPlaying()) return;
    const v = video();
    if (v && v.currentTime >= loop.b) v.currentTime = loop.a;
  }

  function snapshot() {
    syncPage();
    const v = video();
    return {
      hasVideo: !!v,
      a: loop.a,
      b: loop.b,
      on: loop.on,
      time: v ? v.currentTime : 0,
      duration: v && Number.isFinite(v.duration) ? v.duration : 0,
    };
  }

  function act(action, value) {
    syncPage();
    const v = video();
    if (!v) return snapshot();
    const max = Number.isFinite(v.duration) ? v.duration : Infinity;

    switch (action) {
      case 'markA':
        loop.a = v.currentTime;
        if (loop.b !== null && loop.b - loop.a < MIN_LENGTH) loop.b = null;
        if (ready()) loop.on = true;
        break;
      case 'markB':
        loop.b = v.currentTime;
        if (loop.a === null || loop.b - loop.a < MIN_LENGTH) loop.a = 0;
        if (ready()) loop.on = true;
        break;
      case 'nudgeA':
        if (loop.a !== null) {
          const limit = loop.b !== null ? loop.b - MIN_LENGTH : max;
          loop.a = Math.max(0, Math.min(limit, loop.a + value));
          // Volta ao início para ouvir de imediato o novo ponto de entrada.
          if (loop.on && ready()) v.currentTime = loop.a;
        }
        break;
      case 'nudgeB':
        if (loop.b !== null) {
          const floor = (loop.a ?? 0) + MIN_LENGTH;
          loop.b = Math.max(floor, Math.min(max, loop.b + value));
        }
        break;
      case 'toggle':
        loop.on = ready() && (value === undefined ? !loop.on : !!value);
        break;
      case 'clear':
        loop.a = loop.b = null;
        loop.on = false;
        break;
    }
    schedule();
    return snapshot();
  }

  function fmt(t) {
    if (t === null) return '–';
    const m = Math.floor(t / 60);
    const s = (t - m * 60).toFixed(1).padStart(4, '0');
    return `${m}:${s}`;
  }

  function toast(text) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText =
        'position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:2147483647;' +
        'background:rgba(0,0,0,.85);color:#fff;padding:8px 14px;border-radius:8px;' +
        'font:500 14px system-ui,sans-serif;pointer-events:none;transition:opacity .2s';
    }
    if (!toastEl.isConnected) document.documentElement.appendChild(toastEl);
    toastEl.textContent = text;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.style.opacity = '0'), 1500);
  }

  function describe() {
    if (loop.a === null && loop.b === null) return chrome.i18n.getMessage('toastNoLoop');
    return chrome.i18n.getMessage(loop.on ? 'toastLoopOn' : 'toastLoopOff', [fmt(loop.a), fmt(loop.b)]);
  }

  const KEYS = { '[': 'markA', ']': 'markB', '\\': 'toggle' };

  document.addEventListener(
    'keydown',
    (e) => {
      const action = KEYS[e.key];
      if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!video()) return;
      e.preventDefault();
      e.stopPropagation();
      act(action);
      toast(describe());
    },
    true
  );

  document.addEventListener(
    'play',
    (e) => {
      if (e.target instanceof HTMLVideoElement) lastPlayed = e.target;
    },
    true
  );

  // Se o fim do loop coincide com o fim do vídeo, o player para antes do tick.
  document.addEventListener(
    'ended',
    (e) => {
      if (e.target !== video() || !loop.on || !ready() || adPlaying()) return;
      e.target.currentTime = loop.a;
      e.target.play().catch(() => {});
    },
    true
  );

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('loop:')) return;
    const action = msg.type.slice(5);
    sendResponse(action === 'get' ? snapshot() : act(action, msg.value));
  });
})();
