# MediConnect — Doctor Appointment Booking

Aplikasi MERN (MongoDB, Express, React, Node.js) untuk booking janji temu dokter dengan empat peran: **Guest, Member, Doctor, Admin**.

## Fitur

**Guest (tanpa akun)**
- Mengisi formulir kategori kesehatan dan keluhan.
- Rekomendasi dokter berdasarkan kategori dan keluhan (beserta alasan rekomendasi).
- Melihat profil dokter (pengalaman, biaya, jadwal, rating, ulasan).
- Booking tanpa akun, memilih slot dari jadwal praktik dokter.
- Mendapat kode booking (`MC-XXXXXXXX`) dan mengecek status booking dengan kode.

**Member**
- Registrasi dan login, profil member, ubah password.
- Pencarian dokter (nama, spesialisasi, klinik, kategori, urutan rating/pengalaman/biaya).
- Booking konsultasi, riwayat janji temu (akan datang / riwayat).
- Mengatur ulang jadwal dan membatalkan booking.
- Pengingat jadwal (otomatis H-1 + pengingat tambahan) dan notifikasi dalam aplikasi 🔔.
- Review dan rating setelah konsultasi selesai.

**Doctor** (registrasi dan login terpisah)
- Mengisi profil dan data profesional (STR, pendidikan, klinik, pengalaman, biaya, bio).
- Mengirim pendaftaran untuk persetujuan Admin; melihat status/alasan penolakan.
- Mengatur jadwal praktik mingguan, durasi slot, dan tanggal libur.
- Melihat daftar janji temu, mengelola status (konfirmasi, tolak, selesai, batalkan), catatan konsultasi.

**Admin**
- Login admin, dashboard statistik.
- Verifikasi pendaftaran dokter (setujui/tolak dengan alasan).
- Kelola data dokter (edit, tangguhkan/aktifkan, hapus) dan data member (edit, nonaktifkan, hapus).
- Melihat dan mengubah status seluruh booking (filter, pencarian).
- Laporan dan statistik per periode (status, kategori, kinerja dokter) + ekspor CSV.

## Akun demo
Setelah backend berjalan, jalankan `npm run seed` di folder backend.

| Peran | Email | Password |
|---|---|---|
| Admin | admin@mediconnect.test | Admin123! |
| Dokter (disetujui) | doctor@mediconnect.test | Doctor123! |
| Dokter (menunggu verifikasi) | farah@mediconnect.test | Doctor123! |
| Dokter (draft) | galih@mediconnect.test | Doctor123! |
| Member | member@mediconnect.test | Member123! |

Kode booking demo untuk uji "Cek Booking" sebagai guest: `MC-DEMO0008` (dibuat oleh seed bila ada slot mendatang).
Dokter lain yang disetujui: bima@, citra@, dimas@, eka@ `mediconnect.test` (password sama).

## Menjalankan aplikasi
Persyaratan: Node.js 18+, MongoDB Community Server aktif.

1. Terminal pada folder `backend`:
   ```bash
   npm install
   copy .env.example .env      # Linux/macOS: cp .env.example .env
   npm run seed
   npm run dev
   ```
2. Terminal kedua pada folder `frontend`:
   ```bash
   npm install
   npm run dev
   ```
3. Buka http://localhost:5173. API berjalan di `http://localhost:5000` (health check: `/api/health`).

Di Windows, `start.bat` menjalankan keduanya sekaligus (jalankan `npm install` di kedua folder terlebih dahulu).

> Jika kamu memakai folder `node_modules` dari zip lama dan terjadi error saat `npm run dev`, hapus folder `node_modules` di `backend` dan `frontend`, lalu `npm install` ulang.

## Konfigurasi (backend/.env)
| Variabel | Fungsi |
|---|---|
| `MONGODB_URI` | Alamat MongoDB |
| `JWT_SECRET` | Rahasia token login (**wajib diganti** saat deployment) |
| `CLIENT_URL` | Origin frontend untuk CORS (pisahkan dengan koma bila lebih dari satu) |
| `CLINIC_TZ`, `CLINIC_UTC_OFFSET` | Zona waktu jadwal praktik (default `Asia/Jakarta`, `+07:00`) |

Frontend memakai `http://localhost:5000/api` secara default; ubah dengan `VITE_API_URL` bila perlu.

## Catatan penting
- **Pengingat** dibuat oleh penjadwal di server (dicek tiap menit) dan tampil sebagai notifikasi di dalam aplikasi. Pengiriman email/WhatsApp belum terhubung ke provider eksternal.
- Data lama tetap berjalan: saat server start, profil dokter dan booking dari versi sebelumnya dimigrasikan otomatis.
- Paket ini untuk capstone/demo. Gunakan data dummy. Jangan dipakai untuk keputusan medis atau menyimpan data pasien sungguhan tanpa audit keamanan, privasi, backup, dan kepatuhan regulasi.
- Dokumen verifikasi dokter (upload file STR) belum ada; admin memverifikasi berdasarkan nomor STR dan data yang diisi.
