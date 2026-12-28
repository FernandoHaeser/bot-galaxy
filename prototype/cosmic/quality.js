export const QUALITY_ORDER = ['baixa', 'media', 'alta'];
export const QUALITY_MODES = ['auto', 'alta', 'media', 'baixa'];
export const QUALITY_LABELS = { auto: 'auto', alta: 'alta', media: 'média', baixa: 'baixa' };

export const PRESETS = {
  baixa: { pixelBudget: 1100000, ratioCap: 1, particles: 90000, flowSteps: 2, nebulaScale: 0.2, nebulaStep: 0.1, nebulaMaxSteps: 56, bloomLevels: 4 },
  media: { pixelBudget: 2000000, ratioCap: 1.25, particles: 160000, flowSteps: 3, nebulaScale: 0.25, nebulaStep: 0.08, nebulaMaxSteps: 80, bloomLevels: 5 },
  alta: { pixelBudget: 3000000, ratioCap: 1.5, particles: 260000, flowSteps: 4, nebulaScale: 0.33, nebulaStep: 0.065, nebulaMaxSteps: 100, bloomLevels: 6 }
};

const WARMUP_FRAMES = 24;
const SAMPLE_FRAMES = 14;
const DROP_ABOVE_MS = 11;
const RAISE_BELOW_MS = 5.5;
const RECHECK_FRAMES = 1800;
const RAISE_COOLDOWN_FRAMES = 7200;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function createQualityController({ initialLevel, apply, onChange }) {
  let level = initialLevel;
  let mode = 'auto';
  let frames = 0;
  let sampling = false;
  let samples = [];
  let sinceCheck = 0;
  let lastDropFrame = -Infinity;
  let settled = false;

  apply(PRESETS[level]);

  function setLevel(next) {
    if (next === level) return;
    level = next;
    apply(PRESETS[level]);
    onChange(mode, level);
  }

  function beginSampling() {
    sampling = true;
    samples = [];
    frames = 0;
  }

  function evaluate() {
    const cost = median(samples);
    sampling = false;
    sinceCheck = 0;
    const index = QUALITY_ORDER.indexOf(level);
    if (cost > DROP_ABOVE_MS && index > 0) {
      lastDropFrame = totalFrames;
      settled = false;
      setLevel(QUALITY_ORDER[index - 1]);
      beginSampling();
      return;
    }
    settled = true;
    if (cost < RAISE_BELOW_MS && index < QUALITY_ORDER.length - 1 && totalFrames - lastDropFrame > RAISE_COOLDOWN_FRAMES) {
      setLevel(QUALITY_ORDER[index + 1]);
      beginSampling();
    }
  }

  let totalFrames = 0;
  beginSampling();

  return {
    get mode() {
      return mode;
    },
    get level() {
      return level;
    },
    get settled() {
      return settled;
    },
    get wantsSync() {
      return mode === 'auto' && sampling && frames >= WARMUP_FRAMES;
    },
    setMode(next) {
      mode = next;
      if (next === 'auto') {
        beginSampling();
        onChange(mode, level);
      } else {
        sampling = false;
        setLevel(next);
        onChange(mode, level);
      }
    },
    cycle() {
      const next = QUALITY_MODES[(QUALITY_MODES.indexOf(mode) + 1) % QUALITY_MODES.length];
      this.setMode(next);
      return next;
    },
    tick() {
      totalFrames++;
      if (mode !== 'auto') return;
      frames++;
      if (!sampling) {
        sinceCheck++;
        if (sinceCheck >= RECHECK_FRAMES) beginSampling();
      }
    },
    record(milliseconds) {
      if (!sampling) return;
      samples.push(milliseconds);
      if (samples.length >= SAMPLE_FRAMES) evaluate();
    }
  };
}
