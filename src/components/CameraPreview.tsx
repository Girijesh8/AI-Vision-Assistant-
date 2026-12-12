import {AlertTriangle, Camera, Wifi} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import type {
  CameraConnectionStatus,
  CameraSourceType,
  DetectedObject,
} from '../types/vision';

interface CameraPreviewProps {
  cameraSource: CameraSourceType;
  cameraStatus: CameraConnectionStatus;
  cameraError: string | null;
  esp32StreamSrc: string;
  esp32ConnectionMode: 'direct' | 'local-bridge';
  videoRef: React.RefObject<HTMLVideoElement | null>;
  snapshotCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  frameSize: {width: number; height: number};
  detections: DetectedObject[];
  isMonitoring: boolean;
  onRetryCamera: () => void;
}

export function CameraPreview({
  cameraSource,
  cameraStatus,
  cameraError,
  esp32StreamSrc,
  esp32ConnectionMode,
  videoRef,
  snapshotCanvasRef,
  frameSize,
  detections,
  isMonitoring,
  onRetryCamera,
}: CameraPreviewProps) {
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const [streamError, setStreamError] = useState(false);

  useEffect(() => {
    setStreamError(false);
  }, [esp32StreamSrc, cameraStatus, cameraSource]);

  // Draw bounding boxes onto the overlay canvas whenever detections or frame dimensions change
  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = frameSize.width || (cameraSource === 'esp32' ? 320 : 640);
    const height = frameSize.height || (cameraSource === 'esp32' ? 240 : 480);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    ctx.clearRect(0, 0, width, height);

    if (detections.length === 0) return;

    ctx.lineWidth = Math.max(2, Math.round(width / 160));
    const fontSize = Math.max(11, Math.round(width / 26));
    ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;

    for (const det of detections) {
      const {x, y, width: bw, height: bh} = det.bbox;
      const strokeColor = det.isHazardCategory ? '#F59E0B' : '#60A5FA';
      const labelBg = det.isHazardCategory ? '#B45309' : '#1D4ED8';

      ctx.strokeStyle = strokeColor;
      ctx.strokeRect(x, y, bw, bh);

      const pct = Math.round(det.score * 100);
      const distPart = det.distance.available
        ? ` · ~${det.distance.meters?.toFixed(1)}m`
        : '';
      const labelText = `${det.label} ${pct}% · ${det.direction}${distPart}`;

      const textMetrics = ctx.measureText(labelText);
      const padX = 6;
      const boxHeight = fontSize + 8;
      const textY = y > boxHeight + 3 ? y - boxHeight : y;

      ctx.fillStyle = labelBg;
      ctx.fillRect(x, textY, Math.min(width - x, textMetrics.width + padX * 2), boxHeight);

      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'top';
      ctx.fillText(labelText, x + padX, textY + 4);
    }
  }, [detections, frameSize, cameraSource]);

  const showLiveFeed = cameraStatus === 'connected';
  const showEsp32Mjpeg =
    cameraSource === 'esp32' && showLiveFeed && Boolean(esp32StreamSrc) && !streamError;

  return (
    <section
      aria-label="Live camera preview"
      className="relative overflow-hidden rounded-xl border border-[#1E335A] bg-[#050C1A]"
    >
      <div
        className={`relative w-full ${
          showLiveFeed ? 'aspect-[4/3] sm:aspect-video' : 'aspect-[16/10] sm:aspect-video'
        }`}
      >
        {/* Phone Camera Video Feed */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`h-full w-full object-cover ${
            cameraSource === 'phone' && showLiveFeed ? 'block' : 'hidden'
          }`}
          aria-label="Phone rear camera video stream"
        />

        {/* ESP32-CAM Live MJPEG Stream (:81/stream) */}
        {showEsp32Mjpeg && (
          <img
            src={esp32StreamSrc}
            alt="ESP32-CAM live MJPEG video stream"
            referrerPolicy="no-referrer"
            onError={() => setStreamError(true)}
            className="h-full w-full object-contain"
          />
        )}

        {/* ESP32-CAM Snapshot Canvas (used as fallback if MJPEG stream unavailable) */}
        <canvas
          ref={snapshotCanvasRef}
          data-testid="snapshot-canvas"
          className={`h-full w-full object-contain ${
            cameraSource === 'esp32' && showLiveFeed && !showEsp32Mjpeg ? 'block' : 'hidden'
          }`}
          aria-label="ESP32-CAM snapshot preview"
        />

        {/* Real-time Bounding Box Overlay */}
        <canvas
          ref={overlayRef}
          data-testid="detection-overlay-canvas"
          className={`pointer-events-none absolute inset-0 h-full w-full ${
            cameraSource === 'esp32' ? 'object-contain' : 'object-cover'
          }`}
          aria-hidden="true"
        />

        {/* Subtle bottom contrast scrim when live */}
        {showLiveFeed && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#050C1A]/90 to-transparent" />
        )}

        {/* Live Status Corner Readout */}
        {showLiveFeed && (
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-100">
            <span>
              {isMonitoring ? 'Active monitoring' : 'Live feed'} ·{' '}
              {cameraSource === 'phone'
                ? 'Rear camera'
                : showEsp32Mjpeg
                  ? `ESP32-CAM stream (${esp32ConnectionMode === 'local-bridge' ? 'local bridge' : 'direct'})`
                  : 'ESP32-CAM snapshots'}
            </span>
            <span className="font-mono tabular-nums text-blue-200">
              {frameSize.width}×{frameSize.height} · {detections.length}{' '}
              {detections.length === 1 ? 'object' : 'objects'}
            </span>
          </div>
        )}

        {/* Standby or Error State */}
        {!showLiveFeed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
            {cameraStatus === 'error' && cameraError ? (
              <div className="max-w-md space-y-3">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-950/60 text-amber-300">
                  <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    Camera Unavailable
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-200 sm:text-sm">
                    {cameraError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRetryCamera}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
                >
                  Retry Connection
                </button>
              </div>
            ) : cameraStatus === 'connecting' ? (
              <div className="max-w-sm space-y-3">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-blue-400/40 bg-blue-950/60 text-blue-300">
                  {cameraSource === 'phone' ? (
                    <Camera className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <p className="text-sm font-medium text-white">
                  {cameraSource === 'phone'
                    ? 'Requesting smartphone camera permission...'
                    : 'Connecting to ESP32-CAM snapshot & stream endpoints...'}
                </p>
              </div>
            ) : (
              <div className="max-w-md space-y-2">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[#243B6B] bg-[#0E1C36] text-blue-300">
                  {cameraSource === 'phone' ? (
                    <Camera className="h-5 w-5" aria-hidden="true" />
                  ) : (
                    <Wifi className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <h3 className="text-base font-semibold text-white">
                  {cameraSource === 'phone'
                    ? 'Phone Camera Standby'
                    : 'ESP32-CAM Disconnected'}
                </h3>
                <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
                  {cameraSource === 'phone'
                    ? 'Select Start Monitoring or Manual Capture to activate the rear camera.'
                    : 'Verify the ESP32-CAM IP address below and select Connect to start the live GC2145 stream.'}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
