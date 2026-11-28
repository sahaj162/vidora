const STEPS = [
  { title: 'Start a meeting', body: <>Tap <strong>Start a meeting</strong> and you get a private room with its own link instantly.</> },
  { title: 'Share the link', body: 'Send it to anyone. They join from any modern browser on desktop or phone — no account needed.' },
  { title: 'Talk, then get notes', body: 'Meet with video, captions and reactions. When you\'re done, generate AI notes in one tap.' },
];

export default function HowItWorks() {
  return (
    <section className="section" id="how">
      <div className="section-head reveal">
        <p className="kicker">How it works</p>
        <h2>From link to face to face<br /><span className="muted">in seconds.</span></h2>
      </div>
      <ol className="steps">
        {STEPS.map((step, i) => (
          <li key={step.title} className="step reveal" style={i ? { '--d': `${i * 80}ms` } : undefined}>
            <span className="step-num">{i + 1}</span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
