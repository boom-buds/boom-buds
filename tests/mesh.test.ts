// The WebRTC mesh's signaling (src/net/mesh.ts), on a stand-in RTCPeerConnection that throws as browsers do: an
// answer nobody waits for is ignored, and a signal that fails is logged, never an uncaught error of the page.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { Mesh, type Signaler } from '../src/net/mesh.ts';

class FakePC {
  static all: FakePC[] = [];
  signalingState: RTCSignalingState = 'stable';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  remotes: string[] = [];
  failIce = false;
  onicecandidate: unknown = null;
  onconnectionstatechange: unknown = null;
  connectionState = 'new';
  constructor() {
    FakePC.all.push(this);
  }
  createDataChannel(): object {
    return { readyState: 'connecting' };
  }
  async setRemoteDescription(d: RTCSessionDescriptionInit): Promise<void> {
    // (as the browsers do: InvalidStateError for an answer in the "stable" state)
    if (d.type === 'answer' && this.signalingState !== 'have-local-offer') throw new Error(`InvalidStateError: answer in state ${this.signalingState}`);
    this.remoteDescription = d;
    this.remotes.push(d.type!);
    this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
  }
  async setLocalDescription(d: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = d;
    this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
  }
  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'o' };
  }
  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    if (this.failIce) throw new Error('createAnswer failed');
    return { type: 'answer', sdp: 'a' };
  }
  async addIceCandidate(): Promise<void> {}
  close(): void {}
}

function signaler(): Signaler & { emit(m: Record<string, unknown>): void; sent: { to: number; data: unknown }[] } {
  let h: ((m: Record<string, unknown>) => void) | null = null;
  const sent: { to: number; data: unknown }[] = [];
  return {
    sent,
    signal: (to, data) => sent.push({ to, data }),
    on: (type, fn) => {
      if (type === 'signal') h = fn;
      return () => {};
    },
    emit: (m) => h?.(m),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 20));
const errors: unknown[] = [];
const onRejection = (e: unknown) => errors.push(e);

beforeAll(() => {
  vi.stubGlobal('RTCPeerConnection', FakePC);
  process.on('unhandledRejection', onRejection);
});
afterAll(() => {
  vi.unstubAllGlobals();
  process.off('unhandledRejection', onRejection);
});

describe('mesh signaling', () => {
  it('takes the answer to its offer once, and ignores answers nobody waits for', async () => {
    const sig = signaler();
    const mesh = new Mesh(sig);
    await mesh.connect(5, 'B');
    const pc = FakePC.all.at(-1)!;
    expect(pc.signalingState).toBe('have-local-offer');
    sig.emit({ from: 5, data: { sdp: { type: 'answer', sdp: 'a' } } });
    await settle();
    expect(pc.remotes).toEqual(['answer']);
    // a second copy of the answer (the connection is "stable" now), and an answer from a machine never offered to
    const before = FakePC.all.length;
    sig.emit({ from: 5, data: { sdp: { type: 'answer', sdp: 'a' } } });
    sig.emit({ from: 9, data: { sdp: { type: 'answer', sdp: 'a' } } });
    await settle();
    expect(pc.remotes).toEqual(['answer']);
    expect(FakePC.all.length).toBe(before);
    expect(errors).toEqual([]);
    mesh.close();
  });

  it('answers offers, and logs a signal that fails instead of throwing it', async () => {
    const sig = signaler();
    const mesh = new Mesh(sig);
    sig.emit({ from: 6, data: { sdp: { type: 'offer', sdp: 'o' } } });
    await settle();
    expect(sig.sent.some((s) => s.to === 6 && (s.data as { sdp?: { type: string } }).sdp?.type === 'answer')).toBe(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pc = FakePC.all.at(-1)!;
    pc.failIce = true;
    sig.emit({ from: 6, data: { sdp: { type: 'offer', sdp: 'o2' } } });
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(errors).toEqual([]);
    warn.mockRestore();
    mesh.close();
  });
});
