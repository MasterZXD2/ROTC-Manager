# ROTC Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> ตรวจว่า workflow นั้นติดตั้งอยู่ก่อนเรียกใช้งาน หากไม่มีให้ทำขั้นตอนในแชตเดิม ไม่ติดตั้งเครื่องมือเพิ่มโดยอัตโนมัติ เอกสารนี้เป็นแผน ไม่ใช่คำสั่งเริ่มแก้ระบบ

**Goal:** ส่งมอบข้อกำหนดที่อนุมัติครบ โดยรักษาสิทธิ์และข้อมูลเดิม
**Architecture:** ใช้ UI/Firestore เดิม เพิ่ม callable เฉพาะคะแนนและ mutation ที่ต้องยืนยัน actor ใช้ scheduled Functions สำหรับเวรและ cleanup และ event trigger สำหรับ inbox/audit ของข้อมูลเดิม แบ่งสี่ชุดงานที่ตรวจรับแยกกัน
**Tech Stack:** Next.js 15, React 18, TypeScript, Firebase JS 10, firebase-functions 6, Node test runner
**Spec:** ../specs/2026-12-05-rotc-improvements-design.md

## Global Constraints
- Timezone: Asia/Bangkok; scheduler เวร 00:00; วันหยุดไม่ใช้คิวเพิ่ม
- คะแนนเริ่ม 100 สูงสุด 100; ค่าออกแบบเสนอขั้นต่ำ 0, จำนวนเต็ม และเกณฑ์หักเริ่มต้น 20
- ประวัติทั้งหมด 15 วัน; inbox 30 วัน; ไม่เปลี่ยน retention ของ checkins
- ครูทำเฉพาะปีตนเอง; แอดมินนักเรียนไม่มีสิทธิ์ปรับคะแนน/ตั้ง auto; เกณฑ์คะแนนและรอบใหม่เฉพาะ top_admin
- ข้อมูลผู้ปรับที่ซ่อนต้องไม่อยู่ในเอกสารที่นักเรียนอ่านได้
- ไม่ติดตั้ง dependency เพื่อ utility ไม่กี่บรรทัด ไม่เปลี่ยน UI framework ไม่ refactor ทั้ง actions.ts
- เพิ่ม collection แล้วต้องอัปเดต backup, reset, delete-account และ maintenance coverage ในชุดงานเดียวกัน
- คำสั่ง/ชื่อไฟล์ Create ด้านล่างเป็นสิ่งที่จะสร้างในอนาคต ยังไม่มีการเพิ่ม source code จากงานวางแผนนี้

## ชุด A — คำนำหน้าและ UI เดิม
### Task A1: คำนำหน้าตั้งแต่สมัครถึงส่งออก
**Modify:** src/lib/types.ts, src/lib/profile.ts, src/lib/actions.ts, src/app/register/page.tsx, src/components/EditUserModal.tsx, src/components/BulkImportModal.tsx, src/components/RosterExportModal.tsx, src/components/UserEvaluationTab.tsx, src/app/admin-teacher/page.tsx, src/app/top-admin/users/page.tsx, firestore.rules
**Test:** tests/profile.test.cjs, tests/backup.test.cjs
**Interface:** UserDoc.title และ PendingStudentDoc.title เป็น optional enum; formatUserName(user: { title?: string; fullName: string }, includeTitle = true): string อยู่ใน profile.ts และใช้กับรายชื่อ/ส่งออกที่อยู่ใน scope

- [ ] เพิ่ม test loader แบบ transpileModule ตาม tests/backup.test.cjs แล้วเพิ่ม assertion ด้านล่าง รัน node --test tests/profile.test.cjs ให้ล้มเพราะ helper ยังไม่มี
```js
assert.equal(formatUserName({ title: "นาย", fullName: "สมชาย ใจดี" }), "นายสมชาย ใจดี");
assert.equal(formatUserName({ title: "นาย", fullName: "สมชาย ใจดี" }, false), "สมชาย ใจดี");
assert.equal(formatUserName({ fullName: "สมชาย ใจดี" }), "สมชาย ใจดี");
```
- [ ] เพิ่ม field/form enum validation ที่ฝั่งบันทึกและ rules; ชื่อเก่าแสดงได้ ไม่เพิ่ม title เป็นเงื่อนไขบังคับ redirect ใน isProfileComplete
- [ ] helper ต่อ title กับชื่อที่ trim แล้ว; อย่า strip คำนำหน้าที่ฝังใน fullName เก่าโดยเดา ให้ผู้ดูแลแก้ข้อมูลเมื่อพบชื่อซ้ำ
- [ ] เพิ่ม toggle ส่งออกค่าเริ่มต้นแสดงคำนำหน้า ตรวจ preview editor และไฟล์ XLSX ใช้ค่าตรงกัน และรองรับ import ที่ไม่มีคอลัมน์นี้
- [ ] รัน profile test และ test:backup ตรวจสมัคร/แก้ไข/ส่งออกโดยใช้ นาย นางสาว นาง และผู้ใช้เก่าไม่มีค่า
- [ ] ตรวจ diff เฉพาะชุดนี้ แล้ว commit เมื่อเริ่มงาน implementation จริง

### Task A2: ปุ่มจัดการและกล่องจราจร
**Modify:** src/app/admin-teacher/page.tsx, src/app/top-admin/users/page.tsx, src/components/AdminGroupsTab.tsx; หา route เจ้าของกล่องด้วย rg ตามคำว่า จราจรวันนี้/จราจรต่อไป ก่อนแก้
**Check routes:** src/app/admin-student/page.tsx, src/app/student/checkin/page.tsx, src/components/TrafficCheckin.tsx
**Contract:** filter เปลี่ยนเฉพาะรายการที่เห็น ไม่เปลี่ยนสิทธิ์ต่อผู้ใช้; กล่องวันนี้ทั้งหมดมาก่อนกล่องถัดไปทั้งหมด

- [ ] เปิดหน้าจริงและทำซ้ำบัคทุกชั้นปีกับ role ครูและ top_admin ทั้ง desktop/mobile บันทึกว่าปุ่มไม่ render หรืออยู่นอก viewport
- [ ] ตรวจ caller ของส่วนตารางและสิทธิ์ backend ก่อนแก้ root cause เท่านั้น ไม่เปิดให้ครูแก้ผู้ใช้ต่างปีเพื่อทำให้ปุ่มปรากฏ
- [ ] เปลี่ยนการแสดงชื่อในกลุ่ม/กลุ่มถัดไปเป็น fullName และเพิ่ม search เฉพาะ edit modal ที่ขาด โดยใช้ pattern search ใน add-member modal เดิม
- [ ] จัด render กล่องวันนี้เป็นกลุ่มแรก และกล่องถัดไปเป็นกลุ่มที่สอง โดยไม่เปลี่ยนกติกาเช็กอิน
- [ ] ตรวจรายชื่อเป้าหมายเดิมก่อน/หลังสลับ filter, เปิด edit modal, cancel delete, ค้นหาภาษาไทย/ไม่พบข้อมูล และลำดับกล่องทุกปี ไม่ทดสอบลบบัญชีจริง

## ชุด B — คะแนนความประพฤติ
### Task B1: กติกา คะแนนแบบธุรกรรม และข้อมูลที่ซ่อน
**Create:** functions/src/conduct.ts, src/lib/conduct.ts, tests/conduct.test.cjs
**Modify:** src/lib/types.ts, src/lib/firebase.ts, functions/src/index.ts, firestore.rules, firestore.indexes.json, firebase.json
**Callable interfaces:**
```ts
type AdjustConductInput = { requestId: string; periodId: string; studentUid: string; delta: number; reason: string; showActor: boolean };
type AdjustConductResult = { entryId: string; score: number };
type StartConductPeriodInput = { requestId: string; label: string; maxDeductionsByYear: Record<string, number> };
type SetConductThresholdInput = { periodId: string; year: number; maxDeduction: number };
// adjustConduct, startConductPeriod และ setConductThreshold อ่าน actor จาก request.auth เท่านั้น
```
**Pure interfaces ใน src/lib/conduct.ts:** nextConductScore(current: number, delta: number): number; conductPassed(score: number, maxDeduction: number): boolean
- [ ] เพิ่ม tests แล้วรัน node --test tests/conduct.test.cjs ให้แดงก่อน implementation
```js
assert.equal(nextConductScore(100, -20), 80);
assert.equal(nextConductScore(80, 10), 90);
assert.equal(conductPassed(80, 20), true);
assert.equal(conductPassed(79, 20), false);
assert.throws(() => nextConductScore(100, 1));
assert.throws(() => nextConductScore(0, -1));
assert.throws(() => nextConductScore(80, 0.5));
```
- [ ] ตรวจ integer/current/delta/ผลรวม 0–100; ปฏิเสธ delta=0 และ reason ว่าง กำหนด reason ยาวไม่เกิน 1000 ตัวอักษร และ requestId รูปแบบ UUID
- [ ] callable อ่าน actor, target, active period, balance, requestId เดิม และ maintenance ใน transaction เดียว ตรวจสถานะ student/leader ของเป้าหมายและชั้นปีจากข้อมูลจริง
- [ ] เขียน balance + private entry + student projection ใน transaction เดียว คืนผลเดิมเมื่อ requestId และ payload เดิมซ้ำ ปฏิเสธ requestId เดิมแต่ payload ต่าง
- [ ] เพิ่ม getFunctions(firebaseApp(), "asia-southeast1") โดยใช้ Firebase dependency เดิม; export callables และตั้ง functions source ใน firebase.json
- [ ] เพิ่ม rule/read index สำหรับเจ้าของคะแนนและครูตามปี ปฏิเสธ client write ของยอดคะแนน/projection/private entries ไม่ใช้ UI เป็น authorization
- [ ] Emulator assertions: student/leader-admin ปรับไม่ได้ ครูต่างปีไม่ได้ top_admin ได้, concurrent -10 สองครั้งจาก100เหลือ80, duplicate request หักครั้งเดียว, hidden actor อ่านผ่าน SDK ไม่ได้
- [ ] เปิดรอบใหม่ต้อง transaction ปิดรอบเก่า/ตั้ง active ใหม่ เกณฑ์ปี1–5ครบและอยู่0–100 คำขอคะแนนรอบเก่าที่แข่งกับการเปิดรอบใหม่ต้องถูกปฏิเสธ

### Task B2: หน้าจัดการ หน้างาน และผลประเมิน
**Create:** src/components/ConductPanel.tsx, src/components/StudentConductCard.tsx, src/app/top-admin/conduct/page.tsx, src/app/admin-teacher/conduct/page.tsx
**Modify:** src/components/MyDutyView.tsx, src/components/UserEvaluationTab.tsx, src/app/admin-teacher/page.tsx, src/app/top-admin/page.tsx, src/app/admin-student/page.tsx
**Consumes:** callable/input จาก B1 และ collections ตาม spec; ไม่ใช้ characterEvaluations เป็นยอดคะแนน
- [ ] เพิ่มหน้าครู/ผู้ดูแล เลือกปี/คน รายการ + หรือ - เหตุผล ตัวเลือกเปิดเผยชื่อ และสรุปคะแนนก่อน/หลังใน dialog ก่อนส่ง
- [ ] ครู lock ปีของตน; top_admin ตั้งเกณฑ์และเปิดรอบใหม่ได้ มีข้อความชัดว่าข้อมูลคะแนนเก่าเก็บไว้และผลรวมอาจเปลี่ยน
- [ ] หน้างานใช้ StudentConductCard แยกคะแนนความประพฤติออกจากเปอร์เซ็นต์งาน แสดงเหตุผล/เวลา/ชื่อที่อนุญาต มี loading/error/empty และรอบก่อนหน้า
- [ ] UserEvaluationTab อ่านยอด/เกณฑ์ของรอบที่เลือก แทน boolean evaluated และเปลี่ยน export header/value ให้เป็นคะแนนและผ่าน/ไม่ผ่าน
- [ ] ตรวจ 80/79 ที่เกณฑ์20, คืนคะแนน, ชื่อซ่อนทุกมุมมอง, รอบเก่าไม่ถูก reset, และผลผ่านรวมยังต้องผ่านงานและกิจกรรม

### Task B3: สำรอง กู้คืน และวงจรข้อมูล
**Modify:** src/lib/backup-format.ts, src/lib/backup.ts, src/lib/backup-excel.ts, src/components/BackupRestore.tsx, src/lib/actions.ts, functions/src/roles.ts, firestore.rules, tests/backup.test.cjs
**Produces:** รูปแบบ backup ใหม่ที่มี collections ตาม spec และ loader ที่อ่าน v1 เดิมได้อย่างปลอดภัย
- [ ] เพิ่ม fixture v1, รูปแบบใหม่, hidden actor และรอบปิด; ทดสอบ export/restore และ reset โดยไม่ลบรอบคะแนนเก่า
- [ ] เพิ่ม version ใหม่แทนการเปลี่ยน required collection ของ v1; ตรวจ checksum ของไฟล์ต้นฉบับก่อน normalize และแสดงผลกระทบของ restore ให้ครบ
- [ ] ไฟล์ v1 ที่ไม่มีข้อมูลใหม่ต้องไม่ลบคะแนน/inbox/เวรที่มีอยู่โดยเงียบ ๆ หากความสัมพันธ์กับผู้ใช้ไม่ตรง ให้ปฏิเสธ restore พร้อมเหตุผล
- [ ] แยกชุดข้อมูลล้างเทอมออกจากบัญชี/rอบคะแนนอย่าง explicit; เพิ่ม collections ใหม่ใน maintenance rules และการลบบัญชีตาม spec
- [ ] กำหนด operationId ของ restore ให้ติดตามการเขียนได้จน trigger ทำงานจบ ไม่อาศัย maintenance.active ณ เวลาที่ trigger มาถึงเพียงอย่างเดียว
- [ ] รัน npm run test:backup ให้ผ่านก่อนส่งชุดคะแนน ห้ามเปิด feature ถ้า backup/restore ของข้อมูลใหม่ยังไม่ครบ

## ชุด C — เวรอัตโนมัติ
### Task C1: รอบรายวันและ scheduler
**Create:** functions/src/duty.ts, tests/duty-rotation.test.cjs
**Modify:** functions/src/index.ts, src/lib/actions.ts, src/lib/types.ts, src/components/AdminGroupsTab.tsx, firestore.rules, firestore.indexes.json, src/lib/backup-format.ts, src/lib/backup.ts
**Interface:** rotateDutyDaily scheduled 0 0 * * * / Asia/Bangkok; dutyDays id = dayKey + "_" + year; รูปแบบ field ตาม spec
- [ ] เพิ่ม regression scenarios ใน Emulator: เวรศุกร์, วันจันทร์หยุดพิเศษ, กลุ่มสุดท้าย, manual pass/fail ก่อนเที่ยงคืน, retry ซ้ำ, ปิด auto, ไม่มีกลุ่ม และไม่มีสมาชิก
- [ ] กำหนดเวรวันเริ่มเปิดจากกลุ่มแรกที่ยังไม่ติ๊ก ณ ตอนเปิด บันทึกวันเริ่มและ snapshot; ไม่สร้างประวัติก่อนเปิดใช้
- [ ] วันเวรที่ล็อกไว้เป็นแหล่งอ้างอิงสำหรับทั้ง manual และ automatic; แก้ checkGroup/uncheckGroup เฉพาะ mode auto ให้รักษา dayKey ของงานนั้น
- [ ] Scheduler ปิดวันที่ผ่านไปและจัดวันใหม่แบบ transaction/checkpoint: skip วันหยุด, คง fail ที่คนตรวจ, วนคิวเมื่อครบ, กันประมวลผลวันเดียวกันซ้ำ
- [ ] ถ้าไม่มี assignment/snapshot พอจะยืนยันช่วงที่ขาด หยุดเฉพาะปีนั้นและแจ้ง top_admin ว่าต้องเลือกวันเริ่มใหม่ ห้ามเดาแล้วติ๊กผ่านย้อนหลัง
- [ ] ตั้งค่า auto/วันหยุดแยกปีและ rule field-level; ปิด auto แล้วกลับ manual โดยเก็บ dutyDays เดิม ไม่ catch up ช่วงที่ปิด
- [ ] ทดสอบ scheduler ขณะ maintenance ต้องไม่เขียนข้อมูล และ retry หลังปลด maintenance ไม่ทำซ้ำ; verify “ติ๊กผ่าน” ไม่สร้าง checkins
- [ ] อัปเดตทุก consumer ของคิวเวรจาก rg คำ currentDuty/currentGroup/checkStatus และ backup ใหม่ในชุดเดียวกัน

## ชุด D — Inbox และประวัติ
### Task D1: บันทึกเหตุการณ์ที่เชื่อถือได้
**Create:** functions/src/events.ts, tests/events.test.cjs
**Modify:** functions/src/index.ts, src/lib/actions.ts, firestore.rules; mutation caller อื่นเฉพาะที่ต้องเพิ่ม actor/operation metadata
**Interface:** eventId จาก server event หรือ requestId; activityLogs.timestamp เป็น epoch ms ตามข้อมูลเดิม; actor = user หรือ system
- [ ] ทำตาราง mutation -> collection -> actor source -> eventId ให้ครบรายการใน spec โดย rg setDoc/updateDoc/deleteDoc/writeBatch เฉพาะ src และ functions/src
- [ ] ตรวจ SDK รองรับ onDocumentWrittenWithAuthContext; ใช้ authId ที่เชื่อถือได้สำหรับ client writes และ operation record ของ server functions
- [ ] กำหนด allowlist fields ต่อชนิด event เพื่อทำ before/after เฉพาะที่เปลี่ยน redact codes/token และแยก account deletion จาก cleanup
- [ ] เลิก logActivity ซ้ำเฉพาะ path ที่ย้ายให้ trigger รับผิดชอบ คง historical log เดิมอ่านได้ ไม่ trigger จาก audit/inbox/projection เอง
- [ ] ทดสอบ event ซ้ำได้ log เดียว, ชื่อ actor ไม่ถูกปลอมโดย client, delete มี before, ไม่มี secret, restore ไม่ปล่อย event ธุรกิจซ้ำ
- [ ] งาน manual/score/scheduler ที่ต้องได้ทั้ง mutation และ log พร้อมกันให้เขียนด้วย transaction หรือ durable operation record ที่ retry ได้

### Task D2: จดหมายส่วนตัวและไอคอน
**Create:** functions/src/notifications.ts, src/components/NotificationBell.tsx, src/app/student/notifications/page.tsx, tests/notifications.test.cjs
**Modify:** functions/src/index.ts, src/app/student/checkin/page.tsx, src/app/student/duty/page.tsx, src/app/student/history/page.tsx, src/app/student/shifts/page.tsx, src/app/admin-student/page.tsx, firestore.rules, firestore.indexes.json, src/lib/backup-format.ts
**Consumes:** eventId/actor source จาก D1; private conduct event จาก B1; dutyDays จาก C1
**Interface:** notification id = eventId + "_" + uid; fields ตาม spec; นักเรียนแก้ readAt เท่านั้น
- [ ] เพิ่ม recipient matrix: คะแนนส่งเจ้าของ, เวรส่งสมาชิกของวันนั้น, ซ่อมส่งผู้ถูกเปลี่ยนสถานะ, งาน/กิจกรรมส่งกลุ่มเป้าหมายของปีนั้น รวมหัวหน้านักเรียน
- [ ] ทดสอบ replay event ไม่เพิ่มจำนวนจดหมาย, ไม่มีแจ้งเวรวันหยุด, read ของผู้อื่นถูกปฏิเสธ, hidden actor ไม่อยู่ใน payload
- [ ] ส่งแบบ chunk/retry ด้วย deterministic id; event เดิมแต่ผู้รับเดิมไม่ซ้ำ ไม่ส่งเหตุการณ์เก่าจาก restore
- [ ] เพิ่ม Bell ลง header ที่มีอยู่และ inbox แบบรายการ+รายละเอียด ใช้ Dialog/Card/Button เดิม รองรับ keyboard focus และ label ภาษาไทย
- [ ] target เป็น route ภายในที่กำหนดตาม event ไม่รับ URL อิสระ; ลิงก์รายการถูกลบแสดงข้อความว่าไม่มีแล้วอย่างปลอดภัย
- [ ] read/unread badge ตรงกับข้อความไม่หมดอายุ และ allow student/admin_student เจ้าของ inbox; ไม่ติดตั้ง push SDK
- [ ] อัปเดต backup ของ notifications และ dutyDays พร้อม tests เพื่อให้ชุด D ส่งมอบได้ครบ

### Task D3: ประวัติครบและ retention แยกกัน
**Modify:** src/app/top-admin/history/page.tsx, functions/src/cleanup.ts, src/lib/actions.ts, functions/src/index.ts, firestore.indexes.json
**Create:** tests/retention.test.cjs
**Interface:** auditCutoff = now - 15*86400000; inboxCutoff = now - 30*86400000; checkin cutoff เดิมไม่เปลี่ยน
- [ ] เขียน tests cutoff ก่อน/ตรง/หลังขอบ, logs มากกว่า500 และ notifications ที่อ่าน/ยังไม่อ่าน โดย expire จาก createdAt ไม่ใช่ readAt
```js
const now = Date.parse("2026-12-05T00:00:00+07:00");
assert.equal(new Date(now - 15 * 86400000).toISOString(), "2026-11-19T17:00:00.000Z");
assert.equal(new Date(now - 30 * 86400000).toISOString(), "2026-11-04T17:00:00.000Z");
```
- [ ] เอาการลบ activityLogs ด้วย retention ของ checkins ออกจาก client cleanup เดิม แล้วสร้าง server cleanup รายชั่วโมงแยกขอบเขต
- [ ] query timestamp < cutoff, batch ไม่เกิน400, อ่าน maintenance ก่อน mutation แต่ละ batch และ retry หลัง failure ได้
- [ ] หน้าประวัติเลือกวันนี้/7วัน/15วัน กรอง type/year ฝั่ง query ก่อนแบ่งหน้า orderBy timestamp + documentId ใช้ cursor กันรายการข้ามเมื่อ timestamp เท่ากัน
- [ ] แสดง actor/target/before/after/reason และข้อความ fallback สำหรับ log เก่าที่ยังไม่มี field ใหม่
- [ ] พิสูจน์ cleanup ไม่ลบ checkins, dutyLogs หรือ conductEntries และหน้าไม่แสดง log เกิน15วันแม้ cleanup ล่าช้า

## ตรวจรวมและส่งมอบ
- [ ] รัน targeted tests ของชุดที่เปลี่ยนก่อน แล้ว npm run typecheck, npm run test:backup, npm run test:sw, npm --prefix functions run build และ npm run build เมื่อทุกชุดพร้อม
- [ ] ใช้ Firebase Emulator ทดสอบ callable/rules/scheduler ด้วยบัญชี student, admin_student, ครูปี1, ครูปี2 และ top_admin; ไม่ใช้ข้อมูล production เพื่อทดสอบการลบ
- [ ] ตรวจ UI บนจอแคบและ desktop สำหรับรายชื่อ คิววันนี้/ถัดไป หน้าเพิ่มคะแนน inbox และผลส่งออกจริง
- [ ] ก่อนเสนอ deploy ตรวจ Firebase Functions source/runtime, Scheduler/billing, region, indexes และ backup ที่กู้คืนได้; auto ยังปิดจน backend พร้อม
- [ ] เตรียม rollback: ปิด auto/หยุด producers, คืนหน้าเดิมได้โดยไม่ลบ title/ledger/dutyDays; การย้อนผลประเมินต้องอธิบายว่ากลับไปใช้ boolean เก่า
- [ ] รายงานหลักฐาน test/build และข้อจำกัดที่ยังไม่ได้ตรวจ ไม่อ้างว่าบัคหายก่อน reproduce/verify
