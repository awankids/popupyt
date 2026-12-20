# YT Float & AdBlock (Chrome Extension — Vanilla JS, Manifest V3)

Chrome Extension khusus YouTube tanpa build step (**pure Vanilla JS**, Manifest V3) dengan popup video *frameless*, adblock 3 lapis, Spatial Audio 3D ala Dolby, Document PiP, animasi **Motion**, serta **Admin Panel** untuk manajemen Trial & Feature Flags Pro.

## Fitur Utama

1. **Double-Click Video → Popup Frameless + Blur Backdrop (`0%–100%`)**
   - Klik 2× thumbnail/judul video YouTube & Shorts (atau tahan `Alt + Klik`) untuk memutar langsung di popup tanpa meninggalkan halaman.
   - Menggunakan player Watch YouTube asli dalam mode *frameless* (bebas Error 152-4 / Error 150-153, tetap mendukung kontrol pause, volume, timeline, kualitas HD, dan subtitle).
   - **Auto-Hide Header (True Frameless)**: Bar atas otomatis menghilang saat kursor keluar dan muncul halus saat diarahkan ke tepi atas.
   - **Slider Blur Backdrop (`0%–100%`)**: Mengatur intensitas blur & gelap backdrop sementara video tetap 100% jernih; klik di backdrop langsung menutup popup, roda mouse tetap bisa men-scroll halaman di belakangnya.
   - **Ingat Posisi & Ukuran + Snap Sudut (`↖ ↗ ◎ ↙ ↘`) + Preset Ukuran (`S / M / L`)**.
   - **Animasi Transisi Motion (`motion.dev`)**: Transisi *spring* halus untuk buka/tutup popup, popover menu, header auto-hide, dan snap posisi dengan pilihan gaya (`Spring`, `Smooth`, `Snappy`, `Off`).

2. **AdBlock YouTube (3 Lapis)**
   - Network blocking via `declarativeNetRequest` (`rules/adblock_rules.json`).
   - Pembersih payload iklan player (`MAIN` world di `document_start`).
   - CSS cosmetic filter & auto-skip/mute fallback.

3. **Kontrol Media Pro & Spatial Audio 3D (Dolby-Style)**
   - **Spatial Audio 3D (`Web Audio API` HRTF + Mid/Side Virtual Surround + Procedural Cinema Room Reverb + 3-Band EQ)**: 6 preset (`Off`, `Cinema`, `Music`, `Voice`, `Gaming 3D`, `8D Orbit 360°`) + slider kedalaman (`10%–100%`).
   - **Volume Booster hingga 300%** dengan *DynamicsCompressor* anti-clipping.
   - **Speed Control hingga `4.0×`** (`0.25× – 4.0×`).
   - **Screenshot Frame Bersih 1-Klik (`📷`)**: Resolusi asli tanpa UI YouTube, otomatis salin ke clipboard (`Shift + Klik` untuk langsung unduh PNG).

4. **Mini Video & Frameless Document PiP**
   - **Document PiP Frameless (`Always-on-Top`)**: Memindahkan player secara utuh (*zero-reload*, subtitle & kontrol tetap aktif) ke jendela mengambang di atas semua aplikasi meski Chrome di-minimize, dilengkapi tombol `-10d/+10d`, `Speed`, `Spatial 3D`, `Booster`, `Screenshot`, dan menu penempatan layar (`S/M/L` + `↖ ↗ ◎ ↙ ↘`).
   - **Auto Mini-Video saat Browser di-Minimize** & **Auto-PiP saat Pindah Tab**.

5. **Admin Panel Lokal (`admin/admin.html`)**
   - Kelola **Enable / Disable Pro Version**, ubah paket aktif (`Free` / `Trial` / `Pro`), atur durasi & timer **Trial** (termasuk mode tes 1 menit & simulasi expired), atur **Matriks Fitur Pro (10 fitur)** secara real-time, serta kunci PIN opsional.

## Cara Instalasi (Load Unpacked di Chrome)

1. Clone atau unduh repository ini.
2. Buka Chrome → akses `chrome://extensions/`.
3. Aktifkan **Developer mode** (pojok kanan atas).
4. Klik **Load unpacked** lalu pilih folder proyek ini *(tidak perlu `npm install` karena bundle lokal `lib/motion.js` sudah disertakan)*.
5. Buka [YouTube](https://www.youtube.com/) dan refresh halaman.

## Shortcut Keyboard

- **`2× Klik`** pada thumbnail/judul video → Buka video di popup.
- **`Alt + Klik`** → Buka popup instan tanpa jeda.
- **`Spasi` / `K`** → Play / Pause saat popup aktif.
- **`M`** → Mute / Unmute; **`←` / `→`** → Mundur / maju 5 detik.
- **`[` / `]` / `\`** → Kurangi / tambah kecepatan `±0.25×` / reset `1×`.
- **`Alt + D`** → Ganti preset **Spatial Audio 3D**.
- **`Alt + S`** → **Screenshot 1-Klik** (`Alt + Shift + S` untuk unduh PNG).
- **`Alt + P`** → Aktifkan **Document PiP Frameless (Always-on-Top)**.
- **`Alt + Shift + P`** → Buka jendela Mini Pop-out.
- **`Esc`** atau **Klik Backdrop** → Tutup popup.
