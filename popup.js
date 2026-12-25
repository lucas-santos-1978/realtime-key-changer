const state = { semitones: 0, cents: 0, enabled: true, chords: false };
const $ = (id) => document.getElementById(id);
const t = (key, subs) => chrome.i18n.getMessage(key, subs);

// Preenche os textos do popup no idioma do navegador (_locales).
document.documentElement.lang = chrome.i18n.getUILanguage();
document.querySelectorAll('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
document.querySelectorAll('[data-i18n-title]').forEach((el) => (el.title = t(el.dataset.i18nTitle)));

function render() {
  const s = state.semitones;
  $('value').textContent = s > 0 ? `+${s}` : String(s);
  $('unit').textContent = t(Math.abs(s) === 1 ? 'semitone' : 'semitones');
  $('cents').value = state.cents;
  $('centsLabel').textContent = `${state.cents > 0 ? '+' : ''}${state.cents} cents`;
  $('enabled').checked = state.enabled;
  $('chords').checked = state.chords;
  document.body.classList.toggle('off', !state.enabled);
}

function save(patch) {
  Object.assign(state, patch);
  chrome.storage.local.set(state);
  render();
}

const clamp = (v) => Math.max(-12, Math.min(12, v));

$('up').addEventListener('click', () => save({ semitones: clamp(state.semitones + 1) }));
$('down').addEventListener('click', () => save({ semitones: clamp(state.semitones - 1) }));
$('cents').addEventListener('input', (e) => save({ cents: Number(e.target.value) }));
$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
$('chords').addEventListener('change', (e) => save({ chords: e.target.checked }));
$('reset').addEventListener('click', () => save({ semitones: 0, cents: 0 }));

chrome.storage.local.get(state, (stored) => {
  Object.assign(state, stored);
  render();
});

// ---- Loop A-B (o estado vive na página do vídeo, em loop.js) ----

async function sendLoop(action, value) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return null;
    return await chrome.tabs.sendMessage(tab.id, { type: `loop:${action}`, value });
  } catch {
    return null; // aba sem o content script (não é YouTube ou precisa recarregar)
  }
}

function fmtTime(t) {
  if (t === null || t === undefined) return '–';
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
}

function renderLoop(s) {
  const ok = !!(s && s.hasVideo);
  $('loop').hidden = !ok;
  $('noVideo').hidden = ok;
  if (!ok) return;
  $('timeA').textContent = fmtTime(s.a);
  $('timeB').textContent = fmtTime(s.b);
  $('loopOn').checked = s.on;
  $('loopOn').disabled = s.a === null || s.b === null;
}

async function loopAction(action, value) {
  renderLoop(await sendLoop(action, value));
}

document.querySelectorAll('#loop [data-action]').forEach((btn) => {
  btn.addEventListener('click', () =>
    loopAction(btn.dataset.action, btn.dataset.value ? Number(btn.dataset.value) : undefined)
  );
});
$('loopOn').addEventListener('change', (e) => loopAction('toggle', e.target.checked));
$('loopClear').addEventListener('click', () => loopAction('clear'));

loopAction('get');
