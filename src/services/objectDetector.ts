import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import type {DetectedObject, DistanceCalibrationSettings, ModelLoadStatus} from '../types/vision';
import {estimateApproximateDistance} from '../utils/distanceEstimator';
import {determineDirection, isHazardObjectClass} from '../utils/visionLogic';

let cachedModel: cocoSsd.ObjectDetection | null = null;
let loadPromise: Promise<cocoSsd.ObjectDetection> | null = null;
let inferenceBusy = false;

export async function loadObjectDetectionModel(
  onStatus?: (status: ModelLoadStatus, detail?: string) => void
): Promise<cocoSsd.ObjectDetection> {
  if (cachedModel) {
    onStatus?.('ready');
    return cachedModel;
  }
  if (loadPromise) {
    return loadPromise;
  }

  onStatus?.('loading', 'Initializing TensorFlow.js & COCO-SSD');
  loadPromise = (async () => {
    try {
      await tf.ready();
      // Prefer WebGL on mobile/desktop if available; fallback to CPU cleanly
      if (tf.getBackend() !== 'webgl') {
        try {
          await tf.setBackend('webgl');
        } catch {
          await tf.setBackend('cpu');
        }
      }
      const model = await cocoSsd.load({base: 'lite_mobilenet_v2'});
      cachedModel = model;
      onStatus?.('ready');
      return model;
    } catch (error) {
      loadPromise = null;
      const message =
        error instanceof Error ? error.message : 'Failed to load COCO-SSD model.';
      onStatus?.('error', message);
      throw error;
    }
  })();

  return loadPromise;
}

export async function detectObjectsInCanvas(
  canvas: HTMLCanvasElement,
  confidenceThreshold: number,
  calibration: DistanceCalibrationSettings
): Promise<DetectedObject[]> {
  if (inferenceBusy) {
    return [];
  }
  if (!cachedModel) {
    throw new Error('Object detection model is not loaded yet.');
  }

  inferenceBusy = true;
  try {
    const predictions = await cachedModel.detect(canvas, 12, confidenceThreshold);
    const frameWidth = canvas.width;
    const frameHeight = canvas.height;

    return predictions
      .filter((p) => p.score >= confidenceThreshold)
      .map((p, index) => {
        const [x, y, width, height] = p.bbox;
        const bbox = {x, y, width, height};
        const direction = determineDirection(bbox, frameWidth);
        const distance = estimateApproximateDistance(
          p.class,
          height,
          frameWidth,
          frameHeight,
          calibration
        );

        return {
          id: `${Date.now()}-${index}-${p.class}`,
          label: p.class,
          score: p.score,
          bbox,
          direction,
          distance,
          isHazardCategory: isHazardObjectClass(p.class),
        };
      });
  } finally {
    inferenceBusy = false;
  }
}

export function isModelLoaded(): boolean {
  return cachedModel !== null;
}
