# DialForge

A fast, offline-first **universal dynamic radial file converter** for Windows 10/11.

Select any file(s) on your **Desktop** or in **Windows File Explorer**, hold your custom hotkey, hover an action on the circular dial, and release to convert, compress, upscale, merge, or transcribe — 100% locally.

---

## Download & Install (Windows)

Download **`DialForge-Setup-1.0.1.exe`** from the [GitHub Releases](https://github.com/tyDURDEN1210/DialForge/releases/latest) page and run it.

- Creates Desktop and Start Menu shortcuts
- Runs quietly in your system tray
- **One-click Offline Engine Downloader** right inside Settings — install **FFmpeg**, **Whisper AI**, and **Real-ESRGAN** individually or all at once (no pre-installed tools required!)
- Automatic update popup on launch whenever a new GitHub Release is published — one click to download and upgrade in place
- Optional right-click Explorer context menu (`Convert with DialForge`) in Settings — no admin required

---

## Key Features

- **Tactile Retro Hardware UI**: Crisp charcoal ink borders, warm putty surfaces, hard offset shadows, rotary hub tick marks, and monospace typography across the entire app.
- **Hold-to-Open File-Anchored Dial**: Opens centered around your selected file on Desktop or File Explorer (including Windows 11 tabs) without stealing window focus. Release on an action to run immediately, or release on the center hub to dismiss.
- **Custom Hotkey Recorder**: Set any custom key combination (e.g., `Alt+Q`, `Ctrl+Shift+K`, `F8`, or 2-key modifier combos).
- **Dynamic Options by File Type & Selection Count**:
  - **Images**: Convert (`PNG`, `JPG`, `WEBP`, `AVIF`, `ICO`, `PDF`), 3-tier **Compress** (`Light` / `Balanced` / `Tiny`), **Upscale** (`2× AI`, `4× AI` via Real-ESRGAN or Lanczos+Sharpen, `2× Crisp`), Resize, Strip EXIF, Offline OCR → `.txt`, Multi-Image → PDF (with drag-to-reorder), Animated GIF, Long Vertical Strip.
  - **Audio & Video**: Convert, Compress (`<10 MB` Discord/WhatsApp video preset, `Balanced`, `HQ`, `64k` voice), Extract Audio, Normalize, Trim Silence, Palette-optimized GIF, Mute, Merge.
  - **Offline AI Transcription (Whisper ONNX)**: Transcribe **audio or video** files locally into `.txt`, `.srt` subtitles, or timestamped `.md`.
  - **PDF, Documents & Data**: Merge PDF (drag-to-reorder), Split Pages, Compress PDF, PDF → `PNG`/`JPG`/`Long Image` (native Windows renderer), Extract Text, PDF → `.DOCX`, OCR PDF, Markdown/HTML/DOCX/CSV/JSON/XLSX conversions, Mixed Combine-to-1-PDF.
  - **Archives**: Extract Here / To Folder, Create or Repack `ZIP` / `TAR.GZ`, Peek Contents.
- **Smart Result Toast**: Shows exact before/after size savings (`-84%`) with one-click **Open**, **Show in Folder**, **Copy**, and **Undo** (moves outputs to Recycle Bin).

---

## Development

```powershell
npm install
npm run build
npm start
```

### Build Windows Installer
```powershell
npm run dist:win
```
Installer output: `release/DialForge-Setup-1.0.1.exe`

### Run Automated Engine Verification
```powershell
npm run verify:engines
```
