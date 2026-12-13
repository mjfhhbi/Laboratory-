import { NextFunction, Router, Request, Response } from 'express';
import { getAIProvider } from '../providers';
import { AttachedPdfDto, ChatMessageDto, ChatRequestDto, StreamChunkDto } from '../types';

const router = Router();

const MAX_MESSAGE_LENGTH = 4000;
const MIN_MESSAGE_LENGTH = 1;
const MAX_HISTORY_ITEMS = 20;
const MAX_HISTORY_ITEM_LENGTH = 6000;
const MAX_ATTACHED_PDFS = 5;
const DEFAULT_TIMEOUT_MS = 55000; // 55 seconds timeout

// Memory-bounded per-IP sliding-window rate limiter for AI endpoints
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;
const MAX_TRACKED_IPS = 5000;
const rateLimitStore = new Map<string, number[]>();

function chatRateLimiter(req: Request, res: Response, next: NextFunction): void {
  const now = Date.now();
  const rawIp = req.ip || req.socket.remoteAddress || 'unknown';
  const clientIp = rawIp.replace(/^::ffff:/, '').slice(0, 64);

  // Sweep expired buckets and enforce hard upper bound on tracked IPs (protects 512 MB cloud RAM)
  if (rateLimitStore.size >= MAX_TRACKED_IPS) {
    for (const [ip, timestamps] of rateLimitStore.entries()) {
      const fresh = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (fresh.length === 0) {
        rateLimitStore.delete(ip);
      } else {
        rateLimitStore.set(ip, fresh);
      }
    }

    // If still at capacity with active IPs, evict oldest entries FIFO so size never exceeds MAX_TRACKED_IPS
    if (rateLimitStore.size >= MAX_TRACKED_IPS && !rateLimitStore.has(clientIp)) {
      const toRemove = rateLimitStore.size - MAX_TRACKED_IPS + 1;
      let removed = 0;
      for (const oldestKey of rateLimitStore.keys()) {
        rateLimitStore.delete(oldestKey);
        removed += 1;
        if (removed >= toRemove) break;
      }
    }
  }

  const prev = rateLimitStore.get(clientIp) || [];
  const activeTimestamps = prev.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);

  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));

  if (activeTimestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = activeTimestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `تعداد درخواست‌های شما به دستیار هوشمند بیش از حد مجاز است. لطفاً ${retryAfterSec} ثانیه صبر کرده و مجدداً تلاش کنید.`,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSeconds: retryAfterSec,
    });
    return;
  }

  activeTimestamps.push(now);
  rateLimitStore.set(clientIp, activeTimestamps);
  res.setHeader('X-RateLimit-Remaining', String(RATE_LIMIT_MAX_REQUESTS - activeTimestamps.length));
  next();
}

function isProductionAiConfigured(): boolean {
  const hasApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '');
  const explicitMock = (process.env.AI_PROVIDER || '').toLowerCase() === 'mock';
  if (process.env.NODE_ENV === 'production' && !hasApiKey && !explicitMock) {
    return false;
  }
  return true;
}

/**
 * Validates and sanitizes chat request payload
 */
function validateChatRequest(body: unknown): { valid: boolean; error?: string; code?: string; payload?: ChatRequestDto } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      valid: false,
      error: 'ساختار بدنه درخواست نامعتبر است.',
      code: 'INVALID_BODY',
    };
  }

  const { conversationId, message, history, topic, context } = body as Partial<ChatRequestDto>;

  if (!message || typeof message !== 'string') {
    return {
      valid: false,
      error: 'متن پیام الزامی است و باید به صورت رشته متنی ارسال شود.',
      code: 'MISSING_MESSAGE',
    };
  }

  const trimmed = message.trim();

  if (trimmed.length < MIN_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: 'متن پیام نمی‌تواند خالی باشد.',
      code: 'EMPTY_MESSAGE',
    };
  }

  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `طول پیام ارسالی بیش از حد مجاز است (حداکثر ${MAX_MESSAGE_LENGTH} کاراکتر، ارسال شده: ${trimmed.length} کاراکتر).`,
      code: 'MESSAGE_TOO_LONG',
    };
  }

  const validConvId =
    typeof conversationId === 'string' && conversationId.trim().length > 0
      ? conversationId.trim().slice(0, 128)
      : 'conv_' + Date.now();

  const sanitizedHistory: ChatMessageDto[] = Array.isArray(history)
    ? history
        .slice(-MAX_HISTORY_ITEMS)
        .filter(
          (item): item is ChatMessageDto =>
            Boolean(item && typeof item === 'object' && typeof item.content === 'string' && item.content.trim().length > 0)
        )
        .map((item) => ({
          role: item.role === 'assistant' ? 'assistant' : item.role === 'system' ? 'system' : 'user',
          content: item.content.slice(0, MAX_HISTORY_ITEM_LENGTH),
          timestamp: typeof item.timestamp === 'string' ? item.timestamp.slice(0, 64) : undefined,
        }))
    : [];

  let sanitizedContext: ChatRequestDto['context'] = undefined;
  if (context && typeof context === 'object' && !Array.isArray(context)) {
    const rawTemp = context.temperature;
    const clampedTemp =
      typeof rawTemp === 'number' && Number.isFinite(rawTemp)
        ? Math.min(1, Math.max(0, rawTemp))
        : undefined;

    let sanitizedPdfs: AttachedPdfDto[] | undefined = undefined;
    if (Array.isArray(context.attachedPdfs)) {
      sanitizedPdfs = context.attachedPdfs
        .slice(0, MAX_ATTACHED_PDFS)
        .filter((pdf) => Boolean(pdf && typeof pdf === 'object' && Array.isArray(pdf.pages)));
    }

    sanitizedContext = {
      ...context,
      temperature: clampedTemp,
      attachedPdfs: sanitizedPdfs,
    };
  }

  return {
    valid: true,
    payload: {
      conversationId: validConvId,
      message: trimmed,
      history: sanitizedHistory,
      topic: typeof topic === 'string' ? topic.slice(0, 120) : undefined,
      context: sanitizedContext,
    },
  };
}

/**
 * GET /api/chat/status
 * Returns operational status and active model information (without sensitive keys)
 */
router.get('/status', (_req: Request, res: Response) => {
  const provider = getAIProvider();
  const hasApiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== '');
  const aiReady = isProductionAiConfigured();
  res.status(200).json({
    status: aiReady ? 'online' : 'unconfigured',
    serverStatus: 'healthy',
    aiReady,
    providerName: provider.name,
    modelId: provider.modelId,
    streamingSupported: true,
    hasApiKey,
  });
});

/**
 * POST /api/chat
 * Standard non-streaming chat endpoint with rate limit, timeout & validation
 */
router.post('/', chatRateLimiter, async (req: Request, res: Response): Promise<void> => {
  if (!isProductionAiConfigured()) {
    res.status(503).json({
      error: 'کلید سرور GEMINI_API_KEY تنظیم نشده است. امکان استفاده از ابزارهای آفلاین بدون محدودیت برقرار است، اما برای چت آنلاین باید کلید API در تنظیمات سرور ثبت شود.',
      code: 'AI_NOT_CONFIGURED',
    });
    return;
  }

  const validation = validateChatRequest(req.body);
  if (!validation.valid || !validation.payload) {
    res.status(400).json({
      error: validation.error,
      code: validation.code,
    });
    return;
  }

  const abortController = new AbortController();
  let isTimedOut = false;
  let isClientClosed = false;

  const timeoutId = setTimeout(() => {
    isTimedOut = true;
    abortController.abort();
  }, DEFAULT_TIMEOUT_MS);

  const onClose = () => {
    if (!res.writableEnded) {
      isClientClosed = true;
      abortController.abort();
    }
    cleanup();
  };

  const onFinish = () => {
    cleanup();
  };

  const cleanup = () => {
    clearTimeout(timeoutId);
    res.off('close', onClose);
    res.off('finish', onFinish);
  };

  res.once('close', onClose);
  res.once('finish', onFinish);

  try {
    const provider = getAIProvider();
    const response = await provider.generateResponse(validation.payload, abortController.signal);
    cleanup();
    if (!isClientClosed && !res.headersSent && !res.writableEnded) {
      res.status(200).json(response);
    }
  } catch (error: unknown) {
    cleanup();
    if (isClientClosed || res.writableEnded || res.headersSent) {
      return;
    }
    if (isTimedOut) {
      res.status(504).json({
        error: 'زمان انتظار دریافت پاسخ از سرور هوش مصنوعی به پایان رسید (Timeout). لطفاً مجدداً تلاش کنید.',
        code: 'AI_TIMEOUT',
      });
      return;
    }
    console.error('Error in /api/chat endpoint:', error instanceof Error ? error.message : 'Unknown error');
    const errorMessage = error instanceof Error ? error.message : 'خطای نامشخص در پردازش پیام';
    res.status(500).json({
      error: errorMessage,
      code: 'AI_GENERATION_FAILED',
    });
  }
});

/**
 * POST /api/chat/stream
 * Server-Sent Events (SSE) streaming chat endpoint
 */
router.post('/stream', chatRateLimiter, async (req: Request, res: Response): Promise<void> => {
  if (!isProductionAiConfigured()) {
    res.status(503).json({
      error: 'کلید سرور GEMINI_API_KEY تنظیم نشده است. امکان استفاده از ابزارهای آفلاین بدون محدودیت برقرار است، اما برای چت آنلاین باید کلید API در تنظیمات سرور ثبت شود.',
      code: 'AI_NOT_CONFIGURED',
    });
    return;
  }

  const validation = validateChatRequest(req.body);
  if (!validation.valid || !validation.payload) {
    res.status(400).json({
      error: validation.error,
      code: validation.code,
    });
    return;
  }

  // Setup Server-Sent Events headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  let isTimedOut = false;
  let isClientClosed = false;

  const timeoutId = setTimeout(() => {
    isTimedOut = true;
    abortController.abort();
  }, DEFAULT_TIMEOUT_MS);

  const onClose = () => {
    if (!res.writableEnded) {
      isClientClosed = true;
      abortController.abort();
    }
    cleanup();
  };

  const onFinish = () => {
    cleanup();
  };

  const cleanup = () => {
    clearTimeout(timeoutId);
    res.off('close', onClose);
    res.off('finish', onFinish);
  };

  res.once('close', onClose);
  res.once('finish', onFinish);

  const sendEvent = (chunk: StreamChunkDto) => {
    if (!isClientClosed && !res.writableEnded && !res.destroyed) {
      res.write(`data: ${JSON.stringify(chunk)}\n\n`);
    }
  };

  try {
    const provider = getAIProvider();
    await provider.generateStream(
      validation.payload,
      (chunk: StreamChunkDto) => {
        sendEvent(chunk);
      },
      abortController.signal
    );

    cleanup();
    if (!isClientClosed && !res.writableEnded && !res.destroyed) {
      res.end();
    }
  } catch (error: unknown) {
    cleanup();
    if (isClientClosed || res.writableEnded || res.destroyed) {
      return;
    }
    console.error('Error in /api/chat/stream endpoint:', error instanceof Error ? error.message : 'Unknown error');
    const errorMessage = isTimedOut
      ? 'زمان انتظار دریافت پاسخ از سرور هوش مصنوعی به پایان رسید (Timeout).'
      : error instanceof Error
        ? error.message
        : 'خطای نامشخص در جریان ارسال پاسخ';
    sendEvent({
      conversationId: validation.payload.conversationId,
      chunk: '',
      done: true,
      error: errorMessage,
    });
    res.end();
  }
});

export default router;
