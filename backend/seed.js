require('dotenv').config();

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { User, Doctor, Appointment, Review, Reminder } = require('./models');
const H = require('./helpers');

const weekdays = (start, end, days = [1, 2, 3, 4, 5]) => days.map(day => ({ day, start, end }));

const DOCTORS = [
  {
    name: 'dr. Andini Pratama', email: 'doctor@mediconnect.test', password: 'Doctor123!', phone: '081200000001',
    category: 'umum', specialty: 'Dokter Umum', experience: 8, fee: 100000, clinic: 'Klinik Sehat Sentosa, Jakarta Selatan',
    education: 'S1 Kedokteran Universitas Indonesia', licenseNumber: 'STR-1234567890',
    bio: 'Dokter umum dengan pengalaman menangani demam, batuk, pilek, dan pemeriksaan kesehatan berkala.',
    schedule: weekdays('09:00', '12:00').concat(weekdays('14:00', '16:00', [1, 3, 5])), status: 'approved'
  },
  {
    name: 'dr. Bima Saputra, Sp.A', email: 'bima@mediconnect.test', password: 'Doctor123!', phone: '081200000002',
    category: 'anak', specialty: 'Spesialis Anak', experience: 12, fee: 200000, clinic: 'RS Bunda Cerdas, Jakarta Pusat',
    education: 'Sp.A Universitas Gadjah Mada', licenseNumber: 'STR-2234567890',
    bio: 'Dokter spesialis anak: imunisasi, tumbuh kembang, serta penyakit umum pada bayi dan balita.',
    schedule: weekdays('10:00', '14:00', [1, 2, 4, 6]), status: 'approved'
  },
  {
    name: 'dr. Citra Lestari, Sp.KK', email: 'citra@mediconnect.test', password: 'Doctor123!', phone: '081200000003',
    category: 'kulit', specialty: 'Spesialis Kulit dan Kelamin', experience: 10, fee: 250000, clinic: 'Klinik Kulit Cerah, Bandung',
    education: 'Sp.KK Universitas Padjadjaran', licenseNumber: 'STR-3234567890',
    bio: 'Menangani jerawat, eksim, gatal, ruam, alergi kulit, dan masalah rambut rontok.',
    schedule: weekdays('13:00', '17:00', [2, 3, 4, 5]), status: 'approved'
  },
  {
    name: 'dr. Dimas Wibowo, Sp.JP', email: 'dimas@mediconnect.test', password: 'Doctor123!', phone: '081200000004',
    category: 'jantung', specialty: 'Spesialis Jantung', experience: 15, fee: 300000, clinic: 'RS Jantung Nusantara, Jakarta Barat',
    education: 'Sp.JP Universitas Airlangga', licenseNumber: 'STR-4234567890',
    bio: 'Pemeriksaan nyeri dada, hipertensi, jantung berdebar, dan pencegahan penyakit kardiovaskular.',
    schedule: weekdays('09:00', '13:00', [1, 3, 5]), status: 'approved'
  },
  {
    name: 'drg. Eka Maharani', email: 'eka@mediconnect.test', password: 'Doctor123!', phone: '081200000005',
    category: 'gigi', specialty: 'Dokter Gigi', experience: 6, fee: 150000, clinic: 'Senyum Dental Care, Surabaya',
    education: 'S1 Kedokteran Gigi Universitas Airlangga', licenseNumber: 'STR-5234567890',
    bio: 'Perawatan gigi berlubang, karang gigi, gusi bengkak, dan konsultasi kesehatan mulut.',
    schedule: weekdays('10:00', '15:00', [1, 2, 3, 4, 5, 6]), status: 'approved'
  },
  {
    name: 'dr. Farah Nugraha, Sp.OG', email: 'farah@mediconnect.test', password: 'Doctor123!', phone: '081200000006',
    category: 'kandungan', specialty: 'Spesialis Kandungan', experience: 9, fee: 275000, clinic: 'Klinik Ibu dan Anak Harapan, Depok',
    education: 'Sp.OG Universitas Indonesia', licenseNumber: 'STR-6234567890',
    bio: 'Konsultasi kehamilan, gangguan menstruasi, keputihan, dan program hamil.',
    schedule: [], status: 'pending' // menunggu verifikasi (demo untuk admin)
  },
  {
    name: 'dr. Galih Firmansyah', email: 'galih@mediconnect.test', password: 'Doctor123!', phone: '081200000007',
    category: 'saraf', specialty: 'Spesialis Saraf', experience: 0, fee: 0, clinic: '',
    education: '', licenseNumber: '', bio: '', schedule: [], status: 'draft' // belum melengkapi profil
  }
];

async function upsertUser(data) {
  const password = await bcrypt.hash(data.password, 10);
  return User.findOneAndUpdate(
    { email: data.email },
    { $set: { name: data.name, email: data.email, password, role: data.role, phone: data.phone, active: true } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}

async function main() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mediconnect');
  await Promise.all([User.init(), Doctor.init(), Appointment.init(), Review.init()]);

  await upsertUser({ name: 'Admin MediConnect', email: 'admin@mediconnect.test', password: 'Admin123!', role: 'admin' });

  const member = await upsertUser({ name: 'Rani Member', email: 'member@mediconnect.test', password: 'Member123!', role: 'member', phone: '081300000001' });
  const member2 = await upsertUser({ name: 'Budi Santoso', email: 'budi@mediconnect.test', password: 'Member123!', role: 'member', phone: '081300000002' });

  const doctors = {};
  for (const d of DOCTORS) {
    const u = await upsertUser({ ...d, role: 'doctor' });
    const status = d.status;
    const doc = await Doctor.findOneAndUpdate(
      { _id: u._id },
      {
        $set: {
          user: u._id, name: d.name, email: d.email, phone: d.phone, category: d.category, specialty: d.specialty,
          bio: d.bio, experience: d.experience, fee: d.fee, clinic: d.clinic, education: d.education,
          licenseNumber: d.licenseNumber, schedule: d.schedule, slotMinutes: 30,
          approvalStatus: status, approved: status === 'approved',
          submittedAt: status === 'pending' || status === 'approved' ? new Date() : undefined
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    doctors[d.email] = doc;
  }

  // ---------- contoh booking (hanya dibuat sekali) ----------
  if (!await Appointment.exists({ code: 'MC-DEMO0001' })) {
    const today = H.clinicToday();
    const umum = doctors['doctor@mediconnect.test'];
    const anak = doctors['bima@mediconnect.test'];
    const kulit = doctors['citra@mediconnect.test'];

    const mk = async (code, doctor, dayOffset, time, status, who, complaint, extra = {}) => {
      const when = H.clinicDateTime(H.addDays(today, dayOffset), time);
      const dead = ['cancelled', 'rejected'].includes(status);
      return Appointment.create({
        code, doctor: doctor._id, date: when, status, complaint, reason: complaint, category: doctor.category,
        patient: who?._id, patientName: who ? who.name : extra.guestName, patientEmail: who ? who.email : extra.guestEmail,
        patientPhone: who?.phone || extra.guestPhone, slotKey: dead ? undefined : H.slotKey(doctor._id, when),
        ...extra.fields
      });
    };

    // riwayat (selesai + review)
    const done = [];
    done.push(await mk('MC-DEMO0001', umum, -20, '09:00', 'completed', member, 'Demam dan batuk tiga hari'));
    done.push(await mk('MC-DEMO0002', kulit, -12, '13:30', 'completed', member, 'Jerawat meradang di pipi'));
    done.push(await mk('MC-DEMO0003', anak, -9, '10:30', 'completed', member2, 'Imunisasi dan konsultasi tumbuh kembang'));
    await Review.create([
      { patient: member._id, doctor: umum._id, appointment: done[0]._id, rating: 5, comment: 'Dokter ramah dan penjelasannya jelas.' },
      { patient: member._id, doctor: kulit._id, appointment: done[1]._id, rating: 4, comment: 'Penanganan baik, antrean agak lama.' },
      { patient: member2._id, doctor: anak._id, appointment: done[2]._id, rating: 5, comment: 'Sabar menghadapi anak kecil.' }
    ]);

    // booking lain untuk statistik
    await mk('MC-DEMO0004', umum, -5, '09:30', 'cancelled', member2, 'Pusing berkepanjangan', { fields: { statusNote: 'Dibatalkan oleh pasien' } });
    await mk('MC-DEMO0005', anak, -3, '11:00', 'rejected', null, 'Anak demam', { guestName: 'Sari Dewi', guestEmail: 'sari@example.com', guestPhone: '081400000001', fields: { statusNote: 'Dokter berhalangan' } });
    await mk('MC-DEMO0006', umum, -2, '10:00', 'completed', null, 'Cek kesehatan rutin', { guestName: 'Agus Guest', guestEmail: 'agus@example.com' });

    // janji mendatang (cari tanggal yang sesuai jadwal dokter)
    const nextSlot = async (doctor, startOffset) => {
      for (let i = startOffset; i < startOffset + 14; i++) {
        const date = H.addDays(today, i);
        const slots = await H.availableSlots(doctor, date);
        if (slots.length) return { offset: i, time: slots[0], slots };
      }
      return null;
    };
    const s1 = await nextSlot(umum, 1);
    if (s1) {
      const a = await mk('MC-DEMO0007', umum, s1.offset, s1.slots[1] || s1.time, 'confirmed', member, 'Kontrol tekanan darah dan pusing');
      await H.scheduleReminder(a, member._id, 1440).catch(() => {}) || await H.scheduleReminder(a, member._id, 60);
      const b = await mk('MC-DEMO0008', umum, s1.offset, s1.time, 'pending', null, 'Batuk pilek', { guestName: 'Tamu Demo', guestEmail: 'tamu@example.com', guestPhone: '081400000002' });
      void b;
    }
    const s2 = await nextSlot(kulit, 2);
    if (s2) await mk('MC-DEMO0009', kulit, s2.offset, s2.time, 'pending', member, 'Gatal dan ruam di tangan');
  }

  console.log('Seed selesai.\n');
  console.log('Akun demo:');
  console.log('  Admin  : admin@mediconnect.test  / Admin123!');
  console.log('  Dokter : doctor@mediconnect.test / Doctor123!  (disetujui)');
  console.log('           farah@mediconnect.test  / Doctor123!  (menunggu verifikasi)');
  console.log('           galih@mediconnect.test  / Doctor123!  (draft, profil belum lengkap)');
  console.log('  Member : member@mediconnect.test / Member123!');
  console.log('Kode booking demo untuk guest: MC-DEMO0008');
  await mongoose.disconnect();
}

main().catch(async e => {
  console.error('Seed gagal:', e);
  await mongoose.disconnect();
  process.exit(1);
});
