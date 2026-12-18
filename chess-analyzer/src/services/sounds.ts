// Board sounds, synthesized with the Web Audio API (no audio files needed):
// a short wooden "tock" for moves, a heavier one for captures, a higher
// ping for checks, a double tap for castling and a soft chime at game end.

type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'end' | 'illegal';

const STORAGE_KEY = 'chess-sound';
let enabled = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) !== 'off' : true;
const listeners = new Set<() => void>();

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (!enabled) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tap(ac: AudioContext, at: number, freq: number, gain: number, decay: number) {
  // Filtered noise burst = the "wood" of a piece landing on the board
  const len = Math.floor(ac.sampleRate * decay);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const bp = ac.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = 1.4;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(ac.destination);
  src.start(at);
}

function tone(ac: AudioContext, at: number, freq: number, gain: number, dur: number) {
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export function playSound(kind: SoundKind): void {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime + 0.005;
  switch (kind) {
    case 'move':    tap(ac, t, 1500, 1.6, 0.07); break;
    case 'capture': tap(ac, t, 900, 2.4, 0.11); tap(ac, t + 0.012, 2200, 0.8, 0.05); break;
    case 'castle':  tap(ac, t, 1500, 1.4, 0.06); tap(ac, t + 0.09, 1300, 1.4, 0.06); break;
    case 'promote': tap(ac, t, 1500, 1.4, 0.06); tone(ac, t + 0.03, 1046, 0.12, 0.18); break;
    case 'check':   tap(ac, t, 1500, 1.4, 0.06); tone(ac, t + 0.02, 1318, 0.14, 0.22); break;
    case 'illegal': tone(ac, t, 220, 0.12, 0.15); break;
    case 'end':     tone(ac, t, 659, 0.14, 0.35); tone(ac, t + 0.16, 880, 0.14, 0.5); break;
  }
}

/** Picks the right sound for a SAN move ("Nxe5+", "O-O", "e8=Q#"…). */
export function playMoveSound(san: string): void {
  if (san.includes('#'))        { playSound('check'); setTimeout(() => playSound('end'), 180); }
  else if (san.includes('+'))   playSound('check');
  else if (san.startsWith('O-O')) playSound('castle');
  else if (san.includes('='))   playSound('promote');
  else if (san.includes('x'))   playSound('capture');
  else                          playSound('move');
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  for (const fn of listeners) fn();
  if (on) playSound('move');
}

export function subscribeSound(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
