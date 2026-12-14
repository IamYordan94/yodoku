import { Outlet, Link, useLocation } from 'react-router-dom';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { isNativeApp } from '../utils/platform';

export default function LetterMixLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [resetHandler, setResetHandler] = useState<(() => void) | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    if (menuOpen) document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [menuOpen]);

  // In the app the game screen brings its own top bar (Back, ?), so every play
  // route (with a date and level too) gets no header and no padding. The About and
  // Calendar pages keep the header. The outlet context keeps Reset working.
  if (isNativeApp() && /^\/lettermix\/play(\/|$)/.test(pathname)) {
    return <Outlet context={{ setResetHandler }} />;
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--lm-bg)', color: 'var(--lm-text)' }}>
      <header className="px-4 py-0 flex items-center justify-between sticky top-0 z-30"
        style={{ background: 'var(--lm-nav)', borderBottom: '2.5px solid var(--lm-border)', minHeight: '52px' }}>
        <div className="flex items-center gap-3">
          <Link to="/" className="text-sm font-semibold" style={{ color: 'rgba(255,255,255,0.55)' }}
            onMouseEnter={e => e.currentTarget.style.color = 'rgba(255,255,255,0.9)'}
            onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.55)'}>
            ← Home
          </Link>
          <span style={{ color: 'rgba(255,255,255,0.2)' }}>|</span>
          <h1 className="text-base font-black tracking-wide flex items-center gap-2"
            style={{ fontFamily: "'JetBrains Mono', monospace" }}>
            <span style={{ color: 'var(--lm-accent)' }}>Clear the String</span>
            <span className="text-[10px] px-2 py-0.5 font-bold"
              style={{ background: '#ffc93c', color: '#141414', border: '2px solid #141414', borderRadius: '4px', transform: 'rotate(-1deg)' }}>
              word
            </span>
          </h1>
        </div>
        <div ref={menuRef} className="relative">
          <button onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}
            className="p-2 rounded" style={{ color: 'rgba(255,255,255,0.7)' }} aria-label="Menu"
            onMouseEnter={e => e.currentTarget.style.color = '#fff'}
            onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.7)'}>
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <AnimatePresence>
            {menuOpen && (
              <motion.nav initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.15 }}
                className="absolute top-full right-0 mt-2 z-50 w-52 overflow-hidden"
                style={{ background: '#ffffff', border: '2.5px solid #141414', borderRadius: '12px', boxShadow: '6px 6px 0 #141414' }}>
                <div className="px-3 py-2" style={{ borderBottom: '2px solid #141414' }}>
                  <span className="text-xs font-black uppercase tracking-widest" style={{ color: '#6f6a5e', fontFamily: "'JetBrains Mono', monospace" }}>Game</span>
                </div>
                <div className="p-1.5 flex flex-col gap-0.5">
                  <button onClick={() => { if (resetHandler) resetHandler(); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-2 rounded text-sm font-bold" style={{ color: '#141414' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#d9f24b'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                    Reset puzzle
                  </button>
                  <Link to="/lettermix/calendar" onClick={() => setMenuOpen(false)}
                    className="block px-3 py-2 rounded text-sm font-bold" style={{ color: '#141414', textDecoration: 'none' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#d9f24b'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                    Calendar
                  </Link>
                </div>
                <div className="px-3 py-2" style={{ borderTop: '2px solid #141414', borderBottom: '2px solid #141414' }}>
                  <span className="text-xs font-black uppercase tracking-widest" style={{ color: '#6f6a5e', fontFamily: "'JetBrains Mono', monospace" }}>Info</span>
                </div>
                <div className="p-1.5">
                  <Link to="/lettermix/about" onClick={() => setMenuOpen(false)}
                    className="block px-3 py-2 rounded text-sm font-bold" style={{ color: '#141414', textDecoration: 'none' }}
                    onMouseEnter={e => { e.currentTarget.style.background = '#d9f24b'; }}
                    onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
                    About
                  </Link>
                </div>
              </motion.nav>
            )}
          </AnimatePresence>
        </div>
      </header>
      <main className="p-4 md:p-6 max-w-2xl mx-auto">
        <Outlet context={{ setResetHandler }} />
      </main>
    </div>
  );
}
