import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AdChoiceSettings } from '../components/AdConsent';
import { PAID_ENABLED } from '../utils/monetization';

const CONTACT = 'hello@yodoku.app';

export default function Privacy() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div className="yodoku-plate min-h-screen">
      {/* Nav */}
      <header
        className="px-5 flex items-center gap-3 sticky top-0 z-20"
        style={{ background: 'var(--yodoku-dark)', borderBottom: '3px solid var(--yodoku-ink)', minHeight: '52px' }}
      >
        <Link
          to="/"
          className="text-sm font-semibold"
          style={{ color: 'rgba(255,255,255,0.5)', textDecoration: 'none' }}
          onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.9)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.5)')}
        >
          ← Hub
        </Link>
        <span style={{ color: 'rgba(255,255,255,0.18)' }}>|</span>
        <h1
          className="text-sm font-black uppercase tracking-widest m-0"
          style={{ color: '#F1EDEA', fontFamily: "'JetBrains Mono', monospace" }}
        >
          Privacy Policy
        </h1>
      </header>

      <main className="max-w-[680px] mx-auto px-5 py-10" style={{ color: 'var(--yodoku-ink)' }}>
        <p className="text-xs font-semibold mb-8" style={{ color: 'var(--yodoku-ink-soft)' }}>
          Last updated: 15 December 2026
        </p>

        <Section title="The short version">
          <ul className="list-disc pl-5 m-0">
            <li>You can play without an account, and your scores stay on your device.</li>
            <li>
              On the website, ads load only if you say yes. The Android app shows Google ads. In the EEA, the UK and
              Switzerland it asks you first. Elsewhere it does not ask, and Google may personalise the ads; you can
              limit that in your phone's ad settings.
            </li>
            <li>We have your email address only if you sign up for the daily email.</li>
            {PAID_ENABLED && <li>If you buy Yodoku+, Stripe handles the payment. We never see your card details.</li>}
            <li>We do not sell your email address or your scores.</li>
          </ul>
        </Section>

        <Section title="Who we are">
          Yodoku is made by Yordan Creatives, a small independent publisher. This page covers the website
          yodoku.app and the Yodoku Android app. For any question about your data, write to{' '}
          <Mail />.
        </Section>

        <Section title="What stays on your device">
          Your progress, results, streaks and settings are saved in the storage of your browser or app. They are not sent to
          us, and we cannot see them. If you clear that storage or change device, they are gone. On Android,
          your phone's own backup may keep a copy in your Google account if you have backup switched on.
        </Section>

        <Section title="Ads on the website" id="ads">
          <p className="m-0">
            The website asks if it may show ads. Until you say yes, nothing from the ad company is loaded and
            none of its cookies are set. The games work the same if you say no.
          </p>
          <p className="m-0 mt-3">
            If you say yes, our ad partner{' '}
            <Out href="https://monetag.com/privacy/">Monetag</Out> (Propeller Ads Ltd, Cyprus) loads the ads.
            Monetag and the advertisers and companies it works with receive your IP address, details about your browser and device, and the page you
            are on. They save cookies and IDs on your device, some for up to a year, to choose, limit and count
            ads. We do not give them your scores or your email address.
          </p>
          <p className="m-0 mt-3">
            We remember your answer for 180 days, then ask again. You can change it here at any time. After you
            change to no, no new ads are loaded. Cookies that were already saved stay until they expire or you
            delete them in your browser. To ask Monetag about its data, write to dpo@monetag.com.
          </p>
          <AdChoiceSettings />
        </Section>

        <Section title="The daily email">
          If you sign up on the website, we use your email address only to send you the daily puzzle email. It is
          stored by <Out href="https://www.brevo.com/legal/privacypolicy/">Brevo</Out>, the company that sends
          the emails for us. We keep it until you unsubscribe with the link in any email, or ask us to
          delete it.
        </Section>

        {PAID_ENABLED && (
          <Section title="Yodoku+ (if you buy it)">
            You pay on a page run by <Out href="https://stripe.com/privacy">Stripe</Out>. Your card or bank
            details go to Stripe and never to us. Stripe, through its company Link (the seller), tells us that
            you paid and shows us your email address, your country and the amount. We use these only to help
            you with your purchase and for our bookkeeping. After you pay, your browser stores a personal code
            that proves the purchase. When the website checks that code, it is sent to our server, which asks
            Stripe whether the purchase is still valid. We keep no list of buyers of our own.
          </Section>
        )}

        <Section title="Companies that help run Yodoku">
          <ul className="list-disc pl-5 m-0">
            <li>
              <Out href="https://vercel.com/legal/privacy-policy">Vercel</Out> runs the website. Like every web
              server, it receives your IP address when you open a page. It also counts page visits and
              uses of the share button for us. This counting uses no cookies and does not tell us who you are.
            </li>
          </ul>
          <p className="m-0 mt-3">These companies may handle data outside your country, including in the United States.</p>
        </Section>

        <Section title="The Android app">
          <p className="m-0">
            The app has no account and no sign-up form, and Yodoku itself collects nothing from the app. If you
            switch on the daily reminder, your phone creates it by itself and nothing is sent to us. If you share
            a result, it goes only where you send it.
          </p>
          <p className="m-0 mt-3">
            The app shows ads from Google AdMob. They are full-screen ads, shown between games. Google may use your
            phone's advertising ID, your IP address and information about your device to choose and show ads, and
            Google's ad software in the app also collects how you use the app (such as app launches and taps) and
            diagnostic information (such as crash logs). We do not give Google your scores or your email address.
          </p>
          <p className="m-0 mt-3">
            In the EEA, the UK and Switzerland, where the law requires it, the app asks you first with Google's own
            question about ads, and shows no ads until you have answered. There the ads are personalised only if
            you agree. If you do not, any ads you see are not personalised. You can change your answer at any time
            under More → Ad choices.
          </p>
          <p className="m-0 mt-3">
            Everywhere else, the app does not ask first: it shows ads, and Google may personalise them. You can
            limit that in your phone's ad settings, where you can reset or delete your advertising ID. Read{' '}
            <Out href="https://policies.google.com/privacy">Google's privacy policy</Out> and{' '}
            <Out href="https://policies.google.com/technologies/partner-sites">how Google uses information from
            sites or apps that use its services</Out>.
          </p>
          <p className="m-0 mt-3">
            Yodoku Full, the one-time purchase that removes ads and unlocks the whole archive, is handled by
            Google Play. Google takes the payment. We never see your card details.
          </p>
        </Section>

        <Section title="Why we may use this data">
          For ads on the website and for the daily email, we rely on your permission, and you can take it back at
          any time. For ads in the app, we rely on your permission in the EEA, the UK and Switzerland, where the app
          asks first; you can take it back there at any time under More → Ad choices. For running the
          website, keeping it safe and counting visits, we rely on our legitimate interest in a site that works.
          {PAID_ENABLED && ' For a Yodoku+ purchase, we use your data to carry out that purchase.'}
        </Section>

        <Section title="Your rights and deleting your data">
          You can ask us what we hold about you, and have it corrected or deleted. Write to <Mail /> from the
          address you signed up with, and we will answer within 30 days. To remove your game data, clear this
          site's data in your browser, or uninstall the app. If you live in the European Union or the United
          Kingdom, you can also complain to your data protection authority.
        </Section>

        <Section title="Children">
          Yodoku is meant for people aged 13 and over. We do not knowingly collect data from younger children. If
          you think a child has signed up for the daily email, write to us and we will delete the address.
        </Section>

        <Section title="Changes to this page">
          If Yodoku starts to use data in a new way, we will change this page first and update the date at the top.
        </Section>
      </main>
    </div>
  );
}

function Mail() {
  return (
    <a href={`mailto:${CONTACT}`} style={{ color: 'var(--yodoku-ink)', textDecoration: 'underline' }}>{CONTACT}</a>
  );
}

function Out({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--yodoku-ink)', textDecoration: 'underline' }}>{children}</a>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mb-8" style={{ scrollMarginTop: '68px' }}>
      <h2
        className="text-sm font-black uppercase tracking-widest mb-3"
        style={{ color: 'var(--yodoku-ink)', fontFamily: "'JetBrains Mono', monospace", borderBottom: '1px solid var(--yodoku-ink)', paddingBottom: '8px' }}
      >
        {title}
      </h2>
      <div className="text-sm leading-relaxed" style={{ color: 'var(--yodoku-ink)' }}>
        {children}
      </div>
    </section>
  );
}
