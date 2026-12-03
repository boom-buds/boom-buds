// Gamepad buttons held when a round starts (src/engine/input.ts HeldButtons, used by src/screens/round.ts): the
// button that started the match or closed the screen before is no press until it is let go.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { HeldButtons, IN_ACT1, IN_ACT2, padBits } from '../src/engine/input.ts';

function pad(pressed: number[]): Gamepad {
  return {
    id: 'Test pad',
    index: 0,
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })),
  } as unknown as Gamepad;
}

let current: Gamepad = pad([]);
const later = () => new Promise((r) => setTimeout(r, 5)); // (the gamepads are read again after 2 ms)

afterEach(() => vi.unstubAllGlobals());

describe('buttons held at the start of a round', () => {
  it('read as up until they are let go, then count again', async () => {
    vi.stubGlobal('navigator', { getGamepads: () => [current] });
    current = pad([0, 9]); // A (bomb) and Start, still down from the menu
    const held = new HeldButtons();
    await later();
    held.note();
    expect(padBits(held.filter(current))).toBe(0);
    expect(held.filter(current).buttons[9].pressed).toBe(false);
    // another button pressed meanwhile counts at once
    current = pad([0, 9, 1]);
    expect(padBits(held.filter(current))).toBe(IN_ACT2);
    // A let go, then pressed again: a press
    current = pad([9]);
    expect(padBits(held.filter(current))).toBe(0);
    current = pad([0, 9]);
    expect(padBits(held.filter(current))).toBe(IN_ACT1);
    expect(held.filter(current).buttons[9].pressed).toBe(false);
    // nothing held at the start: the gamepad itself
    current = pad([]);
    await later();
    held.note();
    current = pad([0]);
    expect(held.filter(current)).toBe(current);
  });
});
