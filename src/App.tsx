import {
  AlertTriangle,
  BookOpen,
  Camera,
  Eye,
  History,
  Pause,
  Play,
  RotateCcw,
  ScanSearch,
  Settings,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {CameraPreview} from './components/CameraPreview';
import {HardwareSafetyView} from './components/HardwareSafetyView';
import {HistoryView} from './components/HistoryView';
import {OcrReaderView} from './components/OcrReaderView';
import {OfflineBanner, PWAInstallButton} from './components/PWAInstallButton';
import {SettingsView} from './components/SettingsView';
import {
  Esp32CamAdapter,
  PhoneCameraAdapter,
  formatCameraStatusLabel,
  type CameraSourceError,
} from './services/cameraSource';
import {
  analyzeExperimentalHazards,
  checkCloudAnalysisHealth,
} from './services/hazardAnalyzer';
import {
  detectObjectsInCanvas,
  loadObjectDetectionModel,
} from './services/objectDetector';
import {speechEngine, type SpeechOptions} from './services/speechEngine';
import type {
  ActiveScreen,
  AppSettings,
  CameraConnectionStatus,
  CameraSourceType,
  DetectedObject,
  DetectionHistoryEntry,
  ExperimentalHazardResponse,
  ModelLoadStatus,
  SpeechStatus,
} from './types/vision';
import {deriveEsp32Endpoints} from './utils/esp32Validator';
import {
  clearHistoryStorage,
  loadHistory,
  loadSettings,
  saveHistory,
  saveSettings,
} from './utils/storage';
import {
  buildDetectionAnnouncement,
  buildExperimentalHazardAnnouncement,
  capitalizeLabel,
  type CooldownRecord,
  shouldSpeakAnnouncement,
} from './utils/visionLogic';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('monitor');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [history, setHistory] = useState<DetectionHistoryEntry[]>(() => loadHistory());

  const [cameraStatus, setCameraStatus] =
    useState<CameraConnectionStatus>('disconnected');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelLoadStatus>('idle');
  const [modelError, setModelError] = useState<string | null>(null);

  const [isMonitoring, setIsMonitoring] = useState(false);
  const [isCapturingSingle, setIsCapturingSingle] = useState(false);
  const [detections, setDetections] = useState<DetectedObject[]>([]);
  const [frameSize, setFrameSize] = useState({width: 640, height: 480});
  const [lastAnnouncementText, setLastAnnouncementText] = useState('');
  const [recentSummary, setRecentSummary] = useState<string>(
    'No detections yet. Press Start Monitoring or Manual Capture.'
  );

  // Experimental Gemini hazard & local bridge capability state
  const [cloudGeminiConfigured, setCloudGeminiConfigured] = useState<boolean | null>(null);
  const [localBridgeAllowed, setLocalBridgeAllowed] = useState(false);
  const [esp32StreamSrc, setEsp32StreamSrc] = useState('');
  const [esp32ConnectionMode, setEsp32ConnectionMode] = useState<'direct' | 'local-bridge'>(
    'direct'
  );
  const [isScanningHazards, setIsScanningHazards] = useState(false);
  const [hazardError, setHazardError] = useState<string | null>(null);
  const [hazardResult, setHazardResult] = useState<ExperimentalHazardResponse | null>(
    null
  );

  // Speech state
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>(() =>
    speechEngine.getStatus()
  );
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>(() =>
    speechEngine.getVoices()
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const processingCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const phoneAdapterRef = useRef<PhoneCameraAdapter>(new PhoneCameraAdapter());
  const esp32AdapterRef = useRef<Esp32CamAdapter>(
    new Esp32CamAdapter(settings.esp32)
  );
  const monitoringLoopActiveRef = useRef(false);
  const monitoringTimerRef = useRef<number | null>(null);
  const cooldownRef = useRef<CooldownRecord>({lastKey: '', lastSpokenAt: 0});
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
    esp32AdapterRef.current.configure(settings.esp32, localBridgeAllowed);
  }, [settings, localBridgeAllowed]);

  useEffect(() => {
    saveHistory(history);
  }, [history]);

  // Attach video element to phone adapter
  useEffect(() => {
    phoneAdapterRef.current.attachVideoElement(videoRef.current);
  }, [activeScreen]);

  // Check server Gemini & local bridge availability
  useEffect(() => {
    void checkCloudAnalysisHealth().then((health) => {
      setCloudGeminiConfigured(health.geminiConfigured);
      setLocalBridgeAllowed(Boolean(health.localEsp32BridgeAllowed));
    });
  }, []);

  // Subscribe to speech status and browser voice list updates
  useEffect(() => {
    const unsub = speechEngine.subscribe((status, lastText) => {
      setSpeechStatus(status);
      if (lastText) setLastAnnouncementText(lastText);
    });

    const handleVoicesChanged = () => {
      setAvailableVoices(speechEngine.getVoices());
    };
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
      handleVoicesChanged();
    }

    return () => {
      unsub();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener('voiceschanged', handleVoicesChanged);
      }
    };
  }, []);

  // Clean up camera and monitoring resources on unmount
  useEffect(() => {
    return () => {
      monitoringLoopActiveRef.current = false;
      if (monitoringTimerRef.current !== null) {
        window.clearTimeout(monitoringTimerRef.current);
      }
      phoneAdapterRef.current.stop();
      esp32AdapterRef.current.stop();
      speechEngine.stop();
    };
  }, []);

  const getSpeechOptions = useCallback(
    (interrupt = false): SpeechOptions => {
      const s = settingsRef.current;
      return {
        enabled: s.voiceEnabled,
        voiceUri: s.selectedVoiceUri,
        rate: s.speechRate,
        volume: s.speechVolume,
        interrupt,
      };
    },
    []
  );

  const speak = useCallback(
    (text: string, interrupt = false) => {
      setLastAnnouncementText(text);
      return speechEngine.speak(text, getSpeechOptions(interrupt));
    },
    [getSpeechOptions]
  );

  const appendHistoryEntry = useCallback((entry: Omit<DetectionHistoryEntry, 'id'>) => {
    setHistory((prev) => [
      {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      },
      ...prev.slice(0, 119),
    ]);
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({...prev, ...patch}));
  }, []);

  const getWorkingCanvas = () => {
    if (!processingCanvasRef.current) {
      processingCanvasRef.current = document.createElement('canvas');
    }
    return processingCanvasRef.current;
  };

  const stopAllCameras = useCallback(() => {
    monitoringLoopActiveRef.current = false;
    if (monitoringTimerRef.current !== null) {
      window.clearTimeout(monitoringTimerRef.current);
      monitoringTimerRef.current = null;
    }
    setIsMonitoring(false);
    phoneAdapterRef.current.stop();
    esp32AdapterRef.current.stop();
    setEsp32StreamSrc('');
    setCameraStatus('disconnected');
  }, []);

  const startActiveCamera = useCallback(
    async (sourceOverride?: CameraSourceType): Promise<boolean> => {
      const source = sourceOverride || settingsRef.current.cameraSource;
      setCameraError(null);
      setCameraStatus('connecting');

      try {
        if (source === 'phone') {
          esp32AdapterRef.current.stop();
          setEsp32StreamSrc('');
          phoneAdapterRef.current.attachVideoElement(videoRef.current);
          await phoneAdapterRef.current.start();
        } else {
          phoneAdapterRef.current.stop();
          esp32AdapterRef.current.configure(
            settingsRef.current.esp32,
            localBridgeAllowed
          );
          await esp32AdapterRef.current.start();
          setEsp32ConnectionMode(esp32AdapterRef.current.getConnectionMode());
          setEsp32StreamSrc(esp32AdapterRef.current.getActiveStreamSrc());
          setFrameSize({width: 320, height: 240});
        }
        setCameraStatus('connected');
        return true;
      } catch (err) {
        const camErr = err as CameraSourceError;
        const msg =
          camErr?.message ||
          (err instanceof Error ? err.message : 'Unable to initialize camera source.');
        setEsp32StreamSrc('');
        setCameraStatus('error');
        setCameraError(msg);
        return false;
      }
    },
    [localBridgeAllowed]
  );

  const waitForPhoneFrameReady = async (timeoutMs = 3000): Promise<boolean> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (phoneAdapterRef.current.hasActiveFrames()) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return phoneAdapterRef.current.hasActiveFrames();
  };

  const captureCurrentFrame = useCallback(async () => {
    const source = settingsRef.current.cameraSource;
    const targetCanvas =
      source === 'esp32' && snapshotCanvasRef.current
        ? snapshotCanvasRef.current
        : getWorkingCanvas();

    if (source === 'phone') {
      if (!phoneAdapterRef.current.hasActiveFrames()) {
        return null;
      }
      const frame = await phoneAdapterRef.current.captureFrame(targetCanvas);
      if (frame) {
        setFrameSize({width: frame.width, height: frame.height});
      }
      return frame;
    }

    const frame = await esp32AdapterRef.current.captureFrame(targetCanvas);
    if (frame) {
      setFrameSize({width: frame.width, height: frame.height});
    }
    return frame;
  }, []);

  const ensureModelLoaded = useCallback(async (): Promise<boolean> => {
    setModelError(null);
    try {
      await loadObjectDetectionModel((status, detail) => {
        setModelStatus(status);
        if (status === 'error' && detail) {
          setModelError(detail);
        }
      });
      return true;
    } catch (error) {
      setModelStatus('error');
      setModelError(
        error instanceof Error ? error.message : 'Failed to load AI recognition model.'
      );
      return false;
    }
  }, []);

  const processSingleFrame = useCallback(
    async (forceSpeak: boolean): Promise<DetectedObject[]> => {
      const frame = await captureCurrentFrame();
      if (!frame) {
        return [];
      }

      const currentSettings = settingsRef.current;
      const results = await detectObjectsInCanvas(
        frame.canvas,
        currentSettings.confidenceThreshold,
        currentSettings.distanceCalibration
      );

      setDetections(results);

      if (results.length === 0) {
        if (forceSpeak) {
          const msg = 'No supported objects detected in this frame.';
          setRecentSummary(msg);
          speak(msg, true);
        }
        return [];
      }

      const announcement = buildDetectionAnnouncement(results);
      if (!announcement) return results;

      setRecentSummary(announcement.text);

      const now = Date.now();
      const allowedToSpeak =
        forceSpeak ||
        shouldSpeakAnnouncement(
          announcement,
          cooldownRef.current,
          now,
          currentSettings.announcementCooldownMs
        );

      if (allowedToSpeak) {
        cooldownRef.current = {
          lastKey: announcement.primaryKey,
          lastSpokenAt: now,
        };
        speak(announcement.text, announcement.isHazard || forceSpeak);

        const primaryObj = results[0];
        appendHistoryEntry({
          timestamp: new Date().toISOString(),
          objectLabel: primaryObj.label,
          confidence: primaryObj.score,
          direction: primaryObj.direction,
          distanceText: primaryObj.distance.label,
          spokenAnnouncement: announcement.text,
          source: 'local-coco-ssd',
        });
      }

      return results;
    },
    [appendHistoryEntry, captureCurrentFrame, speak]
  );

  const handleStartMonitoring = async () => {
    if (isMonitoring) return;

    const alreadyConnected =
      settingsRef.current.cameraSource === 'esp32' &&
      cameraStatus === 'connected' &&
      esp32AdapterRef.current.isConnected();

    if (!alreadyConnected) {
      const camOk = await startActiveCamera();
      if (!camOk) {
        speak('Camera unavailable. Check camera connection or permissions.', true);
        return;
      }
    }

    if (settingsRef.current.cameraSource === 'phone') {
      const framesReady = await waitForPhoneFrameReady(3500);
      if (!framesReady) {
        setCameraStatus('error');
        setCameraError('Camera connected, but no video frames arrived.');
        stopAllCameras();
        return;
      }
    }

    const modelOk = await ensureModelLoaded();
    if (!modelOk) {
      if (settingsRef.current.cameraSource === 'phone') {
        stopAllCameras();
      }
      speak('Object detection model failed to load.', true);
      return;
    }

    monitoringLoopActiveRef.current = true;
    setIsMonitoring(true);
    speak('Monitoring started.', true);

    const runStep = async () => {
      if (!monitoringLoopActiveRef.current) return;
      try {
        await processSingleFrame(false);
      } catch {
        // Ignore transient frame errors; next tick handles recovery
      }
      if (!monitoringLoopActiveRef.current) return;
      monitoringTimerRef.current = window.setTimeout(
        () => void runStep(),
        settingsRef.current.monitoringIntervalMs
      );
    };

    void runStep();
  };

  const handleStopMonitoring = () => {
    monitoringLoopActiveRef.current = false;
    if (monitoringTimerRef.current !== null) {
      window.clearTimeout(monitoringTimerRef.current);
      monitoringTimerRef.current = null;
    }
    setIsMonitoring(false);
    setDetections([]);

    if (settingsRef.current.cameraSource === 'phone') {
      phoneAdapterRef.current.stop();
      setCameraStatus('disconnected');
    }
    speak('Monitoring stopped.', true);
  };

  const handleManualCapture = async () => {
    setIsCapturingSingle(true);
    try {
      const wasConnected = cameraStatus === 'connected';
      if (!wasConnected) {
        const camOk = await startActiveCamera();
        if (!camOk) {
          speak('Camera unavailable for capture.', true);
          return;
        }
        if (settingsRef.current.cameraSource === 'phone') {
          await waitForPhoneFrameReady(3000);
        }
      }

      const modelOk = await ensureModelLoaded();
      if (!modelOk) return;

      await processSingleFrame(true);

      // Release temporary camera session only if user was not already connected or monitoring
      if (!wasConnected && !monitoringLoopActiveRef.current) {
        phoneAdapterRef.current.stop();
        esp32AdapterRef.current.stop();
        setEsp32StreamSrc('');
        setCameraStatus('disconnected');
      }
    } finally {
      setIsCapturingSingle(false);
    }
  };

  const handleExperimentalHazardScan = async () => {
    setHazardError(null);
    if (!settings.experimentalHazardEnabled) {
      setHazardError(
        'Enable Experimental Staircase and Hazard Detection in Settings first.'
      );
      return;
    }
    if (!settings.cloudAnalysisConsented) {
      setHazardError(
        'Cloud image consent is required in Settings before sending a frame for experimental hazard analysis.'
      );
      return;
    }

    setIsScanningHazards(true);
    try {
      const wasConnected = cameraStatus === 'connected';
      if (!wasConnected) {
        const camOk = await startActiveCamera();
        if (!camOk) {
          setHazardError('Unable to access camera for hazard capture.');
          return;
        }
        if (settingsRef.current.cameraSource === 'phone') {
          await waitForPhoneFrameReady(3000);
        }
      }

      const frame = await captureCurrentFrame();
      if (!frame) {
        setHazardError('No camera frame available to analyze.');
        return;
      }

      const imageDataUrl = frame.canvas.toDataURL('image/jpeg', 0.85);
      const response = await analyzeExperimentalHazards({
        imageDataUrl,
        userConsented: settings.cloudAnalysisConsented,
        mode: 'hazards',
      });
      setHazardResult(response);

      const spokenHazard = buildExperimentalHazardAnnouncement(response.hazards);
      const spokenText =
        spokenHazard ||
        (response.sceneSummary
          ? `Experimental scene note: ${response.sceneSummary}`
          : 'No staircases or specific hazards identified in this experimental scan.');

      speak(spokenText, true);

      if (response.hazards.length > 0) {
        const top = response.hazards[0];
        appendHistoryEntry({
          timestamp: response.analyzedAt,
          objectLabel: `${top.label} (experimental)`,
          confidence: null,
          direction: top.direction,
          distanceText: 'Distance unavailable',
          spokenAnnouncement: spokenText,
          source: 'cloud-experimental-hazard',
          isExperimental: true,
        });
      }

      if (!wasConnected && !monitoringLoopActiveRef.current) {
        phoneAdapterRef.current.stop();
        esp32AdapterRef.current.stop();
        setEsp32StreamSrc('');
        setCameraStatus('disconnected');
      }
    } catch (error) {
      setHazardError(
        error instanceof Error ? error.message : 'Experimental hazard analysis failed.'
      );
    } finally {
      setIsScanningHazards(false);
    }
  };

  const handleCaptureForOcr = async (): Promise<HTMLCanvasElement | null> => {
    const wasConnected = cameraStatus === 'connected';
    if (!wasConnected) {
      const ok = await startActiveCamera();
      if (!ok) return null;
      if (settingsRef.current.cameraSource === 'phone') {
        await waitForPhoneFrameReady(3000);
      }
    }

    const frame = await captureCurrentFrame();
    if (!frame) return null;

    const copy = document.createElement('canvas');
    copy.width = frame.width;
    copy.height = frame.height;
    const ctx = copy.getContext('2d');
    if (ctx) {
      ctx.drawImage(frame.canvas, 0, 0);
    }

    if (!wasConnected && !monitoringLoopActiveRef.current) {
      phoneAdapterRef.current.stop();
      esp32AdapterRef.current.stop();
      setEsp32StreamSrc('');
      setCameraStatus('disconnected');
    }

    return copy;
  };

  const handleSelectCameraSource = (source: CameraSourceType) => {
    if (source === settings.cameraSource) return;
    stopAllCameras();
    setCameraError(null);
    setDetections([]);
    updateSettings({cameraSource: source});
  };

  const handleEsp32AddressChange = (rawAddress: string) => {
    const derived = deriveEsp32Endpoints(rawAddress);
    updateSettings({
      esp32: {
        ...settings.esp32,
        cameraAddress: rawAddress,
        streamUrl: derived.valid ? derived.streamUrl : settings.esp32.streamUrl,
        snapshotUrl: derived.valid ? derived.snapshotUrl : settings.esp32.snapshotUrl,
      },
    });
  };

  const handleEsp32Connect = async () => {
    updateSettings({cameraSource: 'esp32'});
    const ok = await startActiveCamera('esp32');
    if (ok) {
      await captureCurrentFrame();
      speak('ESP32 camera connected.', true);
    } else {
      speak('Unable to connect to ESP32 camera.', true);
    }
  };

  const handleEsp32Disconnect = () => {
    stopAllCameras();
    setDetections([]);
    setCameraError(null);
    speak('ESP32 camera disconnected.', true);
  };

  const handleEsp32Test = async () => {
    esp32AdapterRef.current.configure(settings.esp32, localBridgeAllowed);
    const res = await esp32AdapterRef.current.testConnection();
    res.bitmap?.close();
    return {ok: res.ok, message: res.message};
  };

  const handleRepeatLast = () => {
    if (!lastAnnouncementText) {
      speak('No previous announcement to repeat.', true);
      return;
    }
    speechEngine.repeatLast(getSpeechOptions(true));
  };

  const modelStatusLabel =
    modelStatus === 'ready'
      ? 'COCO-SSD ready'
      : modelStatus === 'loading'
        ? 'Loading AI model...'
        : modelStatus === 'error'
          ? 'AI model error'
          : 'AI model standby';

  const voiceStatusLabel =
    speechStatus === 'speaking'
      ? 'Speaking'
      : speechStatus === 'paused'
        ? 'Paused'
        : speechStatus === 'muted' || !settings.voiceEnabled
          ? 'Muted'
          : speechStatus === 'unsupported'
            ? 'Speech unsupported'
            : speechStatus === 'blocked'
              ? 'Tap button to enable audio'
              : 'Voice ready';

  return (
    <div className="min-h-screen bg-[#081226] text-white flex flex-col">
      <OfflineBanner />

      {/* Top Navigation Bar (3-Zone Contract) */}
      <header className="sticky top-0 z-30 border-b border-[#1E335A] bg-[#081226]/95 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-6xl items-center justify-between gap-4 px-4 sm:h-14 sm:gap-8 sm:px-6">
          {/* Zone 1: Brand Mark */}
          <button
            type="button"
            onClick={() => setActiveScreen('monitor')}
            className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0"
          >
            <Eye className="h-6 w-6 text-blue-400 shrink-0" aria-hidden="true" />
            <span className="font-display text-base font-bold tracking-tight text-white sm:text-lg">
              AI Vision Assistant
            </span>
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 md:flex"
          >
            {(
              [
                ['monitor', 'Monitor'],
                ['ocr', 'Read Text'],
                ['history', 'History'],
                ['settings', 'Settings'],
                ['hardware', 'Hardware'],
              ] as Array<[ActiveScreen, string]>
            ).map(([screen, label]) => (
              <button
                key={screen}
                type="button"
                onClick={() => setActiveScreen(screen)}
                aria-current={activeScreen === screen ? 'page' : undefined}
                className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeScreen === screen
                    ? 'border-blue-400 text-white'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setActiveScreen('hardware')}
              aria-label="Hardware architecture and safety notice"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#243B6B] bg-[#0E1C36] px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-[#15284D] whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <span>Safety</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-24 sm:px-6 sm:pt-6 md:pb-10">
        {activeScreen === 'monitor' && (
          <div className="space-y-5">
            {/* Unboxed Status Readout Line (Zero-Pill Discipline) */}
            <div
              aria-label="System status"
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#1E335A] pb-3 text-xs text-slate-200 sm:text-sm"
            >
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-semibold text-white">
                  {formatCameraStatusLabel(cameraStatus, settings.cameraSource)}
                </span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span
                  className={
                    modelStatus === 'error' ? 'text-amber-300' : 'text-blue-200'
                  }
                >
                  {modelStatusLabel}
                </span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span>{voiceStatusLabel}</span>
              </div>

              <button
                type="button"
                onClick={() => setActiveScreen('hardware')}
                className="hidden items-center gap-1.5 text-xs font-medium text-amber-200 hover:text-amber-100 md:inline-flex whitespace-nowrap"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Experimental prototype · Safety notice</span>
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left Column: Camera Preview + Source Switcher */}
              <div className="space-y-3.5 lg:col-span-7">
                {/* Camera Source Selector */}
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1E335A] bg-[#0E1C36] px-3 py-2">
                  <span className="text-xs font-semibold text-slate-200 sm:text-sm whitespace-nowrap">
                    Source
                  </span>
                  <div
                    role="group"
                    aria-label="Camera source selection"
                    className="grid grid-cols-2 gap-1 rounded-lg bg-[#081226] p-1"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectCameraSource('phone')}
                      aria-pressed={settings.cameraSource === 'phone'}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                        settings.cameraSource === 'phone'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Phone Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectCameraSource('esp32')}
                      aria-pressed={settings.cameraSource === 'esp32'}
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:px-3 sm:text-sm ${
                        settings.cameraSource === 'esp32'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      <Wifi className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>ESP32-CAM</span>
                    </button>
                  </div>
                </div>

                {/* Live Camera Preview */}
                <CameraPreview
                  cameraSource={settings.cameraSource}
                  cameraStatus={cameraStatus}
                  cameraError={cameraError}
                  esp32StreamSrc={esp32StreamSrc}
                  esp32ConnectionMode={esp32ConnectionMode}
                  videoRef={videoRef}
                  snapshotCanvasRef={snapshotCanvasRef}
                  frameSize={frameSize}
                  detections={detections}
                  isMonitoring={isMonitoring}
                  onRetryCamera={() => void startActiveCamera()}
                />

                {/* ESP32-CAM Editable IP & Connect / Disconnect Controls */}
                {settings.cameraSource === 'esp32' && (() => {
                  const espValidation = deriveEsp32Endpoints(settings.esp32.cameraAddress);
                  return (
                    <section
                      aria-label="ESP32-CAM connection controls"
                      className="space-y-3 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-4 text-xs text-slate-200"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">
                          ESP32-CAM Connection · GC2145 (320×240)
                        </span>
                        <span className="font-mono text-xs text-blue-200">
                          {cameraStatus === 'connected'
                            ? 'Connected'
                            : cameraStatus === 'connecting'
                              ? 'Connecting...'
                              : cameraStatus === 'error'
                                ? 'Connection error'
                                : 'Disconnected'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1">
                          <label
                            htmlFor="dashboard-esp32-address"
                            className="block text-xs font-medium text-slate-300"
                          >
                            ESP32-CAM IP Address
                          </label>
                          <input
                            id="dashboard-esp32-address"
                            type="text"
                            value={settings.esp32.cameraAddress}
                            onChange={(e) => handleEsp32AddressChange(e.target.value)}
                            placeholder="http://10.202.59.116"
                            className="mt-1 min-h-[42px] w-full rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-2 font-mono text-sm text-white focus:border-blue-400 focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleEsp32Connect()}
                            disabled={cameraStatus === 'connecting' || !espValidation.valid}
                            className="min-h-[42px] rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
                          >
                            Connect
                          </button>
                          <button
                            type="button"
                            onClick={handleEsp32Disconnect}
                            disabled={cameraStatus === 'disconnected'}
                            className="min-h-[42px] rounded-lg border border-[#243B6B] bg-[#081226] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-[#15284D] disabled:opacity-40 whitespace-nowrap"
                          >
                            Disconnect
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-slate-300">
                        <span className="truncate">
                          Stream: {settings.esp32.streamUrl}
                        </span>
                        <span aria-hidden="true" className="text-slate-500">
                          ·
                        </span>
                        <span className="truncate">
                          Snapshot: {settings.esp32.snapshotUrl}
                        </span>
                      </div>

                      {!espValidation.valid && espValidation.errorMessage && (
                        <p role="alert" className="text-xs text-red-300">
                          {espValidation.errorMessage}
                        </p>
                      )}

                      {espValidation.valid && espValidation.advisoryMessage && (
                        <p className="rounded-lg border border-amber-400/30 bg-amber-950/35 px-3 py-2 text-xs leading-relaxed text-amber-100">
                          {espValidation.advisoryMessage}
                        </p>
                      )}
                    </section>
                  );
                })()}

                {modelError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-amber-400/40 bg-amber-950/50 p-3.5 text-sm text-amber-100"
                  >
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
                    <span>{modelError}</span>
                  </div>
                )}
              </div>

              {/* Right Column: Accessible Action Controls + Latest Detection Result */}
              <div className="space-y-4 lg:col-span-5">
                {/* Primary Monitoring Controls */}
                <section
                  aria-label="Monitoring controls"
                  className="space-y-3 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-4"
                >
                  <h2 className="text-sm font-semibold text-slate-200">
                    Vision Controls
                  </h2>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    {!isMonitoring ? (
                      <button
                        type="button"
                        onClick={() => void handleStartMonitoring()}
                        className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl bg-blue-600 px-5 py-3.5 text-base font-bold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap"
                      >
                        <Play className="h-5 w-5 shrink-0" aria-hidden="true" />
                        <span>Start Monitoring</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleStopMonitoring}
                        className="inline-flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl bg-red-600 px-5 py-3.5 text-base font-bold text-white transition-colors hover:bg-red-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 whitespace-nowrap"
                      >
                        <Square className="h-5 w-5 shrink-0" aria-hidden="true" />
                        <span>Stop Monitoring</span>
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => void handleManualCapture()}
                        disabled={isCapturingSingle}
                        className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl border border-[#2B4880] bg-[#081226] px-3 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:opacity-50 whitespace-nowrap"
                      >
                        <Camera className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                        <span>
                          {isCapturingSingle ? 'Capturing...' : 'Manual Capture'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveScreen('ocr')}
                        className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl border border-[#2B4880] bg-[#081226] px-3 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] whitespace-nowrap"
                      >
                        <BookOpen className="h-4 w-4 shrink-0 text-blue-300" aria-hidden="true" />
                        <span>Read Text</span>
                      </button>
                    </div>
                  </div>

                  {/* Experimental Staircase / Hazard Check */}
                  <div className="border-t border-[#1E335A] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleExperimentalHazardScan()}
                      disabled={isScanningHazards}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-950/35 px-4 py-2.5 text-sm font-semibold text-amber-100 transition-colors hover:bg-amber-900/45 disabled:opacity-50 whitespace-nowrap"
                    >
                      <ScanSearch className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
                      <span>
                        {isScanningHazards
                          ? 'Scanning Hazards...'
                          : 'Experimental Staircase & Hazard Scan'}
                      </span>
                    </button>
                    <p className="mt-1.5 text-xs text-slate-300">
                      {cloudGeminiConfigured === false
                        ? 'Cloud analysis unavailable (no server API key configured).'
                        : settings.experimentalHazardEnabled && settings.cloudAnalysisConsented
                          ? 'Cloud experimental scan ready on single captured frames.'
                          : 'Requires enabling Experimental Hazards & Cloud Consent in Settings.'}
                    </p>
                    {hazardError && (
                      <p role="alert" className="mt-2 text-xs text-amber-200">
                        {hazardError}
                      </p>
                    )}
                  </div>
                </section>

                {/* Voice Feedback Controls */}
                <section
                  aria-label="Voice feedback controls"
                  className="space-y-3 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-200">
                      Voice Output · {voiceStatusLabel}
                    </h2>
                    <button
                      type="button"
                      onClick={() =>
                        updateSettings({voiceEnabled: !settings.voiceEnabled})
                      }
                      aria-label={
                        settings.voiceEnabled ? 'Mute voice output' : 'Unmute voice output'
                      }
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#243B6B] bg-[#081226] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15284D] whitespace-nowrap"
                    >
                      {settings.voiceEnabled ? (
                        <>
                          <Volume2 className="h-4 w-4 text-blue-300" aria-hidden="true" />
                          <span>Voice On</span>
                        </>
                      ) : (
                        <>
                          <VolumeX className="h-4 w-4 text-slate-400" aria-hidden="true" />
                          <span>Muted</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleRepeatLast}
                      className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#15284D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D3666] whitespace-nowrap"
                    >
                      <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Repeat Last Announcement</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        speechStatus === 'paused'
                          ? speechEngine.resume()
                          : speechEngine.pause()
                      }
                      disabled={speechStatus !== 'speaking' && speechStatus !== 'paused'}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243B6B] bg-[#081226] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15284D] disabled:opacity-40 whitespace-nowrap"
                    >
                      {speechStatus === 'paused' ? (
                        <>
                          <Play className="h-4 w-4" aria-hidden="true" />
                          <span>Resume</span>
                        </>
                      ) : (
                        <>
                          <Pause className="h-4 w-4" aria-hidden="true" />
                          <span>Pause</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => speechEngine.stop()}
                      disabled={speechStatus !== 'speaking' && speechStatus !== 'paused'}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243B6B] bg-[#081226] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#15284D] disabled:opacity-40 whitespace-nowrap"
                    >
                      <Square className="h-4 w-4" aria-hidden="true" />
                      <span>Stop</span>
                    </button>
                  </div>
                </section>

                {/* Most Recent Detection Result */}
                <section
                  aria-live="polite"
                  aria-label="Most recent detection result"
                  className="space-y-3 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#1E335A] pb-2.5">
                    <h2 className="text-sm font-semibold text-white">
                      Most Recent Detection Result
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveScreen('history')}
                      className="text-xs font-semibold text-blue-300 hover:text-blue-200 whitespace-nowrap"
                    >
                      View History ({history.length})
                    </button>
                  </div>

                  <p className="text-sm font-medium leading-relaxed text-white">
                    {recentSummary}
                  </p>

                  {detections.length > 0 && (
                    <ul className="divide-y divide-[#1E335A] text-xs">
                      {detections.slice(0, 5).map((det) => (
                        <li
                          key={det.id}
                          className="flex items-center justify-between gap-2 py-2"
                        >
                          <div>
                            <span className="font-semibold text-white">
                              {capitalizeLabel(det.label)}
                            </span>
                            <span className="text-slate-300">
                              {' '}
                              · {det.direction}
                            </span>
                          </div>
                          <div className="text-right font-mono tabular-nums text-blue-200">
                            <span>{Math.round(det.score * 100)}%</span>
                            <span className="text-slate-400"> · </span>
                            <span>{det.distance.label}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {hazardResult && (
                    <div className="rounded-lg border border-amber-400/40 bg-amber-950/40 p-3 text-xs text-amber-100">
                      <p className="font-semibold text-amber-200">
                        Experimental Cloud Hazard Analysis
                      </p>
                      {hazardResult.hazards.length > 0 ? (
                        <ul className="mt-1.5 space-y-1">
                          {hazardResult.hazards.map((h, idx) => (
                            <li key={`${h.label}-${idx}`}>
                              <span className="font-semibold capitalize">
                                {h.label}
                              </span>{' '}
                              ({h.direction}, {h.confidence} confidence): {h.cautionNote}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1">{hazardResult.sceneSummary}</p>
                      )}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {activeScreen === 'ocr' && (
          <OcrReaderView
            settings={settings}
            speechStatus={speechStatus}
            onCaptureCameraFrame={handleCaptureForOcr}
            onSpeakText={(txt) => speak(txt, true)}
            onBack={() => setActiveScreen('monitor')}
          />
        )}

        {activeScreen === 'history' && (
          <HistoryView
            entries={history}
            onRepeatAnnouncement={(txt) => speak(txt, true)}
            onClearHistory={() => {
              clearHistoryStorage();
              setHistory([]);
            }}
            onBack={() => setActiveScreen('monitor')}
          />
        )}

        {activeScreen === 'settings' && (
          <SettingsView
            settings={settings}
            availableVoices={availableVoices}
            cameraStatus={cameraStatus}
            onUpdateSettings={updateSettings}
            onSelectCameraSource={handleSelectCameraSource}
            onEsp32Connect={handleEsp32Connect}
            onEsp32Disconnect={handleEsp32Disconnect}
            onEsp32TestConnection={handleEsp32Test}
            onTestVoice={() =>
              speak('AI Vision Assistant voice output is ready.', true)
            }
            onBack={() => setActiveScreen('monitor')}
          />
        )}

        {activeScreen === 'hardware' && (
          <HardwareSafetyView onBack={() => setActiveScreen('monitor')} />
        )}
      </main>

      {/* Mobile Bottom Thumb Navigation (<= 56px height) */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#1E335A] bg-[#081226]/95 backdrop-blur-md pb-safe md:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {(
            [
              ['monitor', 'Monitor', Camera],
              ['ocr', 'Read Text', BookOpen],
              ['history', 'History', History],
              ['settings', 'Settings', Settings],
            ] as Array<[ActiveScreen, string, typeof Camera]>
          ).map(([screen, label, Icon]) => {
            const isActive = activeScreen === screen;
            return (
              <button
                key={screen}
                type="button"
                onClick={() => setActiveScreen(screen)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  isActive ? 'text-blue-400' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
