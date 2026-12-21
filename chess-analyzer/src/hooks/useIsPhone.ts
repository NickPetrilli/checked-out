import { useSyncExternalStore } from 'react';

/** Keep in sync with the `phone` variant in index.css. */
const PHONE_QUERY = '(max-width: 767px), ((max-height: 500px) and (pointer: coarse))';

const mql = window.matchMedia(PHONE_QUERY);

function subscribe(onChange: () => void) {
  mql.addEventListener('change', onChange);
  return () => mql.removeEventListener('change', onChange);
}

/** True when the phone layout is active (narrow screen, or a phone held sideways). */
export default function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, () => mql.matches);
}
