import {createWorker, type Worker} from 'tesseract.js';

let workerInstance: Worker | null = null;
let currentWorkerLang = '';

export interface OcrProgressUpdate {
  status: string;
  progress: number;
}

export interface OcrExtractionResult {
  text: string;
  confidence: number;
}

export const SUPPORTED_OCR_LANGUAGES = [
  {code: 'eng', label: 'English (eng)'},
  {code: 'spa', label: 'Spanish (spa)'},
  {code: 'fra', label: 'French (fra)'},
  {code: 'deu', label: 'German (deu)'},
  {code: 'hin', label: 'Hindi (hin)'},
  {code: 'tam', label: 'Tamil (tam)'},
];

export async function extractTextFromImageSource(
  imageSource: HTMLCanvasElement | string | File | Blob,
  language: string,
  onProgress?: (update: OcrProgressUpdate) => void
): Promise<OcrExtractionResult> {
  const targetLang = language || 'eng';

  if (workerInstance && currentWorkerLang !== targetLang) {
    await workerInstance.terminate();
    workerInstance = null;
    currentWorkerLang = '';
  }

  if (!workerInstance) {
    onProgress?.({status: 'Loading OCR engine...', progress: 0.08});
    workerInstance = await createWorker(targetLang, 1, {
      logger: (m) => {
        if (typeof m.progress === 'number') {
          onProgress?.({
            status: m.status || 'Recognizing text...',
            progress: Math.min(0.99, Math.max(0.05, m.progress)),
          });
        }
      },
    });
    currentWorkerLang = targetLang;
  }

  onProgress?.({status: 'Extracting printed text...', progress: 0.35});
  const result = await workerInstance.recognize(imageSource);
  onProgress?.({status: 'Completed', progress: 1});

  return {
    text: (result.data.text || '').trim(),
    confidence: typeof result.data.confidence === 'number' ? result.data.confidence : 0,
  };
}

export async function terminateOcrWorker(): Promise<void> {
  if (workerInstance) {
    await workerInstance.terminate();
    workerInstance = null;
    currentWorkerLang = '';
  }
}
