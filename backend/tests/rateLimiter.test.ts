import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';

import createApp from '../src/app.js';
import logger from '../src/Config/logger.js';

/**
 * The global rate limiter is a security boundary (2000 requests per 10 minutes
 * per IP) and its `/health` skip keeps Cloud Run's liveness probes from
 * spending a real user's budget. These tests go through the real app —
 * `createApp()`, a real `app.listen(0)` and `fetch` — because the skip
 * predicate is not exported, and a test of the config object alone would not
 * prove that a request is actually skipped.
 */

// Any path other than /health is counted: the limiter runs before routing, so
// even a 404 passes through it. Using a path with no route keeps the counted
// requests cheap.
const COUNTED_PATH = '/api/v1/health';
const MAX_REQUESTS = 2000;
const WINDOW_SECONDS = 10 * 60;

type Reply = { status: number; headers: Headers; body: string };

const servers: Server[] = [];

async function startApp(): Promise<string> {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function get(base: string, path: string): Promise<Reply> {
  const res = await fetch(`${base}${path}`);
  return { status: res.status, headers: res.headers, body: await res.text() };
}

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe('rateLimiter /health skip', () => {
  it('skips /health: no RateLimit headers and the budget is not touched', async () => {
    const base = await startApp();

    const first = await get(base, COUNTED_PATH);
    expect(first.headers.get('ratelimit-remaining')).toBe(String(MAX_REQUESTS - 1));

    for (let i = 0; i < 5; i += 1) {
      const health = await get(base, '/health');
      expect(health.status).toBe(200);
      expect(health.headers.get('ratelimit-limit')).toBeNull();
      expect(health.headers.get('ratelimit-remaining')).toBeNull();
      expect(health.headers.get('ratelimit-policy')).toBeNull();
      expect(health.headers.get('x-ratelimit-limit')).toBeNull();
    }

    // Only the two counted requests above consumed the budget: had /health
    // been counted, five more would be missing here.
    const second = await get(base, COUNTED_PATH);
    expect(second.headers.get('ratelimit-remaining')).toBe(String(MAX_REQUESTS - 2));
  });

  it('is path-exact: /healthz, /health/, /api/v1/health and /HEALTH are all counted', async () => {
    const base = await startApp();

    for (const path of ['/healthz', '/health/', '/api/v1/health', '/HEALTH']) {
      const res = await get(base, path);
      // The presence of the header proves the request went through the limiter
      // instead of being skipped. Statuses differ (some match the /health
      // route, some are 404) — only the counting is asserted.
      expect(res.headers.get('ratelimit-limit')).toBe(String(MAX_REQUESTS));
    }
  });

  it('sends RateLimit-* headers (not legacy X-RateLimit-*) and pins the 2000 / 10 min budget', async () => {
    const base = await startApp();

    const res = await get(base, COUNTED_PATH);
    expect(res.headers.get('ratelimit-limit')).toBe('2000');
    expect(res.headers.get('ratelimit-policy')).toBe('2000;w=600');
    expect(res.headers.get('ratelimit-remaining')).toBe('1999');

    const reset = Number(res.headers.get('ratelimit-reset'));
    expect(reset).toBeGreaterThanOrEqual(WINDOW_SECONDS - 10);
    expect(reset).toBeLessThanOrEqual(WINDOW_SECONDS);

    expect(res.headers.get('x-ratelimit-limit')).toBeNull();
    expect(res.headers.get('x-ratelimit-remaining')).toBeNull();
    expect(res.headers.get('x-ratelimit-reset')).toBeNull();
  });

  it('returns the expected 429 body once the budget is spent, while /health still answers', async () => {
    const base = await startApp();

    // 2000 sequential fetches would be slow; the limiter counts arrivals, so
    // parallel batches spend the same budget. The flood logs one line per
    // request through morgan and the logger, so silence both for the duration.
    const stdoutWrite = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    logger.setSilent(true);
    try {
      const batchSize = 50;
      for (let sent = 0; sent < MAX_REQUESTS; sent += batchSize) {
        const batch = Array.from({ length: batchSize }, () => get(base, COUNTED_PATH));
        const replies = await Promise.all(batch);
        for (const reply of replies) {
          expect(reply.status).not.toBe(429);
        }
      }
    } finally {
      logger.setSilent(false);
      stdoutWrite.mockRestore();
    }

    const health = await get(base, '/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('ratelimit-limit')).toBeNull();

    const limited = await get(base, COUNTED_PATH);
    expect(limited.status).toBe(429);
    expect(JSON.parse(limited.body)).toEqual({
      success: false,
      message: 'Too many requests, please try again later.',
    });
  }, 30_000);
});
