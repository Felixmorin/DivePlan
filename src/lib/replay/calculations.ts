export type SessionObservation = {
    date: string;
    startedAt: string | null;
    completedAt: string | null;
    status: string;
};
export function sessionStatistics(rows: SessionObservation[]) {
    const completed = rows.filter(r => r.status === 'COMPLETED');
    const timed = completed.filter(r => r.startedAt && r.completedAt && new Date(r.completedAt).getTime() > new Date(r.startedAt).getTime());
    const minutes = timed.reduce((n, r) => n + (new Date(r.completedAt!).getTime() - new Date(r.startedAt!).getTime()) / 60000, 0);
    let streak = 0, best = 0;
    const months = new Map<string, number>();
    for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
        if (row.status === 'COMPLETED') {
            streak++;
            best = Math.max(best, streak);
            months.set(row.date.slice(0, 7), (months.get(row.date.slice(0, 7)) ?? 0) + 1);
        }
        else
            streak = 0;
    }
    return { minutes: timed.length ? minutes : null, timed: timed.length, completed: completed.length, best, month: [...months].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
}
export type RatingObservation = {
    code: string;
    height: string;
    date: string;
    rating: number;
};
export function progression(rows: RatingObservation[], method: 'halves' | 'first-last', code = '', height = '') {
    const groups = new Map<string, RatingObservation[]>();
    for (const row of rows) {
        if ((code && row.code !== code) || (height && row.height !== height))
            continue;
        const key = `${row.code} · ${row.height}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups].flatMap(([label, points]) => { points.sort((a, b) => a.date.localeCompare(b.date)); if (points.length < 6)
        return []; const count = method === 'first-last' ? 3 : Math.floor(points.length / 2); const a = points.slice(0, count), b = points.slice(-count); if (a.at(-1)!.date === b[0].date)
        return []; const avg = (r: RatingObservation[]) => r.reduce((n, p) => n + p.rating, 0) / r.length; return [{ label, initial: avg(a), final: avg(b), delta: avg(b) - avg(a), points }]; }).sort((a, b) => b.delta - a.delta)[0] ?? null;
}
