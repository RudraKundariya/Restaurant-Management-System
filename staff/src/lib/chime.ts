let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export async function unlockKitchenChime(): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      // Browser may block until next user gesture
    }
  }
}

export function playKitchenChime(): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => undefined);
  }

  const now = ctx.currentTime;
  const notes = [
    { freq: 587.33, start: 0, dur: 0.16, gain: 0.16 }, // D5
    { freq: 880.0, start: 0.14, dur: 0.32, gain: 0.18 }, // A5
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.freq, now + n.start);

    amp.gain.setValueAtTime(0.0001, now + n.start);
    amp.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(now + n.start);
    osc.stop(now + n.start + n.dur + 0.02);
  }
}
