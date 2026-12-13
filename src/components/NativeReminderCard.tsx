// NativeReminderCard.tsx — opt-in daily reminder (native app only).
// Local notifications, on-device, no push. Sticker Pack styling.
//
// It appears in two places:
//   • on the home screen as a nudge, until the reminder has been switched on
//   • in Settings, always, together with the choice of the hour

import { useEffect, useState } from 'react';
import { isNativeApp } from '../utils/platform';
import {
  getReminderHour,
  hapticTap,
  pendingReminderCount,
  reminderOptedIn,
  REMINDER_HOURS,
  setDailyReminder,
  setReminderHour,
} from '../utils/nativeShell';
import { track } from '../utils/telemetry';
import Switch from './Switch';

const mono = "'JetBrains Mono', ui-monospace, monospace";
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export default function NativeReminderCard({ variant = 'home' }: { variant?: 'home' | 'settings' }) {
  const native = isNativeApp();
  // Decided once, when the screen opens: a card that vanishes the moment it is
  // switched on would look like a mistake.
  const [wasOn] = useState(() => reminderOptedIn());
  const [on, setOn] = useState(false);
  const [hour, setHour] = useState(() => getReminderHour());
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!native) return;
    setOn(reminderOptedIn());
    void pendingReminderCount().then(setPending);
    track('reminder_card_view');
  }, [native]);

  if (!native) return null;
  if (variant === 'home' && wasOn) return null;

  const toggle = async (next: boolean) => {
    if (busy) return;
    hapticTap();
    setBusy(true);
    setError(null);
    const res = await setDailyReminder(next);
    if (res.ok) {
      setOn(next);
      setPending(await pendingReminderCount());
    } else {
      setError(
        res.error === 'permission-denied'
          ? 'Notifications are turned off for Yodoku in system settings.'
          : 'Could not update the reminder. Try again.',
      );
    }
    setBusy(false);
  };

  const changeHour = async (next: number) => {
    setHour(next);
    await setReminderHour(next);
    setPending(await pendingReminderCount());
  };

  const card = (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        flexWrap: 'wrap',
        background: 'var(--yodoku-panel)',
        border: '2.5px solid var(--yodoku-ink)',
        borderRadius: '12px',
        boxShadow: '6px 6px 0 var(--yodoku-ink)',
        padding: '12px 16px',
      }}
    >
      <span
        style={{
          display: 'inline-block',
          background: 'var(--yodoku-ink)',
          color: '#f6f3ec',
          fontSize: '11px',
          fontWeight: 800,
          letterSpacing: '0.08em',
          padding: '3px 8px',
          borderRadius: '4px',
          transform: 'rotate(-2deg)',
          fontFamily: mono,
        }}
      >
        ⏰
      </span>

      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div style={{ fontWeight: 800, fontSize: '13px', color: 'var(--yodoku-ink)', fontFamily: mono, letterSpacing: '0.02em' }}>
          DAILY REMINDER
        </div>
        <div style={{ fontSize: '12px', color: 'var(--yodoku-ink-soft)', fontWeight: 600, marginTop: 2 }}>
          One nudge at {clock(hour)} — on-device, no push. {on && pending > 0 ? `✓ ${pending} scheduled` : ''}
        </div>
        {error && (
          <div style={{ fontSize: '11.5px', color: '#c0392b', fontWeight: 700, marginTop: 4 }}>{error}</div>
        )}
      </div>

      <Switch on={on} onChange={toggle} label="Daily reminder" disabled={busy} />

      {variant === 'settings' && (
        <label
          style={{
            flex: '1 1 100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            borderTop: '2px dashed rgba(20,20,20,0.18)',
            paddingTop: '10px',
            fontSize: '13px',
            fontWeight: 700,
            color: 'var(--yodoku-ink)',
          }}
        >
          Remind me at
          <select
            value={hour}
            onChange={(e) => void changeHour(Number(e.target.value))}
            style={{
              minHeight: '44px',
              padding: '0 12px',
              border: '2.5px solid var(--yodoku-ink)',
              borderRadius: '8px',
              background: 'var(--yodoku-bg)',
              color: 'var(--yodoku-ink)',
              fontFamily: mono,
              fontWeight: 800,
              fontSize: '14px',
            }}
          >
            {REMINDER_HOURS.map((h) => (
              <option key={h} value={h}>{clock(h)}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );

  return variant === 'settings' ? card : <div className="px-4 md:px-6 max-w-[1040px] mx-auto mt-4">{card}</div>;
}
