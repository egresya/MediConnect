require('dotenv').config();

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const M = require('./models');
const H = require('./helpers');
const { User, Doctor, Appointment, Review, Reminder, Notification, CATEGORIES } = M;

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';
if (JWT_SECRET === 'dev-secret-change-me' || JWT_SECRET === 'change-this-secret-before-deployment') {
  console.warn('PERINGATAN: ganti JWT_SECRET di file .env sebelum deployment.');
}

const app = express();
const origins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',').map(s => s.trim()).concat(['http://127.0.0.1:5173']);
app.use(cors({ origin: origins }));
app.use(express.json({ limit: '200kb' }));

// =====================================================
// UTIL AUTH
// =====================================================
const tokenFor = u => jwt.sign({ id: String(u._id), role: u.role }, JWT_SECRET, { expiresIn: '7d' });

const safe = u => ({
  id: u._id, name: u.name, email: u.email, role: u.role, phone: u.phone,
  gender: u.gender, birthDate: u.birthDate, address: u.address, createdAt: u.createdAt
});

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (res, status, message) => res.status(status).json({ message });

async function readToken(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!t) return null;
  const payload = jwt.verify(t, JWT_SECRET);
  const u = await User.findById(payload.id).select('role active');
  if (!u) throw new Error('user hilang');
  return { id: String(u._id), role: u.role, active: u.active !== false };
}

const auth = asyncRoute(async (req, res, next) => {
  let user = null;
  try { user = await readToken(req); } catch { /* token tidak valid */ }
  if (!user) return fail(res, 401, 'Silakan login terlebih dahulu');
  if (!user.active) return fail(res, 403, 'Akun Anda dinonaktifkan. Hubungi admin.');
  req.user = user;
  next();
});

// untuk endpoint yang boleh diakses guest maupun member
const optionalAuth = asyncRoute(async (req, res, next) => {
  if (req.headers.authorization) {
    let user = null;
    try { user = await readToken(req); } catch { /* abaikan */ }
    if (!user) return fail(res, 401, 'Sesi login tidak valid. Silakan login ulang atau hapus sesi untuk booking sebagai guest.');
    if (!user.active) return fail(res, 403, 'Akun Anda dinonaktifkan. Hubungi admin.');
    req.user = user;
  }
  next();
});

const roles = (...r) => (req, res, next) =>
  r.includes(req.user.role) ? next() : fail(res, 403, 'Akses ditolak');

async function loginAs(role, req, res) {  // role = null -> semua peran
  const email = String(req.body.email || '').toLowerCase().trim();
  const u = await User.findOne({ email });
  if (!u || !await bcrypt.compare(String(req.body.password || ''), u.password)) {
    return fail(res, 401, 'Email atau password salah');
  }
  if (role && u.role !== role) {
    const where = { member: 'login Member', doctor: 'login Dokter', admin: 'login Admin' }[u.role];
    return fail(res, 403, `Akun ini terdaftar sebagai ${u.role}. Gunakan halaman ${where}.`);
  }
  if (u.active === false) return fail(res, 403, 'Akun Anda dinonaktifkan. Hubungi admin.');
  res.json({ token: tokenFor(u), user: await profileOf(u) });
}

async function profileOf(u) {
  const user = safe(u);
  if (u.role === 'doctor') {
    const d = await Doctor.findById(u._id);
    if (d) user.doctor = d.toObject();
  }
  return user;
}

// =====================================================
// HEALTH & META
// =====================================================
app.get('/api/health', (req, res) => res.json({ status: 'ok', app: 'MediConnect' }));
app.get('/api/meta', (req, res) => res.json({ categories: CATEGORIES, timezone: H.TZ }));

// =====================================================
// MEMBER: REGISTRASI, LOGIN, PROFIL
// =====================================================
app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const { name, email, password, phone } = req.body;
  if (!name || !H.isEmail(email) || !password || String(password).length < 6) {
    return fail(res, 400, 'Nama, email valid, dan password minimal 6 karakter wajib diisi');
  }
  const normalized = email.toLowerCase().trim();
  if (await User.findOne({ email: normalized })) return fail(res, 409, 'Email sudah terdaftar');

  const u = await User.create({
    name: String(name).trim(), email: normalized, phone,
    password: await bcrypt.hash(password, 10), role: 'member'
  });
  res.status(201).json({ token: tokenFor(u), user: await profileOf(u) });
}));

// satu pintu login untuk member, dokter, dan admin (peran ditentukan dari akun)
app.post('/api/auth/login', asyncRoute((req, res) => loginAs(null, req, res)));

app.get('/api/auth/me', auth, asyncRoute(async (req, res) => {
  const u = await User.findById(req.user.id);
  if (!u) return fail(res, 404, 'User tidak ditemukan');
  res.json({ user: await profileOf(u) });
}));

app.put('/api/members/me', auth, roles('member'), asyncRoute(async (req, res) => {
  const { name, phone, gender, birthDate, address } = req.body;
  const u = await User.findById(req.user.id);
  if (name !== undefined) {
    if (!String(name).trim()) return fail(res, 400, 'Nama tidak boleh kosong');
    u.name = String(name).trim();
  }
  if (phone !== undefined) u.phone = phone;
  if (gender !== undefined) {
    if (!['', 'L', 'P'].includes(gender)) return fail(res, 400, 'Jenis kelamin tidak valid');
    u.gender = gender;
  }
  if (birthDate !== undefined) {
    if (birthDate && !H.isDateStr(birthDate)) return fail(res, 400, 'Tanggal lahir tidak valid');
    u.birthDate = birthDate ? new Date(birthDate) : undefined;
  }
  if (address !== undefined) u.address = address;
  await u.save();
  res.json({ user: await profileOf(u) });
}));

// ganti password (semua peran)
app.put('/api/account/password', auth, asyncRoute(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!newPassword || String(newPassword).length < 6) return fail(res, 400, 'Password baru minimal 6 karakter');
  const u = await User.findById(req.user.id);
  if (!await bcrypt.compare(String(currentPassword || ''), u.password)) return fail(res, 400, 'Password saat ini salah');
  u.password = await bcrypt.hash(newPassword, 10);
  await u.save();
  res.json({ message: 'Password berhasil diubah' });
}));

// =====================================================
// DOKTER PUBLIK: LIST, PROFIL, SLOT, REKOMENDASI
// =====================================================
app.get('/api/doctors', asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim();
  const filter = { approvalStatus: 'approved' };
  if (req.query.category && CATEGORIES.includes(req.query.category)) filter.category = req.query.category;
  if (q) {
    const rx = new RegExp(H.escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { specialty: rx }, { clinic: rx }, { bio: rx }];
  }
  const docs = await Doctor.find(filter).select('-licenseNumber -email -phone -user').sort({ name: 1 });
  let list = await H.withRatings(docs);
  const sort = req.query.sort;
  if (sort === 'rating') list.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
  else if (sort === 'experience') list.sort((a, b) => (b.experience || 0) - (a.experience || 0));
  else if (sort === 'fee') list.sort((a, b) => (a.fee || 0) - (b.fee || 0));
  res.json(list);
}));

app.post('/api/recommendations', asyncRoute(async (req, res) => {
  const { category, complaint } = req.body;
  if (!complaint || String(complaint).trim().length < 3) return fail(res, 400, 'Silakan isi keluhan terlebih dahulu');
  if (category && !CATEGORIES.includes(category)) return fail(res, 400, 'Kategori tidak valid');
  const docs = await Doctor.find({ approvalStatus: 'approved' }).select('-licenseNumber -email -phone -user');
  const list = await H.withRatings(docs);
  res.json(H.recommend(list, category, complaint));
}));

app.get('/api/doctors/:id', asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Dokter tidak ditemukan');
  const d = await Doctor.findOne({ _id: req.params.id, approvalStatus: 'approved' }).select('-email -phone -user');
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  const [doctor] = await H.withRatings([d]);
  res.json(doctor);
}));

app.get('/api/doctors/:id/slots', asyncRoute(async (req, res) => {
  const { date } = req.query;
  if (!H.isId(req.params.id) || !H.isDateStr(date)) return fail(res, 400, 'Parameter tidak valid');
  const d = await Doctor.findOne({ _id: req.params.id, approvalStatus: 'approved' });
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  res.json({ date, slots: await H.availableSlots(d, date) });
}));

app.get('/api/doctors/:id/reviews', asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return res.json([]);
  const list = await Review.find({ doctor: req.params.id }).populate('patient', 'name').sort({ createdAt: -1 }).limit(100);
  // nama pasien disamarkan sebagian untuk privasi
  res.json(list.map(r => {
    const n = r.patient?.name || 'Pasien';
    const parts = n.split(' ');
    return { _id: r._id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, patientName: parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : '') };
  }));
}));

// =====================================================
// DOKTER: REGISTRASI, LOGIN, PROFIL, JADWAL, VERIFIKASI
// =====================================================
app.post('/api/doctors/register', asyncRoute(async (req, res) => {
  const { name, email, password, phone, category, specialty } = req.body;
  if (!name || !H.isEmail(email) || !password || String(password).length < 6 || !specialty) {
    return fail(res, 400, 'Lengkapi nama, email valid, password minimal 6 karakter, dan spesialisasi');
  }
  const normalized = email.toLowerCase().trim();
  if (await User.findOne({ email: normalized })) return fail(res, 409, 'Email sudah digunakan');

  const u = await User.create({
    name: String(name).trim(), email: normalized, phone,
    password: await bcrypt.hash(password, 10), role: 'doctor'
  });
  await Doctor.create({
    _id: u._id, user: u._id, name: u.name, email: normalized, phone,
    category: CATEGORIES.includes(category) ? category : H.inferCategory(specialty),
    specialty: String(specialty).trim(), approvalStatus: 'draft', approved: false
  });
  res.status(201).json({ token: tokenFor(u), user: await profileOf(u), message: 'Akun dokter dibuat. Lengkapi profil lalu kirim untuk diverifikasi admin.' });
}));

app.post('/api/doctors/login', asyncRoute((req, res) => loginAs('doctor', req, res)));

const doctorOnly = [auth, roles('doctor')];

app.get('/api/doctor/profile', ...doctorOnly, asyncRoute(async (req, res) => {
  const d = await Doctor.findById(req.user.id);
  if (!d) return fail(res, 404, 'Profil dokter tidak ditemukan');
  res.json(d);
}));

app.put('/api/doctor/profile', ...doctorOnly, asyncRoute(async (req, res) => {
  const d = await Doctor.findById(req.user.id);
  if (!d) return fail(res, 404, 'Profil dokter tidak ditemukan');
  if (d.approvalStatus === 'suspended') return fail(res, 403, 'Akun dokter ditangguhkan. Hubungi admin.');
  if (d.approvalStatus === 'pending') return fail(res, 400, 'Pendaftaran sedang ditinjau admin; profil tidak dapat diubah.');

  const b = req.body;
  for (const k of ['name', 'phone', 'specialty', 'bio', 'clinic', 'education', 'licenseNumber']) {
    if (b[k] !== undefined) d[k] = typeof b[k] === 'string' ? b[k].trim() : b[k];
  }
  if (b.category !== undefined) {
    if (!CATEGORIES.includes(b.category)) return fail(res, 400, 'Kategori tidak valid');
    d.category = b.category;
  }
  if (b.experience !== undefined) {
    const n = Number(b.experience);
    if (!Number.isFinite(n) || n < 0 || n > 70) return fail(res, 400, 'Pengalaman tidak valid');
    d.experience = n;
  }
  if (b.fee !== undefined) {
    const n = Number(b.fee);
    if (!Number.isFinite(n) || n < 0) return fail(res, 400, 'Biaya tidak valid');
    d.fee = n;
  }
  if (!d.name || !d.specialty) return fail(res, 400, 'Nama dan spesialisasi wajib diisi');
  if (d.approvalStatus === 'rejected') d.approvalStatus = 'draft';
  await d.save();
  await User.updateOne({ _id: d._id }, { name: d.name, phone: d.phone });
  res.json(d);
}));

app.put('/api/doctor/schedule', ...doctorOnly, asyncRoute(async (req, res) => {
  const d = await Doctor.findById(req.user.id);
  if (!d) return fail(res, 404, 'Profil dokter tidak ditemukan');
  const { schedule, slotMinutes, daysOff } = req.body;

  if (schedule !== undefined) {
    if (!Array.isArray(schedule) || schedule.length > 28) return fail(res, 400, 'Format jadwal tidak valid');
    const clean = [];
    for (const b of schedule) {
      const day = Number(b.day);
      if (!Number.isInteger(day) || day < 0 || day > 6 || !H.isTime(b.start) || !H.isTime(b.end)) {
        return fail(res, 400, 'Jadwal berisi hari atau jam yang tidak valid');
      }
      if (H.toMin(b.start) >= H.toMin(b.end)) return fail(res, 400, 'Jam mulai harus lebih awal dari jam selesai');
      clean.push({ day, start: b.start, end: b.end });
    }
    for (let i = 0; i < clean.length; i++) for (let j = i + 1; j < clean.length; j++) {
      const a = clean[i], c = clean[j];
      if (a.day === c.day && H.toMin(a.start) < H.toMin(c.end) && H.toMin(c.start) < H.toMin(a.end)) {
        return fail(res, 400, 'Ada jadwal yang saling tumpang tindih pada hari yang sama');
      }
    }
    d.schedule = clean.sort((x, y) => x.day - y.day || H.toMin(x.start) - H.toMin(y.start));
  }
  if (slotMinutes !== undefined) {
    const n = Number(slotMinutes);
    if (![10, 15, 20, 30, 45, 60, 90, 120].includes(n)) return fail(res, 400, 'Durasi slot tidak valid');
    d.slotMinutes = n;
  }
  if (daysOff !== undefined) {
    if (!Array.isArray(daysOff) || !daysOff.every(H.isDateStr)) return fail(res, 400, 'Tanggal libur tidak valid');
    d.daysOff = [...new Set(daysOff)].sort();
  }
  await d.save();
  res.json(d);
}));

app.post('/api/doctor/submit', ...doctorOnly, asyncRoute(async (req, res) => {
  const d = await Doctor.findById(req.user.id);
  if (!d) return fail(res, 404, 'Profil dokter tidak ditemukan');
  if (d.approvalStatus === 'pending') return fail(res, 400, 'Pendaftaran sudah dikirim dan sedang ditinjau');
  if (d.approvalStatus === 'approved') return fail(res, 400, 'Akun sudah disetujui');
  if (d.approvalStatus === 'suspended') return fail(res, 403, 'Akun ditangguhkan. Hubungi admin.');

  const missing = [];
  if (!d.specialty) missing.push('spesialisasi');
  if (!d.licenseNumber) missing.push('nomor STR');
  if (!d.education) missing.push('pendidikan');
  if (!d.clinic) missing.push('tempat praktik');
  if (!d.bio || d.bio.length < 20) missing.push('bio (minimal 20 karakter)');
  if (!d.experience && d.experience !== 0) missing.push('pengalaman');
  if (!d.schedule.length) missing.push('jadwal praktik');
  if (missing.length) return fail(res, 400, 'Lengkapi terlebih dahulu: ' + missing.join(', '));

  d.approvalStatus = 'pending';
  d.approved = false;
  d.rejectionReason = undefined;
  d.submittedAt = new Date();
  await d.save();

  const admins = await User.find({ role: 'admin', active: true }).select('_id');
  await Promise.all(admins.map(a => H.notify(a._id, {
    type: 'info', title: 'Pendaftaran dokter baru', message: `${d.name} (${d.specialty}) menunggu verifikasi.`
  })));
  res.json({ message: 'Pendaftaran dikirim. Menunggu verifikasi admin.', doctor: d });
}));

app.get('/api/doctor/summary', ...doctorOnly, asyncRoute(async (req, res) => {
  const id = new mongoose.Types.ObjectId(req.user.id);
  const today = H.clinicToday();
  const start = H.clinicDateTime(today, '00:00');
  const end = H.clinicDateTime(H.addDays(today, 1), '00:00');
  const [byStatus, todayCount, upcoming, rating] = await Promise.all([
    Appointment.aggregate([{ $match: { doctor: id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Appointment.countDocuments({ doctor: id, date: { $gte: start, $lt: end }, status: { $in: ['pending', 'confirmed'] } }),
    Appointment.countDocuments({ doctor: id, date: { $gte: new Date() }, status: { $in: ['pending', 'confirmed'] } }),
    Review.aggregate([{ $match: { doctor: id } }, { $group: { _id: null, avg: { $avg: '$rating' }, n: { $sum: 1 } } }])
  ]);
  const status = Object.fromEntries(byStatus.map(s => [s._id, s.n]));
  res.json({ status, today: todayCount, upcoming, rating: rating[0] ? Math.round(rating[0].avg * 10) / 10 : 0, reviews: rating[0]?.n || 0 });
}));

app.get('/api/doctor/appointments', ...doctorOnly, asyncRoute(async (req, res) => {
  const filter = { doctor: req.user.id };
  if (req.query.status && M.APPOINTMENT_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (H.isDateStr(req.query.date)) {
    filter.date = { $gte: H.clinicDateTime(req.query.date, '00:00'), $lt: H.clinicDateTime(H.addDays(req.query.date, 1), '00:00') };
  }
  res.json(await Appointment.find(filter).populate('patient', 'phone gender birthDate').sort({ date: 1 }).limit(500));
}));

const DOCTOR_TRANSITIONS = { pending: ['confirmed', 'rejected'], confirmed: ['completed', 'cancelled'] };

async function applyStatus(a, status, { note, doctorNote } = {}) {
  const dead = ['cancelled', 'rejected'].includes(status);
  a.status = status;
  if (note !== undefined) a.statusNote = note;
  if (doctorNote !== undefined) a.doctorNote = doctorNote;
  if (dead) a.slotKey = undefined;
  else if (!a.slotKey) a.slotKey = H.slotKey(a.doctor, a.date);
  await a.save();
  if (dead || status === 'completed') await H.cancelReminders(a._id);

  if (a.patient) {
    const label = { confirmed: 'dikonfirmasi', completed: 'ditandai selesai', rejected: 'ditolak', cancelled: 'dibatalkan' }[status];
    if (label) {
      await H.notify(a.patient, {
        appointment: a._id, type: 'status', title: `Janji temu ${label}`,
        message: `Booking ${a.code} pada ${H.fmtDateTime(a.date)} ${label}.` + (a.statusNote ? ` Catatan: ${a.statusNote}` : '')
      });
    }
  }
}

app.patch('/api/doctor/appointments/:id/status', ...doctorOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Booking tidak ditemukan');
  const d = await Doctor.findById(req.user.id);
  if (!d || d.approvalStatus !== 'approved') return fail(res, 403, 'Akun dokter belum disetujui admin');
  const a = await Appointment.findOne({ _id: req.params.id, doctor: req.user.id });
  if (!a) return fail(res, 404, 'Booking tidak ditemukan');

  const { status, note, doctorNote } = req.body;
  if (status) {
    if (!(DOCTOR_TRANSITIONS[a.status] || []).includes(status)) {
      return fail(res, 400, `Status tidak dapat diubah dari "${a.status}" ke "${status}"`);
    }
    if (status === 'rejected' && !String(note || '').trim()) return fail(res, 400, 'Sertakan alasan penolakan');
    await applyStatus(a, status, { note, doctorNote });
  } else if (doctorNote !== undefined) {
    a.doctorNote = doctorNote;
    await a.save();
  } else {
    return fail(res, 400, 'Tidak ada perubahan');
  }
  res.json(a);
}));

// =====================================================
// ADMIN: LOGIN
// =====================================================
app.post('/api/admin/login', asyncRoute((req, res) => loginAs('admin', req, res)));

// =====================================================
// APPOINTMENTS (guest & member)
// =====================================================
async function lockSlot(a, res) {
  try { await a.save(); return true; }
  catch (e) {
    if (e.code === 11000 && /slotKey/.test(JSON.stringify(e.keyPattern || e.message))) {
      fail(res, 409, 'Slot waktu baru saja dipesan orang lain. Pilih waktu lain.');
      return false;
    }
    throw e;
  }
}

app.post('/api/appointments', optionalAuth, asyncRoute(async (req, res) => {
  const { doctorId, date, time, category, complaint, patientName, patientEmail, patientPhone } = req.body;
  if (req.user && req.user.role !== 'member') return fail(res, 403, 'Booking hanya untuk guest atau member');
  if (!H.isId(doctorId)) return fail(res, 404, 'Dokter tidak tersedia');

  const doctor = await Doctor.findOne({ _id: doctorId, approvalStatus: 'approved' });
  if (!doctor) return fail(res, 404, 'Dokter tidak tersedia');
  if (!H.isDateStr(date) || !H.isTime(time)) return fail(res, 400, 'Pilih tanggal dan jam konsultasi');
  if (!complaint || String(complaint).trim().length < 3) return fail(res, 400, 'Keluhan wajib diisi');

  const member = req.user ? await User.findById(req.user.id) : null;
  if (!member) {
    if (!String(patientName || '').trim() || !H.isEmail(patientEmail)) {
      return fail(res, 400, 'Nama dan email valid wajib untuk booking sebagai guest');
    }
  }

  const when = H.clinicDateTime(date, time);
  if (when <= new Date()) return fail(res, 400, 'Pilih tanggal dan waktu di masa depan');
  const slots = await H.availableSlots(doctor, date);
  if (!slots.includes(time)) return fail(res, 409, 'Slot waktu tidak tersedia. Pilih waktu lain.');

  const a = new Appointment({
    code: await H.uniqueCode(),
    patient: member?._id,
    patientName: member ? member.name : String(patientName).trim(),
    patientEmail: member ? member.email : patientEmail.toLowerCase().trim(),
    patientPhone: patientPhone || member?.phone,
    doctor: doctor._id,
    date: when,
    category: CATEGORIES.includes(category) ? category : doctor.category,
    complaint: String(complaint).trim(),
    reason: String(complaint).trim(),
    slotKey: H.slotKey(doctor._id, when)
  });
  if (!await lockSlot(a, res)) return;

  if (member) {
    // pengingat otomatis: H-1 (atau 1 jam sebelumnya bila jadwal terlalu dekat)
    (await H.scheduleReminder(a, member._id, 1440)) || (await H.scheduleReminder(a, member._id, 60));
  }
  await H.notify(doctor._id, {
    appointment: a._id, type: 'info', title: 'Booking baru',
    message: `${a.patientName} membuat janji pada ${H.fmtDateTime(a.date)} (kode ${a.code}).`
  });

  await a.populate('doctor', 'name specialty clinic');
  res.status(201).json({ message: 'Booking berhasil dibuat', appointment: a });
}));

app.get('/api/appointments/lookup/:code', asyncRoute(async (req, res) => {
  const a = await Appointment.findOne({ code: String(req.params.code).trim().toUpperCase() })
    .populate('doctor', 'name specialty clinic');
  if (!a) return fail(res, 404, 'Kode booking tidak ditemukan');
  res.json({
    code: a.code, status: a.status, date: a.date, patientName: a.patientName,
    category: a.category, complaint: a.complaint, statusNote: a.statusNote,
    isGuest: !a.patient, createdAt: a.createdAt, doctor: a.doctor
  });
}));

app.get('/api/appointments/mine', auth, roles('member'), asyncRoute(async (req, res) => {
  const list = await Appointment.find({ patient: req.user.id })
    .populate('doctor', 'name specialty clinic').sort({ date: -1 });
  const ids = list.map(a => a._id);
  const [reviews, reminders] = await Promise.all([
    Review.find({ appointment: { $in: ids } }),
    Reminder.find({ appointment: { $in: ids }, status: 'scheduled' })
  ]);
  const rMap = new Map(reviews.map(r => [String(r.appointment), r]));
  res.json(list.map(a => ({
    ...a.toObject(),
    review: rMap.get(String(a._id)) || null,
    reminders: reminders.filter(r => String(r.appointment) === String(a._id))
  })));
}));

app.patch('/api/appointments/:id/cancel', auth, roles('member'), asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Booking tidak ditemukan');
  const a = await Appointment.findOne({ _id: req.params.id, patient: req.user.id });
  if (!a) return fail(res, 404, 'Booking tidak ditemukan');
  if (!['pending', 'confirmed'].includes(a.status)) return fail(res, 400, 'Booking tidak dapat dibatalkan');
  if (a.date <= new Date()) return fail(res, 400, 'Booking yang sudah lewat tidak dapat dibatalkan');
  await applyStatus(a, 'cancelled', { note: req.body.note || 'Dibatalkan oleh pasien' });
  await H.notify(a.doctor, {
    appointment: a._id, type: 'status', title: 'Booking dibatalkan pasien',
    message: `${a.patientName} membatalkan janji ${a.code} (${H.fmtDateTime(a.date)}).`
  });
  res.json(a);
}));

app.patch('/api/appointments/:id/reschedule', auth, roles('member'), asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Booking tidak ditemukan');
  const { date, time } = req.body;
  if (!H.isDateStr(date) || !H.isTime(time)) return fail(res, 400, 'Pilih tanggal dan jam baru');
  const a = await Appointment.findOne({ _id: req.params.id, patient: req.user.id });
  if (!a) return fail(res, 404, 'Booking tidak ditemukan');
  if (!['pending', 'confirmed'].includes(a.status)) return fail(res, 400, 'Booking ini tidak dapat dijadwalkan ulang');
  if (a.date <= new Date()) return fail(res, 400, 'Booking yang sudah lewat tidak dapat dijadwalkan ulang');

  const doctor = await Doctor.findOne({ _id: a.doctor, approvalStatus: 'approved' });
  if (!doctor) return fail(res, 404, 'Dokter tidak tersedia');
  const when = H.clinicDateTime(date, time);
  if (when <= new Date()) return fail(res, 400, 'Pilih waktu di masa depan');
  if (when.getTime() === a.date.getTime()) return fail(res, 400, 'Pilih waktu yang berbeda dari jadwal saat ini');
  if (!(await H.availableSlots(doctor, date)).includes(time)) return fail(res, 409, 'Slot waktu tidak tersedia');

  const old = a.date;
  a.date = when;
  a.slotKey = H.slotKey(doctor._id, when);
  a.status = 'pending'; // dokter perlu mengonfirmasi ulang
  a.statusNote = 'Dijadwalkan ulang oleh pasien';
  if (!await lockSlot(a, res)) return;

  // sesuaikan pengingat
  const rs = await Reminder.find({ appointment: a._id, status: 'scheduled' });
  for (const r of rs) {
    const at = new Date(when.getTime() - r.minutesBefore * 60000);
    if (at <= new Date()) r.status = 'cancelled'; else r.remindAt = at;
    await r.save();
  }
  await H.notify(doctor._id, {
    appointment: a._id, type: 'status', title: 'Jadwal diubah pasien',
    message: `${a.patientName} memindahkan janji ${a.code} dari ${H.fmtDateTime(old)} ke ${H.fmtDateTime(when)}.`
  });
  res.json(a);
}));

// =====================================================
// REVIEW
// =====================================================
app.post('/api/reviews', auth, roles('member'), asyncRoute(async (req, res) => {
  const { appointmentId, rating, comment } = req.body;
  if (!H.isId(appointmentId)) return fail(res, 400, 'Booking tidak valid');
  const n = Number(rating);
  if (!Number.isInteger(n) || n < 1 || n > 5) return fail(res, 400, 'Rating harus 1 sampai 5');
  const a = await Appointment.findOne({ _id: appointmentId, patient: req.user.id, status: 'completed' });
  if (!a) return fail(res, 400, 'Ulasan hanya untuk janji temu yang selesai');
  if (await Review.findOne({ appointment: a._id })) return fail(res, 409, 'Booking ini sudah diberi ulasan');
  const r = await Review.create({
    patient: req.user.id, doctor: a.doctor, appointment: a._id,
    rating: n, comment: String(comment || '').trim().slice(0, 1000)
  });
  res.status(201).json(r);
}));

// =====================================================
// PENGINGAT & NOTIFIKASI
// =====================================================
const REMINDER_OPTIONS = [30, 60, 180, 720, 1440, 2880];

app.get('/api/reminders', auth, roles('member'), asyncRoute(async (req, res) => {
  const list = await Reminder.find({ user: req.user.id, status: 'scheduled' })
    .populate({ path: 'appointment', populate: { path: 'doctor', select: 'name specialty' } }).sort({ remindAt: 1 });
  res.json(list.filter(r => r.appointment));
}));

app.post('/api/reminders', auth, roles('member'), asyncRoute(async (req, res) => {
  const { appointmentId, minutesBefore } = req.body;
  const mins = Number(minutesBefore);
  if (!H.isId(appointmentId)) return fail(res, 400, 'Booking tidak valid');
  if (!REMINDER_OPTIONS.includes(mins)) return fail(res, 400, 'Pilihan waktu pengingat tidak valid');
  const a = await Appointment.findOne({ _id: appointmentId, patient: req.user.id });
  if (!a) return fail(res, 404, 'Booking tidak ditemukan');
  if (!['pending', 'confirmed'].includes(a.status)) return fail(res, 400, 'Pengingat hanya untuk janji yang aktif');
  const r = await H.scheduleReminder(a, req.user.id, mins);
  if (!r) return fail(res, 400, 'Waktu pengingat sudah lewat. Pilih waktu yang lebih singkat.');
  res.status(201).json(r);
}));

app.delete('/api/reminders/:id', auth, roles('member'), asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Pengingat tidak ditemukan');
  const r = await Reminder.findOneAndUpdate({ _id: req.params.id, user: req.user.id, status: 'scheduled' }, { status: 'cancelled' });
  if (!r) return fail(res, 404, 'Pengingat tidak ditemukan');
  res.json({ message: 'Pengingat dihapus' });
}));

app.get('/api/notifications', auth, asyncRoute(async (req, res) => {
  const [items, unread] = await Promise.all([
    Notification.find({ user: req.user.id }).sort({ createdAt: -1 }).limit(50),
    Notification.countDocuments({ user: req.user.id, read: false })
  ]);
  res.json({ items, unread });
}));

app.patch('/api/notifications/read-all', auth, asyncRoute(async (req, res) => {
  await Notification.updateMany({ user: req.user.id, read: false }, { read: true });
  res.json({ message: 'ok' });
}));

app.patch('/api/notifications/:id/read', auth, asyncRoute(async (req, res) => {
  if (H.isId(req.params.id)) await Notification.updateOne({ _id: req.params.id, user: req.user.id }, { read: true });
  res.json({ message: 'ok' });
}));

// =====================================================
// ADMIN
// =====================================================
const adminOnly = [auth, roles('admin')];

app.get('/api/admin/overview', ...adminOnly, asyncRoute(async (req, res) => {
  const today = H.clinicToday();
  const dayStart = H.clinicDateTime(today, '00:00');
  const dayEnd = H.clinicDateTime(H.addDays(today, 1), '00:00');
  const weekStart = H.clinicDateTime(H.addDays(today, -6), '00:00');

  const [members, doctors, pendingDoctors, appointments, todayCount, byStatus, week, pending, topDocs] = await Promise.all([
    User.countDocuments({ role: 'member' }),
    Doctor.countDocuments({ approvalStatus: 'approved' }),
    Doctor.countDocuments({ approvalStatus: 'pending' }),
    Appointment.countDocuments(),
    Appointment.countDocuments({ date: { $gte: dayStart, $lt: dayEnd } }),
    Appointment.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Appointment.find({ date: { $gte: weekStart, $lt: dayEnd } }).select('date').lean(),
    Doctor.find({ approvalStatus: 'pending' }).sort({ submittedAt: 1 }).limit(5).select('name specialty submittedAt'),
    Appointment.aggregate([
      { $group: { _id: '$doctor', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 },
      { $lookup: { from: 'doctors', localField: '_id', foreignField: '_id', as: 'd' } }
    ])
  ]);

  const series = [];
  for (let i = 6; i >= 0; i--) series.push({ date: H.addDays(today, -i), count: 0 });
  for (const a of week) {
    const s = series.find(x => x.date === H.clinicParts(a.date).date);
    if (s) s.count++;
  }
  res.json({
    members, doctors, pendingDoctors, appointments, today: todayCount,
    byStatus: Object.fromEntries(byStatus.map(s => [s._id, s.n])),
    last7Days: series,
    pendingList: pending,
    topDoctors: topDocs.map(t => ({ id: t._id, name: t.d[0]?.name || '(dihapus)', specialty: t.d[0]?.specialty, count: t.n }))
  });
}));

// ----- dokter -----
app.get('/api/admin/doctors', ...adminOnly, asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.status && M.DOCTOR_STATUSES.includes(req.query.status)) filter.approvalStatus = req.query.status;
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(H.escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { specialty: rx }, { licenseNumber: rx }];
  }
  const docs = await Doctor.find(filter).sort({ createdAt: -1 }).limit(500);
  res.json(await H.withRatings(docs));
}));

app.get('/api/admin/doctors/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Dokter tidak ditemukan');
  const d = await Doctor.findById(req.params.id);
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  const [doc] = await H.withRatings([d]);
  const counts = await Appointment.aggregate([{ $match: { doctor: d._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  res.json({ ...doc, appointmentCounts: Object.fromEntries(counts.map(c => [c._id, c.n])) });
}));

app.patch('/api/admin/doctors/:id/approval', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Dokter tidak ditemukan');
  const d = await Doctor.findById(req.params.id);
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  const { action, reason } = req.body;
  const allowed = {
    approve: ['pending', 'rejected', 'draft'],
    reject: ['pending'],
    suspend: ['approved'],
    reactivate: ['suspended']
  };
  if (!allowed[action]) return fail(res, 400, 'Aksi tidak valid');
  if (!allowed[action].includes(d.approvalStatus)) return fail(res, 400, `Aksi "${action}" tidak dapat dilakukan pada status "${d.approvalStatus}"`);
  if (['reject', 'suspend'].includes(action) && !String(reason || '').trim()) return fail(res, 400, 'Alasan wajib diisi');

  const next = { approve: 'approved', reject: 'rejected', suspend: 'suspended', reactivate: 'approved' }[action];
  d.approvalStatus = next;
  d.approved = next === 'approved';
  d.rejectionReason = ['reject', 'suspend'].includes(action) ? String(reason).trim() : undefined;
  d.reviewedAt = new Date();
  await d.save();

  const msg = {
    approve: 'Pendaftaran Anda disetujui. Profil Anda kini tampil untuk pasien.',
    reject: 'Pendaftaran ditolak: ' + d.rejectionReason + '. Perbaiki profil lalu kirim ulang.',
    suspend: 'Akun Anda ditangguhkan: ' + d.rejectionReason,
    reactivate: 'Akun Anda diaktifkan kembali.'
  }[action];
  await H.notify(d._id, { type: 'status', title: 'Status verifikasi', message: msg });
  res.json(d);
}));

app.put('/api/admin/doctors/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Dokter tidak ditemukan');
  const d = await Doctor.findById(req.params.id);
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  const b = req.body;
  for (const k of ['name', 'phone', 'specialty', 'bio', 'clinic', 'education', 'licenseNumber']) {
    if (b[k] !== undefined) d[k] = typeof b[k] === 'string' ? b[k].trim() : b[k];
  }
  if (b.category !== undefined && CATEGORIES.includes(b.category)) d.category = b.category;
  if (b.experience !== undefined) d.experience = Math.max(0, Number(b.experience) || 0);
  if (b.fee !== undefined) d.fee = Math.max(0, Number(b.fee) || 0);
  if (!d.name || !d.specialty) return fail(res, 400, 'Nama dan spesialisasi wajib diisi');
  await d.save();
  await User.updateOne({ _id: d._id }, { name: d.name, phone: d.phone });
  res.json(d);
}));

app.delete('/api/admin/doctors/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Dokter tidak ditemukan');
  if (await Appointment.exists({ doctor: req.params.id })) {
    return fail(res, 409, 'Dokter memiliki riwayat booking dan tidak dapat dihapus. Gunakan "Tangguhkan" sebagai gantinya.');
  }
  const d = await Doctor.findByIdAndDelete(req.params.id);
  if (!d) return fail(res, 404, 'Dokter tidak ditemukan');
  await Promise.all([User.deleteOne({ _id: d._id }), Review.deleteMany({ doctor: d._id }), Notification.deleteMany({ user: d._id })]);
  res.json({ message: 'Dokter dihapus' });
}));

// ----- member -----
app.get('/api/admin/members', ...adminOnly, asyncRoute(async (req, res) => {
  const filter = { role: 'member' };
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(H.escapeRegex(q), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { phone: rx }];
  }
  if (req.query.active === 'true') filter.active = { $ne: false };
  if (req.query.active === 'false') filter.active = false;
  const members = await User.find(filter).select('-password').sort({ createdAt: -1 }).limit(500).lean();
  const counts = await Appointment.aggregate([
    { $match: { patient: { $in: members.map(m => m._id) } } },
    { $group: { _id: '$patient', n: { $sum: 1 } } }
  ]);
  const map = new Map(counts.map(c => [String(c._id), c.n]));
  res.json(members.map(m => ({ ...m, id: m._id, active: m.active !== false, appointmentCount: map.get(String(m._id)) || 0 })));
}));

app.get('/api/admin/members/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Member tidak ditemukan');
  const m = await User.findOne({ _id: req.params.id, role: 'member' }).select('-password').lean();
  if (!m) return fail(res, 404, 'Member tidak ditemukan');
  const appointments = await Appointment.find({ patient: m._id }).populate('doctor', 'name specialty').sort({ date: -1 }).limit(50);
  res.json({ ...m, id: m._id, active: m.active !== false, appointments });
}));

app.put('/api/admin/members/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Member tidak ditemukan');
  const m = await User.findOne({ _id: req.params.id, role: 'member' });
  if (!m) return fail(res, 404, 'Member tidak ditemukan');
  const { name, phone, address, active } = req.body;
  if (name !== undefined) {
    if (!String(name).trim()) return fail(res, 400, 'Nama tidak boleh kosong');
    m.name = String(name).trim();
  }
  if (phone !== undefined) m.phone = phone;
  if (address !== undefined) m.address = address;
  if (active !== undefined) m.active = Boolean(active);
  await m.save();
  res.json(safe(m));
}));

app.delete('/api/admin/members/:id', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Member tidak ditemukan');
  if (await Appointment.exists({ patient: req.params.id })) {
    return fail(res, 409, 'Member memiliki riwayat booking dan tidak dapat dihapus. Nonaktifkan akun sebagai gantinya.');
  }
  const m = await User.findOneAndDelete({ _id: req.params.id, role: 'member' });
  if (!m) return fail(res, 404, 'Member tidak ditemukan');
  await Promise.all([Reminder.deleteMany({ user: m._id }), Notification.deleteMany({ user: m._id })]);
  res.json({ message: 'Member dihapus' });
}));

// ----- booking -----
app.get('/api/admin/appointments', ...adminOnly, asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.status && M.APPOINTMENT_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (H.isId(req.query.doctor)) filter.doctor = req.query.doctor;
  if (req.query.type === 'guest') filter.patient = { $exists: false };
  if (req.query.type === 'member') filter.patient = { $exists: true };
  const range = {};
  if (H.isDateStr(req.query.from)) range.$gte = H.clinicDateTime(req.query.from, '00:00');
  if (H.isDateStr(req.query.to)) range.$lt = H.clinicDateTime(H.addDays(req.query.to, 1), '00:00');
  if (Object.keys(range).length) filter.date = range;
  const q = String(req.query.q || '').trim();
  if (q) {
    const rx = new RegExp(H.escapeRegex(q), 'i');
    filter.$or = [{ code: rx }, { patientName: rx }, { patientEmail: rx }];
  }
  res.json(await Appointment.find(filter).populate('doctor', 'name specialty').sort({ date: -1 }).limit(Math.min(Number(req.query.limit) || 300, 1000)));
}));

app.patch('/api/admin/appointments/:id/status', ...adminOnly, asyncRoute(async (req, res) => {
  if (!H.isId(req.params.id)) return fail(res, 404, 'Booking tidak ditemukan');
  const { status, note } = req.body;
  if (!M.APPOINTMENT_STATUSES.includes(status)) return fail(res, 400, 'Status tidak valid');
  const a = await Appointment.findById(req.params.id);
  if (!a) return fail(res, 404, 'Booking tidak ditemukan');
  if (a.status === status) return fail(res, 400, 'Status sudah sama');
  try { await applyStatus(a, status, { note: note || 'Diubah oleh admin' }); }
  catch (e) {
    if (e.code === 11000) return fail(res, 409, 'Slot waktu sudah dipakai booking lain, status tidak dapat dipulihkan.');
    throw e;
  }
  res.json(a);
}));

// ----- laporan -----
async function buildReport(from, to) {
  const start = H.clinicDateTime(from, '00:00');
  const end = H.clinicDateTime(H.addDays(to, 1), '00:00');
  const appts = await Appointment.find({ date: { $gte: start, $lt: end } }).populate('doctor', 'name specialty category').lean();
  const doctorIds = [...new Set(appts.map(a => String(a.doctor?._id)).filter(Boolean))];
  const ratings = await Review.aggregate([
    { $match: { doctor: { $in: doctorIds.map(id => new mongoose.Types.ObjectId(id)) } } },
    { $group: { _id: '$doctor', avg: { $avg: '$rating' }, n: { $sum: 1 } } }
  ]);
  const rMap = new Map(ratings.map(r => [String(r._id), r]));

  const byStatus = {}, byCategory = {}, perDoctor = new Map(), perDay = new Map();
  let guest = 0, member = 0;
  for (const a of appts) {
    byStatus[a.status] = (byStatus[a.status] || 0) + 1;
    const cat = a.category || a.doctor?.category || 'lainnya';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
    a.patient ? member++ : guest++;
    const day = H.clinicParts(a.date).date;
    perDay.set(day, (perDay.get(day) || 0) + 1);
    const key = String(a.doctor?._id);
    if (!perDoctor.has(key)) {
      const r = rMap.get(key);
      perDoctor.set(key, {
        id: key, name: a.doctor?.name || '(dihapus)', specialty: a.doctor?.specialty || '-',
        total: 0, completed: 0, cancelled: 0, rating: r ? Math.round(r.avg * 10) / 10 : 0, reviews: r?.n || 0
      });
    }
    const row = perDoctor.get(key);
    row.total++;
    if (a.status === 'completed') row.completed++;
    if (['cancelled', 'rejected'].includes(a.status)) row.cancelled++;
  }

  const daily = [];
  for (let d = from; d <= to && daily.length < 400; d = H.addDays(d, 1)) daily.push({ date: d, count: perDay.get(d) || 0 });

  const [newMembers, newDoctors] = await Promise.all([
    User.countDocuments({ role: 'member', createdAt: { $gte: start, $lt: end } }),
    Doctor.countDocuments({ createdAt: { $gte: start, $lt: end } })
  ]);
  const total = appts.length;
  return {
    from, to, total, byStatus, byCategory, guest, member, daily, newMembers, newDoctors,
    completionRate: total ? Math.round(((byStatus.completed || 0) / total) * 1000) / 10 : 0,
    cancellationRate: total ? Math.round((((byStatus.cancelled || 0) + (byStatus.rejected || 0)) / total) * 1000) / 10 : 0,
    doctors: [...perDoctor.values()].sort((a, b) => b.total - a.total),
    appointments: appts
  };
}

function parseRange(q) {
  const to = H.isDateStr(q.to) ? q.to : H.clinicToday();
  const from = H.isDateStr(q.from) ? q.from : H.addDays(to, -29);
  return from <= to ? { from, to } : { from: to, to: from };
}

app.get('/api/admin/reports', ...adminOnly, asyncRoute(async (req, res) => {
  const { from, to } = parseRange(req.query);
  const r = await buildReport(from, to);
  delete r.appointments;
  res.json(r);
}));

const csvCell = v => {
  let s = v === undefined || v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah CSV/formula injection
  return '"' + s.replace(/"/g, '""') + '"';
};

app.get('/api/admin/reports/export', ...adminOnly, asyncRoute(async (req, res) => {
  const { from, to } = parseRange(req.query);
  const r = await buildReport(from, to);
  const head = ['Kode', 'Tanggal', 'Jam', 'Pasien', 'Email', 'Telepon', 'Tipe', 'Dokter', 'Spesialisasi', 'Kategori', 'Keluhan', 'Status'];
  const rows = r.appointments.sort((a, b) => a.date - b.date).map(a => {
    const p = H.clinicParts(a.date);
    return [a.code, p.date, p.time, a.patientName, a.patientEmail, a.patientPhone, a.patient ? 'Member' : 'Guest',
      a.doctor?.name, a.doctor?.specialty, a.category, a.complaint || a.reason, a.status];
  });
  const csv = '\uFEFF' + [head, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="laporan-mediconnect-${from}_${to}.csv"`);
  res.send(csv);
}));

// =====================================================
// ERROR HANDLER
// =====================================================
app.use((req, res) => fail(res, 404, 'Endpoint tidak ditemukan'));

app.use((err, req, res, next) => {
  if (err.name === 'CastError') return fail(res, 400, 'Data tidak valid');
  if (err.name === 'ValidationError') return fail(res, 400, Object.values(err.errors).map(e => e.message).join('; '));
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'Format JSON tidak valid');
  if (err.code === 11000) return fail(res, 409, 'Data duplikat');
  console.error(err);
  fail(res, 500, 'Terjadi kesalahan server');
});

// =====================================================
// MIGRASI DATA LAMA & START
// =====================================================
async function migrate() {
  // akun dokter lama yang belum punya dokumen Doctor
  const users = await User.find({ role: 'doctor' }).lean();
  for (const u of users) {
    if (await Doctor.exists({ _id: u._id })) continue;
    await Doctor.create({
      _id: u._id, user: u._id, name: u.name, email: u.email, phone: u.phone || '',
      specialty: u.specialty || 'Dokter Umum', category: H.inferCategory(u.specialty || 'umum'),
      bio: u.bio || '', approvalStatus: u.approved ? 'approved' : 'pending', approved: Boolean(u.approved)
    });
  }
  // profil lama tanpa approvalStatus / category
  await Doctor.collection.updateMany({ approvalStatus: { $exists: false }, approved: true }, { $set: { approvalStatus: 'approved' } });
  await Doctor.collection.updateMany({ approvalStatus: { $exists: false } }, { $set: { approvalStatus: 'pending' } });
  const noCat = await Doctor.collection.find({ category: { $exists: false } }).toArray();
  for (const d of noCat) {
    await Doctor.collection.updateOne({ _id: d._id }, { $set: { category: H.inferCategory(d.specialty) } });
  }
  // booking lama: isi complaint dari reason & slotKey agar slot terkunci
  const old = await Appointment.find({ slotKey: { $exists: false }, status: { $in: H.ACTIVE_STATUSES } });
  for (const a of old) {
    try {
      a.slotKey = H.slotKey(a.doctor, a.date);
      if (!a.complaint) a.complaint = a.reason;
      await a.save();
    } catch { /* slot ganda pada data lama: biarkan */ }
  }
}

if (require.main === module) {
  mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mediconnect')
    .then(async () => {
      console.log('MongoDB Connected Successfully');
      // bangun indeks; jika ada indeks lama yang bentrok, jangan hentikan server
      for (const m of [User, Doctor, Appointment, Review]) {
        try { await m.init(); } catch (e) { console.warn(`Peringatan indeks ${m.modelName}:`, e.message); }
      }
      try { await migrate(); } catch (e) { console.warn('Peringatan migrasi:', e.message); }

      // penjadwal pengingat: cek tiap menit
      const tick = () => H.processDueReminders().catch(e => console.error('Reminder error:', e.message));
      tick();
      setInterval(tick, 60 * 1000);

      const port = process.env.PORT || 5000;
      app.listen(port, () => console.log(`MediConnect API running at http://localhost:${port}`));
    })
    .catch(e => {
      console.error('MongoDB connection failed:', e.message);
      process.exit(1);
    });
}

module.exports = app;
