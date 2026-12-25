// Pitch shifter em tempo real (WSOLA + reamostragem).
//
// Cada "grão" de saída é um trecho da entrada lido na velocidade `ratio`
// (o que muda o tom), janelado com Hann e somado com 50% de sobreposição.
// Como os grãos avançam na entrada no mesmo passo da saída, a duração não muda.
// Enquanto dá, o grão seguinte continua exatamente de onde o anterior parou
// (reamostragem pura, sem artefato); quando a leitura se afasta demais da
// posição nominal, procura-se por correlação o ponto de emenda mais parecido.
//
// Este arquivo é carregado em três contextos: content script (fallback com
// ScriptProcessor), AudioWorklet (caminho normal) e Node (testes).

class PitchShifter {
  constructor() {
    this.N = 2048; // tamanho do grão (amostras de saída)
    this.Hs = 1024; // passo entre grãos
    this.delta = 768; // tolerância de busca em torno da posição nominal
    this.L = 1024; // comprimento usado na correlação
    this.size = 16384;
    this.mask = this.size - 1;

    this.inL = new Float32Array(this.size);
    this.inR = new Float32Array(this.size);
    this.outL = new Float32Array(this.size);
    this.outR = new Float32Array(this.size);

    this.win = new Float32Array(this.N);
    for (let i = 0; i < this.N; i++) {
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.N);
    }

    this.tpl = new Float32Array(this.L >> 1);
    this.region = new Float32Array(2 * this.delta + this.L + 2);

    this.ratio = 1;
    this.reset();
  }

  reset() {
    this.inL.fill(0);
    this.inR.fill(0);
    this.outL.fill(0);
    this.outR.fill(0);
    this.written = 0; // amostras de entrada recebidas
    this.grain = 0; // índice do próximo grão
    this.prevStart = -1; // início (na entrada) do grão anterior
    this.outWrite = 0; // posição de saída do próximo grão
    this.outRead = 0; // amostras de saída já entregues
  }

  setRatio(r) {
    if (!(r > 0)) return;
    this.ratio = Math.min(2, Math.max(0.5, r));
  }

  // Processa n amostras. inL/inR/outL/outR são Float32Array com pelo menos n.
  process(inL, inR, outL, outR, n) {
    const mask = this.mask;
    let w = this.written;
    for (let i = 0; i < n; i++) {
      const k = (w + i) & mask;
      this.inL[k] = inL[i];
      this.inR[k] = inR[i];
    }
    this.written = w += n;

    const r = this.ratio;
    const lookahead =
      this.delta +
      Math.ceil(this.Hs * Math.max(0, r - 1)) +
      Math.ceil(this.N * Math.max(r, 1)) +
      4;

    for (;;) {
      const nominal = this.grain * this.Hs + this.delta;
      if (w < nominal + lookahead) break;
      this._synth(nominal, r);
      this.grain++;
    }

    if (this.outWrite - this.outRead >= n) {
      const o = this.outRead;
      for (let i = 0; i < n; i++) {
        const k = (o + i) & mask;
        outL[i] = this.outL[k];
        outR[i] = this.outR[k];
        this.outL[k] = 0;
        this.outR[k] = 0;
      }
      this.outRead = o + n;
    } else {
      for (let i = 0; i < n; i++) {
        outL[i] = 0;
        outR[i] = 0;
      }
    }
  }

  _synth(nominal, r) {
    let start;
    if (this.prevStart < 0) {
      start = nominal;
    } else {
      const target = this.prevStart + this.Hs * r;
      start =
        Math.abs(target - nominal) <= this.delta
          ? target
          : this._bestMatch(Math.round(target), nominal, r);
    }
    this.prevStart = start;

    const { N, win, mask, inL, inR, outL, outR } = this;
    const ow = this.outWrite;
    for (let i = 0; i < N; i++) {
      const pos = start + i * r;
      const i0 = Math.floor(pos);
      const t = pos - i0;
      const a = (i0 - 1) & mask;
      const b = i0 & mask;
      const c = (i0 + 1) & mask;
      const d = (i0 + 2) & mask;
      const g = win[i];
      const k = (ow + i) & mask;
      outL[k] += g * hermite(inL[a], inL[b], inL[c], inL[d], t);
      outR[k] += g * hermite(inR[a], inR[b], inR[c], inR[d], t);
    }
    this.outWrite = ow + this.Hs;
  }

  // Procura, em [nominal - delta, nominal + delta], o trecho da entrada mais
  // parecido com o que viria na continuação natural do grão anterior.
  _bestMatch(target, nominal, r) {
    const { mask, inL, inR, tpl, region, delta } = this;
    const half = this.L >> 1;

    for (let j = 0; j < half; j++) {
      const k = (target + 2 * j) & mask;
      tpl[j] = inL[k] + inR[k];
    }
    const base = nominal - delta;
    const len = region.length;
    for (let j = 0; j < len; j++) {
      const k = (base + j) & mask;
      region[j] = inL[k] + inR[k];
    }

    // Em empate (ex.: silêncio), fica o lado que dá mais folga até a próxima emenda.
    const count = 2 * delta + 1;
    const up = r >= 1;
    let best = up ? 0 : count - 1;
    let bestScore = -Infinity;
    for (let q = 0; q < count; q++) {
      const c = up ? q : count - 1 - q;
      let corr = 0;
      let energy = 0;
      for (let j = 0; j < half; j++) {
        const v = region[c + 2 * j];
        corr += tpl[j] * v;
        energy += v * v;
      }
      const score = corr / Math.sqrt(energy + 1e-9);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return base + best;
  }
}

function hermite(y0, y1, y2, y3, t) {
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * t + c2) * t + c1) * t + y1;
}

globalThis.PitchShifter = PitchShifter;

if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
  class PitchShifterProcessor extends AudioWorkletProcessor {
    constructor() {
      super();
      this.shifter = new PitchShifter();
      this.zero = new Float32Array(128);
      this.scratch = new Float32Array(128);
      this.port.onmessage = (e) => {
        if (e.data && e.data.ratio) this.shifter.setRatio(e.data.ratio);
      };
    }

    process(inputs, outputs) {
      const out = outputs[0];
      if (!out || !out[0]) return true;
      const n = out[0].length;
      if (this.zero.length < n) {
        this.zero = new Float32Array(n);
        this.scratch = new Float32Array(n);
      }
      const inp = inputs[0] || [];
      const l = inp[0] || this.zero;
      const r = inp[1] || l;
      this.shifter.process(l, r, out[0], out[1] || this.scratch, n);
      return true;
    }
  }
  registerProcessor('pitch-shifter', PitchShifterProcessor);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PitchShifter };
}
