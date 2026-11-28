import { useEffect, useRef, useState } from 'react';
import { startMeeting } from '../startMeeting.js';
import { toast } from '../../shared/common.js';

const TILES = [
  { initials: 'AK', name: 'Aisha', c1: '#5e5ce6', c2: '#32ade6', speaking: true },
  { initials: 'DM', name: 'Daniel', c1: '#ff9500', c2: '#ff2d55' },
  { initials: 'SR', name: 'Sofia', c1: '#34c759', c2: '#30b0c7', hand: true },
  { initials: 'JL', name: 'Jun', c1: '#af52de', c2: '#5856d6' },
];

/** Accepts a meeting code or a full meeting link and returns the code, or null. */
function parseMeetingCode(raw) {
  let value = raw.trim();
  try {
    value = new URL(value).pathname.split('/').filter(Boolean).pop() ?? '';
  } catch { /* not a URL, treat as code */ }
  const code = value.toLowerCase().replace(/\s+/g, '');
  return /^[a-z0-9-]{3,40}$/.test(code) ? code : null;
}

function JoinForm() {
  const [value, setValue] = useState('');
  const inputRef = useRef(null);

  const onSubmit = (e) => {
    e.preventDefault();
    const code = parseMeetingCode(value);
    if (!code) {
      toast('That doesn’t look like a valid meeting code.', 'error');
      inputRef.current?.focus();
      return;
    }
    location.href = `/meet/${code}`;
  };

  return (
    <form className="join-field" autoComplete="off" onSubmit={onSubmit}>
      <span className="icon line">keyboard</span>
      <input
        ref={inputRef}
        type="text"
        placeholder="Enter a code or link"
        aria-label="Meeting code or link"
        spellCheck="false"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <button className="btn sm" type="submit" disabled={!value.trim()}>Join</button>
    </form>
  );
}

/** Tilts the product mockup toward the pointer (desktop pointers only). */
function useDeviceTilt(visualRef, deviceRef) {
  useEffect(() => {
    const visual = visualRef.current;
    const device = deviceRef.current;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!visual || !device || reduceMotion || !window.matchMedia('(hover: hover) and (min-width: 1025px)').matches) return undefined;
    let raf = 0;
    const onMove = (e) => {
      const r = visual.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        device.style.setProperty('--ry', `${-8 + x * 10}deg`);
        device.style.setProperty('--rx', `${4 - y * 8}deg`);
      });
    };
    const onLeave = () => {
      device.style.removeProperty('--ry');
      device.style.removeProperty('--rx');
    };
    visual.addEventListener('pointermove', onMove);
    visual.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(raf);
      visual.removeEventListener('pointermove', onMove);
      visual.removeEventListener('pointerleave', onLeave);
    };
  }, [visualRef, deviceRef]);
}

function ProductVisual() {
  const visualRef = useRef(null);
  const deviceRef = useRef(null);
  useDeviceTilt(visualRef, deviceRef);

  return (
    <div className="hero-visual reveal" style={{ '--d': '200ms' }} aria-hidden="true" ref={visualRef}>
      <div className="device" ref={deviceRef}>
        <div className="device-bar">
          <i /><i /><i />
          <span className="device-url"><span className="icon">lock</span>vidora.app/meet/kqp-wxzr-tmn</span>
        </div>
        <div className="device-screen">
          <div className="d-chip d-rec"><span className="rec-dot" /> REC 12:48</div>
          <div className="d-grid">
            {TILES.map((t) => (
              <div key={t.name} className={`d-tile${t.speaking ? ' speaking' : ''}`} style={{ '--c1': t.c1, '--c2': t.c2 }}>
                <b>{t.initials}</b><em>{t.name}</em>{t.hand && <u>✋</u>}
              </div>
            ))}
          </div>
          <div className="d-caption"><strong>Aisha</strong> Let's ship the beta Friday and review feedback Monday.</div>
          <div className="d-bar">
            <i className="icon">mic</i><i className="icon">videocam</i><i className="icon on">closed_caption</i>
            <i className="icon">add_reaction</i><i className="icon">ios_share</i><i className="icon end">call_end</i>
          </div>
          <span className="d-emoji e1">🎉</span><span className="d-emoji e2">👏</span><span className="d-emoji e3">❤️</span>
        </div>
      </div>
      <div className="float-card summary-card">
        <div className="fc-head"><span className="fc-icon"><span className="icon">auto_awesome</span></span> Meeting notes</div>
        <ul>
          <li><span className="tick done"><span className="icon">check</span></span>Beta ships Friday</li>
          <li><span className="tick" />Sofia — release notes</li>
          <li><span className="tick" />Jun — QA pass by Thu</li>
        </ul>
      </div>
      <div className="float-card people-card">
        <div className="avatars">
          {TILES.map((t) => <i key={t.name} style={{ '--c': t.c1 }}>{t.name[0]}</i>)}
        </div>
        <span>{TILES.length} in call</span>
      </div>
    </div>
  );
}

export default function Hero() {
  return (
    <section className="hero" id="join">
      <div className="hero-bg" aria-hidden="true">
        <div className="orb o1" /><div className="orb o2" /><div className="orb o3" />
      </div>

      <div className="hero-copy">
        <a href="#features" className="eyebrow reveal">
          <span className="eyebrow-tag">New</span> AI meeting notes, built in
          <span className="icon">chevron_right</span>
        </a>
        <h1 className="reveal" style={{ '--d': '60ms' }}>
          Meet face&nbsp;to&nbsp;face.<br /><span className="grad-text">From anywhere.</span>
        </h1>
        <p className="lead reveal" style={{ '--d': '120ms' }}>
          Beautifully simple video meetings in your browser — with live reactions, captions, one-tap recording and instant AI summaries.
        </p>

        <div className="hero-actions reveal" style={{ '--d': '180ms' }}>
          <button className="btn primary lg" onClick={startMeeting}>
            <span className="icon">video_call</span> Start a meeting
          </button>
          <JoinForm />
        </div>

        <ul className="hero-points reveal" style={{ '--d': '240ms' }}>
          {['No sign-up', 'Nothing to install', 'Encrypted peer-to-peer'].map((point) => (
            <li key={point}><span className="icon">check_circle</span> {point}</li>
          ))}
        </ul>
      </div>

      <ProductVisual />
    </section>
  );
}
