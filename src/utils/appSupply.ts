// appSupply.ts — the supply dates of utils/supply.ts, read for this device.
// Kept apart from supply.ts, which node runs directly and so may not import.

import { useState } from 'react';
import { isNativeApp } from './platform';
import { getTodayDateStr } from './dailySeed';
import { builtSupply, gamesWithoutNew, type SupplyGame } from './supply';

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=app.yodoku';

/** The games of this copy of the app with no new puzzle left today. Always empty on the website. */
export function useGamesWaitingForUpdate(): SupplyGame[] {
  const [games] = useState(() => (isNativeApp() ? gamesWithoutNew(builtSupply(), getTodayDateStr()) : []));
  return games;
}
