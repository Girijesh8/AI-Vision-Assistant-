import {deriveEsp32Endpoints} from '../utils/esp32Validator';
import type {
  CameraConnectionStatus,
  CameraSourceType,
  Esp32Settings,
} from '../types/vision';

export interface CameraFrameResult {
  width: number;
  height: number;
  canvas: HTMLCanvasElement;
}

export interface CameraSourceError {
  message: string;
  code:
    | 'PERMISSION_DENIED'
    | 'NO_CAMERA'
    | 'UNSUPPORTED'
    | 'IN_USE'
    | 'MIXED_CONTENT'
    | 'TIMEOUT'
    | 'NETWORK_OR_CORS'
    | 'INVALID_URL'
    | 'UNKNOWN';
}

export interface CameraAdapter {
  readonly type: CameraSourceType;
  start(): Promise<void>;
  stop(): void;
  captureFrame(targetCanvas: HTMLCanvasElement): Promise<CameraFrameResult | null>;
}

/**
 * Phone Camera Adapter using MediaDevices API, preferring rear camera on Android.
 */
export class PhoneCameraAdapter implements CameraAdapter {
  readonly type: CameraSourceType = 'phone';
  private stream: MediaStream | null = null;
  private videoEl: HTMLVideoElement | null = null;

  attachVideoElement(el: HTMLVideoElement | null) {
    this.videoEl = el;
    if (this.videoEl && this.stream) {
      this.videoEl.srcObject = this.stream;
    }
  }

  async start(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      const err: CameraSourceError = {
        code: 'UNSUPPORTED',
        message: 'Camera access is not supported in this browser or requires a secure HTTPS context.',
      };
      throw err;
    }

    this.stop();

    const preferredConstraints: MediaStreamConstraints = {
      audio: false,
      video: {
        facingMode: {ideal: 'environment'},
        width: {ideal: 1280},
        height: {ideal: 720},
      },
    };

    try {
      this.stream = await navigator.mediaDevices.getUserMedia(preferredConstraints);
    } catch (firstErr) {
      if (firstErr instanceof DOMException && firstErr.name === 'OverconstrainedError') {
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({audio: false, video: true});
        } catch (fallbackErr) {
          throw this.mapMediaError(fallbackErr);
        }
      } else {
        throw this.mapMediaError(firstErr);
      }
    }

    if (this.videoEl && this.stream) {
      this.videoEl.srcObject = this.stream;
      this.videoEl.playsInline = true;
      this.videoEl.muted = true;
      try {
        await this.videoEl.play();
      } catch {
        // Video element plays once metadata arrives
      }
    }
  }

  private mapMediaError(error: unknown): CameraSourceError {
    if (error instanceof DOMException) {
      if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
        return {
          code: 'PERMISSION_DENIED',
          message:
            'Camera permission was denied. Allow camera access in your browser site settings and try again.',
        };
      }
      if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
        return {
          code: 'NO_CAMERA',
          message: 'No usable camera hardware was detected on this device.',
        };
      }
      if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
        return {
          code: 'IN_USE',
          message: 'The camera is currently in use by another application.',
        };
      }
    }
    return {
      code: 'UNKNOWN',
      message: error instanceof Error ? error.message : 'Unable to start device camera.',
    };
  }

  stop(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }

  hasActiveFrames(): boolean {
    return Boolean(
      this.videoEl &&
        this.stream &&
        this.videoEl.readyState >= 2 &&
        this.videoEl.videoWidth > 0 &&
        this.videoEl.videoHeight > 0
    );
  }

  async captureFrame(targetCanvas: HTMLCanvasElement): Promise<CameraFrameResult | null> {
    if (!this.videoEl || !this.hasActiveFrames()) {
      return null;
    }
    const width = this.videoEl.videoWidth;
    const height = this.videoEl.videoHeight;
    if (width === 0 || height === 0) return null;

    targetCanvas.width = width;
    targetCanvas.height = height;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(this.videoEl, 0, 0, width, height);
    return {width, height, canvas: targetCanvas};
  }
}

export interface Esp32TestResult {
  ok: boolean;
  latencyMs: number | null;
  message: string;
  code?: CameraSourceError['code'];
  connectionMode?: 'direct' | 'local-bridge';
  bitmap?: ImageBitmap;
}

/**
 * ESP32-CAM Adapter supporting GC2145 (320x240) MJPEG stream (:81/stream) and JPEG snapshots (/capture).
 * Strictly fetches real camera responses; never simulates success or fake frames.
 */
export class Esp32CamAdapter implements CameraAdapter {
  readonly type: CameraSourceType = 'esp32';
  private settings: Esp32Settings;
  private localBridgeAllowed = false;
  private connected = false;
  private connectionMode: 'direct' | 'local-bridge' = 'direct';
  private lastBitmap: ImageBitmap | null = null;

  constructor(settings: Esp32Settings) {
    this.settings = settings;
  }

  configure(settings: Esp32Settings, localBridgeAllowed: boolean) {
    this.settings = settings;
    this.localBridgeAllowed = localBridgeAllowed;
  }

  getConnectionMode(): 'direct' | 'local-bridge' {
    return this.connectionMode;
  }

  getActiveStreamSrc(): string {
    if (!this.connected) return '';
    const streamUrl = this.settings.streamUrl.trim();
    if (!streamUrl) return '';
    if (this.connectionMode === 'local-bridge' && this.localBridgeAllowed) {
      return `/api/local-esp32/stream?url=${encodeURIComponent(streamUrl)}`;
    }
    return streamUrl;
  }

  private async fetchSnapshotDirect(
    snapshotUrl: string,
    timeoutMs: number
  ): Promise<Esp32TestResult> {
    const started = performance.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const separator = snapshotUrl.includes('?') ? '&' : '?';
      const cacheBusted = `${snapshotUrl}${separator}_ts=${Date.now()}`;
      const response = await fetch(cacheBusted, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          ok: false,
          latencyMs: null,
          code: 'NETWORK_OR_CORS',
          message: `ESP32-CAM returned HTTP ${response.status} ${response.statusText}.`,
        };
      }

      const blob = await response.blob();
      if (!blob.type.startsWith('image/') && blob.size === 0) {
        return {
          ok: false,
          latencyMs: null,
          code: 'NETWORK_OR_CORS',
          message: 'Snapshot endpoint responded without a valid JPEG frame.',
        };
      }

      const bitmap = await createImageBitmap(blob);
      const latencyMs = Math.round(performance.now() - started);
      return {
        ok: true,
        latencyMs,
        connectionMode: 'direct',
        message: `Connected directly · ${bitmap.width}×${bitmap.height} snapshot in ${latencyMs} ms.`,
        bitmap,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return {
          ok: false,
          latencyMs: null,
          code: 'TIMEOUT',
          message: `ESP32-CAM timed out after ${timeoutMs} ms. Check power and Wi-Fi IP (${snapshotUrl}).`,
        };
      }
      return {
        ok: false,
        latencyMs: null,
        code: 'NETWORK_OR_CORS',
        message:
          'Direct browser fetch blocked by CORS, Private Network Access, or unreachable LAN IP.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  }

  private async fetchSnapshotViaLocalBridge(
    snapshotUrl: string,
    timeoutMs: number
  ): Promise<Esp32TestResult> {
    const started = performance.now();
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs + 500);

    try {
      const bridgeUrl = `/api/local-esp32/snapshot?url=${encodeURIComponent(
        snapshotUrl
      )}&timeoutMs=${timeoutMs}&_ts=${Date.now()}`;
      const response = await fetch(bridgeUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorText = `Local bridge error (${response.status}).`;
        try {
          const payload = (await response.json()) as {error?: string};
          if (payload.error) errorText = payload.error;
        } catch {
          // keep fallback text
        }
        return {
          ok: false,
          latencyMs: null,
          code: response.status === 504 ? 'TIMEOUT' : 'NETWORK_OR_CORS',
          message: errorText,
        };
      }

      const blob = await response.blob();
      const bitmap = await createImageBitmap(blob);
      const latencyMs = Math.round(performance.now() - started);
      return {
        ok: true,
        latencyMs,
        connectionMode: 'local-bridge',
        message: `Connected via local server bridge · ${bitmap.width}×${bitmap.height} snapshot in ${latencyMs} ms.`,
        bitmap,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return {
          ok: false,
          latencyMs: null,
          code: 'TIMEOUT',
          message: `Connection timed out after ${timeoutMs} ms. Verify ESP32-CAM is powered on and reachable on this Wi-Fi network.`,
        };
      }
      return {
        ok: false,
        latencyMs: null,
        code: 'NETWORK_OR_CORS',
        message: 'Failed to reach ESP32-CAM via local development bridge.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  }

  async testConnection(): Promise<Esp32TestResult> {
    const derived = deriveEsp32Endpoints(this.settings.cameraAddress);
    if (!derived.valid) {
      return {
        ok: false,
        latencyMs: null,
        code: 'INVALID_URL',
        message: derived.errorMessage || 'Invalid ESP32-CAM IP address.',
      };
    }

    const snapshotUrl = this.settings.snapshotUrl.trim() || derived.snapshotUrl;

    if (derived.isMixedContentRisk) {
      return {
        ok: false,
        latencyMs: null,
        code: 'MIXED_CONTENT',
        message:
          `Mixed-content blocked: this page is served over HTTPS, so the browser cannot connect directly to HTTP (${snapshotUrl}). Run the app locally (npm run dev at http://localhost:3000) on the same Wi-Fi network as your ESP32-CAM.`,
      };
    }

    const directResult = await this.fetchSnapshotDirect(
      snapshotUrl,
      this.settings.timeoutMs
    );
    if (directResult.ok) {
      return directResult;
    }

    // If direct browser fetch failed due to CORS/PNA and we are running locally, use local-only bridge
    if (
      directResult.code === 'NETWORK_OR_CORS' &&
      this.localBridgeAllowed &&
      this.settings.useLocalProxyWhenNeeded
    ) {
      return this.fetchSnapshotViaLocalBridge(snapshotUrl, this.settings.timeoutMs);
    }

    return directResult;
  }

  async start(): Promise<void> {
    const result = await this.testConnection();
    if (!result.ok) {
      this.connected = false;
      const err: CameraSourceError = {
        code: result.code || 'NETWORK_OR_CORS',
        message: result.message,
      };
      throw err;
    }
    if (result.bitmap) {
      this.lastBitmap?.close();
      this.lastBitmap = result.bitmap;
    }
    this.connectionMode = result.connectionMode || 'direct';
    this.connected = true;
  }

  stop(): void {
    this.connected = false;
    this.lastBitmap?.close();
    this.lastBitmap = null;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async captureFrame(targetCanvas: HTMLCanvasElement): Promise<CameraFrameResult | null> {
    if (!this.connected) return null;

    const derived = deriveEsp32Endpoints(this.settings.cameraAddress);
    const snapshotUrl = this.settings.snapshotUrl.trim() || derived.snapshotUrl;
    if (!snapshotUrl) return null;

    let result: Esp32TestResult;
    if (this.connectionMode === 'local-bridge' && this.localBridgeAllowed) {
      result = await this.fetchSnapshotViaLocalBridge(
        snapshotUrl,
        this.settings.timeoutMs
      );
    } else {
      result = await this.fetchSnapshotDirect(snapshotUrl, this.settings.timeoutMs);
      if (
        !result.ok &&
        result.code === 'NETWORK_OR_CORS' &&
        this.localBridgeAllowed &&
        this.settings.useLocalProxyWhenNeeded
      ) {
        result = await this.fetchSnapshotViaLocalBridge(
          snapshotUrl,
          this.settings.timeoutMs
        );
        if (result.ok) {
          this.connectionMode = 'local-bridge';
        }
      }
    }

    if (!result.ok || !result.bitmap) {
      return null;
    }

    this.lastBitmap?.close();
    this.lastBitmap = result.bitmap;

    const width = result.bitmap.width;
    const height = result.bitmap.height;
    targetCanvas.width = width;
    targetCanvas.height = height;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(result.bitmap, 0, 0, width, height);
    return {width, height, canvas: targetCanvas};
  }
}

export function formatCameraStatusLabel(
  status: CameraConnectionStatus,
  source: CameraSourceType
): string {
  const sourceLabel = source === 'phone' ? 'Phone Camera' : 'ESP32-CAM';
  switch (status) {
    case 'connected':
      return `${sourceLabel} connected`;
    case 'connecting':
      return `Connecting ${sourceLabel}`;
    case 'error':
      return `${sourceLabel} error`;
    case 'disconnected':
    default:
      return `${sourceLabel} disconnected`;
  }
}
