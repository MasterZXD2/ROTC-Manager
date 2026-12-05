# ROTC-Manager

## ตรวจสอบการแก้ไข

ติดตั้ง dependencies ที่รากโปรเจกต์และ `functions` ก่อนใช้ `npm test` และ `npm run build`
การทดสอบฐานข้อมูลจะข้ามเมื่อไม่ได้กำหนด emulator; ใช้ Java 21 และเปิด emulator แยก terminal:

```powershell
firebase emulators:start --only firestore --project demo-rotc-backup
$env:ROTC_FIRESTORE_TEST_HOST = '127.0.0.1:8080'
npm test
```

ชุดทดสอบล้างข้อมูลในโปรเจกต์จำลอง `demo-rotc-backup` และรันตามลำดับ เพราะใช้ฐานข้อมูลเดียวกัน

## ส่งขึ้นระบบ

`npm run deploy` ส่ง Firestore rules/indexes, Functions และ Hosting ตามลำดับ
Firebase ต้องเปิดใช้งาน billing และรองรับ Cloud Functions / Cloud Scheduler; ตรวจว่า indexes สร้างเสร็จก่อนใช้งานจริง
การส่งเฉพาะ Hosting จะไม่เปิดระบบแจ้งเตือน คะแนน หรือการเลื่อนเวรใหม่

หลังติดตั้ง ผู้ดูแลสูงสุดเปิดรอบคะแนนในหน้าคะแนนความประพฤติ (เริ่ม 100 คะแนน เกณฑ์เริ่มต้นหักไม่เกิน 20)
เวรอัตโนมัติปิดไว้เริ่มต้น: เปิดแยกชั้นปีและตั้งวันหยุดในหน้ากลุ่มจราจร ระบบทำงานเวลา 00:00 น. ประเทศไทย
ประวัติทั้งหมดเก็บ 15 วัน กล่องจดหมายเก็บ 30 วัน; การล้างรายชั่วโมงไม่ลบหลักฐานคะแนนถาวร

ข้อกำหนดและแผน: [แบบระบบ](docs/superpowers/specs/2026-12-05-rotc-improvements-design.md) · [แผนงาน](docs/superpowers/plans/2026-12-05-rotc-improvements.md)

