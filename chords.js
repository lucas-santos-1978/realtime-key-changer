// Detecção de acordes a partir do espectro (em dB) de um AnalyserNode.
//
// 1. Cada pico do espectro entre 80 Hz e 1600 Hz vira energia em uma das 12
//    classes de nota (cromagrama).
// 2. O cromagrama suavizado é comparado com os 24 acordes maiores e menores.
// 3. O acorde exibido só muda quando o novo candidato se mantém por alguns
//    quadros, para não ficar piscando.

const CHORD_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const CHORD_MIN_HZ = 80;
const CHORD_MAX_HZ = 1600;
const CHORD_FLOOR_DB = 40; // picos mais fracos que isso (em relação ao maior) são ignorados
const CHORD_SILENCE_DB = -75;
const CHORD_MIN_SCORE = 0.5;

// Preenche `chroma` (12 posições) e devolve o nível do maior pico em dB.
function chromaFromSpectrum(db, sampleRate, fftSize, chroma) {
  chroma.fill(0);
  const binHz = sampleRate / fftSize;
  const lo = Math.max(1, Math.ceil(CHORD_MIN_HZ / binHz));
  const hi = Math.min(db.length - 2, Math.floor(CHORD_MAX_HZ / binHz));

  let max = -Infinity;
  for (let k = lo; k <= hi; k++) if (db[k] > max) max = db[k];
  if (!Number.isFinite(max)) return -Infinity;

  for (let k = lo; k <= hi; k++) {
    const b = db[k];
    if (b < max - CHORD_FLOOR_DB) continue;
    const a = db[k - 1];
    const c = db[k + 1];
    if (b < a || b <= c) continue; // só picos locais

    // Interpolação parabólica para estimar a frequência entre os bins.
    let shift = 0;
    const denom = a - 2 * b + c;
    if (Number.isFinite(denom) && denom < 0) shift = (0.5 * (a - c)) / denom;

    const midi = 69 + 12 * Math.log2(((k + shift) * binHz) / 440);
    const note = Math.round(midi);
    const off = midi - note; // desvio em semitons; notas "entre" duas classes pesam menos
    const weight = Math.exp(-0.5 * (off / 0.2) * (off / 0.2));
    chroma[((note % 12) + 12) % 12] += weight * Math.pow(10, (b - max) / 30);
  }
  return max;
}

// Devolve { name, score } do acorde maior/menor mais parecido, ou null.
function matchChord(chroma) {
  let norm = 0;
  for (let i = 0; i < 12; i++) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm);
  if (norm < 1e-9) return null;

  let best = null;
  let bestScore = 0;
  for (let root = 0; root < 12; root++) {
    const fifth = chroma[(root + 7) % 12];
    for (let minor = 0; minor < 2; minor++) {
      const third = chroma[(root + (minor ? 3 : 4)) % 12];
      // Similaridade de cosseno com a tríade, com leve preferência por fundamental forte.
      const score = (chroma[root] + third + fifth) / (Math.sqrt(3) * norm) + (0.05 * chroma[root]) / norm;
      if (score > bestScore) {
        bestScore = score;
        best = CHORD_NOTE_NAMES[root] + (minor ? 'm' : '');
      }
    }
  }
  return bestScore >= CHORD_MIN_SCORE ? { name: best, score: bestScore } : null;
}

class ChordTracker {
  constructor() {
    this.frame = new Float32Array(12);
    this.smooth = new Float32Array(12);
    this.current = null;
    this.pending = null;
    this.pendingCount = 0;
    this.holdFrames = 3;
  }

  // Recebe um quadro do espectro e devolve o acorde estável atual (ou null).
  update(db, sampleRate, fftSize) {
    const level = chromaFromSpectrum(db, sampleRate, fftSize, this.frame);
    let candidate = null;

    if (level > CHORD_SILENCE_DB) {
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += this.frame[i];
      if (sum > 0) {
        for (let i = 0; i < 12; i++) {
          this.smooth[i] = 0.65 * this.smooth[i] + (0.35 * this.frame[i]) / sum;
        }
        const m = matchChord(this.smooth);
        candidate = m ? m.name : null;
      }
    } else {
      for (let i = 0; i < 12; i++) this.smooth[i] *= 0.6;
    }

    if (candidate === this.current) {
      this.pending = null;
      this.pendingCount = 0;
    } else if (candidate === this.pending) {
      if (++this.pendingCount >= this.holdFrames) {
        this.current = candidate;
        this.pending = null;
        this.pendingCount = 0;
      }
    } else {
      this.pending = candidate;
      this.pendingCount = 1;
    }
    return this.current;
  }
}

globalThis.ChordTracker = ChordTracker;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ChordTracker, chromaFromSpectrum, matchChord };
}
