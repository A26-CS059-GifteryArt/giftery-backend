# Kontrak API REST (`/api/v1`) — Giftery Art

Dokumen ini menjadi acuan tunggal komunikasi antara **Frontend (Next.js)**, **Backend (Express.js)**, dan **Layanan Model AI Keycap (Tim AE)**.

---

## 1. Konvensi Umum

- **Base URL**: `/api/v1`
- **Format Body**: `application/json` (kecuali endpoint unggah file menggunakan `multipart/form-data`).
- **Autentikasi Admin/Operator**: Header `Authorization: Bearer <jwt_token>`.
- **Format Kode Desain**: `GFT-XXXXXX` (6 karakter alfanumerik huruf kapital, menghindari karakter ambigu `0`, `O`, `1`, `I`).

### Format Response Standar

**Sukses:**
```json
{
  "success": true,
  "data": {}
}
```

**Gagal:**
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Pesan ringkas berbahasa Indonesia yang mudah ditampilkan ke pengguna.",
    "details": [
      {
        "field": "text",
        "message": "Panjang nama keycap maksimal 8 karakter."
      }
    ]
  }
}
```

### Daftar Kode Error Standar

| HTTP Status | `error.code` | Kapan Terjadi |
| :--- | :--- | :--- |
| `400` | `INVALID_FILE` | Format file tidak didukung (`PNG/JPG/WEBP/SVG/3MF`) atau ukuran melebihi batas. |
| `401` | `UNAUTHORIZED` | Token JWT tidak ada, tidak valid, atau kedaluwarsa. |
| `403` | `FORBIDDEN` | Peran pengguna tidak memiliki akses ke resource tersebut. |
| `404` | `DESIGN_NOT_FOUND` | Kode desain tidak ditemukan di basis data. |
| `422` | `VALIDATION_ERROR` | Payload tidak memenuhi aturan produksi per kategori. |
| `422` | `COLOR_LIMIT_EXCEEDED_USE_2D` | Gambar Clicker 3D terdeteksi `> 4` warna filamen sehingga harus dialihkan ke `CLICKER_2D_UV`. |
| `503` | `AI_SERVICE_UNAVAILABLE` | Layanan AI tim AE timeout/error tanpa respons terstruktur (frontend wajib aktifkan fallback manual). |

---

## 2. Endpoint Publik & Pelanggan

### 2.1 `GET /api/v1/health`
Cek kesiapan server, koneksi PostgreSQL, dan status driver storage.

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "database": "connected",
    "storageDriver": "r2",
    "timestamp": "2026-12-05T10:00:00.000Z"
  }
}
```

---

### 2.2 `GET /api/v1/catalog/options`
Mengambil daftar warna filamen aktif, font yang didukung, tipe base, serta batasan aturan produksi.

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "filamentColors": [
      { "code": "PUTIH", "name": "Putih", "hex": "#FFFFFF" },
      { "code": "HITAM", "name": "Hitam", "hex": "#000000" },
      { "code": "PINK_PASTEL", "name": "Pink Pastel", "hex": "#FCC7D5" },
      { "code": "BIRU", "name": "Biru Royal", "hex": "#2458E9" }
    ],
    "keycapRules": {
      "maxLength": 8,
      "supportedFonts": ["Sans", "Serif", "Mono", "Rounded"],
      "casingStyles": ["Smooth", "Bubbly"],
      "sizes": ["Kecil", "Sedang", "Besar"]
    },
    "clickerRules": {
      "maxFilamentColors3D": 4,
      "baseShapes": ["Outline", "Disk", "Round sq.", "Six-side", "Heart", "Pill"],
      "hangTabDiameterMm": { "min": 3, "max": 8, "default": 4 },
      "maxUploadBytes": 5242880
    },
    "uvRules": {
      "minDpi": 300,
      "maxUploadBytes": 5242880
    }
  }
}
```

---

### 2.3 `GET /api/v1/catalog/shopee-mappings?category=PUZZLE_KEYCAP`
Mengambil daftar varian, harga, dan tautan Shopee (opsional filter `category`).

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "clx_map_1",
      "category": "PUZZLE_KEYCAP",
      "variantKey": "KEYCAP_4",
      "variantLabel": "Puzzle Keycap Custom - 4 Huruf",
      "priceIdr": 48000,
      "shopeeUrl": "https://shopee.co.id/gifteryart",
      "isSimulated": true
    }
  ]
}
```

---

### 2.4 `POST /api/v1/uploads/artwork`
Mengunggah gambar motif pelanggan (`PNG`, `JPG`, `WEBP`, `SVG`, maks. `5 MB`) dan menganalisis jumlah warna dominan untuk validasi batas 4 warna Clicker 3D.

- **Content-Type**: `multipart/form-data`
- **Field**:
  - `file` (binary, wajib)
  - `removeWhiteBg` (`"true" | "false"`, opsional, default `"true"`)

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "uploadToken": "tmp_art_98f21a",
    "fileName": "logo-kucing.png",
    "mimeType": "image/png",
    "sizeBytes": 184320,
    "widthPx": 1200,
    "heightPx": 1200,
    "detectedColorCount": 6,
    "dominantColors": ["#1A1A1A", "#F97316", "#FACC15", "#FFFFFF", "#38BDF8", "#EC4899"],
    "eligibleFor3D": false,
    "recommendedCategory": "CLICKER_2D_UV",
    "warningMessage": "Motif memiliki 6 warna (melebihi batas 4 warna filamen cetak 3D). Disarankan menggunakan Clicker 2D (UV)."
  }
}
```

---

### 2.5 `POST /api/v1/ai/keycap-draft`
Meneruskan permintaan teks pelanggan ke REST API model terlatih tim AE untuk menyusun draf konfigurasi `PUZZLE_KEYCAP` serta menandai detail yang masih perlu diklarifikasi.

**Request Body:**
```json
{
  "prompt": "Buatkan keycap nama ADAM warna biru putih yang lucu",
  "sessionContext": {
    "previousDraft": null
  }
}
```

**Response `200 OK` (Berhasil):**
```json
{
  "success": true,
  "data": {
    "aiDraftLogId": "clx_ai_01",
    "fallbackManual": false,
    "draft": {
      "text": "ADAM",
      "fontName": "Rounded",
      "size": "Sedang",
      "baseColorHex": "#FFFFFF",
      "letters": [
        { "character": "A", "textColorHex": "#FFFFFF", "bodyColorHex": "#2458E9", "casingStyle": "Bubbly" },
        { "character": "D", "textColorHex": "#FFFFFF", "bodyColorHex": "#2458E9", "casingStyle": "Bubbly" },
        { "character": "A", "textColorHex": "#FFFFFF", "bodyColorHex": "#2458E9", "casingStyle": "Bubbly" },
        { "character": "M", "textColorHex": "#FFFFFF", "bodyColorHex": "#2458E9", "casingStyle": "Bubbly" }
      ]
    },
    "clarifications": [
      {
        "field": "letters.textColorHex",
        "question": "Apakah warna semua huruf ingin disamakan putih atau dibuat selang-seling?"
      },
      {
        "field": "baseColorHex",
        "question": "Base/casing bawah dikonfigurasi putih; konfirmasi apakah ingin warna lain."
      }
    ],
    "summary": "Draf keycap 4 huruf 'ADAM' dengan font Rounded, tombol biru (#2458E9), huruf putih (#FFFFFF), dan base putih.",
    "confidence": 0.86
  }
}
```

**Response `200 OK` (Graceful Fallback ketika layanan AI tidak tersedia):**
```json
{
  "success": true,
  "data": {
    "aiDraftLogId": "clx_ai_02",
    "fallbackManual": true,
    "draft": null,
    "clarifications": [],
    "summary": null,
    "message": "Asisten AI sedang tidak tersedia. Silakan lengkapi konfigurasi keycap secara manual."
  }
}
```

---

### 2.6 `POST /api/v1/designs/validate`
Memvalidasi spesifikasi sebelum pelanggan menekan tombol setuju (mengembalikan pesan error per field atau rekomendasi pengalihan `CLICKER_3D` → `CLICKER_2D_UV`).

- `PUZZLE_KEYCAP` menerima 1–8 karakter `A-Z`/`0-9`. Array `letters` mengikuti urutan `text`. Setiap huruf memakai `fontName` sendiri bila dikirim, atau mewarisi `fontName` desain.
- `CLICKER_3D` menerima `baseShape`, `baseColorHex`, `hangTab` (default `false`), `holeDiameterMm` (default `4` saat hang tab aktif), dan `switchCount` (default `1`). Untuk artwork teks, sertakan `text` dan array `artworkColors` berisi warna hex. Untuk gambar, kirim `uploadToken` dari endpoint upload. `artworkColors` opsional untuk menentukan warna filamen yang dipakai. Server tetap menganalisis warna gambar dan menghitung warna base dalam palet produksi.
- `CLICKER_2D_UV` dan `KEYCHAIN_UV` menerima `baseShape`, `baseColorHex`, `uvRegistration`, dan `uploadToken`. `baseOutlineMm` berupa array titik `[xMm, yMm]` relatif terhadap pusat base, dan wajib untuk shape `Outline`. Kontur yang disertakan dipakai untuk overlay. Jika memakai shape katalog tanpa kontur, overlay memakai garis acuan berdasarkan shape dan dimensi yang dikirim.
- Untuk kategori dengan artwork, `removeWhiteBg` pada spesifikasi berupa boolean. Nilai default `true` untuk `CLICKER_3D` dan `false` untuk kategori UV. `configuration` opsional menyimpan konfigurasi tambahan bersama desain final.

**Request Body (contoh `PUZZLE_KEYCAP`):**
```json
{
  "category": "PUZZLE_KEYCAP",
  "text": "ADAM",
  "fontName": "Sans",
  "size": "Sedang",
  "baseColorHex": "#FFFFFF",
  "letters": [
    { "character": "A", "textColorHex": "#000000", "bodyColorHex": "#FCC7D5", "casingStyle": "Smooth" },
    { "character": "D", "textColorHex": "#000000", "bodyColorHex": "#FCC7D5", "casingStyle": "Smooth" },
    { "character": "A", "textColorHex": "#000000", "bodyColorHex": "#FCC7D5", "casingStyle": "Smooth" },
    { "character": "M", "textColorHex": "#000000", "bodyColorHex": "#FCC7D5", "casingStyle": "Smooth" }
  ]
}
```

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "valid": true,
    "resolvedCategory": "PUZZLE_KEYCAP",
    "matchedVariant": {
      "variantKey": "KEYCAP_4",
      "variantLabel": "Puzzle Keycap Custom - 4 Huruf",
      "priceIdr": 48000,
      "shopeeUrl": "https://shopee.co.id/gifteryart",
      "isSimulated": true
    },
    "filamentSummary": [
      { "extruderSlot": 1, "hex": "#FFFFFF", "name": "Putih" },
      { "extruderSlot": 2, "hex": "#FCC7D5", "name": "Pink Pastel" },
      { "extruderSlot": 3, "hex": "#000000", "name": "Hitam" }
    ]
  }
}
```

**Response `422 Unprocessable Entity` (contoh Clicker 3D > 4 warna):**
```json
{
  "success": false,
  "error": {
    "code": "COLOR_LIMIT_EXCEEDED_USE_2D",
    "message": "Clicker 3D maksimal 4 warna filamen. Desain ini memakai 6 warna dan perlu dialihkan ke Clicker 2D (UV).",
    "details": [
      {
        "field": "category",
        "recommendedCategory": "CLICKER_2D_UV",
        "detectedColorCount": 6
      }
    ]
  }
}
```

---

### 2.7 `POST /api/v1/designs/approve`
Mengunci satu versi desain final, menyimpan rincian komponen ke PostgreSQL, mengunggah berkas produksi ke R2/storage, dan menerbitkan **Kode Desain** + tautan Shopee.

- **Content-Type**: `multipart/form-data`
- **Field**:
  - `spec`: JSON string berisi spesifikasi lengkap sesuai `category` (plus opsional `aiDraftLogId` dan `uvRegistration` untuk `CLICKER_2D_UV` / `KEYCHAIN_UV`).
  - `model3mf`: Arsip `.3mf` hasil ekspor frontend, wajib untuk semua kategori (maks. 20 MiB).
  - `previewPng`: Thumbnail `.png` pratinjau 3D, wajib (maks. 5 MiB).
  - `artworkFile`: File gambar asli pelanggan (maks. 5 MiB). Untuk menggunakan upload sebelumnya, sertakan `uploadToken` pada `spec` atau sebagai field form.
  - `modelStl`: File `.stl` opsional (maks. 20 MiB).

`UV_IMAGE` mencakup area aman cetak. `ALIGNMENT_OVERLAY` mencakup seluruh dimensi base dan menandai origin serta garis area aman. Keduanya memakai pusat, skala, rotasi, offset, dan DPI yang sama. Sumber raster harus memiliki resolusi asli yang cukup pada ukuran cetaknya.

**Contoh `uvRegistration` pada `spec` (untuk `CLICKER_2D_UV` & `KEYCHAIN_UV`):**
```json
{
  "baseWidthMm": 45,
  "baseHeightMm": 45,
  "printAreaWidthMm": 38,
  "printAreaHeightMm": 38,
  "offsetXMm": 0,
  "offsetYMm": 0,
  "scale": 0.9,
  "rotationDeg": 0,
  "dpi": 300
}
```

**Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "designCode": "GFT-A8K92M",
    "category": "PUZZLE_KEYCAP",
    "status": "APPROVED_FINAL",
    "approvedAt": "2026-12-05T10:15:00.000Z",
    "shopee": {
      "variantKey": "KEYCAP_4",
      "variantLabel": "Puzzle Keycap Custom - 4 Huruf",
      "priceIdr": 48000,
      "url": "https://shopee.co.id/gifteryart",
      "isSimulated": true,
      "checkoutInstruction": "Salin kode desain GFT-A8K92M dan tempelkan pada kolom Catatan Pesanan di Shopee."
    },
    "summary": {
      "title": "ADAM",
      "componentCount": 5,
      "switchCount": 4,
      "filamentCount": 3
    }
  }
}
```

---

### 2.8 `GET /api/v1/designs/:code`
Mengambil ringkasan publik satu desain berdasarkan kode (digunakan halaman `/desain/[code]` untuk pelanggan melihat kembali kode dan tautan Shopee). Tidak mengembalikan berkas produksi mentah ataupun catatan operator.

- **`data.spec`** berisi spesifikasi pratinjau `PUZZLE_KEYCAP` dengan `category`, `text`, `fontName`, `size`, `baseColorHex`, dan `letters`. Setiap huruf berisi `character`, `textColorHex`, `bodyColorHex`, `casingStyle`, serta `fontName` bila tersedia. Nilainya `null` untuk kategori lain atau saat spesifikasi tersimpan tidak dapat dibaca.
- **`data.previewPath`** berisi path `/api/v1/designs/{code}/preview` jika desain memiliki aset PNG pratinjau, atau `null` jika aset belum tercatat. Gunakan origin API sebagai basis URL path ini.
- **`data.modelPreviewPath`** berisi path `/api/v1/designs/{code}/preview-model` jika desain `CLICKER_3D` memiliki model tersimpan, atau `null` untuk kategori lain dan desain tanpa model. Gunakan origin API sebagai basis URL path ini.
- **Error `404 DESIGN_NOT_FOUND`** jika `:code` tidak ditemukan.

### 2.9 `GET /api/v1/designs/:code/preview`

Mengambil `PREVIEW_PNG` dari desain final. Respons `200 OK` berisi biner `image/png` yang bisa dipakai sebagai sumber gambar di halaman `/desain/[code]`.

- **`404 DESIGN_NOT_FOUND`** jika kode desain tidak ditemukan.
- **`404 DESIGN_PREVIEW_NOT_FOUND`** jika desain tidak memiliki PNG pratinjau atau berkasnya tidak ditemukan.
- **`503 STORAGE_UNAVAILABLE`** jika penyimpanan tidak dapat diakses.

### 2.10 `GET /api/v1/designs/:code/preview-model`

Mengambil model pratinjau interaktif `CLICKER_3D` yang sudah disetujui. Respons `200 OK` berisi biner `model/3mf` dengan geometri, warna, dan susunan komponen dari desain yang tersimpan. FE bisa membaca `response.arrayBuffer()` dengan parser 3MF yang juga dipakai viewer dashboard.

- **`404 DESIGN_NOT_FOUND`** jika kode desain tidak ditemukan.
- **`404 DESIGN_PREVIEW_NOT_FOUND`** jika kategori tidak didukung, model belum tersedia, atau model tersimpan tidak dapat dibuat menjadi pratinjau. Gunakan PNG dari `data.previewPath` sebagai cadangan.
- **`503 STORAGE_UNAVAILABLE`** jika penyimpanan tidak dapat diakses.

---

## 3. Endpoint Admin & Operator (`/api/v1/admin/*`)

Semua endpoint di bawah ini (kecuali `/login`) memerlukan header `Authorization: Bearer <token>`.

### 3.1 `POST /api/v1/admin/auth/login`
- **Request Body**: `{ "email": "admin@gifteryart.id", "password": "..." }`
- **Response `200 OK`**:
```json
{
  "success": true,
  "data": {
    "token": "<jwt_token>",
    "user": {
      "id": "usr_1",
      "name": "Operator Produksi",
      "email": "admin@gifteryart.id",
      "role": "OPERATOR"
    }
  }
}
```

### 3.2 `GET /api/v1/admin/auth/me`
Mengembalikan profil admin/operator yang sedang login.

### 3.3 `GET /api/v1/admin/designs`
Daftar seluruh desain final dengan filter & paginasi.
- **Query params**: `search` (cari `designCode` / `title`), `category`, `reviewStatus`, `page` (default `1`), `limit` (default `20`).

### 3.4 `GET /api/v1/admin/designs/:code`
Membuka rincian lengkap desain untuk persiapan cetak/rakit.

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "dsn_1",
    "designCode": "GFT-A8K92M",
    "category": "CLICKER_2D_UV",
    "status": "APPROVED_FINAL",
    "reviewStatus": "PENDING_REVIEW",
    "title": "Logo Kucing",
    "approvedAt": "2026-12-05T10:15:00.000Z",
    "shopee": {
      "variantLabel": "Fidget Clicker 2D UV Custom",
      "priceIdr": 38000,
      "url": "https://shopee.co.id/gifteryart",
      "isSimulated": true
    },
    "filamentSummary": [
      { "extruderSlot": 1, "hex": "#FFFFFF", "name": "Putih" }
    ],
    "uvRegistration": {
      "baseWidthMm": 45,
      "baseHeightMm": 45,
      "printAreaWidthMm": 38,
      "printAreaHeightMm": 38,
      "offsetXMm": 0,
      "offsetYMm": 0,
      "scale": 0.9,
      "rotationDeg": 0,
      "dpi": 300
    },
    "components": [
      {
        "sequenceOrder": 1,
        "componentType": "BASE",
        "baseColorHex": "#FFFFFF",
        "extruderSlot": 1,
        "metadata": { "shape": "Round sq.", "hangTab": true, "holeDiameterMm": 4 }
      },
      {
        "sequenceOrder": 2,
        "componentType": "UV_LAYER",
        "metadata": { "colorCount": 6, "dpi": 300 }
      }
    ],
    "assets": [
      {
        "id": "ast_1",
        "assetType": "THREE_MF",
        "fileName": "GFT-A8K92M-base.3mf",
        "sizeBytes": 420192,
        "downloadPath": "/api/v1/admin/designs/GFT-A8K92M/assets/ast_1/download"
      },
      {
        "id": "ast_2",
        "assetType": "UV_IMAGE",
        "fileName": "GFT-A8K92M-uv-300dpi.png",
        "widthPx": 449,
        "heightPx": 449,
        "dpi": 300,
        "downloadPath": "/api/v1/admin/designs/GFT-A8K92M/assets/ast_2/download"
      },
      {
        "id": "ast_3",
        "assetType": "ALIGNMENT_OVERLAY",
        "fileName": "GFT-A8K92M-alignment-overlay.png",
        "downloadPath": "/api/v1/admin/designs/GFT-A8K92M/assets/ast_3/download"
      }
    ],
    "reviewLogs": []
  }
}
```
- Jika `:code` tidak dikenal → **`404 DESIGN_NOT_FOUND`**.

### 3.5 `GET /api/v1/admin/designs/:code/assets/:assetId/download`
Mengembalikan signed URL Cloudflare R2 (berlaku 15 menit) atau men-stream file lokal langsung. Untuk `ALIGNMENT_OVERLAY` dan `PREVIEW_PNG`, berkas disajikan *inline* (tanpa memaksa `Content-Disposition: attachment`) agar dapat dirender langsung di dashboard; sedangkan berkas unduhan produksi (`THREE_MF`, `STL`, `UV_IMAGE`, `RAW_UPLOAD`) menggunakan header `Content-Disposition: attachment`.

### 3.6 `PATCH /api/v1/admin/designs/:code/review`
Mencatat hasil pemeriksaan operator (validasi digital dimensi/orientasi dan status uji fisik).

**Request Body:**
```json
{
  "reviewStatus": "VERIFIED_DIGITAL",
  "digitalCheckPassed": true,
  "physicalTestStatus": "NOT_TESTED",
  "notes": "Dimensi base 3D dan overlay UV sejajar di tengah (0,0). Uji fisik menunggu ketersediaan mesin."
}
```

### 3.7 Manajemen Pemetaan Shopee (Admin)
- `GET /api/v1/admin/shopee-mappings`
- `POST /api/v1/admin/shopee-mappings`
- `PATCH /api/v1/admin/shopee-mappings/:id` (memperbarui harga, URL listing, dan menandai `isSimulated: false` setelah dikonfirmasi PIC UMKM).

---

## 4. Kontrak Backend → Layanan AI Keycap (Tim AE)

Saat backend memanggil `AI_KEYCAP_API_URL`:
- **Endpoint**: `POST {AI_KEYCAP_API_URL}/keycap/draft`
- **Timeout**: `8000 ms` (`AI_REQUEST_TIMEOUT_MS`)
- **Request**: `{ "prompt": string, "previousDraft": Draft | null, "constraints": { "maxLength": 8, "allowedCharacters": "A-Z, 0-9", "fonts": [...], "casingStyles": [...], "sizes": [...], "colors": [...], "templates"?: [{ "id", "title", "tone?", "tags", "baseColorHex?", "capColors", "casingStyle?", "size?" }] } }`
- **Response yang diharapkan**:
  - `intent`: string (mis. `"CREATE_KEYCAP_DESIGN"`)
  - `draft`: objek opsional berisi `text`, `fontName`, `size`, `baseColorHex`, dan array `letters`
  - `clarifications`: array `{ field, question }` untuk detail yang ambigu/kurang lengkap
  - `confidence`: angka `0..1`
- Jika koneksi gagal, timeout, atau status `>= 500`, backend mencatat `usedFallback = true` pada `AiDraftLog` dan mengembalikan payload fallback agar pelanggan tetap dapat mengisi opsi secara manual tanpa memblokir transaksi.
