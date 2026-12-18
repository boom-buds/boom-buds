// The small pictures of the modern score lines and the "you" marker (GameRenderer), as rows of pixels, each drawn
// with a black outline: the picture grown by a pixel. With the HD artwork on, tools/hd/text.ts's smooth versions of
// the same pictures are drawn instead (Gfx.drawHudIcon).

export const HUD_ICONS = {
  trophy: ['X.XXX.X', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...', '..XXX..', '.XXXXX.'],
  skull: ['.XXXXX.', 'XXXXXXX', 'X..X..X', 'XXXXXXX', '.XX.XX.', '..XXX..', '..X.X..'],
  /** the font has no "…": three dots, drawn after a cut name */
  ellipsis: ['X.X.X'],
  arrow: ['XXXXXXXXXXX', '.XXXXXXXXX.', '..XXXXXXX..', '...XXXXX...', '....XXX....', '.....X.....'],
} as const;
export type HudIcon = keyof typeof HUD_ICONS;

export type Runs = [number, number, number][];

/** A picture's pixels, set where the rows have an X. */
export function iconOn(rows: readonly string[], x: number, y: number): boolean {
  return y >= 0 && y < rows.length && x >= 0 && x < rows[0].length && rows[y][x] === 'X';
}

/** Its outline's pixels: the picture grown by a pixel, in a box one pixel larger each way (x, y from -1). */
export function iconNear(rows: readonly string[], x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (iconOn(rows, x + dx, y + dy)) return true;
  return false;
}

/** A picture's rows of pixels as runs (x, y, width), and those of its outline. */
export function iconRuns(rows: readonly string[]): { fill: Runs; outline: Runs } {
  const h = rows.length;
  const w = rows[0].length;
  const runs = (test: (x: number, y: number) => boolean, from: number, to: number): Runs => {
    const out: Runs = [];
    for (let y = from; y < h + (to - w); y++) {
      let start = -1000;
      for (let x = from; x <= to; x++) {
        const v = x < to && test(x, y);
        if (v && start === -1000) start = x;
        else if (!v && start !== -1000) {
          out.push([start, y, x - start]);
          start = -1000;
        }
      }
    }
    return out;
  };
  return { fill: runs((x, y) => iconOn(rows, x, y), 0, w), outline: runs((x, y) => iconNear(rows, x, y), -1, w + 1) };
}
