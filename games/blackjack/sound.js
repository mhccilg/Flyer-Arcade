// Short synthesized sounds, so there are no audio files to load.
let context = null;
let muted = false;

export function setMuted(value) { muted = value; }

// Browsers only allow sound after a click or key press, so this is called
// from input handlers.
export function unlockSound() {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContext) return;
  context ??= new AudioContext();
  if (context.state === 'suspended') context.resume().catch(() => {});
}

function tone(frequency, start, length, volume = 0.08, type = 'triangle') {
  const at = context.currentTime + start;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(at);
  oscillator.stop(at + length + 0.02);
}

// A burst of filtered noise: a card sliding over felt.
function slide(length = 0.09, volume = 0.16) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = context.createBufferSource();
  const filter = context.createBiquadFilter();
  const gain = context.createGain();
  source.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = 2600;
  filter.Q.value = 0.7;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(context.destination);
  source.start();
}

const sounds = {
  card: () => slide(),
  shuffle: () => slide(0.4, 0.12),
  chip: () => { tone(2100, 0, 0.05, 0.05); tone(2900, 0.03, 0.06, 0.04); },
  win: () => { tone(523, 0, 0.18); tone(659, 0.1, 0.18); tone(784, 0.2, 0.3); },
  lose: () => { tone(262, 0, 0.2); tone(196, 0.14, 0.32); },
  push: () => tone(392, 0, 0.22),
};

export function playSound(name) {
  if (muted || context?.state !== 'running') return;
  sounds[name]();
}
