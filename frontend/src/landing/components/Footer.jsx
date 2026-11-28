import { startMeeting } from '../startMeeting.js';

// Creator links. Update these if a profile URL changes.
const AUTHOR = 'Sahaj Vaid';
const SOCIALS = [
  {
    label: 'GitHub',
    href: 'https://github.com/sahaj162',
    path: 'M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.7 5.4-5.26 5.68.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z',
  },
  {
    label: 'LinkedIn',
    href: 'https://www.linkedin.com/in/sahaj-vaid-47582b292',
    path: 'M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.34V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13ZM7.12 20.45H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z',
  },
];

function Socials() {
  return (
    <div className="socials">
      {SOCIALS.map((s) => (
        <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer" aria-label={`${AUTHOR} on ${s.label}`} title={s.label}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d={s.path} /></svg>
        </a>
      ))}
    </div>
  );
}

export default function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <a className="brand" href="/">
            <img className="brand-mark" src="/favicon.svg" alt="" width="30" height="30" /><span>Vidora</span>
          </a>
          <p className="muted small">Video meetings, beautifully simple.</p>
          <Socials />
        </div>
        <div className="footer-cols">
          <div>
            <h4>Product</h4>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#faq">FAQ</a>
          </div>
          <div>
            <h4>Trust</h4>
            <a href="#privacy">Privacy</a>
            <a href="#privacy">Security</a>
          </div>
          <div>
            <h4>Get started</h4>
            <a href="#join">Join a meeting</a>
            <button className="link-btn" onClick={startMeeting}>New meeting</button>
          </div>
          <div>
            <h4>Creator</h4>
            {SOCIALS.map((s) => (
              <a key={s.label} href={s.href} target="_blank" rel="noopener noreferrer">{s.label}</a>
            ))}
          </div>
        </div>
      </div>
      <div className="footer-base muted small">
        <span>© {new Date().getFullYear()} Vidora · Built by <a className="author-link" href={SOCIALS[1].href} target="_blank" rel="noopener noreferrer">{AUTHOR}</a></span>
        <span>Built with React, WebRTC &amp; WebSockets</span>
      </div>
    </footer>
  );
}
