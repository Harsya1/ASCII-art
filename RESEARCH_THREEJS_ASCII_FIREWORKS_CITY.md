# Deep Research: Motion Colorful Pixel-Detailed ASCII Art dengan Three.js
**Tema:** *Kembang Api di Kota Malam yang Indah (Fireworks Over a Night Cityscape)*  
**Target Stack:** Three.js (r185–r188 / WebGL2 + Catatan WebGPU/TSL), Custom GLSL Post-Processing Shaders, Procedural 3D Scene  
**Tanggal Riset:** 23 Desember 2026

---

## 1. Ringkasan Eksekutif & Arah Arsitektur

Mewujudkan **ASCII art bergerak (motion) yang penuh warna (*colorful*) dan berdetail piksel (*pixel-detailed*)** untuk skena *kembang api di kota malam* di browser **tidak cocok** memakai `AsciiEffect` bawaan Three.js (berbasis CPU `getImageData` + DOM `<table>`/`<span>`). Pendekatan DOM cepat drop FPS di bawah 15 FPS pada kepadatan karakter tinggi, susah menggabungkan *HDR glow/bloom*, dan memicu *layout thrashing* saat ratusan sel berubah warna setiap frame.

Solusi terbaik yang terbukti di berbagai proyek Three.js modern adalah **GPU Multi-Pass Post-Processing ASCII Pipeline** di WebGL2:

1. **Render skena 3D malam ke HDR Off-Screen Render Target (`HalfFloatType`)**: langit malam, ratusan gedung prosedural (1–2 draw call), pantulan air sungai/teluk, lalu lintas malam, serta sistem partikel kembang api 3D + lampu dinamis yang menyinari gedung di bawahnya.
2. **Pre-ASCII Bloom & Motion Persistence**: menambahkan *bloom* terkontrol sebelum pass ASCII agar ledakan kembang api "meluber" menjadi halo simbol-simbol halus (`· : + *`) di sel sekitarnya, serta *temporal decay* per sel (ping-pong render target) agar partikel bergerak terasa halus, anti-kedip (*anti-flicker*), dan meninggalkan jejak cahaya (*afterglow*) alami.
3. **Edge-Aware + Luminance Hybrid ASCII Shader**: menggabungkan *Sobel/DoG edge detection* untuk mempertahankan siluet tajam gedung kota (`| - / \`) dengan pemetaan luminansi ramah-warna jenuh (*max-channel / hybrid HSV value*) + **4×4 Bayer ordered dithering** + **crisp pixel bitmap glyph atlas** (`NearestFilter`, ukuran sel 4–8 px).
4. **Subtle Post-ASCII Glow & Color Grading**: *phosphor/ink bloom* tipis setelah pass ASCII agar inti ledakan kembang api dan lampu neon benar-benar berpendar tanpa menghilangkan ketajaman piksel karakter.

---

## 2. Perbandingan Pendekatan Rendering ASCII di Three.js

| Pendekatan | Mekanisme Inti | Kelebihan | Kekurangan | Cocok untuk Tema Ini? |
| :--- | :--- | :--- | :--- | :--- |
| **1. Built-in `AsciiEffect` (DOM)** | CPU readback + string HTML per frame | Setup cepat, teks bisa di-copy langsung | Sangat lambat untuk full-color + high density; tidak bisa HDR bloom/dither | **Tidak disarankan** |
| **2. GPU Post-Processing Glyph Atlas** *(Rekomendasi Utama)* | Render 3D ke FBO → Fragment Shader sampling atlas karakter | **60 FPS stabil** di resolusi tinggi, true-color + HDR, mudah tambah bloom, dithering, & edge detection | Output berupa canvas GPU (perlu export khusus jika ingin teks mentah) | **Sangat Ideal (Core Pipeline)** |
| **3. Edge-Aware + Temporal Memory / SDF Morph** *(Acerola / `morphing-ascii-shader`)* | Pass Sobel/DoG + Ping-Pong `MemoryGrid` per sel + glyph terarah | Siluet gedung kota sangat tajam (tidak jadi "gumpalan blur"), nol flicker saat motion | Sedikit lebih kompleks (+2 FBO kecil di resolusi grid sel) | **Sangat Ideal (Upgrade Kualitas)** |
| **4. 3D Native ASCII Particles / Strands** *(`living-ascii`, `ascii-christmas-tree-3d`)* | Partikel/instanced quads membawa glyph atlas & rotasi sendiri di 3D | Karakter ikut berputar/bergerak mengikuti arah vektor gerak secara fisik | Sulit menyatukan arsitektur gedung, air, & refleksi dalam 1 grid pixel seragam | **Pelengkap Opsional** (untuk partikel/spark khusus) |

---

## 3. Arsitektur Pipeline Render "Pixel-Detailed Colorful ASCII"

### 3.1 Diagram Alur Multi-Pass

```mermaid
flowchart LR
    A["Pass 0: Planar Water Reflection RT (1/4 Res)"] --> B["Pass 1: Main 3D Night Scene (HalfFloat FBO)"]
    B --> C["Pass 2: Pre-ASCII Selective Bloom (Mipmap/UnrealBloom)"]
    B --> D["Pass 3: Edge Detection FBO (DoG + Sobel 3x3)"]
    C --> E["Pass 4: Temporal MemoryGrid (Ping-Pong Grid RT)"]
    E --> F["Pass 5: Pixel-Detailed Colorful ASCII Composite"]
    D --> F
    G["Crisp Pixel Glyph Atlas (NearestFilter)"] --> F
    F --> H["Pass 6: Subtle Post-ASCII Phosphor Bloom & Vignette"]
    H --> I["Screen Canvas (Crisp DPR-Aligned)"]
```

### 3.2 Lima Kunci Teknis yang Membedakan "Biasa" vs "Pixel-Detailed Memukau"

#### A. Aspect-Ratio-Matched Grid & Crisp Pixel Alignment
Temuan penting dari **`ThreeJSASCIIRainyCity`** dan panduan **`MDN Crisp Pixel Art Look`**:
- Karakter pixel bitmap umumnya berbentuk persegi panjang vertikal (mis. `5×7`, `6×8`, atau `4×6` piksel) atau persegi mikro (`6×6`, `8×8`).
- Jika off-screen buffer dirender dengan rasio piksel yang tidak selaras dengan sel karakter, bentuk ledakan kembang api yang bulat akan tampak gepeng/lonjong. Solusinya:
  - Hitung dimensi grid sel secara eksplisit berdasarkan rasio aktual glyph: `gridCols = floor(res.x / cellW)`, `gridRows = floor(res.y / cellH)`.
  - Sampling warna untuk setiap sel dilakukan di **pusat sel** (`(cellIndex + 0.5) / gridSize`) atau rata-rata *2×2 box sample* di dalam sel agar partikel kecil kembang api tidak "hilang di sela sampling" (*sub-pixel aliasing*).
  - Terapkan `image-rendering: pixelated;` pada `<canvas>`, matikan mipmap pada glyph atlas (`atlasTex.generateMipmaps = false; atlasTex.minFilter = THREE.NearestFilter; atlasTex.magFilter = THREE.NearestFilter;`), dan snap `cellSize` ke **kelipatan integer physical pixels** (`Math.round(cssCellSize * dpr)`).

#### B. Color-Preserving Luminance Mapping (Agar Kembang Api Biru & Merah Tidak Gelap!)
Ini jebakan klasik pada shader ASCII berwarna:
- Formula luminansi Rec.709 standar (`luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722))`) memberi bobot sangat kecil pada kanal **Biru (`0.0722`)** dan sedang pada **Merah (`0.2126`)**. Akibatnya, kembang api **biru elektrik** atau **magenta/crimson** sering jatuh ke karakter kosong/titik (`.`), padahal di mata kita warnanya terang menyala!
- **Solusi (terbukti di `ThreeJSASCIIRainyCity`):** gunakan kombinasi **Max-Channel (HSV Value)** dan Rec.709, ditambah kurva gamma lift:
  ```glsl
  float luma709 = dot(cellColor, vec3(0.2126, 0.7152, 0.0722));
  float maxChan = max(max(cellColor.r, cellColor.g), cellColor.b);
  float perceptualVal = mix(luma709, maxChan, 0.65);
  float boosted = clamp(pow(perceptualVal, 0.72) * 1.15, 0.0, 1.0);
  ```
- **HDR White-Hot Core Shift:** karena Pass 1 menggunakan `THREE.HalfFloatType`, inti ledakan kembang api bisa bernilai RGB > `1.0` (mis. `vec3(0.3, 1.4, 2.5)`). Saat nilai puncak > `1.0`, campurkan warna glyph sedikit ke putih hangat (`mix(saturatedColor, vec3(1.0, 0.98, 0.92), smoothstep(1.0, 2.4, maxChan))`) sehingga pusat ledakan terasa panas membara sebelum meluruh ke warna jenuh.

#### C. Edge-Aware Directional Glyphs (Siluet Kota Malam yang Tajam)
Terinspirasi dari arsitektur **Acerola (*DoG + Sobel*)**, **`AuraASCII`**, dan **`morphing-ascii-shader`**:
- Masalah utama ASCII berbasis luminansi murni pada arsitektur kota adalah **gedung malam yang gelap kehilangan garis batas atap dan fasadnya** (*formless blobs*).
- Dengan menjalankan kernel **Sobel 3×3** pada hasil *Difference of Gaussians (DoG)* (atau pada *luminance + depth/normal buffer* gedung):
  - Hitung magnitudo gradien `edgeMag = length(vec2(gx, gy))` dan sudut `theta = atan(gy, gx)`.
  - Jika `edgeMag > edgeThreshold` (terutama pada siluet gedung dan horizon kota), ganti karakter luminansi dengan **glyph terarah** sesuai sudut tepi:
    - Horizontal (`-` atau `_`)
    - Vertikal (`|`)
    - Diagonal kanan (`/`)
    - Diagonal kiri (`\`)
- **Bonus Temuan `yusen-dev/living-ascii` (Equal-Weight Strokes):** pastikan glyph diagonal `/`, `\` dan horizontal `-`, `|` memiliki **jumlah piksel menyala yang seimbang** di bitmap atlas, supaya tepi diagonal gedung atau jejak roket tidak tampak lebih redup dibanding garis lurus.

#### D. 4×4 Ordered Bayer Dithering untuk Detail Pixel & Anti-Banding
Pada skena malam, gradien langit (`#030612` → `#0d1838`) dan halo cahaya kembang api rentan mengalami *stair-stepping / banding* yang kasar saat dikuantisasi ke 12–17 tingkat karakter ASCII.
- Menambahkan **4×4 Bayer Matrix dithering** dengan amplitudo kecil (`±0.45 / numChars`) pada nilai `boosted` **sebelum** memilih indeks karakter menghasilkan transisi gradien halus bergaya **pixel-art retro berdetail tinggi** — langit malam dan pendaran cahaya kembang api tampak bertekstur hidup tanpa garis patah!

#### E. Temporal Memory & Asymmetric Afterglow (Anti-Flicker + Motion Trails)
Terinspirasi dari **`MemoryGrid`** pada `niccolofanton/morphing-ascii-shader`:
- Gunakan sepasang *ping-pong render target* berukuran tepat `gridCols × gridRows` (sangat murah—misal hanya `240 × 135` texel!).
- Simpan warna/luminansi tiap sel dari frame sebelumnya, lalu terapkan **asymmetric exponential smoothing**:
  - **Attack cepat** (`alpha = 0.85–1.0`) ketika sel tiba-tiba menjadi lebih terang (ledakan baru langsung muncul tajam tanpa lag).
  - **Release lambat** (`alpha = 0.14–0.22`) ketika sel meredup (percikan kembang api yang jatuh otomatis meninggalkan **ekor karakter memudar** `@ → # → * → + → : → .` secara mulus!).
- Selain mempercantik motion kembang api, teknik ini secara drastis meredam *sub-pixel flickering* saat kamera bergerak perlahan.

#### F. Urutan Bloom: Dual-Stage (Pre-ASCII + Subtle Post-ASCII)
- **Stage 1 — Pre-ASCII Bloom (`UnrealBloomPass` / `MipmapBlurPass` threshold ~0.75, radius sedang):** berjalan *sebelum* shader ASCII. Fungsinya menyebarkan energi cahaya kembang api ke sel tetangga sehingga di hasil akhir muncul **lingkaran aura simbol redup** di sekeliling setiap ledakan dan jendela neon.
- **Stage 2 — Post-ASCII Subtle Glow (opsional, threshold ~0.85, strength sangat tipis 0.25–0.35):** berjalan *setelah* shader ASCII. Memberi efek *CRT / neon phosphor glow* pada karakter paling terang tanpa menghancurkan ketajaman tepi piksel.

---

## 4. Tipografi Pixel-Detailed, Bitmap Atlas & Character Ramps

### 4.1 Pilihan Ukuran Sel untuk Gaya "Pixel-Detailed"

| Mode | Ukuran Sel (px) | Grid di 1920×1080 | Karakteristik Visual |
| :--- | :--- | :--- | :--- |
| **Micro Pixel-Detailed** | `4×6` atau `5×7` | ~384 × 154 sel | Seperti ilustrasi pixel-art hi-res yang tersusun dari huruf mikro; detail jendela, antena, dan percikan sangat kaya |
| **Balanced Pixel-Detailed** *(Default Disarankan)* | `6×8` atau `6×6` | ~320 × 135 sel | Titik temu terbaik: setiap huruf tetap jelas terbaca sebagai ASCII, namun tetap sangat detail & tajam |
| **Chunky Retro** | `8×10` atau `8×8` | ~240 × 108 sel | Lebih tipografis/retro terminal; cocok dijadikan opsi slider interaktif (4px–10px) |

### 4.2 Mengapa Harus Bitmap / Crisp Pixel Font?
Font sistem biasa (*Consolas*, *Courier*, *Menlo*) dirender browser dengan *anti-aliasing* abu-abu yang membuat karakter pada ukuran `5px–8px` tampak buram dan berlumpur. Untuk gaya **pixel-detailed**:
- **Opsi 1 (Zero Dependency — Procedural Pixel Bitmap Font):** definisikan matriks bit `5×7` atau `6×8` (atau pakai set bitmap 8×8 seperti CP437 / IBM VGA / Unscii) langsung ke `THREE.DataTexture` (`RGBAFormat`, `NearestFilter`, `generateMipmaps = false`). Hasilnya **100% pixel-perfect** di semua OS dan browser tanpa perbedaan rendering font.
- **Opsi 2 (Pixel Webfont ke Offscreen Canvas Atlas):** muat font pixel-art sejati (*PxPlus IBM VGA8*, *Unscii-8*, *Silkscreen*, atau *Press Start 2P*) lalu render ke 2D Canvas dengan `ctx.imageSmoothingEnabled = false` dan **hard alpha threshold** (`alpha > 128 ? 255 : 0`) sebelum dijadikan `CanvasTexture` (`NearestFilter`).

### 4.3 Rekomendasi Character Ramps Khusus Tema Malam & Kembang Api

Pengurutan karakter wajib diurutkan berdasarkan **visual pixel coverage** (jumlah piksel putih aktual di font yang dipakai, bukan sekadar asumsi):

1. **Ramp 1 — Classic High-Detail 17-Step** *(terbukti di `ThreeJSASCIIRainyCity`)*:
   ```text
    .,:-~=+*vxo%#&W@
   ```
   Sangat bersih, bebas noise, transisi dari langit kosong (` `) → bintang/asap (`. , :`) → cahaya lembut (`- ~ = +`) → percikan terang (`* v x o`) → inti kembang api & neon (`% # & W @`).

2. **Ramp 2 — Extended 24-Step Pixel-Detailed (Pure ASCII)**:
   ```text
    .`',:;-~=+*!i?vxzco%#MW@
   ```
   Cocok saat dipadukan dengan **4×4 Bayer dithering** untuk gradasi langit malam dan cahaya pantulan air yang lebih halus.

3. **Ramp 3 — Pyrotechnic Hybrid (ASCII + Sparkle/Block Accent)**:
   ```text
    .·:;+=*x✦#%@▓█
   ```
   Menambahkan `·` (middle dot) untuk bintang/kabut mikro, `✦` untuk puncak kilau (*twinkle*) kembang api, dan `▓█` untuk inti ledakan HDR ekstrem.

4. **Directional Edge Set (Baris ke-2 pada Glyph Atlas)**:
   ```text
   - | / \ _
   ```
   Dipilih khusus saat `edgeMag > edgeThreshold` (siluet gedung pencakar langit, jembatan, antena, dan roket meluncur).

---

## 5. Desain Skena 3D: "Kembang Api di Kota Malam yang Indah"

### 5.1 Komposisi Visual 3 Lapisan Kedalaman

Agar skena terasa sinematik, luas, dan indah meski telah dikonversi ke ASCII:

1. **Lapisan Langit & Atmosfer (Background)**
   - **Sky Dome Shader:** gradien vertikal lembut dari *zenith* `#02040d` → *mid-sky* `#081029` → *urban light-pollution horizon* `#1b1a3d` (hangat keunguan tipis di balik gedung).
   - **Starfield Twinkle:** 200–400 bintang kecil (`THREE.Points`) dengan fase kelap-kelip sinus berbeda; di ASCII muncul sebagai kedipan titik `.` dan `·` lembut.
   - **Bulan & Awan Tipis (Opsional):** bulan sabit bercahaya pucat di pojok atas (memberi titik jangkar komposisi) + lapisan awan tipis ber-noise lambat yang ikut memantulkan warna ledakan kembang api!

2. **Lapisan Kota Malam Prosedural (Midground — 150–300 Gedung)**
   Mengadopsi praktik efisiensi dari **`guangu-coding/zhujiang-rainy-night`** dan **`ThreeJSASCIIRainyCity`**:
   - **Geometri & Optimasi Draw Call:**
     - Bangun skyline bertingkat (cluster CBD tinggi di tengah-kiri/kanan, gedung menengah di sekitarnya, siluet jauh di belakang) dengan variasi bentuk: *stepped/setback towers*, *spire/antenna towers*, *slanted roofs*, serta 1–2 **landmark ikonik** (mis. menara observasi bergaris lampu neon atau jembatan gantung berlampu kabel).
     - Gabungkan semua gedung menjadi **1–2 `InstancedMesh`** (atau `mergeGeometries` dengan atribut per-gedung `aSeed`, `aDimensions`, `aStyle`) → **hanya 1–2 draw call** untuk seluruh kota!
   - **Procedural Facade & Window Fragment Shader:**
     - Tidak perlu tekstur gambar! Di fragment shader gedung, gunakan koordinat lokal gedung (`vLocalPos`) untuk membentuk grid lantai & jendela.
     - Pakai hash deterministik per sel jendela untuk menentukan: nyala/mati (~45–65% menyala), variasi suhu warna (emas hangat `#ffbe55`, putih hangat `#fff0cc`, biru dingin `#6cd4ff`, aksen neon magenta/cyan di lantai bawah & mahkota gedung), serta perubahan perlahan (*living city*: beberapa jendela menyala/padam pelan seiring waktu).
     - Tambahkan **rooftop aviation beacons** (titik merah berkedip lambat di puncak menara tertinggi) dan **vertical neon signage strips**.
   - **Reaksi Cahaya Kembang Api pada Gedung:**
     - Pasang pool **3–4 `THREE.PointLight`** (atau kirim posisi & warna 4 ledakan aktif lewat uniform `uBurstPos[4]`, `uBurstColor[4]` langsung ke shader gedung!).
     - Saat kembang api meledak di atas kota, fasad dan pinggiran atap gedung di bawahnya ikut tersapu cahaya warna kembang api tersebut — menciptakan kesatuan ruang 3D yang luar biasa meyakinkan.

3. **Lapisan Air Sungai/Teluk & Kehidupan Jalanan (Foreground)**
   - **Permukaan Air Malam + Refleksi Real-Time:**
     - Letakkan hamparan air (sungai atau teluk di depan skyline kota).
     - Referensi `zhujiang-rainy-night`: render cerminan skena memakai *mirrored camera* ke **1/4-resolution RenderTarget** (mis. `480×270`), lalu aplikasikan distorsi riak horizontal/vertikal (`sin(y * freq + uTime)` + FBM noise) dan faktor **Fresnel**.
     - Ketika masuk ke ASCII pass, pantulan kembang api di air otomatis terpecah menjadi **garis-garis kilau karakter ASCII bergoyang (`~ - = * :`)** yang berwarna-warni!
   - **Lalu Lintas & Kehidupan:**
     - Jembatan atau jalan tepi air dengan mobil bergerak dua arah: titik lampu depan putih-emas dan lampu belakang merah dengan ekor cahaya tipis (`THREE.Points` / instanced streaks).
     - Kapal feri kecil melintas pelan di sungai dengan lampu dek hangat.

### 5.2 Sistem Kembang Api 3D (Fisika, Koreografi & Variasi Bentuk)

Mengacu pada teknik **`yubrot/emitter3d`**, **`Scenes3D/fireworks`**, dan **`viochris/ascii-christmas-tree-3d`**:

#### A. Siklus Hidup 3 Tahap & Fisika Realistis
Jangan gerakkan partikel secara linear—kembang api terlihat nyata berkat **air drag eksponensial** dan **gravitasi**:
```glsl
// Evaluasi posisi analitik atau integrasi GPU/CPU (zero-GC pool)
// Drag eksponensial: partikel melesat cepat saat meledak, lalu melambat lembut dan jatuh
vec3 pos = burstOrigin
         + initialVel * ((1.0 - exp(-drag * age)) / drag)
         + vec3(0.0, -0.5 * gravity * age * age, 0.0)
         + windDrift * age;
```
- **Tahap 1 — Rocket Launch (0.6–1.1 detik):** roket meluncur ke atas dari beberapa titik peluncuran (tongkang di air / belakang gedung) dengan sedikit lengkungan dan ekor percikan emas pendek.
- **Tahap 2 — Main Burst (1.5–3.2 detik):** ledakan utama memicu kilatan flash singkat (`0.08s`) + menerangi kota & awan + menyemburkan 120–350 partikel per shell.
- **Tahap 3 — Twinkle / Crackle & Smoke (0.5–1.0 detik terakhir):** partikel melambat, berkedip cepat (*strobe* `sin(age * 45.0 + seed)`), memudar warna menjadi bara hangat, dan menyisakan sedikit kabut tipis.

#### B. 6 Variasi Bentuk Kembang Api (Koreografi Tidak Monoton)
1. **Chrysanthemum (Krisan):** distribusi *Fibonacci sphere* 3D + jitter acak, ekor panjang melengkung jatuh anggun, gradasi warna inti → ujung.
2. **Peony (Peoni):** bola padat warna-warni kontras tinggi (mis. dua lapis warna: inti cyan, kulit luar magenta) dengan akhir berkedip (*glitter*).
3. **Willow / Kamuro:** kecepatan awal lebih rendah, drag tinggi, umur panjang (3.5s), warna emas hangat `#ffd875`, jatuh menjuntai seperti tirai cahaya sampai mendekati atap gedung.
4. **Ring / Double-Ring (Saturnus):** partikel dibentuk di bidang cincin yang dirotasi acak di ruang 3D + inti bulat kontras di pusatnya.
5. **Crossette / Multi-Break:** 12–16 bintang besar melesat keluar, lalu di `t = 0.55s` masing-masing pecah lagi menjadi 12–20 percikan mini membentuk klaster bintang!
6. **Palm / Finale Salvo:** 3–5 peluncuran beruntun cepat (kiri → tengah → kanan) setiap 15–20 detik untuk menciptakan ritme klimaks pertunjukan.

#### C. Particle Trails & Zero-GC Memory Pool
- Gunakan **`THREE.BufferGeometry` pra-alokasi** (*object pool* tetap, mis. kapasitas 12.000 partikel + 4.000 vertex trail) dengan `AdditiveBlending` dan `depthWrite: false`.
- **Nol `new THREE.Geometry()` / `new Float32Array()` di dalam `requestAnimationFrame`** untuk mencegah *garbage-collection stutter*.
- Kombinasikan **segmented point/ribbon trails** (4–6 titik sejarah per partikel) dengan **asymmetric decay di `MemoryGrid`** untuk ekor kembang api super mulus di grid ASCII.

---

## 6. Palet Warna & Art Direction

Agar hasil akhir terasa **"indah & warna-warni"** (bukan berantakan/norak), gunakan **kontras suhu & harmonisasi palet per ledakan**:

| Elemen | Palet Hex | Catatan Rendering |
| :--- | :--- | :--- |
| **Langit Zenith → Horizon** | `#02040D` → `#09132E` → `#19183B` | Jaga luminansi rendah (`< 0.12`) agar 70% langit berupa ruang gelap/titik jarang supaya kembang api "pop" |
| **Siluet Gedung** | `#0A1024` – `#141D3B` | Cukup gelap agar jendela & garis tepi Sobel menonjol |
| **Jendela Kota** | `#FFB84D` (70%), `#FFE8A3` (15%), `#5CE1E6` (10%), `#FF5EA8` (5%) | Dominasi *warm tungsten* membuat kota terasa hidup & nyaman dipandang |
| **Burst Palette A — Royal Gold & Sakura** | `#FFF7D6` → `#FFD166` → `#FF4D8D` | Elegan, hangat, sangat kontras di atas langit navy |
| **Burst Palette B — Cyber Aqua & Violet** | `#E0FFFF` → `#00F5D4` → `#4361EE` → `#B5179E` | Modern, neon futuristik |
| **Burst Palette C — Festival Crimson & Amber** | `#FFF0C2` → `#FF9F1C` → `#FF2A54` | Klasik festival malam yang dramatis |
| **Burst Palette D — Emerald & Ice Blue** | `#FFFFFF` → `#06D6A0` → `#4CC9F0` | Segar, sangat menonjol di pantulan air |

---

## 7. Blueprint Implementasi Kode (Ready-to-Use Reference)

### 7.1 Generator Crisp Pixel Glyph Atlas (`NearestFilter`)

```javascript
import * as THREE from 'three';

/**
 * Membangun 2D Glyph Atlas untuk shader ASCII:
 * - Baris 0: Ramp luminansi (gelap -> terang)
 * - Baris 1: Directional edge glyphs untuk Sobel ('-', '|', '/', '\\')
 */
export function createPixelGlyphAtlas({
  ramp = ' .,:;-~=+*vxo%#&W@',
  edgeChars = '-|/\\',
  cellW = 8,
  cellH = 10,
  font = 'bold 9px "PxPlus IBM VGA8", "Unscii", monospace',
  hardThreshold = 110, // Hilangkan blur anti-alias agar 100% pixel-detailed
} = {}) {
  const cols = Math.max(ramp.length, edgeChars.length);
  const rows = 2;

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW;
  canvas.height = rows * cellH;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#ffffff';
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Baris 0: Luminance ramp
  for (let i = 0; i < ramp.length; i++) {
    ctx.fillText(ramp[i], i * cellW + cellW * 0.5, cellH * 0.5 + 0.5);
  }
  // Baris 1: Edge glyphs
  for (let i = 0; i < edgeChars.length; i++) {
    ctx.fillText(edgeChars[i], i * cellW + cellW * 0.5, cellH + cellH * 0.5 + 0.5);
  }

  // Binarisasi keras agar glyph tajam seperti pixel bitmap sejati
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] >= hardThreshold ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;

  return { texture, cols, rows, rampLen: ramp.length, cellW, cellH };
}
```

### 7.2 Fragment Shader GLSL: Colorful Pixel-Detailed ASCII + Bayer Dither + Sobel Edge

```glsl
uniform sampler2D tDiffuse;     // Scene HDR + Pre-ASCII Bloom
uniform sampler2D tAtlas;       // Glyph Atlas (2 rows x uAtlasCols)
uniform vec2 uResolution;       // Viewport dalam physical pixels
uniform vec2 uCellSize;         // Ukuran sel dalam physical pixels (mis. vec2(6.0, 8.0))
uniform float uRampLen;         // Jumlah karakter pada baris 0 (mis. 18.0)
uniform float uAtlasCols;       // Jumlah kolom total atlas
uniform float uEdgeThreshold;   // Ambang Sobel untuk siluet gedung (mis. 0.22)
uniform float uDitherStrength;  // Kekuatan Bayer dither (mis. 0.45)
uniform vec3 uBgTint;           // Warna latar malam pekat (mis. vec3(0.015, 0.022, 0.055))

varying vec2 vUv;

// Matriks Ordered Bayer 4x4 (0..15 dinormalisasi ke -0.5..+0.5)
float bayer4x4(vec2 cellCoord) {
  int x = int(mod(cellCoord.x, 4.0));
  int y = int(mod(cellCoord.y, 4.0));
  int idx = y * 4 + x;
  float m[16];
  m[0]=0.0;  m[1]=8.0;  m[2]=2.0;  m[3]=10.0;
  m[4]=12.0; m[5]=4.0;  m[6]=14.0; m[7]=6.0;
  m[8]=3.0;  m[9]=11.0; m[10]=1.0; m[11]=9.0;
  m[12]=15.0;m[13]=7.0; m[14]=13.0;m[15]=5.0;
  for (int i = 0; i < 16; i++) {
    if (i == idx) return (m[i] / 16.0) - 0.5;
  }
  return 0.0;
}

float hybridBrightness(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float maxC = max(max(c.r, c.g), c.b);
  return mix(luma, maxC, 0.65); // Pertahankan biru/merah kembang api tetap menyala!
}

void main() {
  vec2 pixelPos = vUv * uResolution;
  vec2 cellIdx  = floor(pixelPos / uCellSize);
  vec2 localUv  = fract(pixelPos / uCellSize);

  vec2 gridCount = floor(uResolution / uCellSize);
  vec2 cellStep  = 1.0 / gridCount;
  vec2 cellCenterUv = (cellIdx + 0.5) * cellStep;

  // Box sampling 2x2 di dalam sel agar percikan kembang api mikro tidak terlewat
  vec2 q = cellStep * 0.25;
  vec3 c0 = texture2D(tDiffuse, cellCenterUv + vec2(-q.x, -q.y)).rgb;
  vec3 c1 = texture2D(tDiffuse, cellCenterUv + vec2( q.x, -q.y)).rgb;
  vec3 c2 = texture2D(tDiffuse, cellCenterUv + vec2(-q.x,  q.y)).rgb;
  vec3 c3 = texture2D(tDiffuse, cellCenterUv + vec2( q.x,  q.y)).rgb;
  vec3 avgCol = (c0 + c1 + c2 + c3) * 0.25;
  vec3 peakCol = max(max(c0, c1), max(c2, c3));
  // Campur rata-rata & puncak agar spark tajam tetap terasa kuat
  vec3 cellColor = mix(avgCol, peakCol, 0.45);

  // Sobel 3x3 pada grid sel untuk deteksi siluet gedung & tepi tajam
  float tl = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x,  cellStep.y)).rgb);
  float tc = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( 0.0,         cellStep.y)).rgb);
  float tr = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x,  cellStep.y)).rgb);
  float ml = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x,  0.0       )).rgb);
  float mr = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x,  0.0       )).rgb);
  float bl = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2(-cellStep.x, -cellStep.y)).rgb);
  float bc = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( 0.0,        -cellStep.y)).rgb);
  float br = hybridBrightness(texture2D(tDiffuse, cellCenterUv + vec2( cellStep.x, -cellStep.y)).rgb);

  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  float edgeMag = length(vec2(gx, gy));

  float rawB = hybridBrightness(cellColor);
  float dither = bayer4x4(cellIdx) * (uDitherStrength / uRampLen);
  float bright = clamp(pow(clamp(rawB, 0.0, 1.5), 0.72) * 1.1 + dither, 0.0, 0.999);

  float atlasRow = 0.0; // Baris 0 = luminance ramp
  float glyphIdx = floor(bright * uRampLen);

  // Override dengan glyph tepi terarah pada kontur jelas (tetapi bukan inti ledakan super terang)
  if (edgeMag > uEdgeThreshold && rawB < 1.15) {
    float angle = atan(gy, gx); // -PI..PI
    float deg = mod(degrees(angle) + 180.0, 180.0);
    atlasRow = 1.0; // Baris 1 = '-', '|', '/', '\'
    if (deg < 22.5 || deg >= 157.5)      glyphIdx = 1.0; // '|' (gradien horizontal -> tepi vertikal)
    else if (deg < 67.5)                 glyphIdx = 3.0; // '\'
    else if (deg < 112.5)                glyphIdx = 0.0; // '-' (gradien vertikal -> tepi horizontal)
    else                                 glyphIdx = 2.0; // '/'
  }

  // Sampling glyph dari atlas (flip Y karena Canvas row 0 di atas -> UV.y = 0.5..1.0)
  float uMin = glyphIdx / uAtlasCols;
  float vRowTop = 1.0 - (atlasRow / 2.0);
  vec2 atlasUv = vec2(
    uMin + localUv.x / uAtlasCols,
    vRowTop - (1.0 - localUv.y) * 0.5
  );

  float mask = texture2D(tAtlas, atlasUv).r;

  // Warna glyph: pertahankan saturasi + white-hot core shift untuk HDR > 1.0
  float peak = max(max(cellColor.r, cellColor.g), cellColor.b);
  vec3 normColor = cellColor / max(peak, 0.0001);
  vec3 vividColor = mix(cellColor, normColor * pow(min(peak, 1.0), 0.8), 0.35);
  vec3 finalFg = mix(vividColor, vec3(1.0, 0.98, 0.92), smoothstep(1.0, 2.3, peak));

  // Background sel sangat gelap tapi mewarisi sedikit ambient cahaya lokal
  vec3 finalBg = uBgTint + min(cellColor, vec3(1.0)) * 0.09;

  vec3 outColor = mix(finalBg, finalFg, mask);
  gl_FragColor = vec4(outColor, 1.0);
}
```

### 7.3 Pengaturan Renderer & Pipeline (`EffectComposer`)

```javascript
const renderer = new THREE.WebGLRenderer({
  antialias: false, // Hemat ~15% frame time; grid ASCII mengkuantisasi piksel
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

// HDR RenderTarget wajib HalfFloatType agar inti kembang api > 1.0 tidak terpotong
const rt = new THREE.WebGLRenderTarget(w, h, {
  type: THREE.HalfFloatType,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
});

// Urutan Pass Rekomendasi:
// 1. RenderPass(scene, camera)
// 2. UnrealBloomPass (Pre-ASCII halo: strength ~0.55, radius ~0.45, threshold ~0.72)
// 3. TemporalMemoryPass (opsional ping-pong grid RT untuk anti-flicker & afterglow)
// 4. AsciiPass (shader di atas dengan crisp pixel atlas)
// 5. Subtle Post-ASCII Bloom / Vignette (strength ~0.2, threshold ~0.88)
```

---

## 8. Optimasi Performa & Catatan WebGL2 vs WebGPU/TSL

### 8.1 Target Budget 60 FPS (Desktop & Mobile)
- **Draw Calls Target: `< 15` draw calls per frame**
  - `1` Sky Dome + `1` Starfield Points
  - `1–2` Merged/Instanced City Buildings (seluruh jendela prosedural di fragment shader)
  - `1` Bridge / Landmarks + `1` Traffic Lights Points
  - `1` Water Surface (refleksi di-render di 1/4 resolusi)
  - `1–2` Fireworks Particle + Trail BufferGeometry Pools (semua ledakan sekaligus)
  - `3–5` Full-screen Post-Processing Passes
- **Pengelolaan HiDPI / Resize:** saat window di-resize, perbarui `uResolution` dengan ukuran **drawing buffer** (`renderer.getDrawingBufferSize(vec2)`), bukan sekadar `window.innerWidth`, dan bulatkan `uCellSize` ke integer terdekat agar garis karakter 1px selalu konsisten dan tidak bergaris-garis (*moiré*).
- **Aksesibilitas & Fitur Polish:**
  - Hormati `prefers-reduced-motion` (perlambat ritme kembang api / kamera drift).
  - Sediakan kontrol interaktif ringan: ukuran sel (`4px`–`10px`), mode warna (*Full Color* / *Neon* / *CRT Retro*), toggle *Edge Glyphs*, klik langit untuk meluncurkan kembang api manual, serta tombol **Export PNG** / **Record WebM**.

### 8.2 WebGL2 vs WebGPU + TSL (Three.js r185–r188)
- **WebGL2 (`WebGLRenderer` + GLSL):** paling matang, dukungan 99% browser desktop/mobile, ekosistem `pmndrs/postprocessing` & `EffectComposer` sangat lengkap. **Pilihan terbaik untuk mulai membangun proyek ini.**
- **WebGPU + TSL (`WebGPURenderer` + Compute Shaders, seperti `Scenes3D/fireworks` & `billpwchan/neon-zenith`):** sangat kuat jika kelak ingin meningkatkan jumlah partikel kembang api hingga **100.000+ partikel** penuh simulasi fisika di GPU Compute Shader. Three.js r185–r188 sudah mendukung fallback otomatis WebGPU → WebGL2 via TSL (*Three Shading Language*).

---

## 9. Roadmap Implementasi Bertahap

1. **Milestone 1 — Core ASCII Pipeline & Crisp Pixel Atlas:** setup Three.js + `HalfFloatType` FBO + generator glyph atlas (`NearestFilter`) + shader ASCII berwarna (hybrid brightness + 4×4 Bayer dithering) pada skena uji sederhana.
2. **Milestone 2 — Procedural Night Cityscape & Water Reflection:** bangun skyline 150–300 gedung (`InstancedMesh` / `mergeGeometries`) + shader jendela hidup + sky dome + bintang + air sungai dengan 1/4-res planar reflection.
3. **Milestone 3 — 3D Fireworks Engine & Dynamic City Lighting:** implementasi pool partikel 3D (6 variasi bentuk: Chrysanthemum, Peony, Willow, Ring, Crossette, Palm), fisika drag+gravitasi, trail, serta 4 `PointLight`/uniform burst yang menyinari fasad gedung & air.
4. **Milestone 4 — Edge-Aware Sobel, Pre/Post Bloom & Temporal Memory:** tambahkan pass *Pre-ASCII Bloom*, *Sobel directional edge glyphs* untuk ketajaman siluet gedung, dan *asymmetric temporal decay* untuk anti-flicker + afterglow halus.
5. **Milestone 5 — Interaktivitas, Tuning Artistik & Export:** tambahkan *click-to-launch firework*, mouse parallax halus, panel kontrol (cell size 4–10px, palette, dither, edge toggle), dan tombol capture PNG/video.

---

## 10. Referensi & Sumber Riset Utama

Riset ini dihimpun dan diverifikasi dari repositori open-source, dokumentasi grafika, dan referensi teknis berikut:

1. **`SUDARSHANCHAUDHARI/ThreeJSASCIIRainyCity`** — [github.com/SUDARSHANCHAUDHARI/ThreeJSASCIIRainyCity](https://github.com/SUDARSHANCHAUDHARI/ThreeJSASCIIRainyCity)  
   *Referensi paling dekat secara estetika: kota malam neon hujan dalam ASCII berwarna di Three.js, memakai aspect-ratio-matched off-screen target, brightest-channel luminance (`pow(lum, 0.75) * 1.1`), 17-step ramp, dan cell size 4–10px.*
2. **`niccolofanton/morphing-ascii-shader`** — [github.com/niccolofanton/morphing-ascii-shader](https://github.com/niccolofanton/morphing-ascii-shader)  
   *Toolkit post-processing ASCII untuk Three.js + `pmndrs/postprocessing` dengan glyph atlas, Sobel edge glyphs (`- | / \`), per-cell `MemoryGrid` (ping-pong RT anti-flicker), `InkBleedEffect` (Vogel-disk bloom), dan SDF glyph morphing.*
3. **`yusen-dev/living-ascii`** — [github.com/yusen-dev/living-ascii](https://github.com/yusen-dev/living-ascii)  
   *Teknik 5×7 equal-weight directional stroke atlas (8 sudut × 4 bobot) & per-cell color solve di Three.js agar warna tetap akurat tanpa blown highlights/crushed shadows.*
4. **`sunilgentyala/auraascii`** — [github.com/sunilgentyala/auraascii](https://github.com/sunilgentyala/auraascii)  
   *Arsitektur WebGL2 two-pass (Pass 1 Sobel 3×3 Edge FBO → Pass 2 Glyph Atlas Screen) pada 60 FPS stabil.*
5. **`guangu-coding/zhujiang-rainy-night`** — [github.com/guangu-coding/zhujiang-rainy-night](https://github.com/guangu-coding/zhujiang-rainy-night)  
   *Arsitektur kota malam 3D efisien di Three.js: 300+ gedung digabung ke 1 mesh, jendela prosedural di fragment shader, 1/4-res planar mirror water reflection + Fresnel, `antialias: false`.*
6. **`yubrot/emitter3d`** — [github.com/yubrot/emitter3d](https://github.com/yubrot/emitter3d) & **`Scenes3D/fireworks`** — [github.com/Scenes3D/fireworks](https://github.com/Scenes3D/fireworks)  
   *Simulator kembang api 3D di Three.js (particle core/shell, trail diffusion & attenuation, serta pendekatan WebGPU/TSL compute shaders).*
7. **`viochris/ascii-christmas-tree-3d`** — [github.com/viochris/ascii-christmas-tree-3d](https://github.com/viochris/ascii-christmas-tree-3d)  
   *Kombinasi 60 FPS 3D ASCII + Three.js custom GLSL shaders + `HalfFloatType` RT + `UnrealBloomPass` + peluncuran kembang api interaktif.*
8. **`emilwidlund/ASCII`** — [github.com/emilwidlund/ASCII](https://github.com/emilwidlund/ASCII) & **`humanbydefinition/p5js-edge-detection-ascii-renderer`** — [github.com/humanbydefinition/p5js-edge-detection-ascii-renderer](https://github.com/humanbydefinition/p5js-edge-detection-ascii-renderer)  
   *Implementasi GPU ASCII Effect di Three.js dan implementasi GLSL Sobel edge-detection terinspirasi Acerola.*
9. **Maxime Heckel — *Post-Processing Shaders as a Creative Medium*** — [blog.maximeheckel.com](https://blog.maximeheckel.com/posts/post-processing-as-a-creative-medium/) & **Acerola — *I Tried Turning Games Into Text***  
   *Fondasi teori UV grid quantization, dynamic 2D canvas glyph atlas, serta pipeline Difference of Gaussians (DoG) + directional Sobel.*
10. **MDN Web Docs — *Crisp Pixel Art Look* & *WebGL Best Practices*** — [developer.mozilla.org](https://developer.mozilla.org/en-US/docs/Games/Techniques/Crisp_pixel_art_look)  
    *Praktik terbaik `NearestFilter`, integer pixel scaling, dan optimasi WebGL pada monitor HiDPI.*
