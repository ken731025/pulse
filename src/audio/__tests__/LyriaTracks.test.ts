import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getLyriaCharts } from '../LyriaTracks';

describe('Google Lyria 4 Original Tracks', () => {
  const charts = getLyriaCharts();

  it('includes all 5 distinct Lyria 4 tracks with 13 playable charts', () => {
    expect(charts).toHaveLength(13);
    const groups = new Set(charts.map((c) => c.songGroupId));
    expect(groups.size).toBe(5);
  });

  it('every chart links to an existing MP3 asset in public/audio/lyria', () => {
    const checked = new Set<string>();
    for (const c of charts) {
      expect(c.audioUrl).toMatch(/^\.\/audio\/lyria\/[a-z0-9-]+\.mp3$/);
      if (checked.has(c.audioUrl!)) continue;
      checked.add(c.audioUrl!);
      const abs = path.resolve(process.cwd(), 'public', c.audioUrl!.slice(2));
      expect(fs.existsSync(abs)).toBe(true);
      expect(fs.statSync(abs).size).toBeGreaterThan(500_000);
    }
  });

  it('every chart has sorted notes, valid holds, DROP HITs, and zero same-lane overlaps', () => {
    for (const c of charts) {
      expect(c.notes.length).toBeGreaterThan(100);
      expect(c.notes.some((n) => n.isDropHit)).toBe(true);
      const lastEndByLane = new Map<number, number>();
      let prevTime = -1;
      for (const n of c.notes) {
        expect(n.timeMs).toBeGreaterThanOrEqual(prevTime);
        prevTime = n.timeMs;
        if (c.keyMode === '5k+s') {
          expect(n.lane).toBeGreaterThanOrEqual(0);
          expect(n.lane).toBeLessThanOrEqual(5);
        } else {
          expect(n.lane).toBeGreaterThanOrEqual(0);
          expect(n.lane).toBeLessThanOrEqual(3);
        }
        const prevEnd = lastEndByLane.get(n.lane);
        if (prevEnd !== undefined) {
          expect(n.timeMs).toBeGreaterThan(prevEnd);
        }
        const end = n.endTimeMs ?? n.timeMs;
        expect(end).toBeGreaterThanOrEqual(n.timeMs);
        lastEndByLane.set(n.lane, end);
      }
    }
  });
});
