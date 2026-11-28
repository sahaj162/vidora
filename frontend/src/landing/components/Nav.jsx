import { useEffect, useRef, useState } from 'react';
import { startMeeting } from '../startMeeting.js';

const LINKS = [
  ['#features', 'Features'],
  ['#how', 'How it works'],
  ['#privacy', 'Privacy'],
  ['#faq', 'FAQ'],
];

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onClick = (e) => { if (!navRef.current?.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  return (
    <header className={`nav${scrolled || menuOpen ? ' scrolled' : ''}`} id="nav" ref={navRef}>
      <div className="nav-inner">
        <a className="brand" href="/" aria-label="Vidora home">
          <img className="brand-mark" src="/favicon.svg" alt="" width="30" height="30" />
          <span>Vidora</span>
        </a>
        <nav className={`nav-links${menuOpen ? ' open' : ''}`} id="navLinks" aria-label="Primary">
          {LINKS.map(([href, label]) => (
            <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>
          ))}
        </nav>
        <div className="nav-actions">
          <a href="#join" className="btn plain sm nav-join">Join</a>
          <button className="btn primary sm" onClick={startMeeting}>New meeting</button>
          <button
            className="nav-toggle"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span /><span />
          </button>
        </div>
      </div>
    </header>
  );
}
