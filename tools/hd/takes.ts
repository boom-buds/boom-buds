// The generated pictures of a job so far (tools/hd/cache/gen/<job>.<n>.png), oldest first.
import { existsSync, readdirSync } from 'node:fs';

export function takes(dir: string, id: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith(id + '.') && /^\.\d+\.png$/.test(f.slice(id.length)))
    .sort((a, b) => Number(a.slice(id.length + 1, -4)) - Number(b.slice(id.length + 1, -4)));
}

/** The number of a job's next take: one past its last (not their count: older takes may have been moved away). */
export function nextTake(dir: string, id: string): number {
  const t = takes(dir, id);
  return t.length ? Number(t[t.length - 1].slice(id.length + 1, -4)) + 1 : 0;
}
