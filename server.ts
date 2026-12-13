import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import dotenv from 'dotenv';
import chatRouter from './server/routes/chat';
import { getAIProvider } from './server/providers';

dotenv.config();

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function isPermittedEnvOrigin(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    if (parsed.origin !== candidate) return false;
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function buildAllowedOrigins(): Set<string> {
  const allowed = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  const rawEnvOrigins = [
    process.env.APP_URL || '',
    process.env.RENDER_EXTERNAL_URL || '',
    ...(process.env.ALLOWED_ORIGINS || '').split(','),
  ];

  for (const candidate of rawEnvOrigins) {
    const clean = normalizeOrigin(candidate);
    if (clean && clean !== 'MY_APP_URL' && clean !== '*' && isPermittedEnvOrigin(clean)) {
      allowed.add(clean);
    }
  }

  return allowed;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';
  const allowedOrigins = buildAllowedOrigins();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers (no X-Frame-Options to remain compatible with preview frames)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    }
    next();
  });

  // Global body parsers with explicit size limit
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Handle malformed JSON or oversized body cleanly without leaking stack traces
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object') {
      const errObj = err as { type?: string; status?: number };
      if (errObj.type === 'entity.too.large' || errObj.status === 413) {
        res.status(413).json({
          error: 'حجم درخواست ارسالی بیش از حد مجاز است (حداکثر ۲ مگابایت).',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (err instanceof SyntaxError && errObj.status === 400 && 'body' in errObj) {
        res.status(400).json({
          error: 'ساختار JSON درخواست نامعتبر است.',
          code: 'INVALID_JSON',
        });
        return;
      }
    }
    next(err);
  });

  // CORS for Same-Origin, Capacitor, Render, and explicitly configured HTTPS origins; reject invalid Origins
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const rawOrigin = req.headers.origin;
    if (rawOrigin) {
      const origin = normalizeOrigin(rawOrigin);
      const host = req.get('host');
      const requestProto = req.headers['x-forwarded-proto']
        ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
        : req.protocol;
      const sameOrigin = Boolean(host && origin === `${requestProto}://${host}`);

      if (!sameOrigin && !allowedOrigins.has(origin)) {
        res.status(403).json({
          error: 'Origin is not permitted for cross-origin API access.',
          code: 'CORS_FORBIDDEN',
        });
        return;
      }

      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // API Routes
  // Server health vs Gemini AI readiness (safe for unauthenticated health checks, exposes no secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    const provider = getAIProvider();
    const hasApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '');
    const explicitMock = (process.env.AI_PROVIDER || '').toLowerCase() === 'mock';
    const aiReady = isProduction ? hasApiKey || explicitMock : true;

    res.json({
      status: 'ok',
      serverStatus: 'healthy',
      service: 'Food Science AI Server',
      timestamp: new Date().toISOString(),
      activeProvider: provider.name,
      modelId: provider.modelId,
      aiReady,
      aiStatus: hasApiKey ? 'configured' : explicitMock || !isProduction ? 'dev_or_mock' : 'unconfigured',
      offlineToolsReady: true,
    });
  });

  app.use('/api/chat', chatRouter);

  // Prevent unknown /api/* routes from falling through to SPA index.html
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'مسیر API درخواستی یافت نشد.',
      code: 'API_NOT_FOUND',
    });
  });

  // Serve local Pyodide WebAssembly static assets
  app.use('/pyodide', express.static(path.join(process.cwd(), 'public/pyodide'), {
    setHeaders: (res, filePath) => {
      res.setHeader('Cache-Control', 'public, max-age=604800');
      if (filePath.endsWith('.wasm')) {
        res.setHeader('Content-Type', 'application/wasm');
      } else if (filePath.endsWith('.mjs') || filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript');
      } else if (filePath.endsWith('.whl') || filePath.endsWith('.zip')) {
        res.setHeader('Content-Type', 'application/octet-stream');
      }
    }
  }));

  // Prevent missing /pyodide/* assets from falling through to SPA index.html (silent 200 OK HTML bug)
  app.use('/pyodide', (req, res) => {
    res.status(404).json({
      error: 'Pyodide asset not found',
      path: req.originalUrl
    });
  });

  // Vite middleware for development vs Static files in production
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        if (
          normalized.endsWith('/sw.js') ||
          normalized.endsWith('/precache-manifest.json') ||
          normalized.endsWith('/index.html') ||
          normalized.endsWith('/manifest.json')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Food Science AI Server running at http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
