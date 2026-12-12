# AI Vision Assistant

Smart Object Recognition, OCR Book Reading, Hazard Awareness, and Voice Assistance for the Visually Impaired.

> **Experimental Prototype Notice:** AI Vision Assistant is an experimental assistive-technology prototype. It is **not** a medical device or a replacement for a white cane, guide dog, orientation and mobility training, or human assistance. It never guarantees accurate hazard detection or safe navigation.

---

## 1. Running the Application Locally

### Prerequisites
- **Node.js** `>= 22`
- **npm** `>= 10`
- Optional: `GEMINI_API_KEY` environment variable in `.env` (server-side only) to enable experimental cloud staircase and hazard recognition.

### Install and Start
```bash
npm install
npm run dev
```
The full-stack Express + Vite server listens on `http://0.0.0.0:3000`.

### Production Build & Start
```bash
npm run build
NODE_ENV=production npm start
```

---

## 2. Testing on an Android Smartphone

1. **HTTPS Requirement for Camera Access:** Modern Android browsers (Chrome for Android) block `navigator.mediaDevices.getUserMedia()` on insecure `http://` LAN origins (except `localhost`).
   - Open the deployed HTTPS preview URL on Chrome for Android, **or**
   - Connect your Android phone via USB debugging and forward port `3000` (`adb reverse tcp:3000 tcp:3000`), then open `http://localhost:3000` on Chrome for Android.
2. **Install as a PWA:** Tap **Install App** in the top navigation bar (or Chrome menu -> *Add to Home screen* / *Install app*) to launch in standalone mode.
3. **Rear Camera:** On **Start Monitoring** or **Manual Capture**, the app requests rear-facing camera video (`facingMode: { ideal: "environment" }`).

---

## 3. Required Permissions

- **Camera (`camera`):** Required by the browser `MediaDevices` API to capture live video frames for on-device object detection, OCR, and optional consented hazard checks.
- **Audio / Speech Playback:** Uses the browser Web Speech API (`window.speechSynthesis`). On Android Chrome, the first spoken utterance must follow a user tap (such as tapping **Start Monitoring**, **Manual Capture**, or **Test Voice Output**).

---

## 4. AI Model Configuration

### On-Device Object Recognition (`@tensorflow/tfjs` + `@tensorflow-models/coco-ssd`)
- Uses `lite_mobilenet_v2` for real-time inference on Android Chrome and desktop browsers.
- Detects supported everyday classes (`person`, `chair`, `dining table`, `bottle`, `book`, `cell phone`, `backpack`, `handbag`, `car`, `bicycle`, `bus`, and other COCO classes).
- Spatial direction is computed from bounding-box horizontal center (`left`, `center`, `right`).
- People counts are announced without guessing names, identity, age, or emotions.

### Approximate Distance Estimation
- Disabled by default until the user confirms camera calibration in **Settings** (Horizontal FOV & focal length in pixels).
- Uses pinhole camera geometry (`D = (realHeight * focalLengthPx) / bboxHeightPx`) **only** for classes with canonical physical heights (`person`, `chair`, `bottle`, `car`, `bus`, `bicycle`, `dining table`, `backpack`).
- All other classes and uncalibrated cameras display **Distance unavailable**.

### Experimental Cloud Staircase & Hazard Detection (`gemini-4-hydrogen`)
- Ordinary COCO-SSD cannot reliably detect stairs or curbs.
- When enabled in **Settings** *and* explicit **Cloud Image Analysis Consent** is checked, single manually triggered frames are sent to the Express backend (`/api/analyze-hazards`), which calls `@google/genai` using server-side `process.env.GEMINI_API_KEY`.
- Continuous video streams are never sent to the cloud.

---

## 5. OCR & Speech Configuration

- **OCR Engine:** On-device `tesseract.js` (`eng`, `spa`, `fra`, `deu`, `hin`, `tam`). Open **Read Text** to capture a camera frame (or load a document image file), extract printed text, and play/pause/resume/stop/repeat speech.
- **Speech Engine:** Web Speech API (`SpeechSynthesisUtterance`) with configurable voice selection, speech speed (`0.6x`–`1.6x`), volume, duplicate suppression, announcement cooldowns, and hazard interruption priority.

---

## 6. ESP32-CAM Smart Glasses Integration

### Target Hardware Architecture
- AI-Thinker **ESP32-CAM** with **GC2145** (320 × 240) / **OV2640** camera module
- **3.7V 2000mAh** rechargeable Li-ion battery + **TP4056** charging protection module
- **MT3608** 5V boost converter + physical **ON/OFF** switch mounted on a spectacle frame
- Android smartphone handling AI processing, OCR, and spoken audio output

### Configured ESP32-CAM Endpoints
- **Camera address:** `http://10.202.59.116` (editable in Dashboard and Settings)
- **Live stream (MJPEG):** `http://10.202.59.116:81/stream`
- **Snapshot endpoint (COCO-SSD & OCR):** `http://10.202.59.116/capture`

### HTTPS Mixed-Content, CORS & Local Testing
- A browser running an **HTTPS** web app cannot directly fetch a plain **HTTP** ESP32-CAM endpoint (`http://10.202.59.116`) due to browser mixed-content and Private Network Access security policies, and the ESP32 camera is never exposed publicly.
- **How to test your physical ESP32-CAM locally:**
  1. Connect your laptop (or local host) to the same Wi-Fi network as `http://10.202.59.116`.
  2. Run `npm install && npm run dev` locally and open `http://localhost:3000`.
  3. Select **ESP32-CAM**, verify the IP address (`http://10.202.59.116`), and click **Connect**.
  4. The app attempts direct browser connection first and automatically uses the strictly local-only server bridge (`/api/local-esp32/snapshot` and `/api/local-esp32/stream`, which return `403 Forbidden` outside local private-network execution) if your ESP32 firmware omits CORS headers.

---

## 7. Known Limitations & Development Status

### Implemented Now
- Modular camera adapter architecture (`PhoneCameraAdapter` and `Esp32CamAdapter`).
- Functional Phone Camera and ESP32-CAM (GC2145 320×240 `:81/stream` + `/capture`) monitoring, bounding-box overlay, manual capture, and clean teardown.
- Real TensorFlow.js COCO-SSD object & person detection, direction mapping, and real-time voice announcement cooldowns.
- Calibrated pinhole approximate distance module with honest "Distance unavailable" fallback.
- Real Tesseract.js OCR book/document reader using camera or ESP32 `/capture` snapshots with Play/Pause/Resume/Stop/Repeat voice controls.
- Local-only detection history (`localStorage`, no image storage) and comprehensive Settings.
- Server-proxied experimental Gemini staircase & hazard scan with explicit user consent.
- Installable PWA manifest, service worker, and offline banner.

### Requires Further Hardware / Field Development
- Native Android wrapper (or local HTTPS gateway) to bypass browser HTTPS-to-HTTP mixed-content blocks when accessing the ESP32-CAM outdoors from a hosted HTTPS URL without running a local server.
- Physical camera lens calibration per smartphone or GC2145 lens before relying on approximate metric distance readouts.
