import 'dotenv/config';
import express, {type Request, type Response} from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface HazardDetectionPayload {
  imageBase64?: string;
  mimeType?: string;
  userConsented?: boolean;
  mode?: 'hazards' | 'scene';
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripDataUrlPrefix(input: string): {base64: string; detectedMime: string | null} {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(input.trim());
  if (match) {
    return {detectedMime: match[1], base64: match[2]};
  }
  return {detectedMime: null, base64: input.trim()};
}

function mapGeminiError(error: unknown): {status: number; message: string; code: string} {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Cloud hazard analysis rate limit reached. Please wait a moment before trying again.',
    };
  }
  if (
    lower.includes('403') ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      code: 'API_KEY_ERROR',
      message: 'Server Gemini API key is invalid or unauthorized. Check Settings > Secrets.',
    };
  }
  if (lower.includes('fetch') || lower.includes('network') || lower.includes('enotfound')) {
    return {
      status: 503,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach cloud analysis service. Check internet connectivity.',
    };
  }
  return {
    status: 502,
    code: 'ANALYSIS_FAILED',
    message: 'Cloud hazard analysis failed. Local on-device detection remains available.',
  };
}

function isPrivateLanTargetHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === '169.254.169.254' || host.startsWith('169.254.')) return false;
  return (
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host) ||
    host.endsWith('.local')
  );
}

function isLocalClientRequest(req: Request): boolean {
  // Never allow local hardware relay on hosted Cloud Run or behind public reverse proxies
  if (process.env.K_SERVICE || req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']) {
    return false;
  }
  const remote = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return (
    remote === '127.0.0.1' ||
    remote === '::1' ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(remote) ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(remote) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(remote)
  );
}

function parseAllowedEsp32Target(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!isPrivateLanTargetHost(parsed.hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '6mb'}));

  app.get('/api/health', (req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      localEsp32BridgeAllowed: isLocalClientRequest(req),
    });
  });

  // Strictly local-only bridge for testing ESP32-CAM on localhost / same LAN without CORS blocks.
  // Returns 403 Forbidden on any public or cloud deployment so the ESP32 camera is never exposed publicly.
  app.get('/api/local-esp32/snapshot', async (req: Request, res: Response) => {
    if (!isLocalClientRequest(req)) {
      res.status(403).json({
        error: 'Local ESP32 bridge is disabled outside local private-network execution.',
      });
      return;
    }

    const target = parseAllowedEsp32Target(req.query.url);
    if (!target) {
      res.status(400).json({
        error: 'Target must be a valid private LAN ESP32-CAM HTTP endpoint.',
      });
      return;
    }

    const timeoutMs = Math.min(10000, Math.max(1000, Number(req.query.timeoutMs) || 4500));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const upstream = await fetch(target.toString(), {
        method: 'GET',
        signal: controller.signal,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: `ESP32-CAM returned HTTP ${upstream.status} ${upstream.statusText}`,
        });
        return;
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        res.status(504).json({
          error: `ESP32-CAM snapshot timed out after ${timeoutMs} ms.`,
        });
        return;
      }
      res.status(502).json({
        error: `Could not reach local ESP32-CAM at ${target.origin}. Check power and Wi-Fi connection.`,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/local-esp32/stream', async (req: Request, res: Response) => {
    if (!isLocalClientRequest(req)) {
      res.status(403).send('Local ESP32 stream bridge is disabled outside local execution.');
      return;
    }

    const target = parseAllowedEsp32Target(req.query.url);
    if (!target) {
      res.status(400).send('Target must be a valid private LAN ESP32-CAM stream URL.');
      return;
    }

    const controller = new AbortController();
    req.on('close', () => {
      controller.abort();
    });

    try {
      const upstream = await fetch(target.toString(), {
        method: 'GET',
        signal: controller.signal,
      });

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).send('Unable to open ESP32-CAM MJPEG stream.');
        return;
      }

      const contentType =
        upstream.headers.get('content-type') || 'multipart/x-mixed-replace; boundary=frame';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');

      const reader = upstream.body.getReader();
      while (true) {
        const {done, value} = await reader.read();
        if (done || controller.signal.aborted) break;
        if (value) {
          res.write(Buffer.from(value));
        }
      }
      res.end();
    } catch {
      if (!res.headersSent) {
        res.status(502).send('ESP32-CAM stream disconnected.');
      } else {
        res.end();
      }
    }
  });

  app.post('/api/analyze-hazards', async (req: Request, res: Response) => {
    const body = (req.body || {}) as HazardDetectionPayload;

    if (body.userConsented !== true) {
      res.status(400).json({
        error: 'Cloud image analysis requires explicit user consent before transmitting camera frames.',
        code: 'CONSENT_REQUIRED',
      });
      return;
    }

    if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
      res.status(400).json({
        error: 'A captured camera frame is required for analysis.',
        code: 'INVALID_IMAGE',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Cloud hazard analysis is unavailable because GEMINI_API_KEY is not configured on the server.',
        code: 'NOT_CONFIGURED',
      });
      return;
    }

    const {base64, detectedMime} = stripDataUrlPrefix(body.imageBase64);
    const mimeType = detectedMime || body.mimeType || 'image/jpeg';

    if (base64.length > 5_500_000) {
      res.status(413).json({
        error: 'Captured frame exceeds maximum upload size.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }

    const mode = body.mode === 'scene' ? 'scene' : 'hazards';

    const systemInstruction = [
      'You are an experimental assistive vision module helping a visually impaired user understand potential hazards in a single camera frame.',
      'Strict safety rules:',
      '1. Never claim or imply that a path is safe, clear, or unobstructed.',
      '2. Never guess or describe a person identity, name, age, gender, or emotion.',
      '3. Focus strictly on visible staircases, steps, curbs, drop-offs, low-hanging or ground obstacles, vehicles, doors, and spatial layout (left, center, right).',
      '4. If uncertain or image quality is poor, report low confidence or empty hazards rather than inventing objects.',
      '5. Keep descriptions concise, calm, factual, and suitable for spoken audio.',
    ].join('\n');

    const promptText =
      mode === 'scene'
        ? 'Provide an objective, concise assistive summary of what is visibly ahead (left, center, right), highlighting any possible staircases, steps, vehicles, or obstacles. Never state the path is safe.'
        : 'Inspect this image specifically for experimental staircase, step, curb, drop-off, vehicle, or obstacle hazards. Report only what is clearly visible and mark experimental confidence.';

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: base64,
              },
            },
            {
              text: promptText,
            },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hazards: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: {
                      type: Type.STRING,
                      description: 'One of: staircase, step, obstacle, vehicle, drop_off, other',
                    },
                    label: {
                      type: Type.STRING,
                      description: 'Short plain-language hazard name, e.g. descending staircase',
                    },
                    direction: {
                      type: Type.STRING,
                      description: 'One of: left, center, right',
                    },
                    confidence: {
                      type: Type.STRING,
                      description: 'One of: low, medium, high',
                    },
                    cautionNote: {
                      type: Type.STRING,
                      description: 'Short spoken caution phrase, never claiming safety',
                    },
                  },
                  required: ['type', 'label', 'direction', 'confidence', 'cautionNote'],
                },
              },
              sceneSummary: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence objective summary of visible surroundings.',
              },
            },
            required: ['hazards', 'sceneSummary'],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        hazards?: Array<{
          type?: string;
          label?: string;
          direction?: string;
          confidence?: string;
          cautionNote?: string;
        }>;
        sceneSummary?: string;
      };

      res.json({
        experimental: true,
        source: 'cloud-gemini',
        analyzedAt: new Date().toISOString(),
        hazards: Array.isArray(parsed.hazards) ? parsed.hazards : [],
        sceneSummary: typeof parsed.sceneSummary === 'string' ? parsed.sceneSummary : '',
      });
    } catch (error) {
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({
        error: mapped.message,
        code: mapped.code,
      });
    }
  });

  if (!isProduction) {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Vision Assistant server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
