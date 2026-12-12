import {
  ArrowLeft,
  Camera,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import {useRef, useState} from 'react';
import {extractTextFromImageSource, SUPPORTED_OCR_LANGUAGES} from '../services/ocrEngine';
import {speechEngine} from '../services/speechEngine';
import type {AppSettings, SpeechStatus} from '../types/vision';

interface OcrReaderViewProps {
  settings: AppSettings;
  speechStatus: SpeechStatus;
  onCaptureCameraFrame: () => Promise<HTMLCanvasElement | null>;
  onSpeakText: (text: string) => void;
  onBack: () => void;
}

export function OcrReaderView({
  settings,
  speechStatus,
  onCaptureCameraFrame,
  onSpeakText,
  onBack,
}: OcrReaderViewProps) {
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const capturedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCaptureFromCamera = async () => {
    setErrorMessage(null);
    const canvas = await onCaptureCameraFrame();
    if (!canvas) {
      setErrorMessage(
        'No active camera frame available. Start the camera or upload a photo of printed text below.'
      );
      return;
    }
    capturedCanvasRef.current = canvas;
    setCapturedPreviewUrl(canvas.toDataURL('image/jpeg', 0.92));
    setExtractedText('');
    setOcrConfidence(null);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        capturedCanvasRef.current = canvas;
        setCapturedPreviewUrl(canvas.toDataURL('image/jpeg', 0.92));
        setExtractedText('');
        setOcrConfidence(null);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setErrorMessage('Could not load the selected image file.');
    };
    img.src = url;
  };

  const handleExtractText = async () => {
    if (!capturedCanvasRef.current) {
      setErrorMessage('Capture a camera frame or select a document image first.');
      return;
    }
    setErrorMessage(null);
    setIsExtracting(true);
    setProgressPct(5);
    setProgressText('Initializing OCR engine...');

    try {
      const result = await extractTextFromImageSource(
        capturedCanvasRef.current,
        settings.ocrLanguage,
        (update) => {
          setProgressText(update.status);
          setProgressPct(Math.round(update.progress * 100));
        }
      );

      if (!result.text) {
        setExtractedText('');
        setOcrConfidence(null);
        setErrorMessage(
          'No readable printed text was detected. Hold the camera steady in clear lighting and capture another image.'
        );
        onSpeakText('No readable text detected. Please capture another image.');
      } else {
        setExtractedText(result.text);
        setOcrConfidence(Math.round(result.confidence));
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'OCR text extraction failed.'
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const langLabel =
    SUPPORTED_OCR_LANGUAGES.find((l) => l.code === settings.ocrLanguage)?.label ||
    settings.ocrLanguage;

  return (
    <div className="space-y-6">
      {/* Screen Header with Working Back Option */}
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
              Book &amp; Document OCR Reader
            </h1>
            <p className="text-xs text-slate-300">
              On-device Tesseract OCR · Language: {langLabel}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Capture Frame & Extraction Controls */}
        <div className="space-y-4 lg:col-span-5">
          <div className="overflow-hidden rounded-xl border border-[#1E335A] bg-[#050C1A]">
            {capturedPreviewUrl ? (
              <img
                src={capturedPreviewUrl}
                alt="Captured printed document frame for OCR"
                referrerPolicy="no-referrer"
                className="aspect-[4/3] w-full object-contain"
              />
            ) : (
              <div className="flex aspect-[4/3] flex-col items-center justify-center p-6 text-center">
                <FileText className="h-10 w-10 text-blue-300" aria-hidden="true" />
                <p className="mt-3 text-sm font-medium text-white">
                  No document frame captured
                </p>
                <p className="mt-1 text-xs text-slate-300">
                  Capture from the live camera or upload an image of printed text, books, or signboards.
                </p>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void handleCaptureFromCamera()}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap"
            >
              <Camera className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>Capture Text</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExtractText()}
              disabled={!capturedPreviewUrl || isExtracting}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-blue-400/50 bg-[#0E1C36] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap"
            >
              <FileText className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{isExtracting ? 'Extracting...' : 'Extract Text'}</span>
            </button>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="sr-only"
              id="ocr-image-upload"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#243B6B] bg-[#0B172E] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-[#132445] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Load Document Image File</span>
            </button>
          </div>

          {isExtracting && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl border border-[#1E335A] bg-[#0E1C36] p-4"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-200">
                <span>{progressText}</span>
                <span className="font-mono tabular-nums">{progressPct}%</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#081226]">
                <div
                  className="h-full bg-blue-500 transition-all duration-200"
                  style={{width: `${progressPct}%`}}
                />
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-amber-400/40 bg-amber-950/60 p-4 text-sm text-amber-100"
            >
              <p>{errorMessage}</p>
            </div>
          )}
        </div>

        {/* Right: Extracted Text Display & Speech Playback Controls */}
        <div className="flex flex-col space-y-4 lg:col-span-7">
          <div className="flex flex-1 flex-col rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E335A] pb-3">
              <h2 className="text-base font-semibold text-white">
                Extracted Printed Text
              </h2>
              <span className="text-xs text-slate-300 font-mono tabular-nums">
                {ocrConfidence !== null
                  ? `Mean OCR confidence: ${ocrConfidence}%`
                  : 'Ready'}
              </span>
            </div>

            <label htmlFor="extracted-ocr-text" className="sr-only">
              Extracted text output
            </label>
            <textarea
              id="extracted-ocr-text"
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder="Extracted book pages, notices, product labels, or signs will appear here after running Extract Text."
              rows={9}
              className="mt-3 w-full flex-1 resize-y rounded-lg border border-[#243B6B] bg-[#081226] p-4 text-base leading-relaxed text-white placeholder:text-slate-400 focus:border-blue-400 focus:outline-none"
            />

            {/* Voice Reading Controls */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              <button
                type="button"
                onClick={() => onSpeakText(extractedText)}
                disabled={!extractedText.trim()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Read Aloud</span>
              </button>

              <button
                type="button"
                onClick={() => speechEngine.pause()}
                disabled={speechStatus !== 'speaking'}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#243B6B] bg-[#0B172E] px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Pause Reading</span>
              </button>

              <button
                type="button"
                onClick={() => speechEngine.resume()}
                disabled={speechStatus !== 'paused'}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#243B6B] bg-[#0B172E] px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Resume Reading</span>
              </button>

              <button
                type="button"
                onClick={() => speechEngine.stop()}
                disabled={speechStatus !== 'speaking' && speechStatus !== 'paused'}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#243B6B] bg-[#0B172E] px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Square className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Stop Reading</span>
              </button>

              <button
                type="button"
                onClick={() => onSpeakText(extractedText)}
                disabled={!extractedText.trim()}
                className="col-span-2 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#243B6B] bg-[#0B172E] px-3 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-1 whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Repeat Reading</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
