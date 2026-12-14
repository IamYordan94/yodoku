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
//
// Everything is a no-op on the web, and with ?native=1 on localhost it can be
// exercised end-to-end (the toast + back handling are safe to test on desktop).

import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { isNativeApp } from '../utils/platform';
import {
  applyStatusBarForPath,
  canGoBackInApp,
  hapticConfirm,
  hapticTap,
  syncDailyReminder,
} from '../utils/nativeShell';
import { closeTopOverlay } from '../utils/overlayStack';
import { playSound } from '../utils/sound';
import { showToast } from './Toast';

const EXIT_WINDOW_MS = 2000;

export default function NativeShell() {
  const { pathname } = useLocation();

  // Status bar: dark-header pages get light icons, /plus (paper top) dark icons.
  useEffect(() => {
    void applyStatusBarForPath(pathname);
  }, [pathname]);

  // Launch: keep the single opt-in reminder alive.
  useEffect(() => {
    void syncDailyReminder();
  }, []);

  // Hardware back button.
  useEffect(() => {
    if (!isNativeApp()) return;
    let lastBack = 0;
    const sub = CapApp.addListener('backButton', () => {
      // An open sheet or panel closes first; Back never leaves the game under it.
      if (closeTopOverlay()) return;
      if (canGoBackInApp()) {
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
  }, []);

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
