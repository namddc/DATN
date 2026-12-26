import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { router } from './routes';

export const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null
      }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
  })
);

const allowedOrigins = new Set(
  env.corsOrigin
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);
allowedOrigins.add('https://hanyuai.antdev.io.vn');
allowedOrigins.add('http://localhost:5173');
allowedOrigins.add('http://127.0.0.1:5173');
allowedOrigins.add(`http://localhost:${env.port}`);
allowedOrigins.add(`http://127.0.0.1:${env.port}`);
if (process.env.VERCEL_URL) {
  allowedOrigins.add(`https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`);
}

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) {
        cb(null, true);
        return;
      }
      const normalized = origin.replace(/\/+$/, '');
      if (
        allowedOrigins.has(normalized) ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(normalized) ||
        /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/i.test(normalized) ||
        /^http:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}):4000$/i.test(normalized)
      ) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    credentials: true
  })
);
app.use(cookieParser());
app.use(
  compression({
    threshold: 1024,
    level: 6,
    filter(req, res) {
      if (req.path === '/api/tts' || req.headers.accept?.includes('text/event-stream')) {
        return false;
      }
      return compression.filter(req, res);
    }
  })
);

const defaultJsonParser = express.json({ limit: '512kb' });
const imageJsonParser = express.json({ limit: '3mb' });
const examFileJsonParser = express.json({ limit: '15mb' });
app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.path === '/api/admin/exams/parse-file' || req.path === '/api/admin/exams/import') {
    examFileJsonParser(req, res, next);
    return;
  }
  const isAiTutorMessage =
    req.path.startsWith('/api/ai/sessions/') && req.path.endsWith('/messages');
  if (
    req.path === '/api/skills/writing/grade' ||
    req.path === '/api/dictionary/handwrite' ||
    isAiTutorMessage
  ) {
    imageJsonParser(req, res, next);
    return;
  }
  defaultJsonParser(req, res, next);
});

app.use('/api', router);

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint không tồn tại.' });
});

// Serve static SPA locally / on VPS (on Vercel, CDN serves client/dist directly)
if (process.env.VERCEL !== '1') {
  const clientDistDir = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(path.join(clientDistDir, 'index.html'))) {
    app.use(
      '/assets',
      express.static(path.join(clientDistDir, 'assets'), {
        maxAge: '1y',
        immutable: true
      })
    );
    app.use(
      express.static(clientDistDir, {
        index: false,
        maxAge: '1h'
      })
    );

    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = typeof err?.status === 'number' ? err.status : 500;
  if (status >= 500) {
    console.error('[Server Error]', err);
  }
  const message =
    status >= 500 && env.nodeEnv === 'production'
      ? 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.'
      : err?.message || 'Đã xảy ra lỗi hệ thống.';
  res.status(status).json({ error: message });
});

export default app;
