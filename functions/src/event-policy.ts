const FIELDS: Record<string, string[]> = {
    users: ['title', 'fullName', 'nickname', 'classroom', 'studentId', 'year', 'role', 'status', 'isTester', 'isTrafficRepair'],
    pendingStudents: ['title', 'fullName', 'studentId', 'year', 'classroom'],
    groups: ['number', 'year', 'note', 'order', 'memberUids', 'members', 'checkStatus', 'checkedAt'],
    yearConfigs: ['year', 'passingPercent', 'autoRotateEnabled', 'autoRotateFromDay', 'holidayDates'],
    config: ['activePeriodId', 'timeSlots', 'locations', 'allowedRadiusMeters', 'maxAccuracyMeters', 'historyRetentionDays', 'requireInviteCode'],
    tasks: ['name', 'year', 'order'], taskCompletions: ['taskId', 'taskName', 'studentUid', 'year', 'done'],
    activities: ['name', 'year', 'date', 'dateKey', 'startTime', 'endTime', 'locations', 'radiusMeters', 'isOpen', 'isVisible', 'type'],
    checkins: ['userId', 'fullName', 'year', 'timestamp', 'method', 'phase', 'groupId', 'groupName', 'trafficRepair'],
    activityCheckins: ['userId', 'fullName', 'year', 'activityId', 'activityName', 'timestamp', 'method'],
    dutyLogs: ['groupId', 'groupNumber', 'year', 'dayKey', 'checkStatus', 'members', 'source'],
    dutyDays: ['dayKey', 'year', 'group', 'status', 'closedAt', 'source'],
    attendanceExemptions: ['studentUid', 'year', 'dayKey', 'reason'], activityExemptions: ['studentUid', 'year', 'activityId', 'reason'],
    swapRequests: ['requestedBy', 'fromSessionId', 'fromGroupId', 'fromGroupName', 'fromDate', 'toSessionId', 'toDate', 'status', 'reason', 'decisionNote'],
    conductEntries: ['studentUid', 'year', 'periodId', 'delta', 'reason', 'before', 'after', 'showActor'],
    conductPeriods: ['label', 'status', 'maxDeductionsByYear', 'closedAt'],
    characterEvaluations: ['studentUid', 'year', 'evaluated'], sessions: ['year', 'groupId', 'date', 'status'], blockedUsers: ['uid', 'blockedAt']
};
export const AUDITED_COLLECTIONS = Object.keys(FIELDS);
export function eventChanges(collection: string, before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined) {
    const changes: Record<string, {
        before: unknown;
        after: unknown;
    }> = {};
    for (const field of FIELDS[collection] ?? []) {
        const a = before?.[field] ?? null, b = after?.[field] ?? null;
        if (JSON.stringify(a) !== JSON.stringify(b))
            changes[field] = { before: a, after: b };
    }
    return changes;
}
export function isStudentRecipient(user: {
    status?: string;
    role?: string;
}) { return ['student', 'leader'].includes(user.status ?? (['student', 'admin_student'].includes(user.role ?? '') ? 'student' : 'teacher')); }
export function activityNoticeChanged(before: Record<string, unknown> | undefined, after: Record<string, unknown>) { return !before || ['date', 'dateKey', 'startTime', 'endTime', 'locations', 'year', 'isVisible', 'isOpen'].some(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])); }
