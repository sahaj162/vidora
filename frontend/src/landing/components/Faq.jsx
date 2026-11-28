import { useState } from 'react';

const QUESTIONS = [
  {
    q: 'Do I need an account or an app?',
    a: 'No. Vidora runs entirely in your browser. Open a link, enter your name and you\'re in.',
  },
  {
    q: 'Which browsers are supported?',
    a: 'Recent versions of Chrome, Edge, Safari and Firefox on desktop and mobile. Live captions currently require Chrome or Edge — everyone else still sees captions from those who have them on.',
  },
  {
    q: 'How many people can join a meeting?',
    a: 'Up to 12 people. Because video is peer-to-peer, meetings feel best with about 2–8 participants.',
  },
  {
    q: 'Where do recordings go?',
    a: 'Recordings are made in the browser of the person who starts them and saved to their device as a video file. Everyone in the meeting sees a recording indicator while it\'s running.',
  },
  {
    q: 'How do AI meeting notes work?',
    a: <>When someone taps <strong>Generate summary</strong>, the meeting's captions and chat are sent to Google Gemini, which writes an overview, key points, decisions and action items. Keep captions on so speech is included.</>,
  },
];

function FaqItem({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`faq-item${open ? ' open' : ''}`}>
      <button className="faq-q" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {q}<span className="icon">add</span>
      </button>
      <div className="faq-a"><div><p>{a}</p></div></div>
    </div>
  );
}

export default function Faq() {
  return (
    <section className="section narrow" id="faq">
      <div className="section-head reveal">
        <p className="kicker">FAQ</p>
        <h2>Questions, answered.</h2>
      </div>
      <div className="faq reveal">
        {QUESTIONS.map((item) => <FaqItem key={item.q} {...item} />)}
      </div>
    </section>
  );
}
