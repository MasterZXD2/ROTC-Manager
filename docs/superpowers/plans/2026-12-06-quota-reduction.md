# Firebase Spark quota reduction

Approved scope: the eight findings in the quota review. Implement inline; no delegated work, paid services, production test data, or weakened Rules.

- [x] Bound AttendanceStats history at the query; stop hidden-tab checkin listeners.
- [x] Share inbox subscriptions; store shared-message read receipts privately, with Rules, cleanup, compatible backup/reset support.
- [x] Cool down maintenance across local tabs; check duty due state before querying groups; avoid repeated conduct initialization.
- [x] Reset duty checks with one queue read, retaining per-group audited transactions and existing partial-failure behavior to stay within Rules access limits.
- [x] Fetch only active conduct period; no balances before student selection; load student history on expansion with an explicit load-more action.
- [x] Cache complete evaluation snapshots briefly with the installed React Query, explicit update time/refresh, no truncation of calculation/export inputs.
- [x] Regression tests: bounded read counts, receipts ownership, reset concurrency/state, existing report tests on demo emulator; typecheck/build and browser checks.
- [x] Update free-tier limits.
- [x] Merge/push main and deploy only Firestore rules/indexes + Hosting under the earlier release authorization.

Files: AttendanceStats, admin role pages, use-notifications/providers/inbox, SparkMaintenance, duty-actions/actions, use-conduct/ConductPanel/StudentConductCard, UserEvaluationTab, backup-format/spark-maintenance, firestore.rules/indexes and targeted tests.

Compatibility: retain legacy notification readBy; accept existing v1/v2 backup files without receipts. Preserve detailed conduct evidence. Evaluation remains complete for the chosen year/all years; results are timestamped snapshots instead of continuous raw-event subscriptions. No scheduler while all browsers are closed.

Validation: final production build passed; full demo-emulator suite 56/56 passed, no skips. Browser checks passed for teacher/top conduct, adjustment reversal, student lazy history (50 then 57), shared inbox subscriptions/private receipts, evaluation refresh, and leader rotation toggle. Screenshots inspected on desktop and mobile. Mock read counts are regression evidence, not measured production savings.

Release: main pushed (7014b19); Firestore rules/indexes and Hosting deployed to rotc-manager. All 36 indexes READY before Hosting release; existing unrelated index retained. Production root, top-admin/users and student/inbox returned HTTP 200 with SHA-256 matching local build artifacts. Production data queries were not used for smoke testing; live quota savings are not yet measured.


