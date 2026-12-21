// Board sounds: Chess.com's default sound theme, streamed from their CDN.
// The files are theirs, so they are played from the source, not copied into
// this repo. If one can't be loaded, that sound is silently skipped.

const SOUND_BASE = 'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default';

const SOUND_FILES = {
  move:      'move-self',
  opponent:  'move-opponent',
  capture:   'capture',
  castle:    'castle',
  check:     'move-check',
  promote:   'promote',
  start:     'game-start',
  end:       'game-end',
  correct:   'correct',
  incorrect: 'incorrect',
} as const;

type SoundKind = keyof typeof SOUND_FILES;

const STORAGE_KEY = 'chess-sound';
/** Skip a sound that takes longer than this to download: late is worse than none. */
const MAX_LATENESS_MS = 400;

let enabled = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) !== 'off' : true;
const listeners = new Set<() => void>();

let ctx: AudioContext | null = null;
const buffers = new Map<SoundKind, Promise<AudioBuffer>>();

function load(kind: SoundKind): Promise<AudioBuffer> {
  let pending = buffers.get(kind);
  if (!pending) {
    pending = fetch(`${SOUND_BASE}/${SOUND_FILES[kind]}.mp3`)
      .then((res) => {
        if (!res.ok) throw new Error(`Sound "${kind}" returned ${res.status}`);
        return res.arrayBuffer();
      })
      // An offline context can decode before the first click; a live one would
      // trigger the browser's autoplay warning.
      .then((data) => new OfflineAudioContext(1, 1, 44100).decodeAudioData(data));
    // Forget failures so the next play tries again
    pending.catch(() => buffers.delete(kind));
    buffers.set(kind, pending);
  }
  return pending;
}

/** Fetches every sound ahead of time so the first move plays without delay. */
export function preloadSounds(): void {
  if (!enabled) return;
  for (const kind of Object.keys(SOUND_FILES) as SoundKind[]) load(kind).catch(() => {});
}

export function playSound(kind: SoundKind): void {
  if (!enabled) return;
  void (async () => {
    try {
      ctx ??= new AudioContext();
      if (ctx.state === 'suspended') void ctx.resume();
      // Timed from here: opening the audio device for the first sound can be slow
      const asked = performance.now();
      const buffer = await load(kind);
      if (!enabled || performance.now() - asked > MAX_LATENESS_MS) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start();
    } catch { /* no sound is fine */ }
  })();
}

/** Picks the right sound for a SAN move ("Nxe5+", "O-O", "e8=Q#"…). */
export function playMoveSound(san: string, byOpponent = false): void {
  if (san.includes('#'))        { playSound('check'); setTimeout(() => playSound('end'), 180); }
  else if (san.includes('+'))   playSound('check');
  else if (san.startsWith('O-O')) playSound('castle');
  else if (san.includes('='))   playSound('promote');
  else if (san.includes('x'))   playSound('capture');
  else                          playSound(byOpponent ? 'opponent' : 'move');
}

export function isSoundEnabled(): boolean {
  return enabled;
}

export function setSoundEnabled(on: boolean): void {
  enabled = on;
  localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  for (const fn of listeners) fn();
  if (on) {
    preloadSounds();
    playSound('move');
  }
}

export function subscribeSound(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
