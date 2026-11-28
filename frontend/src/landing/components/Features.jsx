function FeatureIcon({ icon, tint }) {
  return <span className="card-icon" style={{ '--tint': `var(--${tint})` }}><span className="icon">{icon}</span></span>;
}

export default function Features() {
  return (
    <section className="section" id="features">
      <div className="section-head reveal">
        <p className="kicker">Features</p>
        <h2>Everything a meeting needs.<br /><span className="muted">Nothing it doesn't.</span></h2>
      </div>

      <div className="bento">
        <article className="card card-ai reveal">
          <div className="card-copy">
            <FeatureIcon icon="auto_awesome" tint="indigo" />
            <h3>AI meeting notes</h3>
            <p>One tap turns the conversation into an overview, decisions and action items with owners — written by Gemini AI.</p>
          </div>
          <div className="mini-notes">
            <p className="mn-h">Overview</p>
            <p className="mn-t">Team agreed to ship the beta on Friday after a final QA pass.</p>
            <p className="mn-h">Action items</p>
            <p className="mn-li"><span className="tick" />Sofia: finalize release notes</p>
            <p className="mn-li"><span className="tick" />Jun: QA pass by Thursday</p>
          </div>
        </article>

        <article className="card card-react reveal" style={{ '--d': '60ms' }}>
          <FeatureIcon icon="add_reaction" tint="orange" />
          <h3>Live reactions</h3>
          <p>Cheer, laugh or applaud without unmuting. Reactions float across everyone's screen instantly.</p>
          <div className="emoji-row" aria-hidden="true">
            {['👍', '❤️', '😂', '🎉', '👏', '🔥'].map((e) => <span key={e}>{e}</span>)}
          </div>
        </article>

        <article className="card reveal" style={{ '--d': '120ms' }}>
          <FeatureIcon icon="radio_button_checked" tint="red" />
          <h3>One-tap recording</h3>
          <p>Capture every participant, all audio and captions into a single video — saved straight to your device.</p>
        </article>

        <article className="card reveal">
          <FeatureIcon icon="closed_caption" tint="green" />
          <h3>Live captions</h3>
          <p>Real-time speech-to-text for everyone, collected into a shared, searchable transcript.</p>
        </article>

        <article className="card reveal" style={{ '--d': '60ms' }}>
          <FeatureIcon icon="present_to_all" tint="teal" />
          <h3>Screen sharing</h3>
          <p>Present your screen in a focused spotlight view while others stay visible alongside.</p>
        </article>

        <article className="card card-wide reveal">
          <div className="card-copy">
            <FeatureIcon icon="forum" tint="blue" />
            <h3>Chat &amp; raise hand</h3>
            <p>Share links in chat, raise your hand to speak and see who's talking at a glance.</p>
          </div>
          <div className="mini-chat" aria-hidden="true">
            <p className="bubble">Can everyone see my screen?</p>
            <p className="bubble mine">Yes, looks great 👍</p>
            <p className="bubble hand">✋ Sofia raised her hand</p>
          </div>
        </article>
      </div>
    </section>
  );
}
