import type {ExperimentalHazardResponse} from '../types/vision';

export interface ServerHealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  localEsp32BridgeAllowed?: boolean;
}

export async function checkCloudAnalysisHealth(): Promise<ServerHealthStatus> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return {ok: false, geminiConfigured: false, localEsp32BridgeAllowed: false};
    return (await res.json()) as ServerHealthStatus;
  } catch {
    return {ok: false, geminiConfigured: false, localEsp32BridgeAllowed: false};
  }
}

export async function analyzeExperimentalHazards(params: {
  imageDataUrl: string;
  userConsented: boolean;
  mode: 'hazards' | 'scene';
}): Promise<ExperimentalHazardResponse> {
  if (!params.userConsented) {
    throw new Error('Explicit user consent is required before sending any camera image to cloud analysis.');
  }

  const response = await fetch('/api/analyze-hazards', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      imageBase64: params.imageDataUrl,
      mimeType: 'image/jpeg',
      userConsented: params.userConsented,
      mode: params.mode,
    }),
  });

  const payload = (await response.json()) as ExperimentalHazardResponse & {error?: string};
  if (!response.ok) {
    throw new Error(payload.error || `Cloud hazard analysis failed (${response.status}).`);
  }

  return payload;
}
