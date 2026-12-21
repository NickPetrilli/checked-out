import { useEffect, useSyncExternalStore } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { isSoundEnabled, preloadSounds, setSoundEnabled, subscribeSound } from '../services/sounds';

/** Small speaker button for the board toolbar. */
export default function SoundToggle() {
  const on = useSyncExternalStore(subscribeSound, isSoundEnabled, isSoundEnabled);
  useEffect(preloadSounds, []); // this button sits on every page with a board
  return (
    <button
      onClick={() => setSoundEnabled(!on)}
      aria-label={on ? 'Mute move sounds' : 'Turn on move sounds'}
      aria-pressed={on}
      title={on ? 'Sound on' : 'Sound off'}
      className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors"
      style={{ color: 'var(--text-secondary)' }}
    >
      {on ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
      <span>Sound</span>
    </button>
  );
}
