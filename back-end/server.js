require('dotenv').config();
const express  = require('express');
const mongoose = require('mongoose');
const cors     = require('cors');
const path     = require('path');
const bcrypt   = require('bcryptjs');   // npm install bcryptjs
const jwt      = require('jsonwebtoken'); // npm install jsonwebtoken

const app = express();
app.use(cors({ origin: '*', methods: ['GET','POST','PUT','DELETE','OPTIONS'], allowedHeaders: ['Content-Type','Authorization','ngrok-skip-browser-warning'] }));
app.use(express.json({ limit: '10mb' })); // ✅ รองรับ base64 รูปโปรไฟล์
app.use((req, res, next) => {
  res.setHeader('ngrok-skip-browser-warning', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,ngrok-skip-browser-warning');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.static(path.join(__dirname, '..', 'font-end')));

// ── MongoDB ──
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅ MongoDB connected'))
  .catch(err => console.error('❌ MongoDB error:', err));

const JWT_SECRET = process.env.JWT_SECRET || 'myhealth_super_secret_2025';

// ══════════════════════════════════
//  SCHEMAS
// ══════════════════════════════════

const PatientSchema = new mongoose.Schema({
  hn:           { type: String, required: true, unique: true },
  pid:          String,
  name:         String,
  initials:     String,
  age:          Number,
  dob:          { type: String, default: '' },   // ✅ วันเกิด format YYYY-MM-DD
  gender:       String,
  blood:        String,
  tel:          String,
  rights:       String,
  profilePhoto: { type: String, default: '' },   // ✅ base64 data URL รูปโปรไฟล์
  meds: [{
    code: String, full: String, qty: Number, dose: Number
  }]
}, { timestamps: true });

const ScanLogSchema = new mongoose.Schema({
  patientId: String,
  medCode:   String,
  medFull:   String,
  qty:       Number,
  remainingAfterScan: Number,   // ✅ ยาคงเหลือ ณ เวลาที่สแกน (snapshot)
  scannedAt: { type: Date, default: Date.now },
  dateKey:   String,
  slotKey:   String,            // ✅ slot ที่สแกน เช่น "เช้า", "เที่ยง", "เย็น", "ก่อนนอน"
  isLate:    Boolean,           // ✅ สแกนล่าช้า
});

const SymptomSchema = new mongoose.Schema({
  patientId: String,
  medCode:   String,
  medFull:   String,                              // ✅ ชื่อยา
  time: String, date: String, dateKey: String,
  savedAt:   String,                              // ✅ เวลาที่กรอกผลข้างเคียง (ISO string)
  icons: [String], desc: String, med: String
}, { timestamps: true });

const MedicineDetailSchema = new mongoose.Schema({
  patientHn:    { type: String, required: true },
  medicineName: String,
  medicineCode: String,
  receivedDate: String,
  usageType:    String,
  durationDays: Number,
  route:        String,
  doseAmount:   Number,
  unit:         String,
  timings:      [String],
  freqPerDay:    Number,
  initialQuantity: Number,   // ✅ จำนวนตั้งต้น (ไม่ลดเมื่อสแกน)
  totalQuantity: Number,     // ✅ จำนวนคงเหลือ (ลดทุกครั้งที่สแกน)
  savedAt:      { type: Date, default: Date.now }
}, { timestamps: true });

// ── 🆕 USER SCHEMA (สำหรับ Login/Register) ──
const UserSchema = new mongoose.Schema({
  hn:       { type: String, required: true, unique: true },
  username: { type: String, required: true, unique: true }, // เก็บค่าเดียวกับ hn
  password: { type: String, required: true },
  role:     { type: String, default: 'patient' },
}, { timestamps: true });

// ── MEDICATION MASTER (medications collection) ──
const MedicationSchema = new mongoose.Schema({
  name:        { type: String, required: true, unique: true },
  code:        { type: String, required: true, unique: true },
  description: { type: String, default: '' },
  image:       { type: String, default: '' },  // base64 data URL
}, { timestamps: true });

const Patient        = mongoose.model('Patient',        PatientSchema);
const ScanLog        = mongoose.model('ScanLog',        ScanLogSchema);
const Symptom        = mongoose.model('Symptom',        SymptomSchema);
const MedicineDetail = mongoose.model('MedicineDetail', MedicineDetailSchema, 'medicinedetails');
const User           = mongoose.model('User',           UserSchema);
const Medication     = mongoose.model('Medication',     MedicationSchema, 'medications');

// ══════════════════════════════════
//  MIDDLEWARE — ตรวจสอบ JWT Token
// ══════════════════════════════════
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer <token>
  if (!token) return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อน' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // { userId, hn }
    next();
  } catch {
    res.status(401).json({ error: 'Token ไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
  }
}

// ══════════════════════════════════
//  ROUTES — AUTH (Login / Register)
// ══════════════════════════════════

// 📝 REGISTER — สมัครสมาชิกใหม่ (กรอก เลขบัตรประชาชน + Password)
app.post('/api/register', async (req, res) => {
  try {
    const { pid, password } = req.body;
    const pidClean = (pid || '').trim();

    if (!pidClean || !password)
      return res.status(400).json({ error: 'กรุณากรอกเลขบัตรประชาชนและรหัสผ่าน' });

    if (!/^\d{13}$/.test(pidClean))
      return res.status(400).json({ error: 'เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก' });

    if (password.length < 4)
      return res.status(400).json({ error: 'รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร' });

    // ตรวจว่าเลขบัตรประชาชนมีในระบบของแพทย์แล้ว
    const patient = await Patient.findOne({ pid: pidClean });
    if (!patient)
      return res.status(404).json({ error: 'ไม่พบเลขบัตรประชาชนนี้ในระบบ กรุณาติดต่อเจ้าหน้าที่' });

    // ตรวจซ้ำ (1 บัตรประชาชน = 1 บัญชีเท่านั้น)
    const existing = await User.findOne({ hn: patient.hn });
    if (existing)
      return res.status(409).json({ error: 'เลขบัตรประชาชนนี้มีบัญชีผู้ใช้แล้ว กรุณาเข้าสู่ระบบ' });

    // บันทึก user (username = hn ของคนไข้, password plain text ตามโครงสร้าง DB)
    const user = await User.create({
      hn: patient.hn,
      username: patient.hn,
      password,
      role: 'patient',
    });

    const token = jwt.sign(
      { userId: user._id, hn: user.hn },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.status(201).json({
      message: 'สมัครสมาชิกสำเร็จ',
      token,
      user: { hn: user.hn, username: user.username },
      patient,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 🔑 LOGIN — เข้าสู่ระบบด้วย เลขบัตรประชาชน + Password
app.post('/api/login', async (req, res) => {
  try {
    const { pid, password } = req.body; // pid = เลขบัตรประชาชนที่กรอก
    const pidClean = (pid || '').trim();

    if (!pidClean || !password)
      return res.status(400).json({ error: 'กรุณากรอกเลขบัตรประชาชนและรหัสผ่าน' });

    // หา patient จากเลขบัตรประชาชนก่อน เพื่อให้ได้ HN
    const patient = await Patient.findOne({ pid: pidClean });
    if (!patient)
      return res.status(401).json({ error: 'เลขบัตรประชาชนหรือรหัสผ่านไม่ถูกต้อง' });

    // หา user จาก HN ของคนไข้
    const user = await User.findOne({ hn: patient.hn });
    if (!user)
      return res.status(401).json({ error: 'เลขบัตรประชาชนหรือรหัสผ่านไม่ถูกต้อง' });

    // ตรวจ password (plain text)
    if (user.password !== password)
      return res.status(401).json({ error: 'เลขบัตรประชาชนหรือรหัสผ่านไม่ถูกต้อง' });

    const token = jwt.sign(
      { userId: user._id, hn: user.hn },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json({
      message: 'เข้าสู่ระบบสำเร็จ',
      token,
      user: { hn: user.hn, username: user.username },
      patient,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ✅ GET ME — ตรวจสอบ Token แล้วดึงข้อมูลคนไข้ (ใช้ตอน auto-login)
app.get('/api/me', requireAuth, async (req, res) => {
  try {
    const patient = await Patient.findOne({ hn: req.user.hn });
    if (!patient) return res.status(404).json({ error: 'ไม่พบข้อมูลคนไข้' });
    res.json({ user: { hn: req.user.hn }, patient });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════
//  ROUTES — PATIENTS
// ══════════════════════════════════

app.get('/api/patients', async (req, res) => {
  try {
    const patients = await Patient.find().sort({ hn: 1 });
    res.json(patients);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/patients/:hn', async (req, res) => {
  try {
    const patient = await Patient.findOne({ hn: req.params.hn });
    if (!patient) return res.status(404).json({ error: 'Not found' });
    res.json(patient);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/patients', async (req, res) => {
  try {
    const { hn, pid, nationalId } = req.body;
    const idToCheck = nationalId || pid; // frontend ส่งมาเป็น pid
    // ✅ ตรวจสอบเลขบัตรประชาชนซ้ำ
    if (idToCheck) {
      const dupId = await Patient.findOne({ $or: [{ nationalId: idToCheck }, { pid: idToCheck }] });
      if (dupId) return res.status(409).json({ error: `เลขบัตรประชาชนนี้มีผู้ใช้แล้ว` });
    }
    // ✅ ตรวจสอบ HN ซ้ำ
    if (hn) {
      const dupHn = await Patient.findOne({ hn });
      if (dupHn) return res.status(409).json({ error: `HN: ${hn} มีในระบบแล้ว` });
    }
    const patient = await Patient.create(req.body);
    res.status(201).json(patient);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.put('/api/patients/:hn', async (req, res) => {
  try {
    const hn = decodeURIComponent(req.params.hn);
    const updated = await Patient.findOneAndUpdate({ hn }, req.body, { returnDocument: 'after' });
    if (!updated) return res.status(404).json({ error: 'ไม่พบข้อมูลคนไข้' });
    res.json(updated);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.delete('/api/patients/:hn', async (req, res) => {
  try {
    const hn = decodeURIComponent(req.params.hn);
    // ✅ ลบข้อมูลที่เกี่ยวข้องทั้งหมดพร้อมกัน
    await Promise.all([
      Patient.deleteOne({ hn }),
      MedicineDetail.deleteMany({ patientHn: hn }),
      ScanLog.deleteMany({ patientId: hn }),
      Symptom.deleteMany({ patientId: hn }),
      User.deleteOne({ hn }),           // ✅ ลบ user account ด้วย
    ]);
    res.json({ ok: true, message: 'ลบ ' + hn + ' และข้อมูลทั้งหมดแล้ว' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════
//  ROUTES — MEDICINE DETAILS
// ══════════════════════════════════

app.get('/api/medicines/all', async (req, res) => {
  try {
    const meds = await MedicineDetail.find().sort({ savedAt: -1 });
    res.json(meds);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/medicines/:hn', async (req, res) => {
  try {
    const hn   = decodeURIComponent(req.params.hn);
    const meds = await MedicineDetail.find({ patientHn: hn }).sort({ savedAt: -1 });
    res.json(meds);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/medicines', async (req, res) => {
  try {
    const docs = Array.isArray(req.body) ? req.body : [req.body];
    // ✅ บันทึก initialQuantity = totalQuantity ณ ตอนสร้าง (เก็บไว้แสดงจำนวนตั้งต้น)
    const docsWithInitial = docs.map(d => ({
      ...d,
      initialQuantity: d.initialQuantity ?? d.totalQuantity ?? 0,
    }));
    const saved = await MedicineDetail.insertMany(docsWithInitial);
    res.status(201).json(saved);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.put('/api/medicines/:id', async (req, res) => {
  try {
    const updated = await MedicineDetail.findByIdAndUpdate(
      req.params.id, req.body, { returnDocument: 'after' }
    );
    if (updated && updated.patientHn) {
      const allMeds = await MedicineDetail.find({ patientHn: updated.patientHn });
      const mappedMeds = allMeds.map(m => ({
        code: m.medicineCode, full: m.medicineName,
        qty: m.totalQuantity, dose: m.doseAmount
      }));
      await Patient.findOneAndUpdate(
        { hn: updated.patientHn },
        { $set: { meds: mappedMeds } },
        { returnDocument: 'after' }
      );
    }
    res.json(updated);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.delete('/api/medicines/detail/:id', async (req, res) => {
  try {
    const deleted = await MedicineDetail.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Not found' });
    if (deleted.patientHn) {
      // ✅ Admin ลบยาเอง → ลบ scanlog ของยาตัวนี้ทิ้งด้วย
      const medCode = deleted.medicineCode || '';
      const medName = (deleted.medicineName || '').toLowerCase().trim();
      await ScanLog.deleteMany({
        patientId: deleted.patientHn,
        $or: [
          ...(medCode ? [{ medCode: medCode }] : []),
          { medFull: { $regex: medName, $options: 'i' } }
        ]
      });
      // อัปเดต meds array ใน Patient
      const allMeds = await MedicineDetail.find({ patientHn: deleted.patientHn });
      const mappedMeds = allMeds.map(m => ({
        code: m.medicineCode, full: m.medicineName,
        qty: m.totalQuantity, dose: m.doseAmount
      }));
      await Patient.findOneAndUpdate({ hn: deleted.patientHn }, { meds: mappedMeds });
    }
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/medicines/:hn', async (req, res) => {
  try {
    const hn = decodeURIComponent(req.params.hn);
    await Promise.all([
      MedicineDetail.deleteMany({ patientHn: hn }),
      ScanLog.deleteMany({ patientId: hn }),    // ✅ ลบ scanlog ทั้งหมดด้วย
    ]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ══════════════════════════════════
//  ROUTES — SCANS & SYMPTOMS
// ══════════════════════════════════

app.get('/api/scans', async (req, res) => {
  try {
    const filter = {};
    if (req.query.dateKey)   filter.dateKey   = req.query.dateKey;
    if (req.query.patientId) filter.patientId = req.query.patientId;
    const limit = req.query.limit ? parseInt(req.query.limit) : 0; // 0 = ไม่จำกัด
    const scans = await ScanLog.find(filter).sort({ scannedAt: -1 }).limit(limit);
    res.json(scans);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/scans', async (req, res) => {
  try {
    // ── ลดจำนวนยาคงเหลืออัตโนมัติ ──
    let remainingAfterScan = null;
    if (req.body.patientId && (req.body.medCode || req.body.medFull)) {
      const query = { patientHn: req.body.patientId };
      if (req.body.medCode && req.body.medCode !== 'UNKNOWN') {
        query.medicineCode = req.body.medCode;
      } else {
        query.medicineName = { $regex: new RegExp(req.body.medFull, 'i') };
      }
      const med = await MedicineDetail.findOne(query);
      if (med && med.totalQuantity > 0) {
        const deduct = req.body.qty || med.doseAmount || 1;
        const newQty = Math.max(0, med.totalQuantity - deduct);
        await MedicineDetail.findByIdAndUpdate(med._id, { totalQuantity: newQty });
        remainingAfterScan = newQty;

        // ✅ ถ้ายาหมด (qty = 0) → ลบ MedicineDetail ออก และอัปเดต Patient.meds
        if (newQty === 0) {
          await MedicineDetail.findByIdAndDelete(med._id);
          const remainingMeds = await MedicineDetail.find({ patientHn: req.body.patientId });
          const mappedMeds = remainingMeds.map(m => ({
            code: m.medicineCode, full: m.medicineName,
            qty: m.totalQuantity, dose: m.doseAmount
          }));
          // ถ้าไม่เหลือยาเลย → ล้าง medicationStatus ด้วย
          const updatePayload = { meds: mappedMeds };
          if (remainingMeds.length === 0) {
            updatePayload.medicationStatus = '';
          }
          await Patient.findOneAndUpdate(
            { hn: req.body.patientId },
            { $set: updatePayload }
          );
        }
      }
    }

    const scan = await ScanLog.create({ ...req.body, remainingAfterScan });
    res.status(201).json(scan);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

app.get('/api/symptoms', async (req, res) => {
  try {
    const filter = {};
    if (req.query.patientId) filter.patientId = req.query.patientId;
    const syms = await Symptom.find(filter).sort({ createdAt: -1 });
    res.json(syms);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/symptoms', async (req, res) => {
  try {
    const sym = await Symptom.create(req.body);
    res.status(201).json(sym);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// ══════════════════════════════════
//  ROUTES — MEDICATIONS MASTER LIST
// ══════════════════════════════════

// GET — ดึงรายการยาทั้งหมด (เรียง A-Z)
app.get('/api/medications', async (req, res) => {
  try {
    const meds = await Medication.find().sort({ name: 1 });
    res.json(meds);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST — เพิ่มยาใหม่
app.post('/api/medications', async (req, res) => {
  try {
    const { name, code, description, image } = req.body;
    if (!name || !code) return res.status(400).json({ error: 'กรุณากรอกชื่อยาและรหัสยา' });
    const exists = await Medication.findOne({ $or: [{ name }, { code: code.toUpperCase() }] });
    if (exists) return res.status(409).json({ error: `ยา "${exists.code}" มีในระบบแล้ว` });
    const med = await Medication.create({ name, code: code.toUpperCase(), description: description || '', image: image || '' });
    res.status(201).json(med);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// PUT — แก้ไขข้อมูลยา (ชื่อ, รหัส, คำอธิบาย)
app.put('/api/medications/:id', async (req, res) => {
  try {
    const { name, code, description, image } = req.body;
    const updated = await Medication.findByIdAndUpdate(
      req.params.id,
      { $set: { ...(name && { name }), ...(code && { code: code.toUpperCase() }), description: description ?? '', image: image ?? undefined } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'ไม่พบยา' });
    res.json(updated);
  } catch (err) { res.status(400).json({ error: err.message }); }
});

// DELETE — ลบยาตาม _id
app.delete('/api/medications/:id', async (req, res) => {
  try {
    const deleted = await Medication.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'ไม่พบยา' });
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE — cascade ลบยาของคนไข้ทุกคนที่ใช้ยา code นี้
app.delete('/api/medicines/by-code/:code', async (req, res) => {
  try {
    const code = decodeURIComponent(req.params.code);
    // ดึง HN ทั้งหมดที่ได้รับยา code นี้
    const affectedMeds = await MedicineDetail.find({ medicineCode: code }, { patientHn: 1 });
    const affectedHns = [...new Set(affectedMeds.map(m => m.patientHn))];

    // ลบ MedicineDetail ทั้งหมดที่เป็นยา code นี้
    await MedicineDetail.deleteMany({ medicineCode: code });
    // ลบ ScanLog ที่เกี่ยวกับยา code นี้
    await ScanLog.deleteMany({ medCode: code });

    // อัปเดต Patient.meds ของทุก HN ที่ได้รับผลกระทบ
    for (const hn of affectedHns) {
      const remainingMeds = await MedicineDetail.find({ patientHn: hn });
      const mappedMeds = remainingMeds.map(m => ({
        code: m.medicineCode, full: m.medicineName,
        qty: m.totalQuantity, dose: m.doseAmount
      }));
      await Patient.findOneAndUpdate({ hn }, { $set: { meds: mappedMeds } });
    }

    res.json({ ok: true, affected: affectedHns.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, '..', 'font-end', 'index.html'));
});

// ══════════════════════════════════
//  ADMIN — ดูยาทั้งหมดพร้อม initialQuantity/totalQuantity
//  GET /api/admin/medicines-debug
// ══════════════════════════════════
app.get('/api/admin/medicines-debug', async (req, res) => {
  try {
    const docs = await MedicineDetail.find({}, {
      patientHn:1, medicineName:1, medicineCode:1,
      initialQuantity:1, totalQuantity:1
    }).sort({ patientHn:1, medicineName:1 });
    res.json(docs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════
//  ADMIN — แก้ initialQuantity ของยาตัวใดตัวหนึ่งด้วย _id
//  GET /api/admin/set-initial-qty/:id/:qty
// ══════════════════════════════════
app.get('/api/admin/set-initial-qty/:id/:qty', async (req, res) => {
  try {
    const qty = parseInt(req.params.qty);
    const updated = await MedicineDetail.findByIdAndUpdate(
      req.params.id,
      { $set: { initialQuantity: qty } },
      { returnDocument: 'after' }
    );
    if (!updated) return res.status(404).json({ error: 'ไม่พบยา' });
    res.json({ ok: true, medicineName: updated.medicineName, initialQuantity: updated.initialQuantity, totalQuantity: updated.totalQuantity });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => console.log(`🚀 Server running at http://0.0.0.0:${PORT}`));