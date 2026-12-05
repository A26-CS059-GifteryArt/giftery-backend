# Desain Database (Prisma + PostgreSQL) — Giftery Art

Basis data menggunakan **PostgreSQL** (Supabase) dengan **Prisma ORM**. Seluruh desain yang telah disetujui bersifat *immutable* (terkunci) agar spesifikasi komponen, harga, dan tautan Shopee saat persetujuan tetap konsisten ketika dibaca oleh Admin maupun Operator produksi.

---

## 1. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    AdminUser ||--o{ OperatorReviewLog : "mencatat review"
    ShopeeMapping ||--o{ Design : "memetakan varian & harga"
    AiDraftLog ||--o| Design : "opsional sumber draf"
    Design ||--|{ DesignComponent : "memiliki komponen"
    Design ||--|{ ProductionAsset : "memiliki berkas produksi"
    Design ||--o{ OperatorReviewLog : "memiliki riwayat inspeksi"

    AdminUser {
        string id PK
        string email UK
        string passwordHash
        string name
        enum role
        datetime createdAt
    }

    FilamentColor {
        string id PK
        string code UK
        string name
        string hex
        boolean isActive
        int sortOrder
    }

    ShopeeMapping {
        string id PK
        enum category
        string variantKey UK
        string variantLabel
        int priceIdr
        string shopeeUrl
        boolean isSimulated
        datetime confirmedAt
        boolean isActive
        datetime updatedAt
    }

    Design {
        string id PK
        string designCode UK
        enum category
        enum status
        enum reviewStatus
        string title
        json specSnapshotJson
        json uvRegistrationJson
        json filamentSummaryJson
        string shopeeMappingId FK
        int priceSnapshotIdr
        string shopeeUrlSnapshot
        string variantLabelSnapshot
        boolean isSimulatedMapping
        string aiDraftLogId FK
        datetime createdAt
        datetime approvedAt
    }

    DesignComponent {
        string id PK
        string designId FK
        int sequenceOrder
        enum componentType
        string character
        string fontName
        string textColorHex
        string bodyColorHex
        string baseColorHex
        int extruderSlot
        json metadataJson
    }

    ProductionAsset {
        string id PK
        string designId FK
        enum assetType
        string storageDriver
        string storageKey
        string fileName
        string mimeType
        int sizeBytes
        int widthPx
        int heightPx
        int dpi
        json metadataJson
        datetime createdAt
    }

    AiDraftLog {
        string id PK
        string promptText
        string provider
        string modelName
        json rawResponseJson
        json parsedDraftJson
        json clarificationsJson
        boolean usedFallback
        int latencyMs
        datetime createdAt
    }

    OperatorReviewLog {
        string id PK
        string designId FK
        string adminUserId FK
        enum fromStatus
        enum toStatus
        boolean digitalCheckPassed
        enum physicalTestStatus
        string notes
        datetime createdAt
    }
```

---

## 2. Daftar Enum

| Nama Enum | Nilai | Keterangan |
| :--- | :--- | :--- |
| `ProductCategory` | `PUZZLE_KEYCAP`, `CLICKER_3D`, `CLICKER_2D_UV`, `KEYCHAIN_UV` | Empat mode/kategori produksi resmi |
| `DesignStatus` | `APPROVED_FINAL` | Satu versi final terkunci setelah persetujuan pelanggan |
| `ReviewStatus` | `PENDING_REVIEW`, `VERIFIED_DIGITAL`, `VERIFIED_PHYSICAL`, `NEEDS_CLARIFICATION`, `PRINTED` | Status pemeriksaan berkas oleh operator |
| `ComponentType` | `KEYCAP`, `BASE`, `CLICKER_TOP`, `UV_LAYER`, `HANG_TAB` | Tipe komponen penyusun produk |
| `AssetType` | `THREE_MF`, `STL`, `UV_IMAGE`, `ALIGNMENT_OVERLAY`, `PREVIEW_PNG`, `RAW_UPLOAD` | Jenis berkas produksi yang disimpan |
| `PhysicalTestStatus` | `NOT_TESTED`, `PASSED`, `FAILED` | Status uji cetak fisik (mencatat `NOT_TESTED` bila mesin belum tersedia) |
| `AdminRole` | `ADMIN`, `OPERATOR` | Peran pengguna internal toko/produksi |

---

## 3. Spesifikasi Tabel & Kolom

### 3.1 `AdminUser`
Menyimpan akun admin toko dan operator produksi.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `email` | `String` | `@unique` | Email login |
| `passwordHash` | `String` | — | Hash password (bcrypt) |
| `name` | `String` | — | Nama lengkap admin/operator |
| `role` | `AdminRole` | `@default(OPERATOR)` | `ADMIN` atau `OPERATOR` |
| `createdAt` | `DateTime` | `@default(now())` | Waktu pembuatan akun |

### 3.2 `FilamentColor`
Katalog warna filamen yang tersedia di printer 3D Giftery Art.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `code` | `String` | `@unique` | Kode internal (mis. `PUTIH`, `PINK_PASTEL`) |
| `name` | `String` | — | Nama warna tampil ke pelanggan/operator |
| `hex` | `String` | — | Kode warna hex `#RRGGBB` |
| `isActive` | `Boolean` | `@default(true)` | Ketersediaan stok filamen aktif |
| `sortOrder` | `Int` | `@default(0)` | Urutan tampil pada palet |

### 3.3 `ShopeeMapping`
Pemetaan varian produk, harga, dan tautan listing Shopee yang dikonfirmasi UMKM (atau simulasi saat uji internal).

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `category` | `ProductCategory` | `@@index([category, isActive])` | Kategori produk |
| `variantKey` | `String` | `@unique` | Kunci pencocokan deterministik (mis. `KEYCAP_4`, `CLICKER_3D_1SLOT`, `CLICKER_2D_UV_STD`, `KEYCHAIN_UV_STD`) |
| `variantLabel` | `String` | — | Nama varian tampil di Shopee & layar hasil |
| `priceIdr` | `Int` | — | Harga varian dalam Rupiah |
| `shopeeUrl` | `String` | — | URL listing produk Shopee |
| `isSimulated` | `Boolean` | `@default(true)` | `true` selama masih pemetaan simulasi sebelum konfirmasi final UMKM |
| `confirmedAt` | `DateTime?` | — | Tanggal dikonfirmasi PIC UMKM |
| `isActive` | `Boolean` | `@default(true)` | Penanda varian aktif |
| `updatedAt` | `DateTime` | `@updatedAt` | Waktu pembaruan terakhir |

### 3.4 `Design`
Entitas utama desain final yang sudah disetujui pelanggan.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `designCode` | `String` | `@unique` | Kode unik format `GFT-XXXXXX` (diindeks untuk pencarian cepat) |
| `category` | `ProductCategory` | `@@index([category])` | Kategori final (jika Clicker >4 warna, tercatat sebagai `CLICKER_2D_UV`) |
| `status` | `DesignStatus` | `@default(APPROVED_FINAL)` | Status final terkunci |
| `reviewStatus` | `ReviewStatus` | `@default(PENDING_REVIEW)` | Status pemeriksaan operator |
| `title` | `String?` | — | Label ringkas (mis. teks keycap `"ADAM"` atau judul clicker) |
| `specSnapshotJson` | `Json` | — | Snapshot penuh konfigurasi yang dikirim saat approve |
| `uvRegistrationJson` | `Json?` | — | Parameter koordinat `mm` base ↔ UV (untuk `CLICKER_2D_UV` & `KEYCHAIN_UV`) |
| `filamentSummaryJson` | `Json` | — | Ringkasan mapping slot `extruder` (`1..4`) ke warna hex & nama filamen |
| `shopeeMappingId` | `String` | FK → `ShopeeMapping.id` | Relasi ke pemetaan varian Shopee |
| `priceSnapshotIdr` | `Int` | — | Snapshot harga saat pelanggan menyetujui desain |
| `shopeeUrlSnapshot` | `String` | — | Snapshot tautan Shopee saat persetujuan |
| `variantLabelSnapshot` | `String` | — | Snapshot label varian Shopee |
| `isSimulatedMapping` | `Boolean` | `@default(true)` | Menandai apakah saat disetujui masih memakai pemetaan simulasi |
| `aiDraftLogId` | `String?` | FK → `AiDraftLog.id` | Relasi opsional jika berawal dari Asisten AI |
| `createdAt` | `DateTime` | `@default(now())` | Waktu pembuatan record |
| `approvedAt` | `DateTime` | `@default(now())` | Waktu persetujuan final pelanggan |

### 3.5 `DesignComponent`
Rincian spesifikasi per komponen untuk memudahkan admin & operator membaca instruksi cetak/rakit tanpa ambiguitas.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `designId` | `String` | FK → `Design.id` (`onDelete: Cascade`) | Relasi ke desain induk |
| `sequenceOrder` | `Int` | `@@index([designId, sequenceOrder])` | Urutan komponen/huruf (1..8 untuk keycap) |
| `componentType` | `ComponentType` | — | `KEYCAP`, `BASE`, `CLICKER_TOP`, `UV_LAYER`, atau `HANG_TAB` |
| `character` | `String?` | — | Karakter huruf/angka/simbol (khusus keycap) |
| `fontName` | `String?` | — | Nama font (mis. `Sans`, `Serif`, `Mono`, `Rounded`, `Caprasimo`) |
| `textColorHex` | `String?` | — | Warna huruf/artwork |
| `bodyColorHex` | `String?` | — | Warna latar/badan keycap atau top plate |
| `baseColorHex` | `String?` | — | Warna base/casing |
| `extruderSlot` | `Int?` | — | Nomor slot AMS (`1..4`) pada Bambu Lab A1 |
| `metadataJson` | `Json?` | — | Detail tambahan (style `Smooth`/`Bubbly`, diameter hang tab, dimensi `mm`, dll.) |

### 3.6 `ProductionAsset`
Referensi berkas produksi yang tersimpan di Cloudflare R2 atau storage lokal dev.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `designId` | `String` | FK → `Design.id` (`onDelete: Cascade`) | Relasi ke desain induk |
| `assetType` | `AssetType` | `@@index([designId, assetType])` | `THREE_MF`, `STL`, `UV_IMAGE`, `ALIGNMENT_OVERLAY`, `PREVIEW_PNG`, `RAW_UPLOAD` |
| `storageDriver` | `String` | — | `r2` atau `local` |
| `storageKey` | `String` | — | Path/key objek di bucket R2 atau direktori lokal |
| `fileName` | `String` | — | Nama file ramah operator (mis. `GFT-A8K92M-keycap.3mf`) |
| `mimeType` | `String` | — | MIME type berkas |
| `sizeBytes` | `Int` | — | Ukuran file dalam byte |
| `widthPx` | `Int?` | — | Lebar gambar dalam piksel (untuk aset gambar/UV) |
| `heightPx` | `Int?` | — | Tinggi gambar dalam piksel |
| `dpi` | `Int?` | — | Resolusi cetak (mis. `300` untuk `UV_IMAGE`) |
| `metadataJson` | `Json?` | — | Metadata tambahan (mis. jumlah plate di `.3mf`, checksum SHA-256) |
| `createdAt` | `DateTime` | `@default(now())` | Waktu unggah |

### 3.7 `AiDraftLog`
Log pemanggilan Asisten AI untuk kebutuhan evaluasi model dan audit keterbatasan data.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `promptText` | `String` | — | Teks permintaan pelanggan |
| `provider` | `String` | — | Nama layanan/model (mis. `ae-keycap-api`, `openai-fallback`, `unavailable`) |
| `modelName` | `String?` | — | Identitas versi model yang merespons |
| `rawResponseJson` | `Json?` | — | Payload mentah respons layanan AI |
| `parsedDraftJson` | `Json?` | — | Draf terstruktur hasil ekstraksi AI |
| `clarificationsJson` | `Json?` | — | Daftar poin yang ditandai perlu klarifikasi pelanggan |
| `usedFallback` | `Boolean` | `@default(false)` | `true` jika AI gagal/tidak tersedia dan dialihkan ke mode manual |
| `latencyMs` | `Int?` | — | Waktu respons API AI dalam milidetik |
| `createdAt` | `DateTime` | `@default(now())` | Timestamp permintaan |

### 3.8 `OperatorReviewLog`
Jejak audit pemeriksaan digital maupun uji cetak fisik oleh operator.

| Kolom | Tipe Prisma | Constraint | Keterangan |
| :--- | :--- | :--- | :--- |
| `id` | `String` | `@id @default(cuid())` | Primary key |
| `designId` | `String` | FK → `Design.id` (`onDelete: Cascade`) | Relasi ke desain |
| `adminUserId` | `String` | FK → `AdminUser.id` | Operator/admin yang melakukan pemeriksaan |
| `fromStatus` | `ReviewStatus` | — | Status review sebelum diperbarui |
| `toStatus` | `ReviewStatus` | — | Status review baru |
| `digitalCheckPassed` | `Boolean` | `@default(false)` | Hasil pemeriksaan digital dimensi, orientasi, dan berkas |
| `physicalTestStatus` | `PhysicalTestStatus` | `@default(NOT_TESTED)` | Status uji fisik (`NOT_TESTED` jika akses mesin belum tersedia) |
| `notes` | `String?` | — | Catatan operator (mis. hasil cek pasangan base 3D & gambar UV) |
| `createdAt` | `DateTime` | `@default(now())` | Timestamp pemeriksaan |

---

## 4. Aturan Immutability & Data Seeding

- **Immutability Desain Final**:
  - Tidak ada endpoint `PUT`/`PATCH` untuk mengubah `specSnapshotJson`, `DesignComponent`, atau snapshot harga/Shopee setelah record `Design` dibuat.
  - Perubahan oleh operator hanya diperbolehkan pada `Design.reviewStatus` dan wajib menyisipkan satu baris baru di `OperatorReviewLog` dalam satu transaksi Prisma (`prisma.$transaction`).
- **Rencana Seeding (`prisma/seed.ts`)**:
  - **Akun Default**: 1 akun `ADMIN` dan 1 akun `OPERATOR` untuk pengujian internal & demo UMKM.
  - **Palet `FilamentColor`**: Warna standar yang dipakai pada sampel `.3mf` dan prototipe (Putih `#FFFFFF`, Hitam `#000000`, Pink Pastel `#FCC7D5`, Pink Fanta `#F5547C`, Biru `#2458E9`, Merah `#C52C18`, Kuning `#F6DA5A`, Hijau `#34A853`, Ungu `#8B5CF6`, Abu-abu `#A6A9AA`).
  - **Pemetaan `ShopeeMapping`**:
    - `PUZZLE_KEYCAP`: varian `KEYCAP_1` s.d. `KEYCAP_8` (atau per jumlah huruf sesuai konfirmasi UMKM).
    - `CLICKER_3D`: varian per layout/slot (mis. `CLICKER_3D_1SLOT`).
    - `CLICKER_2D_UV`: varian `CLICKER_2D_UV_STD`.
    - `KEYCHAIN_UV`: varian `KEYCHAIN_UV_STD`.
    - Semua entri awal ditandai `isSimulated: true` sampai PIC UMKM mengonfirmasi tautan & harga resmi.
