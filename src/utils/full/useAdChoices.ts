// useAdChoices.ts — whether More shows the "Ad choices" row.

import { useEffect, useState } from 'react';
import { isNativeApp } from '../platform';
import { adChoicesAvailable, startAds } from './adsService';
import { useFullActive } from './useFull';

/** True once the app has Google's answer and it says the ad choice must be reopenable. Never on the website or for Full owners. */
export function useAdChoices(): boolean {
  const full = useFullActive();
  const [known, setKnown] = useState(false);
  useEffect(() => {
    if (!isNativeApp()) return;
    let live = true;
    void startAds().then(() => live && setKnown(true));
    return () => {
      live = false;
    };
  }, []);
  return known && !full && adChoicesAvailable();
}
