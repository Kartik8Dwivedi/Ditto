import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Server } from 'node:http';

import createApp from '../src/app.js';
import { RepoRepository } from '../src/Repository/index.js';

/**
 * GET /api/v1/repos/:owner/:name/badge.json is a public shields.io endpoint
 * badge. It must return the flat shields schema (not our API envelope) so a
 * README can embed it, and must stay owner/name-addressable for the latest
 * snapshot rather than requiring an opaque Mongo id.
 */
describe('GET /api/v1/repos/:owner/:name/badge.json', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('test server did not bind to a port');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const closed = new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    server.closeAllConnections();
    await closed;
  });

  it.each([
    [100, 'green'],
    [80, 'green'],
    [79, 'yellow'],
    [50, 'yellow'],
    [49, 'red'],
    [0, 'red'],
  ])('returns the shields schema for score %i with color %s', async (score, color) => {
    const findLatest = vi
      .spyOn(RepoRepository.prototype, 'findLatest')
      .mockResolvedValue({ stats: { healthScore: score } } as never);

    const res = await fetch(`${baseUrl}/api/v1/repos/acme/widgets/badge.json`);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(body).toEqual({
      schemaVersion: 1,
      label: 'ditto health',
      message: `${score}/100`,
      color,
    });
    expect(findLatest).toHaveBeenCalledWith('acme', 'widgets');
  });

  it('trims validated owner and name before looking up the latest snapshot', async () => {
    const findLatest = vi
      .spyOn(RepoRepository.prototype, 'findLatest')
      .mockResolvedValue({ stats: { healthScore: 72 } } as never);

    const res = await fetch(`${baseUrl}/api/v1/repos/%20acme%20/%20widgets%20/badge.json`);

    expect(res.status).toBe(200);
    expect(findLatest).toHaveBeenCalledWith('acme', 'widgets');
    expect(await res.json()).toMatchObject({ message: '72/100', color: 'yellow' });
  });

  it('returns the existing 404 envelope when the repo is not indexed', async () => {
    const findLatest = vi.spyOn(RepoRepository.prototype, 'findLatest').mockResolvedValue(null);

    const res = await fetch(`${baseUrl}/api/v1/repos/ghost/missing/badge.json`);
    const body = await res.json();

    expect(res.status).toBe(404);
    expect(body).toMatchObject({
      success: false,
      message: 'No indexed snapshot found for ghost/missing',
    });
    expect(body).not.toHaveProperty('data');
    expect(findLatest).toHaveBeenCalledWith('ghost', 'missing');
  });

  it('rejects blank owner or name with the validation envelope before lookup', async () => {
    const findLatest = vi.spyOn(RepoRepository.prototype, 'findLatest');

    const res = await fetch(`${baseUrl}/api/v1/repos/%20/%20/badge.json`);
    const body = await res.json();

    expect(res.status).toBe(422);
    expect(body).toMatchObject({ success: false, message: 'Request validation failed' });
    expect((body as { details?: unknown[] }).details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'params', path: 'owner' }),
        expect.objectContaining({ source: 'params', path: 'name' }),
      ])
    );
    expect(findLatest).not.toHaveBeenCalled();
  });
});
