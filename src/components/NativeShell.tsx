// NativeShell.tsx — boots the native-only app-shell behaviours and mounts no UI.
//
// Responsibilities:
//   • status bar styling per route (sticker theme)
//   • hardware back button: in-app history back, else double-press to exit
//     with a sticker-style toast
//   • delegated haptics for any element marked [data-haptic]
//   • a tap sound for every button and link (website too, if the player
//     switched sound on)
//   • re-assert the daily reminder on launch (opt-in only)
//   • ask Google Play who owns Yodoku Full on launch and on every return to
//     the foreground (utils/full/)
//   • get the full-screen ad ready on launch: consent, then one ad loaded
//     (utils/full/adsService.ts; it shows only at the break after a game)
//
// Everything is a no-op on the web, and with ?native=1 on localhost it can be
// exercised end-to-end (the toast + back handling are safe to test on desktop).

import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { isNativeApp } from '../utils/platform';
import {
  applyStatusBarForPath,
  canGoBackInApp,
  hapticConfirm,
  hapticTap,
  syncDailyReminder,
} from '../utils/nativeShell';
import { recheckFull, startFull } from '../utils/full/fullService';
import { startAds } from '../utils/full/adsService';
import { closeTopOverlay } from '../utils/overlayStack';
import { playSound } from '../utils/sound';
import { showToast } from './Toast';

const EXIT_WINDOW_MS = 2000;
const OWNER_WAIT_MS = 4000;

export default function NativeShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // The Back listener is registered once; it reads the current page from here.
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  // Status bar: dark-header pages get light icons, /plus (paper top) dark icons.
  useEffect(() => {
    void applyStatusBarForPath(pathname);
  }, [pathname]);

  // Launch: keep the single opt-in reminder alive, ask Google Play who owns
  // Yodoku Full, and get the ad at the break ready. All do nothing on the web.
  // The ads wait for Google Play's answer (at most OWNER_WAIT_MS): on a new
  // phone nothing is remembered yet, and a buyer must not get the ad question.
  useEffect(() => {
    void syncDailyReminder();
    const asked = startFull().catch(() => undefined);
    const limit = new Promise((resolve) => setTimeout(resolve, OWNER_WAIT_MS));
    void Promise.race([asked, limit]).then(() => startAds());
  }, []);

  // Back in the foreground: ask Google Play again, so a payment that went
  // through meanwhile (cash, bank) opens Yodoku Full without a restart.
  useEffect(() => {
    if (!isNativeApp()) return;
    const sub = CapApp.addListener('resume', () => {
      void recheckFull();
    });
    return () => {
      sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, []);

  // Hardware back button.
  useEffect(() => {
    if (!isNativeApp()) return;
    let lastBack = 0;
    const sub = CapApp.addListener('backButton', () => {
      // An open sheet or panel closes first; Back never leaves the game under it.
      if (closeTopOverlay()) return;
      // Tabs: Back from Past, Stats or More goes to Today; Back on Today leaves the app (double press).
      const here = pathRef.current;
      if (here === '/past' || here === '/stats' || here === '/settings') {
        navigate('/', { replace: true });
        return;
      }
      if (here !== '/' && canGoBackInApp()) {
        window.history.back();
        return;
      }
      const now = Date.now();
      if (now - lastBack < EXIT_WINDOW_MS) {
        void CapApp.exitApp().catch(() => undefined);
        return;
      }
      lastBack = now;
      hapticConfirm();
      showToast('Press back again to exit');
    });
    return () => {
      sub.then((h) => h.remove()).catch(() => undefined);
    };
  }, [navigate]);

  // Tap sound. Silent unless sound is switched on (utils/settings.ts).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('button, a, [role="button"], [data-haptic]');
      if (el && !(el as HTMLButtonElement).disabled) playSound('tap');
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Delegated haptics: any element tagged [data-haptic] gives a light tap.
  useEffect(() => {
    if (!isNativeApp()) return;
    const onDown = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-haptic]');
      if (el) hapticTap();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  return null;
}
