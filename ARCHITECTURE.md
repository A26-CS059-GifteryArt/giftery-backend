# Arsitektur Backend — Giftery Art

Dokumen ini menjelaskan arsitektur teknis backend untuk mendukung konfigurasi visual merchandise custom, validasi aturan produksi, pengelolaan aset cetak 3D/UV, serta operasional admin dan operator di **Giftery Art** (`A26-CS059`).

---

## 1. Diagram Konteks Sistem

```mermaid
flowchart LR
    Customer["Pelanggan (Next.js + Three.js + Manifold WASM)"] -->|REST API /api/v1| API["Backend Express.js + TypeScript"]
    Admin["Admin & Operator Dashboard (/admin)"] -->|JWT + REST API /api/v1/admin| API
    API -->|Prisma ORM| DB[("Supabase PostgreSQL")]
    API -->|S3 SDK / Signed URL| R2[("Cloudflare R2 Storage")]
    API -->|POST draft & klarifikasi| AI["AI Keycap REST API (Tim AE / OpenAI)"]
    Customer -.->|Kode Desain + Catatan Order| Shopee["Shopee Store (gifteryart)"]
```

---

## 2. Arsitektur Hybrid 3D & Pipeline Aset Produksi

Pembuatan geometri solid 3D (CSG) menggunakan `manifold-3d` WASM dijalankan di Web Worker browser pada Frontend (mengikuti arsitektur prototipe), sedangkan Backend bertanggung jawab atas validasi aturan bisnis, pemrosesan gambar UV, penguncian spesifikasi final, dan penyimpanan berkas siap cetak:

1. **Pratinjau & Generasi Geometri (Frontend)**:
   - Pelanggan mengatur produk secara real-time pada plat virtual Bambu Lab A1 (`256 × 256 mm`).
   - Saat pelanggan menekan **Setujui Desain**, frontend mengekspor file `.3mf` berwarna (dan opsional `.stl`) serta `PREVIEW_PNG` dari engine `public/fidget-runtime/`, lalu mengirimkannya bersama payload JSON konfigurasi ke `POST /api/v1/designs/approve`.
2. **Validasi & Penguncian (Backend)**:
   - Memverifikasi payload dengan aturan produksi masing-masing `ProductCategory`.
   - Memetakan konfigurasi ke `ShopeeMapping` aktif dan menyalin (*snapshot*) `priceIdr`, `variantLabel`, serta `shopeeUrl` agar riwayat pesanan tidak berubah meski harga katalog diperbarui nanti.
   - Menghasilkan kode desain unik berformat `GFT-XXXXXX`.
3. **Pemrosesan Aset UV & Alignment Overlay (Backend — untuk `CLICKER_2D_UV` & `KEYCHAIN_UV`)**:
   - Menggunakan Sharp untuk merender `UV_IMAGE` terkalibrasi (resolusi minimal **300 DPI**) sesuai `printAreaWidthMm`, `printAreaHeightMm`, `offsetXMm`, `offsetYMm`, `scale`, dan `rotationDeg`.
   - Menghasilkan gambar `ALIGNMENT_OVERLAY` yang menggabungkan siluet/garis batas base 3D dengan gambar UV pada acuan koordinat yang sama agar operator dapat melakukan pemeriksaan digital sebelum cetak.
4. **Penyimpanan Aset (Cloudflare R2 / Local Dev)**:
   - Semua berkas (`THREE_MF`, `STL`, `UV_IMAGE`, `ALIGNMENT_OVERLAY`, `PREVIEW_PNG`, `RAW_UPLOAD`) disimpan di Cloudflare R2 dengan prefix `designs/{designCode}/` dan hanya diakses oleh admin/operator melalui signed URL berbatas waktu.

---

## 3. Matriks Aturan Validasi Produksi

| Kategori (`ProductCategory`) | Aturan Wajib (Server-Side) | Penanganan Jika Melanggar |
| :--- | :--- | :--- |
| `PUZZLE_KEYCAP` | • Panjang teks `1` s.d. `8` karakter.<br>• Karakter hanya dari himpunan yang didukung katalog (`A-Z`, `0-9`, simbol didukung).<br>• Setiap huruf memiliki `fontName`, `textColorHex`, dan `bodyColorHex`.<br>• Warna/gaya `baseColorHex` wajib terisi.<br>• Jumlah kebutuhan switch MX otomatis = jumlah karakter. | Tolak persetujuan (`422 VALIDATION_ERROR`) dan kembalikan daftar field bermasalah per indeks huruf. |
| `CLICKER_3D` | • Artwork teks/gambar maksimal menggunakan **4 warna filamen aktif** (batas 1 unit AMS pada Bambu Lab A1).<br>• Ukuran gambar unggahan `≤ 5 MB` (`PNG`, `JPG`, `WEBP`, `SVG`).<br>• Base shape & parameter hang tab (jika aktif: diameter `3–8 mm`) valid. | Jika jumlah warna terdeteksi `> 4`, kembalikan `422 COLOR_LIMIT_EXCEEDED_USE_2D` beserta rekomendasi otomatis berpindah ke `CLICKER_2D_UV`. |
| `CLICKER_2D_UV` | • Wajib menyertakan aset gambar (`RAW_UPLOAD`) dan parameter koordinat UV (`uvRegistrationJson`).<br>• Tidak dibatasi 4 warna (full-color UV print).<br>• Posisi gambar harus berada dalam area cetak aman base (`printAreaWidthMm × printAreaHeightMm`) dan memenuhi resolusi minimum. | Kembalikan `422 VALIDATION_ERROR` jika gambar di luar area aman atau resolusi terlalu rendah untuk cetak 300 DPI. |
| `KEYCHAIN_UV` | • Wajib memiliki pilihan base 3D, gambar unggahan, dan parameter posisi UV (`offsetXMm`, `offsetYMm`, `scale`, `rotationDeg`).<br>• Menggunakan acuan titik pusat `(0, 0)` permukaan atas base 3D yang sama antara frontend canvas dan generator overlay backend. | Kembalikan `422 VALIDATION_ERROR` jika koordinat keluar batas aman atau aset gambar tidak valid. |

---

## 4. Spesifikasi Acuan Koordinat Base 3D ↔ Gambar UV

Untuk mencegah pergeseran hasil cetak antara komponen base 3D dan cetakan UV (`CLICKER_2D_UV` dan `KEYCHAIN_UV`), Frontend dan Backend menggunakan skema koordinat milimeter (`mm`) yang identik:

- **Titik Origin `(0, 0)`**: Titik tengah permukaan atas base 3D.
- **Sumbu**: `+X` ke kanan, `+Y` ke atas (di Frontend canvas dikonversi proporsional terhadap `baseWidthMm` dan `baseHeightMm`).
- **Struktur `uvRegistrationJson`**:
  - `baseWidthMm`, `baseHeightMm`: Dimensi fisik total base 3D.
  - `printAreaWidthMm`, `printAreaHeightMm`: Batas aman area cetak UV pada permukaan base.
  - `offsetXMm`, `offsetYMm`: Pergeseran titik tengah artwork dari `(0, 0)`.
  - `scale`: Faktor skala artwork relatif terhadap area cetak (`0.1` – `2.0`).
  - `rotationDeg`: Sudut rotasi searah jarum jam (`0` – `360`).
  - `dpi`: Target kepadatan cetak (minimal `300`).

---

## 5. Referensi Format Output `.3mf` Bambu Studio

Berdasarkan inspeksi sampel berkas produksi UMKM (`BASE,HURUF DLL KOMPLIT.3mf`, `K34X-PAW PRINT`, `K80X - POKEMON SERIES`), format `.3mf` yang dihasilkan atau diverifikasi memiliki karakteristik berikut:

- **Mesin Target**: `Bambu Lab A1` (`256 × 256 mm` build plate, `layer_height` standar `0.16`–`0.20 mm`).
- **Struktur Arsip ZIP `.3mf`**:
  - `[Content_Types].xml`, `_rels/.rels`
  - `3D/3dmodel.model` & `3D/Objects/object_*.model` (geometri mesh solid)
  - `Metadata/model_settings.config` (daftar objek, part, transformasi matrix, dan slot `extruder` `1..4` per part)
  - `Metadata/project_settings.config` (array `filament_colour` dalam hex, `printer_model`, `layer_height`, `nozzle_diameter`)
  - `Metadata/plate_*.png` & thumbnail pendukung
- **Implikasi Backend**:
  - Menyimpan daftar warna hex yang terpakai beserta urutan slot `extruder` (`1` sampai `4`) di `DesignComponent` dan `filamentSummaryJson` agar operator langsung tahu filamen mana yang harus dipasang di slot AMS 1–4 saat membuka file `.3mf` di Bambu Studio.

---

## 6. Integrasi Asisten AI Keycap & Graceful Fallback

```mermaid
sequenceDiagram
    participant FE as Frontend Studio
    participant BE as Backend Express
    participant AI as AI Keycap REST API (AE)

    FE->>BE: POST /api/v1/ai/keycap-draft { prompt }
    BE->>AI: Forward prompt (timeout 8s)
    alt Layanan AI merespons normal
        AI-->>BE: { intent, draft, clarifications[], confidence }
        BE->>BE: Simpan log di AiDraftLog (usedFallback: false)
        BE-->>FE: { draft, clarifications[], fallbackManual: false }
    else Timeout / 5xx / AI tidak aktif
        BE->>BE: Catat di AiDraftLog (usedFallback: true)
        BE-->>FE: 200/503 dengan fallbackManual: true & pesan jelas
        FE->>FE: Tampilkan notifikasi & buka editor manual keycap
    end
```

Prinsip keamanan alur AI:
- AI **hanya** membantu membuat draf untuk `PUZZLE_KEYCAP`.
- Hasil draf AI tidak pernah langsung disimpan sebagai `APPROVED_FINAL`; pelanggan wajib meninjau, melengkapi bagian yang ditandai perlu klarifikasi, lalu menyetujui secara eksplisit.

---

## 7. Keamanan & Keandalan

- **Immutability**: Desain yang sudah disetujui (`APPROVED_FINAL`) tidak dapat diubah konfigurasinya oleh pelanggan maupun admin. Operator hanya boleh memperbarui status inspeksi (`reviewStatus`) lewat `OperatorReviewLog`.
- **Proteksi Endpoint Admin**: Seluruh rute `/api/v1/admin/*` (kecuali login) wajib menyertakan header `Authorization: Bearer <JWT>`.
- **Lookup Kode Desain**:
  - Endpoint publik `GET /api/v1/designs/:code` hanya mengembalikan ringkasan desain & tautan Shopee (tanpa data internal operator atau URL aset cetak mentah).
  - Endpoint admin `GET /api/v1/admin/designs/:code` mengembalikan `404 DESIGN_NOT_FOUND` jika kode tidak terdaftar—tidak pernah membocorkan daftar desain lain.
- **Validasi Upload**: File unggahan dibatasi ≤ 5 MB, dicek magic bytes/MIME (`image/png`, `image/jpeg`, `image/webp`, `image/svg+xml`) sebelum diproses Sharp, dan file `.3mf` diverifikasi header ZIP-nya.
