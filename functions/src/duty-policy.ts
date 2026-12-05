export function nextDay(day: string): string { return new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10); }
export function isDutyDay(day: string, holidays: string[]): boolean { const weekday = new Date(day + 'T00:00:00Z').getUTCDay(); return weekday !== 0 && weekday !== 6 && !holidays.includes(day); }
export function chooseDuty<T>(day: string, holidays: string[], queue: T[], cursor: number): {
    group: T | null;
    cursor: number;
} {
    if (!isDutyDay(day, holidays) || !queue.length)
        return { group: null, cursor };
    const index = ((cursor % queue.length) + queue.length) % queue.length;
    return { group: queue[index], cursor: (index + 1) % queue.length };
}
