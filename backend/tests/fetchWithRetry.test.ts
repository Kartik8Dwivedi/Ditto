import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchWithRetry } from '../src/Utils/fetchWithRetry.js';

const URL = 'https://api.github.com/repos/example/repo';

type FetchMock = ReturnType<typeof vi.fn<(input: string, init?: RequestInit) => Promise<Response>>>;

let fetchMock: FetchMock;

/** A minimal Response stand-in: status, headers, and a body-cancel spy. */
const makeResponse = (
  status: number,
  headers: Record<string, string> = {},
  cancel: () => Promise<void> = vi.fn(async () => undefined)
): Response =>
  ({
    status,
    headers: new Headers(headers),
    body: { cancel },
  }) as unknown as Response;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('fetchWithRetry status handling', () => {
  it.each([400, 404, 500])('returns a %i on the first attempt without retrying', async (status) => {
    const response = makeResponse(status);
    fetchMock.mockResolvedValue(response);

    await expect(fetchWithRetry(URL)).resolves.toBe(response);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([429, 502, 503, 504])(
    'retries a permanent %i up to the cap and returns the last response',
    async (status) => {
      const responses = [makeResponse(status), makeResponse(status), makeResponse(status)];
      for (const response of responses) fetchMock.mockResolvedValueOnce(response);

      const pending = fetchWithRetry(URL);
      await vi.advanceTimersByTimeAsync(250);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(500);

      await expect(pending).resolves.toBe(responses[2]);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    }
  );

  it('returns the success after a transient failure', async () => {
    const ok = makeResponse(200);
    fetchMock.mockResolvedValueOnce(makeResponse(503)).mockResolvedValueOnce(ok);

    const init = { headers: { accept: 'application/vnd.github+json' } };
    const pending = fetchWithRetry(URL, init);
    await vi.advanceTimersByTimeAsync(250);

    await expect(pending).resolves.toBe(ok);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // init is forwarded on the retry, not just the first attempt.
    expect(fetchMock.mock.calls[1]?.[1]).toBe(init);
  });
});

describe('fetchWithRetry backoff', () => {
  it('waits 250ms then 500ms when no Retry-After is given', async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValueOnce(makeResponse(503))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it('honours Retry-After in seconds', async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, { 'retry-after': '2' }))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it('honours Retry-After as an HTTP date', async () => {
    vi.setSystemTime(new Date('2026-12-16T00:00:00Z'));
    fetchMock
      .mockResolvedValueOnce(makeResponse(429, { 'retry-after': 'Wed, 16 Dec 2026 00:00:03 GMT' }))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(2_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });

  it('clamps a Retry-After date in the past to no wait', async () => {
    vi.setSystemTime(new Date('2026-12-16T00:01:00Z'));
    fetchMock
      .mockResolvedValueOnce(makeResponse(429, { 'retry-after': 'Wed, 16 Dec 2026 00:00:00 GMT' }))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(0);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('falls back to exponential backoff for an unparseable Retry-After', async () => {
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, { 'retry-after': 'soon' }))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchWithRetry total delay budget', () => {
  it('clamps a 10s Retry-After to the 5s budget and then returns the failure', async () => {
    const second = makeResponse(503, { 'retry-after': '10' });
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, { 'retry-after': '10' }))
      .mockResolvedValueOnce(second);

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);

    // Budget exhausted: the second 503 is returned instead of sleeping again.
    await expect(pending).resolves.toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('caps the sum of sleeps, not each sleep individually', async () => {
    const third = makeResponse(503, { 'retry-after': '4' });
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, { 'retry-after': '4' }))
      .mockResolvedValueOnce(makeResponse(503, { 'retry-after': '4' }))
      .mockResolvedValueOnce(third);

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Only 1s of budget remains, so the second 4s ask is clamped to 1s.
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toBe(third);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('fetchWithRetry aborts and network errors', () => {
  it('propagates an abort from an already-aborted signal without retrying', async () => {
    const controller = new AbortController();
    // A non-AbortError reason, so only the signal.aborted guard can stop the
    // retry; this pins that guard rather than the isAbortError check.
    const reason = new Error('cancelled by caller');
    controller.abort(reason);
    fetchMock.mockRejectedValue(reason);

    await expect(fetchWithRetry(URL, { signal: controller.signal })).rejects.toBe(reason);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('never retries a thrown AbortError', async () => {
    const abort = new DOMException('This operation was aborted', 'AbortError');
    fetchMock.mockRejectedValue(abort);

    await expect(fetchWithRetry(URL)).rejects.toBe(abort);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retries network errors and returns the eventual success', async () => {
    const ok = makeResponse(200);
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(ok);

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(250);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(500);

    await expect(pending).resolves.toBe(ok);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('rethrows the last network error after the cap', async () => {
    const last = new TypeError('fetch failed (3)');
    fetchMock
      .mockRejectedValueOnce(new TypeError('fetch failed (1)'))
      .mockRejectedValueOnce(new TypeError('fetch failed (2)'))
      .mockRejectedValueOnce(last);

    const pending = fetchWithRetry(URL);
    const assertion = expect(pending).rejects.toBe(last);
    await vi.advanceTimersByTimeAsync(750);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe('fetchWithRetry discarded body', () => {
  it('cancels the body of a response it is about to retry', async () => {
    const cancel = vi.fn(async () => undefined);
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, {}, cancel))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(250);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('still retries when cancelling the discarded body throws', async () => {
    const cancel = vi.fn(async () => {
      throw new Error('body already disturbed');
    });
    fetchMock
      .mockResolvedValueOnce(makeResponse(503, {}, cancel))
      .mockResolvedValueOnce(makeResponse(200));

    const pending = fetchWithRetry(URL);
    await vi.advanceTimersByTimeAsync(250);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
