export interface Esp32DerivedEndpoints {
  valid: boolean;
  cameraAddress: string;
  streamUrl: string;
  snapshotUrl: string;
  isMixedContentRisk: boolean;
  isPrivateLanIp: boolean;
  isLoopbackHost: boolean;
  errorMessage?: string;
  advisoryMessage?: string;
}

export function isPrivateLanHostname(host: string): boolean {
  const clean = host.toLowerCase();
  return (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(clean) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(clean) ||
    clean.endsWith('.local')
  );
}

/**
 * Normalizes an ESP32-CAM address/IP (e.g. "10.202.59.116" or "http://10.202.59.116")
 * into its base camera address, port-81 MJPEG live stream URL, and /capture snapshot URL,
 * while detecting HTTPS mixed-content and private network restrictions.
 */
export function deriveEsp32Endpoints(
  rawInput: string,
  pageProtocol: string = typeof window !== 'undefined' ? window.location.protocol : 'https:',
  pageHostname: string = typeof window !== 'undefined' ? window.location.hostname : ''
): Esp32DerivedEndpoints {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      cameraAddress: '',
      streamUrl: '',
      snapshotUrl: '',
      isMixedContentRisk: false,
      isPrivateLanIp: false,
      isLoopbackHost: false,
      errorMessage:
        'Enter the ESP32-CAM IP address or URL (for example, http://10.202.59.116).',
    };
  }

  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return {
      valid: false,
      cameraAddress: trimmed,
      streamUrl: '',
      snapshotUrl: '',
      isMixedContentRisk: false,
      isPrivateLanIp: false,
      isLoopbackHost: false,
      errorMessage: 'Invalid IP or URL format. Example: http://10.202.59.116',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      cameraAddress: parsed.toString(),
      streamUrl: '',
      snapshotUrl: '',
      isMixedContentRisk: false,
      isPrivateLanIp: false,
      isLoopbackHost: false,
      errorMessage: 'Only HTTP or HTTPS ESP32-CAM addresses are supported.',
    };
  }

  const host = parsed.hostname;
  const baseOrigin = `${parsed.protocol}//${parsed.host}`;

  // Derive standard AI-Thinker / GC2145 ESP32-CAM endpoints:
  // Base: http://<ip>, Stream: http://<ip>:81/stream, Snapshot: http://<ip>/capture
  const streamOrigin =
    parsed.port && parsed.port !== '80'
      ? baseOrigin
      : `${parsed.protocol}//${host}:81`;

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  const snapshotUrl =
    cleanPath && cleanPath !== '/stream'
      ? `${baseOrigin}${cleanPath}`
      : `${baseOrigin}/capture`;

  const streamUrl = `${streamOrigin}/stream`;

  const isPrivateLanIp = isPrivateLanHostname(host);
  const isLoopbackHost =
    pageHostname === 'localhost' ||
    pageHostname === '127.0.0.1' ||
    pageHostname === '[::1]';

  const isMixedContentRisk =
    pageProtocol === 'https:' &&
    parsed.protocol === 'http:' &&
    host !== 'localhost' &&
    host !== '127.0.0.1';

  let advisoryMessage: string | undefined;
  if (isMixedContentRisk) {
    advisoryMessage =
      'HTTPS Mixed-Content Restriction: Browsers block HTTPS pages from connecting to plain HTTP local IP addresses like ' +
      `${baseOrigin}. Run the app locally (npm run dev on http://localhost:3000) on the same Wi-Fi network as the ESP32-CAM, or use a local HTTPS gateway.`;
  } else if (isPrivateLanIp && !isLoopbackHost && pageProtocol === 'http:') {
    advisoryMessage =
      'Ensure your device is on the same Wi-Fi network as the ESP32-CAM and browser Local Network Access / CORS permissions allow requests.';
  } else if (isPrivateLanIp && isLoopbackHost) {
    advisoryMessage =
      'Running locally on localhost. If the ESP32-CAM firmware omits CORS headers on /capture, the local-only server bridge will relay snapshots strictly within your local machine.';
  }

  return {
    valid: true,
    cameraAddress: baseOrigin,
    streamUrl,
    snapshotUrl,
    isMixedContentRisk,
    isPrivateLanIp,
    isLoopbackHost,
    advisoryMessage,
  };
}

/**
 * Backward-compatible helper validating a direct snapshot endpoint URL.
 */
export function validateEsp32Endpoint(
  rawInput: string,
  pageProtocol: string = typeof window !== 'undefined' ? window.location.protocol : 'https:'
) {
  const derived = deriveEsp32Endpoints(rawInput, pageProtocol);
  return {
    valid: derived.valid,
    normalizedUrl: derived.snapshotUrl,
    isMixedContentRisk: derived.isMixedContentRisk,
    isPrivateLanIp: derived.isPrivateLanIp,
    errorMessage: derived.errorMessage,
    advisoryMessage: derived.advisoryMessage,
  };
}
