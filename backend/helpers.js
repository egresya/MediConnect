const crypto = require('crypto');
const mongoose = require('mongoose');
const { Appointment, Review, Reminder, Notification } = require('./models');

const TZ = process.env.CLINIC_TZ || 'Asia/Jakarta';
const OFFSET = process.env.CLINIC_UTC_OFFSET || '+07:00';

const offsetMinutes = (() => {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(OFFSET);
  if (!m) return 420;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
})();

const ACTIVE_STATUSES = ['pending', 'confirmed', 'completed'];

// ---------- validasi ----------
const isId = id => mongoose.isValidObjectId(id);
const isDateStr = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00Z').getTime());
const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isEmail = s => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const escapeRegex = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMin = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

// ---------- waktu klinik ----------
const clinicDateTime = (dateStr, timeStr) => new Date(`${dateStr}T${timeStr}:00${OFFSET}`);
const dayOfWeek = dateStr => new Date(dateStr + 'T00:00:00Z').getUTCDay();

function clinicParts(date) {
  const iso = new Date(new Date(date).getTime() + offsetMinutes * 60000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
const clinicToday = () => clinicParts(new Date()).date;
const addDays = (dateStr, n) => {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const fmtDateTime = date => new Date(date).toLocaleString('id-ID', {
  timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  hour: '2-digit', minute: '2-digit'
});

// ---------- slot ----------
const slotKey = (doctorId, date) => {
  const p = clinicParts(date);
  return `${doctorId}_${p.date}_${p.time}`;
};

function generateSlots(doctor, dateStr) {
  if (!isDateStr(dateStr)) return [];
  if ((doctor.daysOff || []).includes(dateStr)) return [];
  const step = doctor.slotMinutes || 30;
  const day = dayOfWeek(dateStr);
  const out = new Set();
  for (const b of doctor.schedule || []) {
    if (b.day !== day) continue;
    for (let t = toMin(b.start); t + step <= toMin(b.end); t += step) out.add(fromMin(t));
  }
  return [...out].sort();
}

async function availableSlots(doctor, dateStr) {
  const all = generateSlots(doctor, dateStr);
  if (!all.length) return [];
  const keys = all.map(t => `${doctor._id}_${dateStr}_${t}`);
  const taken = await Appointment.find({ slotKey: { $in: keys } }).select('slotKey').lean();
  const takenSet = new Set(taken.map(a => a.slotKey));
  const now = new Date();
  return all.filter(t => !takenSet.has(`${doctor._id}_${dateStr}_${t}`) && clinicDateTime(dateStr, t) > now);
}

// ---------- kode booking ----------
async function uniqueCode() {
  for (let i = 0; i < 5; i++) {
    const code = 'MC-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    if (!await Appointment.exists({ code })) return code;
  }
  throw new Error('Gagal membuat kode booking, coba lagi');
}

// ---------- rating ----------
async function withRatings(docs) {
  const list = docs.map(d => (d.toObject ? d.toObject() : d));
  const ids = list.map(d => d._id);
  const stats = await Review.aggregate([
    { $match: { doctor: { $in: ids } } },
    { $group: { _id: '$doctor', avg: { $avg: '$rating' }, count: { $sum: 1 } } }
  ]);
  const map = new Map(stats.map(s => [String(s._id), s]));
  return list.map(d => {
    const s = map.get(String(d._id));
    return {
      ...d,
      id: d._id,
      rating: s ? Math.round(s.avg * 10) / 10 : 0,
      reviews: s ? s.count : 0
    };
  });
}

// ---------- rekomendasi ----------
const COMPLAINT_KEYWORDS = {
  umum: ['demam', 'batuk', 'pilek', 'flu', 'lemas', 'pusing', 'sakit kepala', 'meriang', 'tenggorokan', 'radang', 'pegal', 'nyeri otot', 'check up', 'cek kesehatan', 'lelah'],
  anak: ['anak', 'bayi', 'balita', 'imunisasi', 'tumbuh kembang', 'rewel', 'putra', 'putri'],
  kulit: ['gatal', 'jerawat', 'ruam', 'kulit', 'biduran', 'eksim', 'bintik', 'panu', 'kudis', 'bisul', 'rambut rontok', 'alergi'],
  jantung: ['jantung', 'dada', 'berdebar', 'hipertensi', 'tekanan darah', 'sesak napas', 'sesak nafas'],
  gigi: ['gigi', 'gusi', 'karang gigi', 'sariawan', 'geraham', 'behel', 'mulut'],
  mata: ['mata', 'buram', 'belekan', 'rabun', 'katarak', 'silau', 'penglihatan'],
  pencernaan: ['perut', 'maag', 'diare', 'mual', 'muntah', 'sembelit', 'asam lambung', 'kembung', 'bab', 'lambung'],
  kandungan: ['hamil', 'kehamilan', 'haid', 'menstruasi', 'kandungan', 'keputihan', 'nifas', 'menyusui', 'program hamil'],
  saraf: ['saraf', 'kesemutan', 'migrain', 'kejang', 'stroke', 'vertigo', 'lumpuh', 'pingsan', 'terasa baal']
};

function inferCategory(text) {
  const t = String(text || '').toLowerCase();
  const map = {
    anak: ['anak', 'pediatri'], kulit: ['kulit', 'derma'], jantung: ['jantung', 'kardio'],
    gigi: ['gigi', 'dental'], mata: ['mata', 'oftalmo'], pencernaan: ['pencernaan', 'gastro', 'penyakit dalam', 'internis'],
    kandungan: ['kandungan', 'obgyn', 'obstetri', 'ginekolog'], saraf: ['saraf', 'neuro'], umum: ['umum', 'general']
  };
  for (const [cat, words] of Object.entries(map)) if (words.some(w => t.includes(w))) return cat;
  return 'lainnya';
}

function recommend(doctors, category, complaint) {
  const text = String(complaint || '').toLowerCase();
  const matched = {};
  for (const [cat, words] of Object.entries(COMPLAINT_KEYWORDS)) {
    const hit = words.filter(w => new RegExp(`(^|[^a-z])${escapeRegex(w)}([^a-z]|$)`).test(text));
    if (hit.length) matched[cat] = hit;
  }
  const tokens = text.split(/[^a-z0-9]+/).filter(w => w.length > 3);

  const scored = doctors.map(d => {
    let score = 0;
    const reasons = [];
    if (category && category !== 'lainnya' && d.category === category) {
      score += 10;
      reasons.push('Sesuai kategori yang dipilih');
    }
    if (matched[d.category]) {
      score += matched[d.category].length * 3;
      reasons.push('Terkait keluhan: ' + matched[d.category].slice(0, 3).join(', '));
    }
    const hay = `${d.specialty} ${d.bio || ''}`.toLowerCase();
    const hits = tokens.filter(w => hay.includes(w));
    if (hits.length) {
      score += Math.min(hits.length, 3);
      if (!matched[d.category]) reasons.push('Profil menyebut: ' + [...new Set(hits)].slice(0, 3).join(', '));
    }
    const relevance = score;
    // faktor kecil sebagai pembeda urutan
    score += (d.rating || 0) * 0.4 + Math.min(d.experience || 0, 20) / 20;
    return { ...d, recommendationScore: Math.round(score * 10) / 10, relevance, reasons };
  });

  const relevant = scored.filter(d => d.relevance >= 3).sort((a, b) => b.recommendationScore - a.recommendationScore);
  if (relevant.length) return { matched: true, doctors: relevant, detected: Object.keys(matched) };

  const general = scored.filter(d => d.category === 'umum').sort((a, b) => b.recommendationScore - a.recommendationScore);
  return {
    matched: false,
    detected: [],
    doctors: general.map(d => ({ ...d, reasons: ['Dokter umum dapat melakukan pemeriksaan awal'] }))
  };
}

// ---------- notifikasi & pengingat ----------
async function notify(userId, data) {
  if (!userId) return;
  try { await Notification.create({ user: userId, ...data }); }
  catch (e) { console.error('Gagal membuat notifikasi:', e.message); }
}

async function scheduleReminder(appointment, userId, minutesBefore) {
  const remindAt = new Date(new Date(appointment.date).getTime() - minutesBefore * 60000);
  if (remindAt <= new Date()) return null;
  const exists = await Reminder.findOne({ appointment: appointment._id, user: userId, minutesBefore, status: 'scheduled' });
  if (exists) return exists;
  return Reminder.create({ appointment: appointment._id, user: userId, minutesBefore, remindAt });
}

async function cancelReminders(appointmentId) {
  await Reminder.updateMany({ appointment: appointmentId, status: 'scheduled' }, { status: 'cancelled' });
}

async function processDueReminders() {
  const due = await Reminder.find({ status: 'scheduled', remindAt: { $lte: new Date() } }).populate({
    path: 'appointment', populate: { path: 'doctor', select: 'name specialty clinic' }
  });
  for (const r of due) {
    const a = r.appointment;
    if (!a || !['pending', 'confirmed'].includes(a.status)) {
      r.status = 'cancelled';
      await r.save();
      continue;
    }
    await notify(r.user, {
      appointment: a._id,
      type: 'reminder',
      title: 'Pengingat janji temu',
      message: `Janji dengan ${a.doctor?.name || 'dokter'} pada ${fmtDateTime(a.date)} (kode ${a.code}).`
    });
    r.status = 'sent';
    await r.save();
    console.log(`[reminder] terkirim ke user ${r.user} untuk ${a.code}`);
  }
  return due.length;
}

module.exports = {
  TZ, OFFSET, ACTIVE_STATUSES,
  isId, isDateStr, isTime, isEmail, escapeRegex, toMin, fromMin,
  clinicDateTime, clinicParts, clinicToday, addDays, dayOfWeek, fmtDateTime,
  slotKey, generateSlots, availableSlots, uniqueCode, withRatings,
  inferCategory, recommend, COMPLAINT_KEYWORDS,
  notify, scheduleReminder, cancelReminders, processDueReminders
};
