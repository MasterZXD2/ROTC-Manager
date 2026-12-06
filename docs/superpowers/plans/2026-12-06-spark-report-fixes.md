# Spark report fixes

Goal: implement the nine approved report items without paid Firebase services.
Architecture: retain Firestore client transactions and Rules; use current term automatically, immutable score reversals, personal notifications, and one duty state for manual/automatic changes. Work inline as requested.

- [x] Reproduce code expiry/legacy role failures; fix server timestamp expiry and collisions in actions/Rules. Test invitation and both emergency flows.
- [x] Replace year-wide task/activity notices with personal completion/checkin notices in audited-firestore/use-notifications/Rules. Test recipient isolation and retries.
- [x] Add linked, once-only conduct reversals with authorization and bounds; current term initialization/reset preserving old evidence and thresholds. Update backup verification and tests.
- [x] Permit student admins to manage only their year rotation settings/state. Support manual checks, undo, pause/resume without double advancement; preserve checkins and duty logs. Test concurrency, holiday and pause paths.
- [x] Move conduct into navigation; searchable students, reversal controls, collapsed history, current-term-only UI, threshold colors and final result last.
- [x] Run emulator suites, production build and browser checks; update free-plan limits; merge and deploy rules/indexes/hosting only, verify release.

Accepted details: checking a student's task sends only that student a notice; creating tasks sends none. Score reversals preserve evidence and reject an out-of-range result rather than silently losing points. Student admin gains duty permissions, never conduct/threshold permissions. No closed-browser scheduler or push.

Validation: 49/49 emulator/unit tests, production build, Edge desktop/mobile UI interactions (no console/page errors). Rules and Hosting deployed to rotc-manager; four served routes match local build hashes. No production student writes used for testing.
