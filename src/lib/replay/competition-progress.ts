import type { ReplaySettings } from "./edition-2026";

/** Keep each height separate: totals from different events are not comparable. */
export function competitionProgress(results: ReplaySettings["results"], start: string, end: string) {
  const groups = new Map<number, { date: string; points: number }[]>();
  for (const result of results) {
    if (result.points === undefined || result.date < start || result.date > end) continue;
    const points = groups.get(result.height) ?? [];
    points.push({ date: result.date, points: result.points });
    groups.set(result.height, points);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([height, points]) => {
    points.sort((a, b) => a.date.localeCompare(b.date));
    const first = points[0];
    const last = points[points.length - 1];
    const comparable = first.date !== last.date;
    return {
      height, points,
      change: comparable && first.points > 0 ? (last.points - first.points) / first.points : null,
    };
  });
}
