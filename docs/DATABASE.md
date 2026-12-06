# Database — MediConnect

Database: `MediConnect` (Mongoose membuat collection otomatis).

| Collection | Isi utama |
|---|---|
| `users` | name, email (unik), password (hash bcrypt), role (`member`/`doctor`/`admin`), phone, gender, birthDate, address, active |
| `doctors` | `_id` sama dengan `users._id`; category, specialty, bio, experience, clinic, education, licenseNumber, fee, schedule[{day,start,end}], slotMinutes, daysOff[], approvalStatus, rejectionReason, submittedAt, reviewedAt |
| `appointments` | code (unik), patient (opsional untuk guest), patientName/Email/Phone, doctor, date, category, complaint, status, statusNote, doctorNote, slotKey |
| `reviews` | patient, doctor, appointment (unik), rating 1–5, comment |
| `reminders` | appointment, user, minutesBefore, remindAt, status (`scheduled`/`sent`/`cancelled`) |
| `notifications` | user, appointment, type, title, message, read |

Relasi:
- `appointments.doctor` → `doctors`; `appointments.patient` → `users` (kosong untuk guest).
- `reviews` mengacu ke pasien, dokter, dan appointment (satu ulasan per appointment).
- `appointments.slotKey` (`doctorId_YYYY-MM-DD_HH:mm`) bersifat unik selama booking aktif sehingga satu slot tidak dapat dipesan dua kali; field dihapus saat booking dibatalkan/ditolak.

Password disimpan sebagai hash bcrypt. Waktu disimpan dalam UTC; jadwal praktik ditafsirkan memakai zona waktu klinik (`CLINIC_UTC_OFFSET`).
