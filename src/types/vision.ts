export type CameraSourceType = 'phone' | 'esp32';

export type CameraConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export type ModelLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export type DirectionZone = 'left' | 'center' | 'right';

export type ActiveScreen = 'monitor' | 'ocr' | 'history' | 'settings' | 'hardware';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DistanceEstimate {
  available: boolean;
  meters: number | null;
  label: string;
  isApproximate: true;
  referenceUsed?: string;
}

export interface DetectedObject {
  id: string;
  label: string;
  score: number;
  bbox: BoundingBox;
  direction: DirectionZone;
  distance: DistanceEstimate;
  isHazardCategory: boolean;
}

export interface ExperimentalHazard {
  type: 'staircase' | 'step' | 'obstacle' | 'vehicle' | 'drop_off' | 'other';
  label: string;
  direction: DirectionZone;
  confidence: 'low' | 'medium' | 'high';
  cautionNote: string;
}

export interface ExperimentalHazardResponse {
  experimental: true;
  source: 'cloud-gemini';
  analyzedAt: string;
  hazards: ExperimentalHazard[];
  sceneSummary: string;
}

export interface DetectionHistoryEntry {
  id: string;
  timestamp: string;
  objectLabel: string;
  confidence: number | null;
  direction: DirectionZone;
  distanceText: string;
  spokenAnnouncement: string;
  source: 'local-coco-ssd' | 'cloud-experimental-hazard';
  isExperimental?: boolean;
}

export interface DistanceCalibrationSettings {
  calibrated: boolean;
  horizontalFovDegrees: number;
  focalLengthPx: number;
  referenceFrameWidthPx: number;
  enableApproximateEstimation: boolean;
}

export interface Esp32Settings {
  cameraAddress: string;
  streamUrl: string;
  snapshotUrl: string;
  timeoutMs: number;
  useLocalProxyWhenNeeded: boolean;
}

export interface AppSettings {
  cameraSource: CameraSourceType;
  esp32: Esp32Settings;
  confidenceThreshold: number;
  monitoringIntervalMs: number;
  announcementCooldownMs: number;
  voiceEnabled: boolean;
  selectedVoiceUri: string;
  speechRate: number;
  speechVolume: number;
  ocrLanguage: string;
  distanceCalibration: DistanceCalibrationSettings;
  experimentalHazardEnabled: boolean;
  cloudAnalysisConsented: boolean;
}

export type SpeechStatus = 'idle' | 'speaking' | 'paused' | 'muted' | 'unsupported' | 'blocked';
