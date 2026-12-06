# Cakupan fitur

| Peran | Fitur | Status |
|---|---|---|
| Guest | Formulir kategori & keluhan | Tersedia (`#/find`) |
| Guest | Rekomendasi dokter | Tersedia (`POST /api/recommendations`, skor kategori + kata kunci keluhan + rating) |
| Guest | Profil dokter | Tersedia (`#/doctors/:id`) |
| Guest | Booking tanpa akun + kode booking | Tersedia, slot dari jadwal dokter, anti double-booking |
| Guest | Cek status booking | Tersedia (`#/lookup`) |
| Member | Registrasi, login, profil, ubah password | Tersedia |
| Member | Pencarian dokter | Tersedia (teks, kategori, urutan) |
| Member | Booking, riwayat | Tersedia |
| Member | Atur ulang & batalkan booking | Tersedia (atur ulang mengembalikan status ke "Menunggu") |
| Member | Pengingat jadwal | Tersedia: otomatis H-1 + pengingat tambahan; notifikasi in-app |
| Member | Review & rating | Tersedia untuk janji "Selesai", satu ulasan per booking |
| Doctor | Registrasi & login terpisah | Tersedia (`/api/doctors/register`, `/api/doctors/login`) |
| Doctor | Profil & data profesional | Tersedia |
| Doctor | Kirim pendaftaran untuk persetujuan | Tersedia (draft → pending → approved/rejected) |
| Doctor | Jadwal praktik | Tersedia (mingguan, durasi slot, hari libur) |
| Doctor | Daftar janji temu & status konsultasi | Tersedia (konfirmasi, tolak, selesai, batalkan, catatan) |
| Admin | Login admin | Tersedia (`/api/admin/login`, akun dibuat lewat seed) |
| Admin | Dashboard statistik | Tersedia |
| Admin | Verifikasi dokter | Tersedia (setujui / tolak + alasan) |
| Admin | Kelola dokter & member | Tersedia (edit, tangguhkan/nonaktifkan, hapus bila tanpa riwayat) |
| Admin | Seluruh booking | Tersedia (filter, ubah status) |
| Admin | Laporan & statistik | Tersedia + ekspor CSV |
| Umum | Upload dokumen verifikasi dokter | Belum ada |
| Umum | Email/WhatsApp pengingat | Belum ada (notifikasi in-app saja) |

## Alur status
- Booking: `pending → confirmed → completed`; `pending → rejected`; `pending/confirmed → cancelled`.
- Dokter: `draft → pending → approved | rejected` (ditolak dapat diperbaiki dan dikirim ulang); `approved ⇄ suspended`.
