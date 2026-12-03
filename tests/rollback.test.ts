import { describe, it, expect } from 'vitest';
import { RollbackSession, AHEAD, HISTORY, type RollbackGame, type InputMsg } from '../src/net/rollback.ts';

class ToyGame implements RollbackGame<Int32Array> {
  s = new Int32Array(8);
  saveState(): Int32Array { return this.s.slice(); }
  loadState(v: Int32Array): void { this.s.set(v); }
  step(inputs: Uint8Array, tick: number): void {
    for (let p = 0; p < inputs.length; p++) {
      this.s[p] = (Math.imul(this.s[p], 31) + inputs[p] * 7 + tick) | 0;
    }
    this.s[7] = (this.s[7] ^ Math.imul(this.s[0] + this.s[1], 0x9e3779b1)) | 0;
  }
  checksum(): number { let h = 0; for (const v of this.s) h = (Math.imul(h, 16777619) ^ v) | 0; return h; }
}

function lcg(seed: number) {
  let x = seed >>> 0;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

function run(peers: number, latency: number, jitter: number, loss: number, ticks: number, delay: number, delays?: number[]) {
  const dOf = (i: number) => delays?.[i] ?? delay;
  const rnd = lcg(1234);
  const games = Array.from({ length: peers }, () => new ToyGame());
  const sessions = games.map((g, i) => new RollbackSession(g, peers, [i], dOf(i), delays ? Math.min(...delays) : Math.min(dOf(i), 1)));
  // true inputs per player per tick, generated deterministically (change every few ticks like humans)
  const truth: number[][] = Array.from({ length: peers }, () => []);
  for (let p = 0; p < peers; p++) {
    let v = 0;
    for (let t = 0; t < ticks + 100; t++) {
      if (rnd() < 0.08) v = Math.floor(rnd() * 64);
      truth[p].push(v);
    }
  }
  type Pkt = { at: number; to: number; msg: InputMsg };
  let queue: Pkt[] = [];
  let now = 0;
  sessions.forEach((s, i) => {
    s.send = (msg) => {
      for (let j = 0; j < peers; j++) {
        if (j === i) continue;
        if (rnd() < loss) continue;
        queue.push({ at: now + latency + Math.floor(rnd() * (jitter + 1)), to: j, msg: JSON.parse(JSON.stringify(msg)) });
      }
    };
  });
  const localTick = new Array(peers).fill(0);
  // run until everyone reached `ticks` and all inputs are confirmed
  for (now = 0; now < ticks * 4; now++) {
    const ready = queue.filter((q) => q.at <= now);
    queue = queue.filter((q) => q.at > now);
    for (const q of ready) sessions[q.to].receive(q.msg);
    for (let i = 0; i < peers; i++) {
      const s = sessions[i];
      if (s.tick >= ticks) { s.flush(); continue; }
      const target = s.tick + dOf(i);
      if (s.advance(new Map([[i, truth[i][target]]]))) localTick[i]++;
    }
    if (sessions.every((s) => s.tick >= ticks && s.confirmedTick() >= ticks - 1)) break;
  }
  for (const s of sessions) s.sync();
  // reference simulation with true inputs, accounting for the input delay
  const ref = new ToyGame();
  for (let t = 0; t < ticks; t++) {
    const ins = new Uint8Array(peers);
    for (let p = 0; p < peers; p++) ins[p] = t < dOf(p) ? 0 : truth[p][t];
    ref.step(ins, t);
  }
  return { sessions, games, ref };
}

describe('RollbackSession', () => {
  it('converges with latency, jitter and packet loss', () => {
    const { sessions, games, ref } = run(4, 3, 4, 0.15, 1500, 1);
    for (const g of games) expect(g.checksum()).toBe(ref.checksum());
    expect(sessions.some((s) => s.rollbacks > 0)).toBe(true);
  });

  it('works with zero input delay on a fast network', () => {
    const { games, ref } = run(2, 1, 0, 0, 800, 0);
    for (const g of games) expect(g.checksum()).toBe(ref.checksum());
  });

  it('works with large delay and heavy loss', () => {
    const { games, ref } = run(5, 6, 6, 0.35, 1200, 3);
    for (const g of games) expect(g.checksum()).toBe(ref.checksum());
  });

  it('stays in sync when the machines use different input delays', () => {
    const { games, ref } = run(3, 4, 3, 0.1, 1200, 1, [1, 2, 3]);
    for (const g of games) expect(g.checksum()).toBe(ref.checksum());
  });

  it('counts the ticks a peer played while its message travelled when comparing clocks', () => {
    const s = new RollbackSession(new ToyGame(), 2, [0], 1);
    for (let t = 0; t < 14; t++) s.advance(new Map([[0, 0]]));
    s.receive({ player: 1, tick: 1, inputs: [], ack: -1, now: 10 });
    expect(s.frameAdvantage()).toBe(4);
    // a 133 ms round trip: the peer is 4 ticks further on than its message says, as far as we are
    s.delayTicks[1] = 4;
    expect(s.frameAdvantage()).toBe(0);
  });
  it('refuses inputs far beyond its own tick, which would overwrite inputs it still needs', () => {
    const s = new RollbackSession(new ToyGame(), 2, [0], 1);
    for (let t = 0; t < 10; t++) s.advance(new Map([[0, 0]]));
    s.receive({ player: 1, tick: 1, inputs: [5, 5, 5], ack: -1, now: 3 });
    // the same ring slot as tick 2, one lap ahead: refused, tick 2 keeps its input
    s.receive({ player: 1, tick: 2 + HISTORY, inputs: [9], ack: -1, now: 2 + HISTORY });
    s.receive({ player: 1, tick: 4, inputs: Array(AHEAD + 20).fill(5), ack: -1, now: 4 });
    s.sync();
    expect(s.usedInputs(2)[1]).toBe(5);
    // (and its clock as heard stays near ours: the time sync is not thrown off)
    expect(s.frameAdvantage()).toBeGreaterThan(-AHEAD - 1);
  });

  it('refuses malformed fields, and acknowledgements of inputs it has not made yet', () => {
    const s = new RollbackSession(new ToyGame(), 2, [0], 1);
    const sent: InputMsg[] = [];
    s.send = (m) => sent.push(m);
    for (let t = 0; t < 5; t++) s.advance(new Map([[0, t + 1]]));
    for (const bad of [
      { player: 1.5, tick: 1, inputs: [1], ack: 0, now: 1 },
      { player: 7, tick: 1, inputs: [1], ack: 0, now: 1 },
      { player: 1, tick: 0.5, inputs: [1], ack: 0, now: 1 },
      { player: 1, tick: 1, inputs: [300, -1, 2.5], ack: 0, now: 1 },
    ] as InputMsg[]) s.receive(bad);
    expect(s.confirmedTick()).toBe(0);
    // a peer claims to have every input of ours up to tick 1000: it still gets those we made
    s.receive({ player: 1, tick: 1, inputs: [0], ack: 1000, now: 1 });
    sent.length = 0;
    s.advance(new Map([[0, 9]]));
    const last = sent.at(-1)!;
    expect(last.inputs.length).toBeGreaterThan(0);
    expect(last.tick + last.inputs.length - 1).toBe(6);
  });

  it('sends a taken-over player\'s inputs again from the first one another peer may lack', () => {
    // three players: 0 here, 1 a machine that left, 2 a peer that lost its link to 1 long before we did (more than
    // the 64 inputs a message carries again anyway)
    const s = new RollbackSession(new ToyGame(), 3, [0], 1);
    const sent: InputMsg[] = [];
    s.send = (m) => sent.push(m);
    for (let t = 0; t < 90; t++) {
      s.receive({ player: 1, tick: t + 1, inputs: [3], ack: t, now: t });
      s.receive({ player: 2, tick: t + 1, inputs: [0], ack: t < 10 ? t : 9, now: t });
      s.advance(new Map([[0, 0]]));
    }
    sent.length = 0;
    const from = s.takeOver(1);
    expect(from).toBe(91);
    s.advance(new Map([[0, 0], [1, 0]]));
    const p1 = sent.filter((m) => m.player === 1);
    expect(p1.length).toBe(1);
    // player 2 acknowledged everything up to tick 9 only: it gets player 1's inputs from tick 10
    expect(p1[0].tick).toBe(10);
    expect(p1[0].inputs.slice(0, 81)).toEqual(Array(81).fill(3));
  });
});
