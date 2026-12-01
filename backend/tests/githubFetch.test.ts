import { getEventListeners } from 'node:events';
import { StatusCodes } from 'http-status-codes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import AppError from '../src/Utils/errors/AppError.js';

const { mockConfig, fetchWithRetry } = vi.hoisted(() => ({
  mockConfig: { GITHUB_TIMEOUT_MS: 30_000 },
  fetchWithRetry: vi.fn(),
}));

vi.mock('../src/Config/AppConfig.js', () => ({ default: mockConfig }));
vi.mock('../src/Utils/fetchWithRetry.js', () => ({ fetchWithRetry }));

import { fetchGithub } from '../src/Utils/githubFetch.js';

const URL = 'https://api.github.com/repos/example/repo';

const TIMEOUT_MESSAGE = (ms: number) =>
  `GitHub request timed out after ${ms}ms. Retry the request; if it persists, check GitHub availability and network connectivity.`;

/** Mirror undici/Node fetch: reject with the abort signal's own reason. */
const hangUntilAborted = (_input: unknown, init?: RequestInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      reject(new Error('expected a signal'));
      return;
    }
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });

beforeEach(() => {
  mockConfig.GITHUB_TIMEOUT_MS = 30_000;
  fetchWithRetry.mockReset();
});

describe('fetchGithub without a caller signal', () => {
  it('forwards the timeout signal and the rest of init, and returns the response', async () => {
    const response = new Response('ok', { status: 200 });
    fetchWithRetry.mockResolvedValue(response);
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    const init = { method: 'GET', headers: { Accept: 'application/json' } };
    await expect(fetchGithub(URL, init)).resolves.toBe(response);

    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(fetchWithRetry).toHaveBeenCalledOnce();
    expect(fetchWithRetry.mock.calls[0][0]).toBe(URL);
    const passed = fetchWithRetry.mock.calls[0][1] as RequestInit;
    expect(passed.method).toBe('GET');
    expect(passed.headers).toEqual({ Accept: 'application/json' });
    expect(passed.signal).toBe(timeout.mock.results[0].value);
    timeout.mockRestore();
  });

  it('turns a timeout into a 504 AppError naming GITHUB_TIMEOUT_MS', async () => {
    mockConfig.GITHUB_TIMEOUT_MS = 25;
    fetchWithRetry.mockImplementation(hangUntilAborted);

    const error = await fetchGithub(URL).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      statusCode: StatusCodes.GATEWAY_TIMEOUT,
      message: TIMEOUT_MESSAGE(25),
    });
  });

  it('still reports an AbortError as a GitHub timeout when the caller passed no signal', async () => {
    const abort = new DOMException('This operation was aborted', 'AbortError');
    fetchWithRetry.mockRejectedValue(abort);

    const error = await fetchGithub(URL).catch((err: unknown) => err);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      statusCode: StatusCodes.GATEWAY_TIMEOUT,
      message: TIMEOUT_MESSAGE(30_000),
    });
  });
});

describe('fetchGithub with a caller signal', () => {
  it('propagates a caller abort and does not wrap it in a 504', async () => {
    let passed: AbortSignal | undefined;
    fetchWithRetry.mockImplementation((input, init) => {
      passed = init?.signal;
      return hangUntilAborted(input, init);
    });
    const controller = new AbortController();
    const pending = fetchGithub(URL, { signal: controller.signal });
    controller.abort();

    expect(passed).toBeDefined();
    expect(passed?.aborted).toBe(true);

    const error = await pending.catch((err: unknown) => err);

    expect(error).toBe(controller.signal.reason);
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(AppError);
  });

  it("propagates the caller's own abort reason rather than a GitHub timeout", async () => {
    fetchWithRetry.mockImplementation(hangUntilAborted);
    const controller = new AbortController();
    const reason = new Error('user cancelled');
    const pending = fetchGithub(URL, { signal: controller.signal });
    controller.abort(reason);

    await expect(pending).rejects.toBe(reason);
  });

  it('produces a 504 AppError naming GITHUB_TIMEOUT_MS when the timeout fires', async () => {
    mockConfig.GITHUB_TIMEOUT_MS = 25;
    fetchWithRetry.mockImplementation(hangUntilAborted);
    const controller = new AbortController();

    const error = await fetchGithub(URL, { signal: controller.signal }).catch(
      (err: unknown) => err
    );

    expect(controller.signal.aborted).toBe(false);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      statusCode: StatusCodes.GATEWAY_TIMEOUT,
      message: TIMEOUT_MESSAGE(25),
    });
  });

  it('keeps cancellation attached after headers so a later abort can cancel the body', async () => {
    let passed: AbortSignal | undefined;
    fetchWithRetry.mockImplementation(async (_input, init) => {
      passed = init?.signal;
      return new Response('ok');
    });
    const controller = new AbortController();

    await fetchGithub(URL, { signal: controller.signal });

    expect(passed?.aborted).toBe(false);
    controller.abort();
    expect(passed?.aborted).toBe(true);
    expect(passed?.reason).toBe(controller.signal.reason);
  });

  it("does not relabel the caller's TimeoutError as a GitHub timeout if the GitHub timeout later fires", async () => {
    mockConfig.GITHUB_TIMEOUT_MS = 25;
    const controller = new AbortController();
    const callerTimeout = new DOMException(
      'The operation was aborted due to timeout',
      'TimeoutError'
    );

    fetchWithRetry.mockImplementation(async (_input, init) => {
      const signal = init?.signal;
      if (!signal) throw new Error('expected a signal');
      controller.abort(callerTimeout);
      expect(signal.reason).toBe(callerTimeout);
      // Keep the event loop alive so the unref'd GitHub timeout can also fire.
      await new Promise((resolve) => setTimeout(resolve, 50));
      throw signal.reason;
    });

    await expect(fetchGithub(URL, { signal: controller.signal })).rejects.toBe(callerTimeout);
  });

  it('does not leak a strong abort listener on the caller signal', async () => {
    const controller = new AbortController();
    fetchWithRetry.mockResolvedValue(new Response('ok'));

    await fetchGithub(URL, { signal: controller.signal });

    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    expect(controller.signal.aborted).toBe(false);
  });
});

describe('fetchGithub error passthrough', () => {
  it('passes a non-abort error such as TypeError through untouched', async () => {
    const failure = new TypeError('fetch failed');
    fetchWithRetry.mockRejectedValue(failure);

    await expect(fetchGithub(URL)).rejects.toBe(failure);
  });

  it('passes a TypeError through even when a caller signal is also present', async () => {
    const failure = new TypeError('fetch failed');
    fetchWithRetry.mockRejectedValue(failure);
    const controller = new AbortController();

    await expect(fetchGithub(URL, { signal: controller.signal })).rejects.toBe(failure);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
  });
});
