type Point = { x: number; y: number };

/** Nudge points apart until none are closer than `gap`, staying inside the photo. */
export function spread(points: Point[], gap: number, width: number, height: number): Point[] {
  const out = points.map((p) => ({ ...p }));
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const dx = out[j].x - out[i].x || 0.01 * (j - i);
        const dy = out[j].y - out[i].y;
        const distance = Math.hypot(dx, dy);
        if (distance >= gap - 0.5) continue;
        const push = (gap - distance) / 2 / distance;
        out[i] = { x: out[i].x - dx * push, y: out[i].y - dy * push };
        out[j] = { x: out[j].x + dx * push, y: out[j].y + dy * push };
        moved = true;
      }
    }
    for (const p of out) {
      p.x = Math.min(Math.max(p.x, gap / 2), width - gap / 2);
      p.y = Math.min(Math.max(p.y, gap / 2), height - gap / 2);
    }
    if (!moved) break;
  }
  return out;
}
