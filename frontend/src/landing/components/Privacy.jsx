const POINTS = [
  { icon: 'lock', title: 'Encrypted, peer-to-peer media', body: 'Video and audio travel directly between browsers over encrypted WebRTC (DTLS-SRTP).' },
  { icon: 'download', title: 'Recordings stay on your device', body: 'Recordings are created in your browser and downloaded to you — never uploaded.' },
  { icon: 'timer', title: 'Short-lived transcripts', body: 'Captions and chat live in memory only, and are discarded 30 minutes after a meeting ends.' },
  { icon: 'person_off', title: 'No accounts', body: 'No sign-up, no profiles, no tracking. Just a name for the meeting.' },
];

export default function Privacy() {
  return (
    <section className="section" id="privacy">
      <div className="privacy reveal">
        <div className="privacy-copy">
          <span className="card-icon light"><span className="icon">shield_lock</span></span>
          <h2>Private by design.</h2>
          <p>Vidora keeps as little as possible, for as short as possible.</p>
        </div>
        <ul className="privacy-list">
          {POINTS.map((p) => (
            <li key={p.title}>
              <span className="icon">{p.icon}</span>
              <div><strong>{p.title}</strong><p>{p.body}</p></div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
