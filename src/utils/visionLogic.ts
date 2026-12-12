import type {
  BoundingBox,
  DetectedObject,
  DirectionZone,
  ExperimentalHazard,
} from '../types/vision';

const VEHICLE_AND_HAZARD_CLASSES = new Set([
  'car',
  'bus',
  'truck',
  'motorcycle',
  'bicycle',
  'train',
  'traffic light',
  'stop sign',
  'fire hydrant',
]);

export function isHazardObjectClass(label: string): boolean {
  return VEHICLE_AND_HAZARD_CLASSES.has(label.toLowerCase());
}

/**
 * Determines image-relative horizontal zone from bounding box center.
 */
export function determineDirection(bbox: BoundingBox, frameWidth: number): DirectionZone {
  if (frameWidth <= 0) return 'center';
  const centerX = bbox.x + bbox.width / 2;
  const ratio = centerX / frameWidth;
  if (ratio < 0.35) return 'left';
  if (ratio > 0.65) return 'right';
  return 'center';
}

export function directionPhrase(direction: DirectionZone): string {
  switch (direction) {
    case 'left':
      return 'on your left';
    case 'right':
      return 'on your right';
    case 'center':
    default:
      return 'ahead';
  }
}

export function capitalizeLabel(label: string): string {
  if (!label) return '';
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * Builds concise, calm spoken feedback prioritizing people count and hazards.
 * Never claims a path is safe and never fabricates identities or attributes.
 */
export function buildDetectionAnnouncement(objects: DetectedObject[]): {
  text: string;
  primaryKey: string;
  isHazard: boolean;
} | null {
  if (objects.length === 0) return null;

  // Prioritize vehicle/hazard classes first
  const sorted = [...objects].sort((a, b) => {
    if (a.isHazardCategory !== b.isHazardCategory) {
      return a.isHazardCategory ? -1 : 1;
    }
    return b.score - a.score;
  });

  const people = sorted.filter((o) => o.label.toLowerCase() === 'person');
  const primary = sorted[0];

  // If primary is a hazard vehicle/obstacle, announce it immediately
  if (primary.isHazardCategory) {
    const distSuffix = primary.distance.available
      ? `, approximately ${primary.distance.meters?.toFixed(1)} meters`
      : '';
    return {
      text: `${capitalizeLabel(primary.label)} detected ${directionPhrase(primary.direction)}${distSuffix}.`,
      primaryKey: `hazard:${primary.label}:${primary.direction}`,
      isHazard: true,
    };
  }

  // Group people detections cleanly without guessing identity/age/emotions
  if (people.length > 0 && primary.label.toLowerCase() === 'person') {
    if (people.length === 1) {
      const p = people[0];
      const distSuffix = p.distance.available
        ? `, approximately ${p.distance.meters?.toFixed(1)} meters`
        : '';
      return {
        text: `Person ${directionPhrase(p.direction)}${distSuffix}.`,
        primaryKey: `person:1:${p.direction}`,
        isHazard: false,
      };
    }

    const dirs = Array.from(new Set(people.map((p) => p.direction)));
    const dirSummary =
      dirs.length === 1 ? directionPhrase(dirs[0]) : 'in view';
    return {
      text: `${people.length} people detected ${dirSummary}.`,
      primaryKey: `person:${people.length}:${dirs.join(',')}`,
      isHazard: false,
    };
  }

  const distSuffix = primary.distance.available
    ? `, approximately ${primary.distance.meters?.toFixed(1)} meters`
    : '';

  return {
    text: `${capitalizeLabel(primary.label)} ${directionPhrase(primary.direction)}${distSuffix}.`,
    primaryKey: `obj:${primary.label}:${primary.direction}`,
    isHazard: false,
  };
}

/**
 * Formats experimental staircase/hazard announcements carefully without claiming safety.
 */
export function buildExperimentalHazardAnnouncement(
  hazards: ExperimentalHazard[]
): string | null {
  if (!hazards || hazards.length === 0) return null;
  const top = hazards[0];
  const dir = directionPhrase(top.direction);
  if (top.type === 'staircase' || top.type === 'step') {
    return `Possible ${top.label} ${dir}. Please proceed carefully.`;
  }
  return `Experimental alert: possible ${top.label} ${dir}. ${top.cautionNote}`;
}

export interface CooldownRecord {
  lastKey: string;
  lastSpokenAt: number;
}

/**
 * Suppresses continuous repetition of identical objects within cooldownMs,
 * while allowing higher-priority hazard alerts to bypass ordinary cooldowns if key changed.
 */
export function shouldSpeakAnnouncement(
  candidate: {primaryKey: string; isHazard: boolean},
  record: CooldownRecord,
  nowMs: number,
  cooldownMs: number
): boolean {
  const elapsed = nowMs - record.lastSpokenAt;
  if (candidate.isHazard && candidate.primaryKey !== record.lastKey) {
    return elapsed >= Math.min(1500, cooldownMs);
  }
  if (candidate.primaryKey === record.lastKey) {
    return elapsed >= cooldownMs;
  }
  // Different non-hazard object: wait at least 40% of cooldown so voice stays calm
  return elapsed >= Math.max(1200, Math.round(cooldownMs * 0.4));
}
