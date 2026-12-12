import assert from 'node:assert/strict';
import test from 'node:test';
import type {DetectedObject, DistanceCalibrationSettings} from '../types/vision';
import {
  computeFocalLengthFromFov,
  estimateApproximateDistance,
} from './distanceEstimator';
import {deriveEsp32Endpoints, validateEsp32Endpoint} from './esp32Validator';
import {
  buildDetectionAnnouncement,
  buildExperimentalHazardAnnouncement,
  determineDirection,
  shouldSpeakAnnouncement,
} from './visionLogic';

test('determineDirection maps left, center, and right zones accurately', () => {
  assert.equal(determineDirection({x: 20, y: 50, width: 100, height: 100}, 640), 'left');
  assert.equal(determineDirection({x: 270, y: 50, width: 100, height: 100}, 640), 'center');
  assert.equal(determineDirection({x: 500, y: 50, width: 100, height: 100}, 640), 'right');
});

test('estimateApproximateDistance returns Distance unavailable when uncalibrated or unknown class', () => {
  const uncalibrated: DistanceCalibrationSettings = {
    calibrated: false,
    horizontalFovDegrees: 65,
    focalLengthPx: 503,
    referenceFrameWidthPx: 640,
    enableApproximateEstimation: true,
  };
  assert.equal(
    estimateApproximateDistance('chair', 200, 640, 480, uncalibrated).available,
    false
  );
  assert.equal(
    estimateApproximateDistance('chair', 200, 640, 480, uncalibrated).label,
    'Distance unavailable'
  );

  const calibrated: DistanceCalibrationSettings = {
    calibrated: true,
    horizontalFovDegrees: 65,
    focalLengthPx: computeFocalLengthFromFov(640, 65),
    referenceFrameWidthPx: 640,
    enableApproximateEstimation: true,
  };

  // Unknown canonical size class (e.g. book) must return Distance unavailable
  const unknown = estimateApproximateDistance('book', 150, 640, 480, calibrated);
  assert.equal(unknown.available, false);
  assert.equal(unknown.label, 'Distance unavailable');

  // Known canonical size class (person ~1.68m) at 210px height on ~503px focal length => ~4.0m
  const personDist = estimateApproximateDistance('person', 210, 640, 480, calibrated);
  assert.equal(personDist.available, true);
  assert.ok(personDist.meters !== null && personDist.meters > 3.5 && personDist.meters < 4.5);
  assert.match(personDist.label, /^Approx\. /);
});

test('buildDetectionAnnouncement prioritizes hazards and groups people count without identity claims', () => {
  const detections: DetectedObject[] = [
    {
      id: '1',
      label: 'chair',
      score: 0.9,
      bbox: {x: 250, y: 150, width: 120, height: 200},
      direction: 'center',
      distance: {available: false, meters: null, label: 'Distance unavailable', isApproximate: true},
      isHazardCategory: false,
    },
    {
      id: '2',
      label: 'car',
      score: 0.72,
      bbox: {x: 420, y: 120, width: 180, height: 140},
      direction: 'right',
      distance: {available: false, meters: null, label: 'Distance unavailable', isApproximate: true},
      isHazardCategory: true,
    },
  ];
  const result = buildDetectionAnnouncement(detections);
  assert.ok(result);
  assert.equal(result.isHazard, true);
  assert.equal(result.text, 'Car detected on your right.');

  const twoPeople: DetectedObject[] = [
    {
      id: 'p1',
      label: 'person',
      score: 0.88,
      bbox: {x: 40, y: 50, width: 90, height: 220},
      direction: 'left',
      distance: {available: false, meters: null, label: 'Distance unavailable', isApproximate: true},
      isHazardCategory: false,
    },
    {
      id: 'p2',
      label: 'person',
      score: 0.84,
      bbox: {x: 60, y: 60, width: 90, height: 210},
      direction: 'left',
      distance: {available: false, meters: null, label: 'Distance unavailable', isApproximate: true},
      isHazardCategory: false,
    },
  ];
  const peopleMsg = buildDetectionAnnouncement(twoPeople);
  assert.ok(peopleMsg);
  assert.equal(peopleMsg.text, '2 people detected on your left.');
});

test('shouldSpeakAnnouncement enforces cooldowns and allows hazard priority override', () => {
  const record = {lastKey: 'obj:chair:center', lastSpokenAt: 10_000};
  assert.equal(
    shouldSpeakAnnouncement({primaryKey: 'obj:chair:center', isHazard: false}, record, 12_000, 4500),
    false
  );
  assert.equal(
    shouldSpeakAnnouncement({primaryKey: 'obj:chair:center', isHazard: false}, record, 15_000, 4500),
    true
  );
  assert.equal(
    shouldSpeakAnnouncement({primaryKey: 'hazard:car:right', isHazard: true}, record, 12_000, 4500),
    true
  );
});

test('buildExperimentalHazardAnnouncement warns cautiously without claiming safety', () => {
  const text = buildExperimentalHazardAnnouncement([
    {
      type: 'staircase',
      label: 'descending staircase',
      direction: 'center',
      confidence: 'medium',
      cautionNote: 'Steps leading down.',
    },
  ]);
  assert.equal(text, 'Possible descending staircase ahead. Please proceed carefully.');
});

test('deriveEsp32Endpoints normalizes 10.202.59.116 into stream and capture endpoints and flags mixed content', () => {
  const derived = deriveEsp32Endpoints('10.202.59.116', 'https:', 'example.run.app');
  assert.equal(derived.valid, true);
  assert.equal(derived.cameraAddress, 'http://10.202.59.116');
  assert.equal(derived.streamUrl, 'http://10.202.59.116:81/stream');
  assert.equal(derived.snapshotUrl, 'http://10.202.59.116/capture');
  assert.equal(derived.isMixedContentRisk, true);
  assert.equal(derived.isPrivateLanIp, true);

  const localDerived = deriveEsp32Endpoints('http://10.202.59.116', 'http:', 'localhost');
  assert.equal(localDerived.isMixedContentRisk, false);
  assert.equal(localDerived.isLoopbackHost, true);

  const res = validateEsp32Endpoint('192.168.4.1', 'https:');
  assert.equal(res.valid, true);
  assert.equal(res.normalizedUrl, 'http://192.168.4.1/capture');

  const empty = validateEsp32Endpoint('   ', 'https:');
  assert.equal(empty.valid, false);
});
