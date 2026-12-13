// The generated pictures of a job so far (tools/hd/cache/gen/<job>.<n>.png), oldest first.
import { existsSync, readdirSync } from 'node:fs';

export function takes(dir: string, id: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.startsWith(id + '.') && /^\.\d+\.png$/.test(f.slice(id.length)))
    .sort((a, b) => Number(a.slice(id.length + 1, -4)) - Number(b.slice(id.length + 1, -4)));
}
