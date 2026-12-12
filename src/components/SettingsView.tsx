import {ArrowLeft, CheckCircle2, Cpu, Info, ShieldAlert, Wifi} from 'lucide-react';
import {useState} from 'react';
import {SUPPORTED_OCR_LANGUAGES} from '../services/ocrEngine';
import type {AppSettings, CameraConnectionStatus, CameraSourceType} from '../types/vision';
import {computeFocalLengthFromFov} from '../utils/distanceEstimator';
import {deriveEsp32Endpoints} from '../utils/esp32Validator';

interface SettingsViewProps {
  settings: AppSettings;
  availableVoices: SpeechSynthesisVoice[];
  cameraStatus: CameraConnectionStatus;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onSelectCameraSource: (source: CameraSourceType) => void;
  onEsp32Connect: () => Promise<void>;
  onEsp32Disconnect: () => void;
  onEsp32TestConnection: () => Promise<{ok: boolean; message: string}>;
  onTestVoice: () => void;
  onBack: () => void;
}

export function SettingsView({
  settings,
  availableVoices,
  cameraStatus,
  onUpdateSettings,
  onSelectCameraSource,
  onEsp32Connect,
  onEsp32Disconnect,
  onEsp32TestConnection,
  onTestVoice,
  onBack,
}: SettingsViewProps) {
  const [testResult, setTestResult] = useState<{ok: boolean; message: string} | null>(
    null
  );
  const [testingEsp32, setTestingEsp32] = useState(false);

  const espValidation = deriveEsp32Endpoints(settings.esp32.cameraAddress);

  const handleTestEsp32 = async () => {
    setTestingEsp32(true);
    setTestResult(null);
    try {
      const res = await onEsp32TestConnection();
      setTestResult(res);
    } finally {
      setTestingEsp32(false);
    }
  };

  const handleAddressUpdate = (rawAddress: string) => {
    const derived = deriveEsp32Endpoints(rawAddress);
    onUpdateSettings({
      esp32: {
        ...settings.esp32,
        cameraAddress: rawAddress,
        streamUrl: derived.valid ? derived.streamUrl : settings.esp32.streamUrl,
        snapshotUrl: derived.valid ? derived.snapshotUrl : settings.esp32.snapshotUrl,
      },
    });
  };

  const handleFovChange = (fov: number) => {
    const safeFov = Math.min(140, Math.max(20, fov || 65));
    const focalLengthPx = Math.round(
      computeFocalLengthFromFov(
        settings.distanceCalibration.referenceFrameWidthPx || 640,
        safeFov
      )
    );
    onUpdateSettings({
      distanceCalibration: {
        ...settings.distanceCalibration,
        horizontalFovDegrees: safeFov,
        focalLengthPx,
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E335A] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Monitor dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#243B6B] bg-[#0E1C36] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Settings &amp; Calibration
            </h1>
            <p className="text-xs text-slate-300">
              Camera sources, voice output, OCR language, and experimental modules
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Camera Source & ESP32-CAM */}
        <section className="space-y-4 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Wifi className="h-5 w-5 text-blue-300" aria-hidden="true" />
            <h2>Camera Source &amp; ESP32-CAM (GC2145 320×240)</h2>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#081226] p-1">
            <button
              type="button"
              onClick={() => onSelectCameraSource('phone')}
              className={`min-h-[44px] rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                settings.cameraSource === 'phone'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Phone Camera
            </button>
            <button
              type="button"
              onClick={() => onSelectCameraSource('esp32')}
              className={`min-h-[44px] rounded-md px-3 py-2 text-sm font-semibold transition-colors ${
                settings.cameraSource === 'esp32'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              ESP32-CAM
            </button>
          </div>

          <div className="space-y-3 border-t border-[#1E335A] pt-4">
            <div>
              <label
                htmlFor="esp32-address"
                className="block text-sm font-medium text-slate-200"
              >
                ESP32-CAM IP Address
              </label>
              <input
                id="esp32-address"
                type="text"
                value={settings.esp32.cameraAddress}
                onChange={(e) => handleAddressUpdate(e.target.value)}
                placeholder="http://10.202.59.116"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-sm text-white focus:border-blue-400 focus:outline-none"
              />
              {espValidation.advisoryMessage && (
                <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-amber-200">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                  <span>{espValidation.advisoryMessage}</span>
                </p>
              )}
              {!espValidation.valid && espValidation.errorMessage && (
                <p className="mt-2 text-xs text-red-300">{espValidation.errorMessage}</p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="esp32-stream-url"
                  className="block text-xs font-medium text-slate-300"
                >
                  Live Stream URL
                </label>
                <input
                  id="esp32-stream-url"
                  type="url"
                  value={settings.esp32.streamUrl}
                  onChange={(e) =>
                    onUpdateSettings({
                      esp32: {...settings.esp32, streamUrl: e.target.value},
                    })
                  }
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-xs text-blue-100 focus:border-blue-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="esp32-snapshot-url"
                  className="block text-xs font-medium text-slate-300"
                >
                  Snapshot Endpoint (AI &amp; OCR)
                </label>
                <input
                  id="esp32-snapshot-url"
                  type="url"
                  value={settings.esp32.snapshotUrl}
                  onChange={(e) =>
                    onUpdateSettings({
                      esp32: {...settings.esp32, snapshotUrl: e.target.value},
                    })
                  }
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-xs text-blue-100 focus:border-blue-400 focus:outline-none"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-[#243B6B] bg-[#081226] p-3 text-xs leading-relaxed text-slate-200">
              <input
                type="checkbox"
                checked={settings.esp32.useLocalProxyWhenNeeded}
                onChange={(e) =>
                  onUpdateSettings({
                    esp32: {
                      ...settings.esp32,
                      useLocalProxyWhenNeeded: e.target.checked,
                    },
                  })
                }
                className="mt-0.5 h-4 w-4 shrink-0 rounded accent-blue-500"
              />
              <span>
                Use local-only server bridge when running on <code className="font-mono">localhost</code> if ESP32 firmware lacks CORS headers (never active on public deployments).
              </span>
            </label>

            <div>
              <label
                htmlFor="esp32-timeout"
                className="flex items-center justify-between text-sm font-medium text-slate-200"
              >
                <span>Request Timeout</span>
                <span className="font-mono tabular-nums text-blue-300">
                  {settings.esp32.timeoutMs} ms
                </span>
              </label>
              <input
                id="esp32-timeout"
                type="range"
                min={1500}
                max={10000}
                step={500}
                value={settings.esp32.timeoutMs}
                onChange={(e) =>
                  onUpdateSettings({
                    esp32: {...settings.esp32, timeoutMs: Number(e.target.value)},
                  })
                }
                className="mt-2 w-full accent-blue-500"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleTestEsp32()}
                disabled={testingEsp32}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#243B6B] bg-[#081226] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15284D] disabled:opacity-50 whitespace-nowrap"
              >
                {testingEsp32 ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                onClick={() => void onEsp32Connect()}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
              >
                Connect
              </button>
              <button
                type="button"
                onClick={onEsp32Disconnect}
                disabled={settings.cameraSource === 'esp32' && cameraStatus === 'disconnected'}
                className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#243B6B] bg-[#081226] px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-[#15284D] disabled:opacity-40 whitespace-nowrap"
              >
                Disconnect
              </button>
            </div>

            {testResult && (
              <div
                role="status"
                className={`rounded-lg border p-3 text-xs leading-relaxed ${
                  testResult.ok
                    ? 'border-emerald-400/40 bg-emerald-950/40 text-emerald-100'
                    : 'border-amber-400/40 bg-amber-950/50 text-amber-100'
                }`}
              >
                {testResult.message}
              </div>
            )}
          </div>
        </section>

        {/* Recognition & Monitoring */}
        <section className="space-y-4 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Cpu className="h-5 w-5 text-blue-300" aria-hidden="true" />
            <h2>Detection &amp; Monitoring</h2>
          </div>

          <div>
            <label
              htmlFor="confidence-threshold"
              className="flex items-center justify-between text-sm font-medium text-slate-200"
            >
              <span>Detection Confidence Threshold</span>
              <span className="font-mono tabular-nums text-blue-300">
                {Math.round(settings.confidenceThreshold * 100)}%
              </span>
            </label>
            <input
              id="confidence-threshold"
              type="range"
              min={0.3}
              max={0.9}
              step={0.05}
              value={settings.confidenceThreshold}
              onChange={(e) =>
                onUpdateSettings({confidenceThreshold: Number(e.target.value)})
              }
              className="mt-2 w-full accent-blue-500"
            />
          </div>

          <div>
            <label
              htmlFor="monitoring-frequency"
              className="flex items-center justify-between text-sm font-medium text-slate-200"
            >
              <span>Monitoring Frame Interval</span>
              <span className="font-mono tabular-nums text-blue-300">
                {(settings.monitoringIntervalMs / 1000).toFixed(1)} s
              </span>
            </label>
            <input
              id="monitoring-frequency"
              type="range"
              min={600}
              max={4000}
              step={200}
              value={settings.monitoringIntervalMs}
              onChange={(e) =>
                onUpdateSettings({monitoringIntervalMs: Number(e.target.value)})
              }
              className="mt-2 w-full accent-blue-500"
            />
          </div>

          <div>
            <label
              htmlFor="announcement-cooldown"
              className="flex items-center justify-between text-sm font-medium text-slate-200"
            >
              <span>Announcement Repeat Cooldown</span>
              <span className="font-mono tabular-nums text-blue-300">
                {(settings.announcementCooldownMs / 1000).toFixed(1)} s
              </span>
            </label>
            <input
              id="announcement-cooldown"
              type="range"
              min={2000}
              max={10000}
              step={500}
              value={settings.announcementCooldownMs}
              onChange={(e) =>
                onUpdateSettings({announcementCooldownMs: Number(e.target.value)})
              }
              className="mt-2 w-full accent-blue-500"
            />
          </div>

          <div>
            <label
              htmlFor="ocr-language"
              className="block text-sm font-medium text-slate-200"
            >
              OCR Language
            </label>
            <select
              id="ocr-language"
              value={settings.ocrLanguage}
              onChange={(e) => onUpdateSettings({ocrLanguage: e.target.value})}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
            >
              {SUPPORTED_OCR_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Voice & Speech */}
        <section className="space-y-4 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Voice Assistance</h2>
            <button
              type="button"
              role="switch"
              aria-checked={settings.voiceEnabled}
              onClick={() => onUpdateSettings({voiceEnabled: !settings.voiceEnabled})}
              className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                settings.voiceEnabled
                  ? 'bg-blue-600 text-white'
                  : 'border border-[#243B6B] bg-[#081226] text-slate-300'
              }`}
            >
              {settings.voiceEnabled ? 'Voice Enabled' : 'Voice Muted'}
            </button>
          </div>

          <div>
            <label
              htmlFor="voice-select"
              className="block text-sm font-medium text-slate-200"
            >
              Voice Selection
            </label>
            <select
              id="voice-select"
              value={settings.selectedVoiceUri}
              onChange={(e) => onUpdateSettings({selectedVoiceUri: e.target.value})}
              className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 text-sm text-white focus:border-blue-400 focus:outline-none"
            >
              <option value="">System Default Voice</option>
              {availableVoices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="speech-speed"
              className="flex items-center justify-between text-sm font-medium text-slate-200"
            >
              <span>Speech Speed</span>
              <span className="font-mono tabular-nums text-blue-300">
                {settings.speechRate.toFixed(1)}x
              </span>
            </label>
            <input
              id="speech-speed"
              type="range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={settings.speechRate}
              onChange={(e) => onUpdateSettings({speechRate: Number(e.target.value)})}
              className="mt-2 w-full accent-blue-500"
            />
          </div>

          <div>
            <label
              htmlFor="speech-volume"
              className="flex items-center justify-between text-sm font-medium text-slate-200"
            >
              <span>Speech Volume</span>
              <span className="font-mono tabular-nums text-blue-300">
                {Math.round(settings.speechVolume * 100)}%
              </span>
            </label>
            <input
              id="speech-volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.speechVolume}
              onChange={(e) =>
                onUpdateSettings({speechVolume: Number(e.target.value)})
              }
              className="mt-2 w-full accent-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={onTestVoice}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#243B6B] bg-[#081226] px-4 py-2 text-sm font-semibold text-white hover:bg-[#15284D]"
          >
            Test Voice Output
          </button>
        </section>

        {/* Distance Calibration & Experimental Hazards */}
        <section className="space-y-5 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-white">
                Approximate Distance Calibration
              </h2>
              <button
                type="button"
                role="switch"
                aria-checked={settings.distanceCalibration.enableApproximateEstimation}
                onClick={() =>
                  onUpdateSettings({
                    distanceCalibration: {
                      ...settings.distanceCalibration,
                      enableApproximateEstimation:
                        !settings.distanceCalibration.enableApproximateEstimation,
                    },
                  })
                }
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  settings.distanceCalibration.enableApproximateEstimation
                    ? 'bg-blue-600 text-white'
                    : 'border border-[#243B6B] bg-[#081226] text-slate-300'
                }`}
              >
                {settings.distanceCalibration.enableApproximateEstimation
                  ? 'Enabled'
                  : 'Disabled'}
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-300">
              Experimental pinhole geometry estimate for objects with canonical physical heights (person, chair, bottle, car, bus, bicycle). Uncalibrated cameras and other objects always show “Distance unavailable”.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="cal-fov"
                  className="block text-xs font-medium text-slate-200"
                >
                  Horizontal FOV (deg)
                </label>
                <input
                  id="cal-fov"
                  type="number"
                  min={25}
                  max={130}
                  value={settings.distanceCalibration.horizontalFovDegrees}
                  onChange={(e) => handleFovChange(Number(e.target.value))}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-sm text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="cal-focal"
                  className="block text-xs font-medium text-slate-200"
                >
                  Focal Length (px at {settings.distanceCalibration.referenceFrameWidthPx}w)
                </label>
                <input
                  id="cal-focal"
                  type="number"
                  min={100}
                  max={3000}
                  value={Math.round(settings.distanceCalibration.focalLengthPx)}
                  onChange={(e) =>
                    onUpdateSettings({
                      distanceCalibration: {
                        ...settings.distanceCalibration,
                        focalLengthPx: Math.max(100, Number(e.target.value) || 500),
                      },
                    })
                  }
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-sm text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    distanceCalibration: {
                      ...settings.distanceCalibration,
                      calibrated: !settings.distanceCalibration.calibrated,
                    },
                  })
                }
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
                  settings.distanceCalibration.calibrated
                    ? 'bg-emerald-700 text-white'
                    : 'border border-[#243B6B] bg-[#081226] text-slate-200 hover:bg-[#15284D]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {settings.distanceCalibration.calibrated
                    ? 'Calibration Confirmed'
                    : 'Confirm Camera Calibration'}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-[#1E335A] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-amber-300" aria-hidden="true" />
                <h2 className="text-base font-semibold text-white">
                  Experimental Staircase &amp; Hazard Module
                </h2>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.experimentalHazardEnabled}
                onClick={() =>
                  onUpdateSettings({
                    experimentalHazardEnabled: !settings.experimentalHazardEnabled,
                  })
                }
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  settings.experimentalHazardEnabled
                    ? 'bg-amber-600 text-white'
                    : 'border border-[#243B6B] bg-[#081226] text-slate-300'
                }`}
              >
                {settings.experimentalHazardEnabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <label className="flex items-start gap-3 rounded-lg border border-[#243B6B] bg-[#081226] p-3 text-xs leading-relaxed text-slate-200">
              <input
                type="checkbox"
                checked={settings.cloudAnalysisConsented}
                onChange={(e) =>
                  onUpdateSettings({cloudAnalysisConsented: e.target.checked})
                }
                className="mt-0.5 h-5 w-5 shrink-0 rounded accent-blue-500"
              />
              <span>
                I consent to sending single manually captured frames to the server-side Gemini Vision service for experimental staircase and hazard analysis. Continuous video streams are never sent automatically.
              </span>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
