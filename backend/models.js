const mongoose = require('mongoose');
const { Schema } = mongoose;

const CATEGORIES = [
  'umum', 'anak', 'kulit', 'jantung', 'gigi',
  'mata', 'pencernaan', 'kandungan', 'saraf', 'lainnya'
];

const APPOINTMENT_STATUSES = ['pending', 'confirmed', 'completed', 'cancelled', 'rejected'];
const DOCTOR_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'suspended'];

// ---------- User (member, doctor, admin) ----------
const User = mongoose.model('User', new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  role: { type: String, enum: ['member', 'doctor', 'admin'], default: 'member' },
  phone: { type: String, trim: true },
  gender: { type: String, enum: ['', 'L', 'P'], default: '' },
  birthDate: Date,
  address: { type: String, trim: true },
  active: { type: Boolean, default: true }
}, { timestamps: true }));

// ---------- Doctor profile (collection terpisah, _id sama dengan User._id) ----------
const scheduleBlock = new Schema({
  day: { type: Number, min: 0, max: 6, required: true }, // 0 = Minggu
  start: { type: String, required: true },               // "09:00"
  end: { type: String, required: true }                  // "12:00"
}, { _id: false });

const Doctor = mongoose.model('Doctor', new Schema({
  _id: Schema.Types.ObjectId,
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true },
  phone: String,

  // profil & data profesional
  category: { type: String, enum: CATEGORIES, default: 'umum' },
  specialty: { type: String, required: true, trim: true },
  bio: String,
  experience: { type: Number, min: 0, default: 0 },
  clinic: String,
  education: String,
  licenseNumber: String,   // nomor STR
  fee: { type: Number, min: 0, default: 0 },

  // jadwal praktik
  schedule: { type: [scheduleBlock], default: [] },
  slotMinutes: { type: Number, default: 30, min: 10, max: 120 },
  daysOff: { type: [String], default: [] }, // "YYYY-MM-DD"

  // verifikasi admin
  approvalStatus: { type: String, enum: DOCTOR_STATUSES, default: 'draft' },
  approved: { type: Boolean, default: false }, // sinkron dengan approvalStatus === 'approved'
  rejectionReason: String,
  submittedAt: Date,
  reviewedAt: Date
}, { timestamps: true }));

// ---------- Appointment ----------
const Appointment = mongoose.model('Appointment', new Schema({
  code: { type: String, unique: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User' },
  patientName: String,
  patientEmail: String,
  patientPhone: String,
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  date: { type: Date, required: true },
  category: String,
  complaint: String,
  reason: String,
  status: { type: String, enum: APPOINTMENT_STATUSES, default: 'pending' },
  doctorNote: String,
  statusNote: String,
  // unik selama janji aktif -> mencegah double booking pada slot yang sama
  slotKey: { type: String, unique: true, sparse: true }
}, { timestamps: true }));

// ---------- Review ----------
const Review = mongoose.model('Review', new Schema({
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true },
  rating: { type: Number, min: 1, max: 5, required: true },
  comment: String
}, { timestamps: true }));

// ---------- Reminder & Notification ----------
const Reminder = mongoose.model('Reminder', new Schema({
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  minutesBefore: { type: Number, required: true },
  remindAt: { type: Date, required: true },
  status: { type: String, enum: ['scheduled', 'sent', 'cancelled'], default: 'scheduled' }
}, { timestamps: true }));

const Notification = mongoose.model('Notification', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
  type: { type: String, default: 'info' }, // reminder | status | info
  title: String,
  message: String,
  read: { type: Boolean, default: false }
}, { timestamps: true }));

module.exports = {
  User, Doctor, Appointment, Review, Reminder, Notification,
  CATEGORIES, APPOINTMENT_STATUSES, DOCTOR_STATUSES
};
