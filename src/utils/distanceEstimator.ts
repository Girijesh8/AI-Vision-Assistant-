import type {DistanceCalibrationSettings, DistanceEstimate} from '../types/vision';

/**
 * Known typical physical heights (in meters) for specific COCO-SSD classes
 * used strictly when camera calibration is enabled.
 * Note: Objects without reliable canonical height (e.g. abstract/variable items)
 * intentionally return "Distance unavailable."
 */
export const KNOWN_OBJECT_HEIGHTS_METERS: Record<string, {heightM: number; label: string}> = {
  person: {heightM: 1.68, label: 'avg. standing adult height 1.68m'},
  chair: {heightM: 0.85, label: 'typical chair height 0.85m'},
  bottle: {heightM: 0.24, label: 'standard bottle height 0.24m'},
  car: {heightM: 1.5, label: 'typical passenger car height 1.50m'},
  bus: {heightM: 3.1, label: 'typical bus height 3.10m'},
  bicycle: {heightM: 1.05, label: 'typical bicycle height 1.05m'},
  'dining table': {heightM: 0.75, label: 'typical table height 0.75m'},
  backpack: {heightM: 0.45, label: 'typical backpack height 0.45m'},
};

/**
 * Computes effective focal length in pixels from horizontal FOV and frame width:
 * f_px = (frameWidth / 2) / tan(fov / 2)
 */
export function computeFocalLengthFromFov(
  frameWidthPx: number,
  horizontalFovDegrees: number
): number {
  if (frameWidthPx <= 0 || horizontalFovDegrees <= 5 || horizontalFovDegrees >= 170) {
    return 0;
  }
  const rad = (horizontalFovDegrees * Math.PI) / 180;
  return frameWidthPx / 2 / Math.tan(rad / 2);
}

/**
 * Estimates approximate metric distance using calibrated pinhole camera geometry:
 * D = (realHeight * focalLengthPxScaled) / bboxHeightPx
 *
 * Strictly returns "Distance unavailable." unless:
 * 1. User has enabled approximate distance estimation & calibrated camera geometry.
 * 2. The detected class has a documented canonical physical height.
 * 3. Bounding box height is valid (> 8px and not clipped severely at frame edge).
 */
export function estimateApproximateDistance(
  label: string,
  bboxHeightPx: number,
  frameWidthPx: number,
  frameHeightPx: number,
  calibration: DistanceCalibrationSettings
): DistanceEstimate {
  const unavailable: DistanceEstimate = {
    available: false,
    meters: null,
    label: 'Distance unavailable',
    isApproximate: true,
  };

  if (!calibration.enableApproximateEstimation || !calibration.calibrated) {
    return unavailable;
  }

  const normalizedLabel = label.toLowerCase();
  const known = KNOWN_OBJECT_HEIGHTS_METERS[normalizedLabel];
  if (!known) {
    return unavailable;
  }

  if (bboxHeightPx < 12 || frameWidthPx <= 0 || frameHeightPx <= 0) {
    return unavailable;
  }

  // If the object fills >95% of frame height, it is likely cropped; geometry is unreliable.
  if (bboxHeightPx / frameHeightPx > 0.95) {
    return unavailable;
  }

  const baseFocalPx =
    calibration.focalLengthPx > 0
      ? calibration.focalLengthPx
      : computeFocalLengthFromFov(
          calibration.referenceFrameWidthPx || frameWidthPx,
          calibration.horizontalFovDegrees
        );

  if (baseFocalPx <= 0) {
    return unavailable;
  }

  // Scale focal length proportionally if runtime video width differs from calibration width
  const refWidth = calibration.referenceFrameWidthPx > 0 ? calibration.referenceFrameWidthPx : frameWidthPx;
  const scaledFocalPx = baseFocalPx * (frameWidthPx / refWidth);

  const rawMeters = (known.heightM * scaledFocalPx) / bboxHeightPx;

  // Reject physically implausible outliers (< 0.25m or > 40m)
  if (!Number.isFinite(rawMeters) || rawMeters < 0.25 || rawMeters > 40) {
    return unavailable;
  }

  const rounded = rawMeters < 3 ? Math.round(rawMeters * 10) / 10 : Math.round(rawMeters * 2) / 2;

  return {
    available: true,
    meters: rounded,
    label: `Approx. ${rounded.toFixed(1)} m`,
    isApproximate: true,
    referenceUsed: known.label,
  };
}
