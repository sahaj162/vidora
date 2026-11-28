import { startMeeting } from '../startMeeting.js';

export default function Cta() {
  return (
    <section className="section">
      <div className="cta reveal">
        <h2>Ready when you are.</h2>
        <p>Start a meeting in one tap and share the link.</p>
        <button className="btn lg cta-btn" onClick={startMeeting}>
          <span className="icon">video_call</span> Start a meeting
        </button>
      </div>
    </section>
  );
}
