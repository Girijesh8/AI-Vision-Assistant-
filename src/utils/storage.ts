import type {AppSettings, DetectionHistoryEntry} from '../types/vision';
import {deriveEsp32Endpoints} from './esp32Validator';

const SETTINGS_KEY = 'ai_vision_assistant_settings_v1';
const HISTORY_KEY = 'ai_vision_assistant_history_v1';
const MAX_HISTORY_ITEMS = 120;

export const DEFAULT_ESP32_ADDRESS = 'http://10.202.59.116';

export const DEFAULT_SETTINGS: AppSettings = {
  cameraSource: 'phone',
  esp32: {
    cameraAddress: DEFAULT_ESP32_ADDRESS,
    streamUrl: `${DEFAULT_ESP32_ADDRESS}:81/stream`,
    snapshotUrl: `${DEFAULT_ESP32_ADDRESS}/capture`,
    timeoutMs: 4500,
    useLocalProxyWhenNeeded: true,
  },
  confidenceThreshold: 0.55,
  monitoringIntervalMs: 1200,
  announcementCooldownMs: 4500,
  voiceEnabled: true,
  selectedVoiceUri: '',
  speechRate: 1.0,
  speechVolume: 0.9,
  ocrLanguage: 'eng',
  distanceCalibration: {
    calibrated: false,
    horizontalFovDegrees: 65,
    focalLengthPx: 503,
    referenceFrameWidthPx: 640,
    enableApproximateEstimation: false,
  },
  experimentalHazardEnabled: false,
  cloudAnalysisConsented: false,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings> & {
      esp32?: Partial<AppSettings['esp32']> & {endpointUrl?: string};
    };

    const legacyUrl = parsed.esp32?.endpointUrl;
    const rawAddress =
      parsed.esp32?.cameraAddress ||
      (legacyUrl && legacyUrl !== 'http://192.168.4.1/capture'
        ? legacyUrl
        : DEFAULT_ESP32_ADDRESS);

    const derived = deriveEsp32Endpoints(rawAddress);
    const esp32: AppSettings['esp32'] = {
      cameraAddress: derived.valid ? derived.cameraAddress : DEFAULT_ESP32_ADDRESS,
      streamUrl:
        parsed.esp32?.streamUrl ||
        (derived.valid ? derived.streamUrl : DEFAULT_SETTINGS.esp32.streamUrl),
      snapshotUrl:
        parsed.esp32?.snapshotUrl ||
        (derived.valid ? derived.snapshotUrl : DEFAULT_SETTINGS.esp32.snapshotUrl),
      timeoutMs: parsed.esp32?.timeoutMs ?? DEFAULT_SETTINGS.esp32.timeoutMs,
      useLocalProxyWhenNeeded:
        parsed.esp32?.useLocalProxyWhenNeeded ??
        DEFAULT_SETTINGS.esp32.useLocalProxyWhenNeeded,
    };

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      esp32,
      distanceCalibration: {
        ...DEFAULT_SETTINGS.distanceCalibration,
        ...(parsed.distanceCalibration || {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors in restricted storage environments
  }
}

export function loadHistory(): DetectionHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as DetectionHistoryEntry[];
  } catch {
    return [];
  }
}

export function saveHistory(entries: DetectionHistoryEntry[]): void {
  try {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ITEMS))
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearHistoryStorage(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}
