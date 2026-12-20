# Giftery Art — Backend API (`A26-CS059`)

Layanan backend untuk **Sistem Konfigurasi Visual Merchandise Custom dan Manajemen Spesifikasi Produksi Terpadu berbasis AI & Data Analytics** pada UMKM **Giftery Art** (Capstone Project Asah 2026 — Tim `A26-CS059`).

---

## Daftar Isi

- [Ringkasan Peran Backend](#ringkasan-peran-backend)
- [Arsitektur Sistem](#arsitektur-sistem)
- [Stack Teknologi](#stack-teknologi)
- [Rencana Struktur Direktori](#rencana-struktur-direktori)
- [Variabel Lingkungan (`.env`)](#variabel-lingkungan-env)
- [Menjalankan di Lokal](#menjalankan-di-lokal)
- [Menguji Integrasi Model AI](#menguji-integrasi-model-ai)
- [CI/CD (GitHub Actions)](#cicd-github-actions)
- [Batasan Cakupan MVP (Out of Scope)](#batasan-cakupan-mvp-out-of-scope)
- [Dokumen Terkait](#dokumen-terkait)

---

## Ringkasan Peran Backend

Backend menjadi *source of truth* antara konfigurator pelanggan (Frontend), asisten AI keycap (tim AE), penyimpanan berkas produksi (Cloudflare R2), dan Dashboard Admin/Operator:

1. **Validasi Aturan Produksi**: Memastikan konfigurasi `PUZZLE_KEYCAP`, `CLICKER_3D`, `CLICKER_2D_UV`, dan `KEYCHAIN_UV` memenuhi batasan mesin cetak 3D Bambu Lab A1 (maksimal 8 huruf keycap, batas 4 warna filamen AMS untuk varian 3D, dan batas area aman cetak UV).
2. **Analisis Warna & Pengolahan Aset UV**: Menganalisis jumlah warna dominan gambar unggahan pelanggan untuk mengarahkan desain > 4 warna ke `CLICKER_2D_UV`, mengekspor gambar UV terkalibrasi (min. 300 DPI), serta menghasilkan gambar *overlay* keselarasan base 3D ↔ UV.
3. **Penguncian Desain Final (Immutable)**: Mengunci satu versi final saat pelanggan menekan tombol setuju, menghasilkan **Kode Desain** unik berformat `GFT-XXXXXX`, serta menyimpan spesifikasi per komponen dan berkas produksi (`.3mf`, `.stl`, `UV_IMAGE`, `ALIGNMENT_OVERLAY`, `PREVIEW_PNG`) ke penyimpanan objek.
4. **Pemetaan Listing & Harga Shopee**: Menyediakan varian, harga, dan tautan produk Shopee yang sesuai dengan konfigurasi final pelanggan.
5. **Proxy Asisten AI Keycap**: Meneruskan permintaan teks pelanggan ke REST API model terlatih tim AE untuk menyusun draf keycap dan menandai bagian yang perlu diklarifikasi, dengan *graceful fallback* ke mode manual bila layanan AI tidak tersedia.
6. **API Dashboard Admin & Operator**: Autentikasi admin/operator, pencarian berdasarkan Kode Desain, rincian komponen dan filamen AMS, tautan unduhan berkas siap cetak (signed URL), serta pencatatan status verifikasi digital/fisik operator.

---

## Arsitektur Sistem

```mermaid
flowchart LR
    FE["Frontend Pelanggan\n(Next.js + 3D/UV Studio)"]
    DASH["Dashboard Admin\n(Next.js + 3D Viewer)"]
    API["Backend API\n(Express + TypeScript)"]
    DB[("Supabase\nPostgreSQL")]
    R2[("Cloudflare R2\nAsset Storage")]
    AI["AI Keycap API\n(Tim AE)"]
    SHOPEE["Shopee Store"]

    FE -->|"REST / Upload"| API
    DASH -->|"REST + JWT"| API
    API --> DB
    API -->|"Upload & Signed URL"| R2
    DASH -.->|"3MF / UV Preview"| R2
    API -.->|"Draft Keycap"| AI
    FE -.->|"Kode Desain"| SHOPEE
```

Detail pipeline 3D/UV, matriks aturan validasi produksi, dan format `.3mf` tersedia di [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Stack Teknologi

| Komponen | Teknologi Utama | Batas Free Tier (`PLAN.md`) | Alternatif Pengganti |
| :--- | :--- | :--- | :--- |
| Runtime & Framework | Node.js + Express.js + TypeScript | — | — |
| ORM & Basis Data | Prisma ORM + Supabase (Hosted PostgreSQL) | 500 MB DB, 5 GB uncached egress/bln | Drizzle ORM, Neon PostgreSQL |
| Object Storage | Cloudflare R2 (S3-compatible SDK) | 10 GB storage, 1 jt Class A, 10 jt Class B ops/bln, gratis egress | Local filesystem (`STORAGE_DRIVER=local` untuk dev) |
| Validasi & Pengolahan Gambar | Zod + Sharp | — | — |
| Autentikasi Admin | JSON Web Token (JWT) + bcrypt | — | — |
| Hosting & DNS | Vercel Serverless / Node host + Cloudflare DNS | 100 GB bandwidth, 1 jt Function Invocations/bln (Hobby); 200 DNS records | Netlify |
| Layanan AI Keycap | REST API Model Terlatih (Tim AE) + OpenAI (prototyping) | Bantuan AI hanya untuk draf keycap | Konfigurasi manual di frontend |

---

## Rencana Struktur Direktori

```text
backend/
├── prisma/
│   ├── schema.prisma          # Definisi model database PostgreSQL
│   ├── migrations/            # Riwayat migrasi Prisma
│   └── seed.ts                # Data awal warna filamen, akun admin, pemetaan Shopee
├── src/
│   ├── config/
│   │   ├── env.ts             # Validasi environment variables (Zod)
│   │   ├── prisma.ts          # Singleton PrismaClient
│   │   └── storage.ts         # Adapter Cloudflare R2 & fallback lokal
│   ├── middlewares/
│   │   ├── auth.middleware.ts # Verifikasi JWT & role ADMIN/OPERATOR
│   │   ├── error.middleware.ts# Standarisasi JSON error envelope
│   │   └── upload.middleware.ts # Multer memory storage & batas ukuran/MIME
│   ├── validators/
│   │   ├── design.validator.ts# Skema Zod & aturan produksi per kategori
│   │   └── admin.validator.ts # Skema Zod endpoint admin/operator
│   ├── services/
│   │   ├── catalog.service.ts # Opsi konfigurator & pemetaan Shopee
│   │   ├── image.service.ts   # Analisis jumlah warna, ekspor UV PNG & overlay
│   │   ├── ai-keycap.service.ts # Integrasi REST API AI + fallback handling
│   │   ├── design.service.ts  # Generasi GFT-XXXXXX, penguncian final & R2 upload
│   │   └── admin.service.ts   # Pencarian kode, signed URL, review log operator
│   ├── controllers/
│   │   ├── catalog.controller.ts
│   │   ├── upload.controller.ts
│   │   ├── ai.controller.ts
│   │   ├── design.controller.ts
│   │   └── admin.controller.ts
│   ├── routes/
│   │   ├── index.ts           # Router utama /api/v1
│   │   ├── public.routes.ts
│   │   └── admin.routes.ts
│   ├── utils/
│   │   ├── design-code.ts     # Generator GFT-XXXXXX (tanpa 0/O/1/I)
│   │   └── api-response.ts    # Helper response { success, data / error }
│   ├── app.ts                 # Setup Express, CORS, helmet, routes
│   └── server.ts              # Entry point HTTP server
├── tests/                     # Pengujian unit & integrasi API
├── .env.example
├── package.json
└── tsconfig.json
```

---

## Variabel Lingkungan (`.env`)

| Variabel | Wajib | Keterangan |
| :--- | :--- | :--- |
| `PORT` | Ya | Port server lokal (default `4000`) |
| `NODE_ENV` | Ya | `development` \| `production` \| `test` |
| `CORS_ORIGIN` | Ya | Origin frontend pelanggan yang diizinkan (mis. `http://localhost:3000`, domain Vercel) |
| `DASHBOARD_CORS_ORIGIN` | Tidak | Origin dashboard admin (`giftery-dashboard`) yang diizinkan tanpa path (mis. `http://localhost:3001`) |
| `DATABASE_URL` | Ya | Connection string pooled PostgreSQL (Supabase) |
| `DIRECT_URL` | Ya | Direct connection string PostgreSQL untuk migrasi Prisma |
| `JWT_SECRET` | Ya | Secret penandatanganan token sesi Admin/Operator (minimal **32 karakter**) |
| `JWT_EXPIRES_IN` | Tidak | Masa berlaku token JWT (default `12h`) |
| `SEED_ADMIN_PASSWORD` | Saat `db:seed` | Password awal akun `admin@gifteryart.id` pada environment `development`/`test` (min. **12 karakter**, maks. **72 byte**) |
| `SEED_OPERATOR_PASSWORD` | Saat `db:seed` | Password awal akun `operator@gifteryart.id` pada environment `development`/`test` (min. **12 karakter**, maks. **72 byte**) |
| `STORAGE_DRIVER` | Ya | `local` (development) atau `r2` (Cloudflare R2) |
| `LOCAL_STORAGE_DIR` | Jika `local` | Direktori penyimpanan berkas lokal sementara |
| `R2_ACCOUNT_ID` | Jika `r2` | Account ID Cloudflare R2 |
| `R2_ACCESS_KEY_ID` | Jika `r2` | Access Key ID token S3 R2 |
| `R2_SECRET_ACCESS_KEY` | Jika `r2` | Secret Access Key token S3 R2 |
| `R2_BUCKET_NAME` | Jika `r2` | Nama bucket R2 (mis. `giftery-production-assets`) |
| `R2_PUBLIC_URL` | Tidak | Custom domain/public URL R2 bila diaktifkan (aset produksi tetap via signed URL) |
| `AI_KEYCAP_API_URL` | Tidak | Base URL REST API model AI keycap (tim AE); jika kosong/gagal memicu fallback manual |
| `AI_KEYCAP_API_KEY` | Tidak | Bearer/API key untuk autentikasi ke layanan AI keycap |
| `OPENAI_API_KEY` | Tidak | Key OpenAI apabila dipakai untuk modul generatif rangkuman/klarifikasi |
| `AI_REQUEST_TIMEOUT_MS` | Tidak | Timeout pemanggilan layanan AI dalam ms (default `8000`) |

---

## Menjalankan di Lokal

### Prasyarat

- **Node.js** `>= 22.13.0` (atau `>= 24.0.0`)
- Basis data **PostgreSQL** (Supabase atau PostgreSQL lokal)

### 1. Instal dependensi

```bash
npm ci
```

(`postinstall` akan otomatis menjalankan `prisma generate`.)

### 2. Konfigurasi variabel lingkungan

```bash
cp .env.example .env
```

Sesuaikan isi `.env` untuk lingkungan lokal Anda:
- Isi `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `SEED_ADMIN_PASSWORD`, dan `SEED_OPERATOR_PASSWORD`.
- Gunakan `STORAGE_DRIVER=local` (`LOCAL_STORAGE_DIR=.storage`) untuk penyimpanan berkas lokal, atau isi kredensial Cloudflare R2 (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`) jika memakai `STORAGE_DRIVER=r2`.
- Pastikan `CORS_ORIGIN` sesuai dengan URL frontend (default: `http://localhost:3000`), dan atur `DASHBOARD_CORS_ORIGIN=http://localhost:3001` bila menjalankan `giftery-dashboard` pada port terpisah.

#### Cara generate secret & password sendiri

Jangan pernah meng-commit file `.env` ke Git. Untuk nilai secret yang perlu dibuat sendiri:

1. **`JWT_SECRET`** (wajib minimal **32 karakter**):

   ```bash
   # Menggunakan Node.js
   node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"

   # Atau menggunakan OpenSSL
   openssl rand -base64 48
   # atau format hex:
   openssl rand -hex 32
   ```

2. **`SEED_ADMIN_PASSWORD` & `SEED_OPERATOR_PASSWORD`** (wajib minimal **12 karakter** dan maksimal **72 byte**, hanya dipakai saat `npm run db:seed` di `development`/`test` untuk akun `admin@gifteryart.id` dan `operator@gifteryart.id`):

   Jalankan salah satu perintah berikut **dua kali** untuk menghasilkan dua password acak yang berbeda, atau isi dengan password kuat pilihan Anda sendiri:

   ```bash
   # Menggunakan Node.js
   node -e "console.log(require('node:crypto').randomBytes(18).toString('base64url'))"

   # Atau menggunakan OpenSSL
   openssl rand -base64 18
   ```

### 3. Siapkan basis data

```bash
npm run db:generate
npm run db:migrate
npm run db:seed
```

Anda dapat memeriksa status migrasi kapan saja dengan:

```bash
npm run db:status
```

### 4. Jalankan server development

```bash
npm run dev
```

Server API akan berjalan pada `http://localhost:4000`. Pastikan server aktif dengan mengakses `GET http://localhost:4000/api/v1/health`.

### 5. Skrip yang tersedia

```bash
npm run typecheck   # Pemeriksaan tipe TypeScript
npm run lint        # ESLint
npm test            # Jalankan pengujian (tsx --test tests/*.test.ts)
npm run build       # Kompilasi TypeScript ke dist/
npm start           # Jalankan hasil build produksi (node dist/src/server.js)
```

---

## Menguji Integrasi Model AI

Backend menyediakan proxy endpoint `POST /api/v1/ai/keycap-draft` yang meneruskan `prompt`, `previousDraft`, daftar warna katalog aktif dari database, serta `constraints.templates[]` ke layanan AI keycap (tim AE). UI chatbot pada frontend tersedia di halaman `/generator/puzzle-keycap` melalui tombol **"Buat draf dengan AI"**.

### 1. Uji Coba End-to-End di Lokal

1. **Terminal 1 — Jalankan layanan `ai-model` (`:8000`)**

   ```bash
   cd ai-model
   uvicorn app.main:app --reload --port 8000
   ```

   Pastikan layanan aktif:

   ```bash
   curl http://localhost:8000/health
   ```

2. **Terminal 2 — Jalankan `backend` (`:4000`)**

   Tambahkan konfigurasi berikut ke `backend/.env` (jangan di-commit):

   ```env
   AI_KEYCAP_API_URL=http://localhost:8000
   AI_KEYCAP_API_KEY= # isi sama dengan ai-model bila autentikasi diaktifkan
   AI_REQUEST_TIMEOUT_MS=8000
   ```

   Lalu jalankan server development:

   ```bash
   cd backend
   npm run dev
   ```

3. **Terminal 3 — Jalankan `frontend` (`:3000`)**

   Pastikan `frontend/.env.local` mengarah ke `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1`, lalu jalankan:

   ```bash
   cd frontend
   npm run dev
   ```

   Buka `http://localhost:3000/generator/puzzle-keycap`, klik **"Buat draf dengan AI"**, lalu uji skenario prompt lengkap, ambigu, lebih dari 8 karakter, rekomendasi template, dan revisi multi-turn.

### 2. Uji Cepat via `curl` ke Proxy Backend

```bash
curl -X POST http://localhost:4000/api/v1/ai/keycap-draft \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Rekomendasi keycap pastel untuk kado",
    "sessionContext": {
      "previousDraft": null,
      "templates": [
        {
          "id": "you-pastel",
          "title": "YOU pastel",
          "tone": "lavender",
          "tags": ["lavender", "you", "pastel"],
          "baseColorHex": "#FFFFFF",
          "capColors": ["#FCC7D5", "#8B5CF6", "#2458E9"],
          "casingStyle": "Smooth",
          "size": "Kecil"
        }
      ]
    }
  }'
```

Pengujian otomatis backend dapat dijalankan dengan `npm test` (mencakup `tests/ai-keycap.test.ts` untuk memvalidasi penerusan request beserta template, fallback manual saat layanan tidak tersedia/gagal, dan validasi error `422` pada prompt kosong).

### 3. Uji Coba di Produksi (Vercel)

1. Deploy layanan `ai-model` ke endpoint **HTTPS** publik.
2. Pada **Vercel → Project `giftery-backend` → Settings → Environment Variables**, tambahkan:
   - `AI_KEYCAP_API_URL=https://<domain-ai-model>` *(tanpa trailing slash)*
   - `AI_KEYCAP_API_KEY=<token>` *(jika autentikasi diaktifkan pada `ai-model`)*
   - `AI_REQUEST_TIMEOUT_MS=8000`
3. Lakukan **redeploy** `giftery-backend`.
4. Buka `https://giftery-frontend.vercel.app/generator/puzzle-keycap` dan klik **"Buat draf dengan AI"**.

### 4. Troubleshooting

- **Muncul pesan *"Asisten AI sedang tidak tersedia"* (`fallbackManual: true`)**: periksa nilai `AI_KEYCAP_API_URL`, status `GET /health` layanan AI, kecocokan `AI_KEYCAP_API_KEY`, atau apakah waktu respons melebihi `8000 ms`. Detail error tersimpan pada kolom `rawResponseJson` di tabel `AiDraftLog`.
- **Warna template/draf tidak muncul di editor**: pastikan nilai hex warna sesuai dengan 10 warna katalog aktif pada basis data (`PUTIH` `#FFFFFF` s.d. `ABU_ABU` `#A6A9AA`).

---

## CI/CD (GitHub Actions)

Alur integrasi berkelanjutan dan deployment didefinisikan pada [.github/workflows/ci.yml](./.github/workflows/ci.yml) menggunakan **Node.js 22**:

- **Trigger**: berjalan otomatis pada setiap **Pull Request** ke `main`, **push** ke `main`, atau manual melalui `workflow_dispatch`.
- **Job `check`**: menjalankan `npm ci` (otomatis `prisma generate`), `npm run typecheck`, `npm run lint`, `npm test` (`NODE_ENV=test`), dan `npm run build`.
- **Job `migrate`**: hanya berjalan setelah `check` lolos saat push/merge ke `main` (atau `workflow_dispatch`) dengan `concurrency` terkunci agar migrasi tidak berjalan bersamaan; mengeksekusi `npm run db:migrate` (`prisma migrate deploy`) dan `npm run db:status`.
- **Job `deploy`**: hanya berjalan setelah `check` dan `migrate` lolos saat push/merge ke `main` (atau `workflow_dispatch`) untuk men-deploy Production ke Vercel (`vercel deploy --prod`).
- **GitHub Repository Secrets**: atur `DIRECT_URL` (atau `DATABASE_URL`) untuk migrasi serta `VERCEL_TOKEN`, `VERCEL_ORG_ID`, dan `VERCEL_PROJECT_ID` untuk deployment pada **Settings → Secrets and variables → Actions** di repository GitHub.
- **Konfigurasi Vercel (`vercel.json`)**: `git.deploymentEnabled.main` disetel `false` agar Vercel tidak otomatis men-deploy branch `main` sebelum `check` dan `migrate` lolos.

---

## Batasan Cakupan MVP (Out of Scope)

Sesuai `PLAN.md`, backend **tidak** mengerjakan fitur berikut:
- Checkout, keranjang belanja, dan gateway pembayaran di dalam website.
- Sinkronisasi otomatis API Shopee atau WhatsApp.
- Perhitungan ongkos kirim kurir, manajemen stok gudang, dan penetapan harga grosir (*bulk pricing*).
- Pengiriman perintah cetak langsung ke mesin printer 3D/UV (pemeriksaan dan eksekusi cetak tetap dilakukan manual oleh operator).

---

## Dokumen Terkait

- [ARCHITECTURE.md](./ARCHITECTURE.md) — Arsitektur sistem, pipeline aset 3D/UV, aturan validasi produksi, dan spesifikasi referensi `.3mf` Bambu Studio.
- [DATABASE.md](./DATABASE.md) — Diagram ER, skema tabel Prisma lengkap, aturan *immutability*, dan rencana *seeding*.
- [API_CONTRACT.md](./API_CONTRACT.md) — Spesifikasi endpoint REST `/api/v1`, skema request/response, kode error, dan kontrak ke layanan AI tim AE.
- [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) — Tahapan implementasi berurutan, pembagian PIC, dan daftar verifikasi skenario uji.
