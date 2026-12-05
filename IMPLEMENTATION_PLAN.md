# Rencana Implementasi Backend — Giftery Art

Dokumen ini mengurutkan tahapan pembangunan backend Express.js + Prisma + Cloudflare R2 sesuai jadwal dan pembagian penanggung jawab pada `PLAN.md`.

---

## 1. Tahapan Pengerjaan

### Fase 1 — Pondasi Proyek, Prisma & Storage Adapter
- Inisialisasi proyek Express.js + TypeScript (`package.json`, `tsconfig.json`, ESLint, `src/config/env.ts`).
- Implementasi `prisma/schema.prisma` sesuai [DATABASE.md](./DATABASE.md) dan jalankan migrasi awal ke Supabase PostgreSQL.
- Buat `prisma/seed.ts` untuk akun awal `ADMIN`/`OPERATOR`, palet `FilamentColor`, dan data simulasi `ShopeeMapping` (`isSimulated: true`).
- Implementasi `storage.ts` dengan antarmuka seragam untuk **Cloudflare R2** (upload & presigned URL) dan driver `local` untuk pengujian tanpa jaringan/kredensial.
- Implementasi endpoint `GET /api/v1/health` dan `GET /api/v1/catalog/options`.

### Fase 2 — Upload Artwork & Color Analyzer (Guard 4 Warna)
- Setup `upload.middleware.ts` (validasi ukuran ≤ 5 MB, tipe `PNG/JPG/WEBP/SVG`).
- Implementasi `image.service.ts`:
  - Ekstraksi & kuantisasi palet warna dominan dari artwork unggahan (menggunakan Sharp / SVG parser).
  - Mengembalikan `detectedColorCount`, `dominantColors`, `eligibleFor3D`, dan `recommendedCategory` (`CLICKER_3D` vs `CLICKER_2D_UV`).
- Implementasi endpoint `POST /api/v1/uploads/artwork`.

### Fase 3 — Validation Engine, UV Processor & Alur Approve Desain
- Implementasi `design.validator.ts` untuk keempat kategori (`PUZZLE_KEYCAP`, `CLICKER_3D`, `CLICKER_2D_UV`, `KEYCHAIN_UV`):
  - Batas 1–8 karakter keycap & kelengkapan per huruf.
  - Penegakan batas 4 warna filamen pada `CLICKER_3D` (kode error `COLOR_LIMIT_EXCEEDED_USE_2D`).
  - Validasi parameter koordinat `uvRegistration` (`mm`) dan batas area aman cetak.
- Implementasi generator aset UV di `image.service.ts`:
  - Ekspor `UV_IMAGE` terkalibrasi (min. 300 DPI).
  - Ekspor `ALIGNMENT_OVERLAY` yang menggabungkan garis acuan base 3D dengan gambar UV pada titik origin `(0, 0)` yang sama.
- Implementasi `design.service.ts`:
  - Generator kode `GFT-XXXXXX` bebas ambiguitas (`0/O/1/I`) dengan pengecekan unik di DB.
  - Endpoint `POST /api/v1/designs/validate`, `POST /api/v1/designs/approve` (transaksi atomik: kunci `Design` + `DesignComponent` + upload `ProductionAsset` ke R2), dan `GET /api/v1/designs/:code`.

### Fase 4 — API Dashboard Admin & Operator
- Implementasi autentikasi JWT (`POST /api/v1/admin/auth/login`, `GET /api/v1/admin/auth/me`) & middleware role `ADMIN` / `OPERATOR`.
- Implementasi endpoint daftar & lookup detail desain (`GET /api/v1/admin/designs`, `GET /api/v1/admin/designs/:code`).
- Implementasi unduhan berkas produksi via signed URL R2 / stream lokal (`GET /api/v1/admin/designs/:code/assets/:assetId/download`).
- Implementasi pencatatan inspeksi operator (`PATCH /api/v1/admin/designs/:code/review`) dan CRUD pemetaan Shopee (`GET/POST/PATCH /api/v1/admin/shopee-mappings`).

### Fase 5 — Integrasi Asisten AI Keycap & Uji Menyeluruh
- Implementasi `ai-keycap.service.ts` dan endpoint `POST /api/v1/ai/keycap-draft` yang terhubung ke REST API tim AE (Diven) dengan pencatatan `AiDraftLog` dan fallback manual otomatis.
- Penulisan unit & integration tests untuk seluruh aturan validasi dan endpoint kritis.

---

## 2. Keterkaitan dengan Pembagian PIC (`PLAN.md`)

| Area Pekerjaan Backend | PIC Utama | Pendukung / Integrasi |
| :--- | :--- | :--- |
| Desain final, generator Kode Desain, penguncian versi & pemetaan Shopee | **Taufiq** | **Calvin** (konfirmasi katalog & harga UMKM) |
| API Dashboard Admin/Operator, rincian komponen, unduhan berkas & overlay UV | **Farrel** | **Arya** (integrasi & skenario uji) |
| REST API model AI Keycap & format respons klarifikasi | **Diven** | **Taufiq** (proxy & fallback di Express) |
| Dataset bersih, evaluasi proses alur lama vs MVP | **Jeremy** | **Arya** (pencatatan uji & feedback UMKM) |

---

## 3. Daftar Verifikasi (Mengacu Rencana Pengujian `PLAN.md`)

| Skenario Uji | Request / Kondisi | Hasil yang Diharapkan pada Backend |
| :--- | :--- | :--- |
| **Keycap Valid (`"ADAM"`)** | `POST /designs/validate` & `POST /designs/approve` dengan 4 huruf lengkap | Status `201`, menyimpan 5 komponen (4 keycap + 1 base), menerbitkan kode `GFT-XXXXXX` + tautan Shopee. |
| **Keycap Melebihi Batas / Kosong** | Input 9 huruf (`"ABCDEFGHI"`) atau warna/huruf wajib kosong | Ditolak `422 VALIDATION_ERROR` sebelum desain disimpan; daftar field bermasalah jelas. |
| **Clicker ≤ 4 Warna vs > 4 Warna** | Upload motif 4 warna vs 6 warna ke `POST /uploads/artwork` & `/designs/validate` (`CLICKER_3D`) | Motif 4 warna lolos `eligibleFor3D: true`; motif > 4 warna ditolak `422 COLOR_LIMIT_EXCEEDED_USE_2D` dan diarahkan ke `CLICKER_2D_UV`. |
| **Acuan Posisi Base & UV** | `approve` pada `CLICKER_2D_UV` & `KEYCHAIN_UV` dengan `uvRegistration` | Aset `UV_IMAGE` (300 DPI) & `ALIGNMENT_OVERLAY` tersimpan dan konsisten terhadap pusat `(0, 0)` base 3D. |
| **Lookup Kode Valid vs Tidak Dikenal** | `GET /admin/designs/GFT-XXXXXX` vs `GET /admin/designs/GFT-INVALID` | Kode valid mengembalikan rincian komponen & daftar unduhan berkas; kode tak dikenal mengembalikan `404 DESIGN_NOT_FOUND`. |
| **AI Keycap (Lengkap, Ambigu, Mati)** | `POST /ai/keycap-draft` dengan prompt jelas, prompt ambigu, dan saat upstream mati | Prompt ambigu mengembalikan `clarifications[]`; desain tidak pernah auto-approve; saat upstream mati mengembalikan `fallbackManual: true`. |
