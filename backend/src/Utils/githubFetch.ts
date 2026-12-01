import { StatusCodes } from 'http-status-codes';

import AppConfig from '../Config/AppConfig.js';
import AppError from './errors/AppError.js';
import { fetchWithRetry } from './fetchWithRetry.js';

const isAbortLikeError = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');

const githubTimeoutError = (): AppError =>
  new AppError(
    `GitHub request timed out after ${AppConfig.GITHUB_TIMEOUT_MS}ms. Retry the request; if it persists, check GitHub availability and network connectivity.`,
    StatusCodes.GATEWAY_TIMEOUT
  );

/** True only when the composed signal was aborted by our wall-clock timeout first. */
const causedByOurTimeout = (
  error: unknown,
  timeoutSignal: AbortSignal,
  composed: AbortSignal
): boolean =>
  composed.aborted && (composed.reason === timeoutSignal.reason || error === timeoutSignal.reason);

/** Fetch GitHub with bounded retries and a hard wall-clock timeout. */
export const fetchGithub = async (
  input: Parameters<typeof fetch>[0],
  init?: RequestInit
): Promise<Response> => {
  const timeoutSignal = AbortSignal.timeout(AppConfig.GITHUB_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;

  try {
    return await fetchWithRetry(input, {
      ...init,
      signal,
    });
  } catch (error) {
    if (!init?.signal) {
      if (isAbortLikeError(error)) {
        throw githubTimeoutError();
      }
      throw error;
    }
    if (causedByOurTimeout(error, timeoutSignal, signal)) {
      throw githubTimeoutError();
    }
    throw error;
  }
};
