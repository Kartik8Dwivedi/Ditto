import { StatusCodes } from 'http-status-codes';

import AppConfig from '../Config/AppConfig.js';
import AppError from './errors/AppError.js';
import { fetchWithRetry } from './fetchWithRetry.js';

const isAbortLikeError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && error.name === 'TimeoutError';

const githubTimeoutError = (): AppError =>
  new AppError(
    `GitHub request timed out after ${AppConfig.GITHUB_TIMEOUT_MS}ms. Retry the request; if it persists, check GitHub availability and network connectivity.`,
    StatusCodes.GATEWAY_TIMEOUT
  );

/**
 * Abort when either source fires. `dispose` removes the listeners so a
 * long-lived caller signal is not left holding a listener after the request
 * settles. AbortSignal.any() would compose the two, but it does not expose
 * cleanup on the success path.
 */
const composeSignals = (
  caller: AbortSignal,
  timeout: AbortSignal
): { signal: AbortSignal; dispose: () => void } => {
  if (caller.aborted || timeout.aborted) {
    const controller = new AbortController();
    controller.abort((caller.aborted ? caller : timeout).reason);
    return { signal: controller.signal, dispose: () => {} };
  }

  const controller = new AbortController();
  const onAbort = (event: Event) => {
    controller.abort((event.currentTarget as AbortSignal).reason);
  };
  caller.addEventListener('abort', onAbort);
  timeout.addEventListener('abort', onAbort);
  return {
    signal: controller.signal,
    dispose: () => {
      caller.removeEventListener('abort', onAbort);
      timeout.removeEventListener('abort', onAbort);
    },
  };
};

const causedByTimeout = (error: unknown, timeoutSignal: AbortSignal): boolean =>
  timeoutSignal.aborted && (error === timeoutSignal.reason || isTimeoutError(error));

/** Fetch GitHub with bounded retries and a hard wall-clock timeout. */
export const fetchGithub = async (
  input: Parameters<typeof fetch>[0],
  init?: RequestInit
): Promise<Response> => {
  const timeoutSignal = AbortSignal.timeout(AppConfig.GITHUB_TIMEOUT_MS);

  if (!init?.signal) {
    try {
      return await fetchWithRetry(input, {
        ...init,
        signal: timeoutSignal,
      });
    } catch (error) {
      if (isAbortLikeError(error)) {
        throw githubTimeoutError();
      }
      throw error;
    }
  }

  const { signal, dispose } = composeSignals(init.signal, timeoutSignal);
  try {
    return await fetchWithRetry(input, {
      ...init,
      signal,
    });
  } catch (error) {
    if (causedByTimeout(error, timeoutSignal)) {
      throw githubTimeoutError();
    }
    throw error;
  } finally {
    dispose();
  }
};
