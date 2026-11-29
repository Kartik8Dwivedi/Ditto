import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

// اختبار سلوكي عبر التطبيق الحقيقي، بلا اعتماديات جديدة وبلا supertest.
// كل اختبار ينشئ تطبيقا جديدا حتى لا تتشارك الاختبارات ميزانية واحدة.
// مسار العد هو أي مسار غير /health، لأن المحدد يعمل قبل المسارات.
const COUNTED_PATH = '/api/v1/health';
const MAX_REQUESTS = 2000;
const WINDOW_SECONDS = 10 * 60;

const servers: Server[] = [];

async function startApp(): Promise<{ base: string }> {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.once('listening', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return { base: `http://127.0.0.1:${port}` };
}

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  }
});

describe('rateLimiter /health skip', () => {
  it('طلبات /health لا تُحتسب ولا تحمل ترويسات الحد', async () => {
    const { base } = await startApp();
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${base}/health`);
      await res.text();
      expect(res.status).toBe(200);
      expect(res.headers.get('ratelimit-limit')).toBeNull();
      expect(res.headers.get('ratelimit-remaining')).toBeNull();
      expect(res.headers.get('x-ratelimit-limit')).toBeNull();
    }
  });

  it('التخطي دقيق للمسار: /healthz و /health/ و /api/v1/health و /HEALTH تُحتسب', async () => {
    const { base } = await startApp();
    const paths = ['/healthz', '/health/', '/api/v1/health', '/HEALTH'];
    for (const path of paths) {
      const res = await fetch(`${base}${path}`);
      await res.text();
      // وجود الترويسة يثبت أن الطلب مر عبر المحدد ولم يُتخطَّ.
      expect(res.headers.get('ratelimit-limit')).toBe(String(MAX_REQUESTS));
    }
  });

  it('standardHeaders مفعّلة و legacyHeaders معطّلة، والحد والنافذة مثبتان', async () => {
    const { base } = await startApp();
    const res = await fetch(`${base}${COUNTED_PATH}`);
    await res.text();
    expect(res.headers.get('ratelimit-limit')).toBe(String(MAX_REQUESTS));
    expect(res.headers.get('ratelimit-remaining')).toBe(String(MAX_REQUESTS - 1));
    const reset = Number(res.headers.get('ratelimit-reset'));
    expect(Number.isFinite(reset)).toBe(true);
    expect(reset).toBeGreaterThanOrEqual(WINDOW_SECONDS - 10);
    expect(reset).toBeLessThanOrEqual(WINDOW_SECONDS);
    expect(res.headers.get('x-ratelimit-limit')).toBeNull();
    expect(res.headers.get('x-ratelimit-remaining')).toBeNull();
    expect(res.headers.get('x-ratelimit-reset')).toBeNull();
  });

  it(
    'بعد استنفاد الميزانية يعود 429 بالجسم المتوقع، بينما يبقى /health يعمل',
    async () => {
      const { base } = await startApp();
      // 2000 طلب على دفعات متوازية من 50 طلبا حتى لا يطول الاختبار؛
      // اخترنا هذا النهج بدلا من فحص دالة skip مباشرة لأنها غير مصدّرة،
      // ولأن هذا الاختبار يثبت السلوك الحقيقي لا مجرد نص الإعداد.
      const batchSize = 50;
      for (let start = 0; start < MAX_REQUESTS; start += batchSize) {
        const batch = Array.from({ length: batchSize }, async () => {
          const res = await fetch(`${base}${COUNTED_PATH}`);
          await res.text();
          return res.status;
        });
        const statuses = await Promise.all(batch);
        for (const status of statuses) {
          expect(status).not.toBe(429);
        }
      }

      const health = await fetch(`${base}/health`);
      await health.text();
      expect(health.status).toBe(200);
      expect(health.headers.get('ratelimit-limit')).toBeNull();

      const limited = await fetch(`${base}${COUNTED_PATH}`);
      expect(limited.status).toBe(429);
      await expect(limited.json()).resolves.toEqual({
        success: false,
        message: 'Too many requests, please try again later.',
      });
    },
    60_000,
  );
});
