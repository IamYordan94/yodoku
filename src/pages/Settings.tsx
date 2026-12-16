// Settings.tsx — the player's switches and the things every app needs to show
// somewhere: how to reach us, the rules, the version.

import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import FullOffer from '../components/FullOffer';
import NativeReminderCard from '../components/NativeReminderCard';
import SubPageHeader from '../components/SubPageHeader';
import Switch from '../components/Switch';
import { APP_VERSION, CONTACT_EMAIL } from '../utils/appInfo';
import { PLAY_STORE_URL } from '../utils/appSupply';
import { openAdChoices } from '../utils/full/adsService';
import { useAdChoices } from '../utils/full/useAdChoices';
import { hapticTap } from '../utils/nativeShell';
import { isNativeApp } from '../utils/platform';
import { hapticsOn, setHapticsOn, setSoundOn, soundOn } from '../utils/settings';
import { playSound } from '../utils/sound';

const mono = "'JetBrains Mono', ui-monospace, monospace";

function Group({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} style={{ marginBottom: '26px' }}>
      <h2
        className="m-0 mb-2 text-[11px] font-black uppercase"
        style={{ fontFamily: mono, letterSpacing: '0.16em', color: 'var(--yodoku-ink-soft)' }}
      >
        {title}
      </h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>{children}</div>
    </section>
  );
}

const rowStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  minHeight: '58px',
  background: 'var(--yodoku-panel)',
  border: '2.5px solid var(--yodoku-ink)',
  borderRadius: '12px',
  boxShadow: '4px 4px 0 var(--yodoku-ink)',
  padding: '10px 16px',
  color: 'var(--yodoku-ink)',
  textDecoration: 'none',
} as const;

function RowText({ title, text }: { title: string; text?: string }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontWeight: 800, fontSize: '14px' }}>{title}</div>
      {text && (
        <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--yodoku-ink-soft)', marginTop: 2, overflowWrap: 'anywhere' }}>
          {text}
        </div>
      )}
    </div>
  );
}

function SwitchRow({ title, text, on, onChange }: { title: string; text: string; on: boolean; onChange: (next: boolean) => void }) {
  return (
    <div style={rowStyle}>
      <RowText title={title} text={text} />
      <Switch on={on} onChange={onChange} label={title} />
    </div>
  );
}

const arrow = <span aria-hidden="true" style={{ fontWeight: 800, fontSize: '16px' }}>→</span>;

/** A row that leads to another screen of Yodoku. */
function PageRow({ to, title, text }: { to: string; title: string; text?: string }) {
  return (
    <Link to={to} style={rowStyle} data-haptic>
      <RowText title={title} text={text} />
      {arrow}
    </Link>
  );
}

/** A row that leaves Yodoku: the store, or the mail app. */
function OutRow({ href, title, text }: { href: string; title: string; text?: string }) {
  return (
    <a href={href} target={href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" style={rowStyle} data-haptic>
      <RowText title={title} text={text} />
      {arrow}
    </a>
  );
}

export default function Settings() {
  const native = isNativeApp();
  const adChoices = useAdChoices();
  const [sound, setSound] = useState(() => soundOn());
  const [haptics, setHaptics] = useState(() => hapticsOn());

  const changeSound = (next: boolean) => {
    setSoundOn(next);
    setSound(next);
    if (next) playSound('good'); // so the player hears what was switched on
  };

  const changeHaptics = (next: boolean) => {
    setHapticsOn(next);
    setHaptics(next);
    if (next) hapticTap();
  };

  return (
    <div className="yodoku-plate min-h-screen">
      <SubPageHeader title="Settings" />

      <main className="max-w-[680px] mx-auto px-4 py-6">
        {native && (
          <Group title="Yodoku Full" id="full">
            <div style={{ ...rowStyle, display: 'block', padding: '16px' }}>
              <FullOffer />
            </div>
          </Group>
        )}

        <Group title="Play">
          <SwitchRow
            title="Sound"
            text="Short sounds for buttons, right and wrong answers."
            on={sound}
            onChange={changeSound}
          />
          {native && (
            <SwitchRow
              title="Vibration"
              text="A light tap you can feel when you press a button."
              on={haptics}
              onChange={changeHaptics}
            />
          )}
        </Group>

        {native && (
          <Group title="Reminder">
            <NativeReminderCard variant="settings" />
          </Group>
        )}

        {adChoices && (
          <Group title="Ads">
            <button
              type="button"
              onClick={() => void openAdChoices()}
              style={{ ...rowStyle, width: '100%', textAlign: 'left', cursor: 'pointer', font: 'inherit' }}
              data-haptic
            >
              <RowText title="Ad choices" text="Change what you allowed for ads." />
              {arrow}
            </button>
          </Group>
        )}

        <Group title="Your progress">
          <PageRow to="/stats" title="Statistics" text="Your streak and the days you played." />
        </Group>

        <Group title="About">
          {native && (
            <OutRow href={PLAY_STORE_URL} title="Rate Yodoku" text="Opens Google Play. A rating helps other players find the game." />
          )}
          <OutRow href={`mailto:${CONTACT_EMAIL}`} title="Contact us" text={CONTACT_EMAIL} />
          <PageRow to="/privacy" title="Privacy Policy" />
          <PageRow to="/terms" title="Terms of Service" />
        </Group>

        <p className="m-0 text-center text-[11px] font-bold" style={{ color: 'var(--yodoku-ink-soft)', fontFamily: mono, letterSpacing: '0.06em' }}>
          YODOKU{native && APP_VERSION ? ` · VERSION ${APP_VERSION}` : ''} · MADE BY YORDAN CREATIVES
        </p>
      </main>
    </div>
  );
}
