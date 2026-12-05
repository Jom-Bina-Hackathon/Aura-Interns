/** A soft, slow two-note chime for ringing. Generated, so there is no audio file to license. */
export function startRingtone(): () => void {
  let ctx: AudioContext | null = null;
  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }
  const c = ctx;
  const note = (freq: number, at: number) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.18, at + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, at + 1.1);
    o.connect(g).connect(c.destination);
    o.start(at);
    o.stop(at + 1.2);
  };
  const ring = () => {
    const t = c.currentTime + 0.05;
    note(659.25, t);
    note(523.25, t + 0.45);
  };
  ring();
  const id = window.setInterval(ring, 3000);
  return () => {
    clearInterval(id);
    c.close().catch(() => {});
  };
}
