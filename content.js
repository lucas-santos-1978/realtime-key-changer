// Liga o áudio dos <video> da página a um pitch shifter via Web Audio e,
// opcionalmente, a um detector de acordes que escreve o resultado na tela.
(() => {
  const settings = { semitones: 0, cents: 0, enabled: true, chords: false };

  let ctx = null;
  let outNode = null; // ponto único de saída: vai para as caixas e para o analisador
  let shiftNode = null; // AudioWorkletNode ou ScriptProcessorNode
  let nodeReady = null; // Promise da criação do nó
  let routedThroughShifter = null;
  const sources = new Map(); // HTMLMediaElement -> MediaElementAudioSourceNode
  const pending = new Set(); // vídeos esperando o AudioContext ficar ativo

  function ratio() {
    if (!settings.enabled) return 1;
    return Math.pow(2, (settings.semitones + settings.cents / 100) / 12);
  }

  // O áudio só é interceptado quando alguma função precisa dele.
  function needsAudio() {
    return ratio() !== 1 || settings.chords;
  }

  function ensureContext() {
    if (ctx) return ctx;
    ctx = new AudioContext();
    outNode = ctx.createGain();
    outNode.connect(ctx.destination);
    ctx.addEventListener('statechange', update);
    return ctx;
  }

  function tryResume() {
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  function createNode() {
    if (nodeReady) return nodeReady;
    nodeReady = ctx.audioWorklet
      .addModule(chrome.runtime.getURL('shifter.js'))
      .then(
        () =>
          new AudioWorkletNode(ctx, 'pitch-shifter', {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
          })
      )
      .catch((err) => {
        // Se a página bloquear o worklet, processa na thread principal.
        console.warn('[Realtime Key Changer] AudioWorklet indisponível, usando fallback:', err);
        return createScriptProcessor();
      })
      .then((node) => {
        shiftNode = node;
        node.connect(outNode);
        update();
      });
    return nodeReady;
  }

  function createScriptProcessor() {
    const BLOCK = 128;
    const shifter = new PitchShifter();
    const node = ctx.createScriptProcessor(1024, 2, 2);
    node.onaudioprocess = (e) => {
      const inL = e.inputBuffer.getChannelData(0);
      const inR = e.inputBuffer.getChannelData(1);
      const outL = e.outputBuffer.getChannelData(0);
      const outR = e.outputBuffer.getChannelData(1);
      for (let i = 0; i < inL.length; i += BLOCK) {
        shifter.process(
          inL.subarray(i, i + BLOCK),
          inR.subarray(i, i + BLOCK),
          outL.subarray(i, i + BLOCK),
          outR.subarray(i, i + BLOCK),
          BLOCK
        );
      }
    };
    node.port = { postMessage: (m) => shifter.setRatio(m.ratio) };
    return node;
  }

  function route(useShifter) {
    if (routedThroughShifter === useShifter) return;
    for (const src of sources.values()) connect(src, useShifter);
    routedThroughShifter = useShifter;
  }

  function connect(src, useShifter) {
    src.disconnect();
    src.connect(useShifter ? shiftNode : outNode);
  }

  function update() {
    if (!settings.chords) stopChords();

    const r = ratio();

    // Enquanto nada precisa do áudio e nada foi interceptado, não mexe nele.
    if (!needsAudio() && sources.size === 0) return;

    ensureContext();
    if (ctx.state !== 'running') {
      // Sem interação do usuário o contexto fica suspenso; interceptar o vídeo
      // agora deixaria tudo mudo, então espera (ver listeners de gesto abaixo).
      tryResume();
      return;
    }

    if (!shiftNode) {
      createNode();
      return;
    }

    for (const video of pending) {
      pending.delete(video);
      if (sources.has(video) || !video.isConnected) continue;
      try {
        const src = ctx.createMediaElementSource(video);
        sources.set(video, src);
        connect(src, r !== 1);
      } catch (err) {
        console.warn('[Realtime Key Changer] não foi possível interceptar o vídeo:', err);
      }
    }

    shiftNode.port.postMessage({ ratio: r });
    route(r !== 1);
    if (settings.chords) startChords();
  }

  function track(video) {
    if (!(video instanceof HTMLMediaElement) || sources.has(video)) return;
    pending.add(video);
    if (needsAudio()) update();
  }

  function scan() {
    document.querySelectorAll('video').forEach(track);
  }

  // ---- Acordes ----
  // O analisador fica depois do pitch shifter, então os acordes mostrados já
  // estão no tom que você está ouvindo.

  const FFT_SIZE = 16384;
  const HISTORY = 8;
  let analyser = null;
  let spectrum = null;
  let tracker = null;
  let chordTimer = null;
  let panel = null;
  let shown; // último acorde desenhado
  const history = [];

  function startChords() {
    if (chordTimer) return;
    analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0;
    outNode.connect(analyser);
    spectrum = new Float32Array(analyser.frequencyBinCount);
    tracker = new ChordTracker();
    history.length = 0;
    shown = undefined;
    chordTimer = setInterval(chordTick, 100);
  }

  function stopChords() {
    if (!chordTimer) return;
    clearInterval(chordTimer);
    chordTimer = null;
    outNode.disconnect(analyser);
    analyser = null;
    if (panel) panel.root.remove();
  }

  function chordTick() {
    analyser.getFloatFrequencyData(spectrum);
    const chord = tracker.update(spectrum, ctx.sampleRate, FFT_SIZE);
    const p = ensurePanel();
    if (chord === shown) return;
    shown = chord;
    p.now.textContent = chord || '–';
    p.now.style.opacity = chord ? '1' : '0.4';
    if (chord && history[history.length - 1] !== chord) {
      history.push(chord);
      if (history.length > HISTORY) history.shift();
      p.past.textContent = history.slice(0, -1).join('  ');
    }
  }

  function ensurePanel() {
    if (!panel) {
      const root = document.createElement('div');
      root.style.cssText =
        'position:absolute;top:12px;left:12px;z-index:2147483646;pointer-events:none;' +
        'background:rgba(0,0,0,.72);color:#fff;padding:8px 14px 10px;border-radius:10px;' +
        'font-family:system-ui,sans-serif;text-align:left;line-height:1.2;min-width:72px';
      const now = document.createElement('div');
      now.style.cssText = 'font-size:40px;font-weight:700;transition:opacity .15s';
      now.textContent = '–';
      const past = document.createElement('div');
      past.style.cssText = 'font-size:14px;opacity:.65;white-space:pre;min-height:17px';
      root.append(now, past);
      panel = { root, now, past };
    }
    // Dentro do player o painel acompanha o vídeo, inclusive em tela cheia.
    const player = document.querySelector('#movie_player');
    const host = player || document.documentElement;
    if (panel.root.parentNode !== host) {
      panel.root.style.position = player ? 'absolute' : 'fixed';
      host.appendChild(panel.root);
    }
    return panel;
  }

  document.addEventListener('play', (e) => track(e.target), true);
  for (const type of ['pointerdown', 'keydown']) {
    document.addEventListener(type, tryResume, true);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of Object.keys(settings)) {
      if (changes[key]) settings[key] = changes[key].newValue;
    }
    scan();
    update();
  });

  chrome.storage.local.get(settings, (stored) => {
    Object.assign(settings, stored);
    scan();
    update();
  });
})();
