let audioCtx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return null;

  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playTone(type = 'tap', muted = false) {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  const presets = {
    tap: { freq: 520, endFreq: 640, duration: 0.06, vol: 0.08, wave: 'sine' },
    place: { freq: 240, endFreq: 130, duration: 0.12, vol: 0.14, wave: 'sine' },
    draw: { freq: 380, endFreq: 520, duration: 0.09, vol: 0.09, wave: 'sine' },
    win: { freq: 587, endFreq: 880, duration: 0.28, vol: 0.12, wave: 'triangle' },
  };

  const p = presets[type] || presets.tap;
  osc.type = p.wave;
  osc.frequency.setValueAtTime(p.freq, now);
  osc.frequency.exponentialRampToValueAtTime(p.endFreq, now + p.duration);

  gain.gain.setValueAtTime(p.vol, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + p.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + p.duration + 0.02);
}