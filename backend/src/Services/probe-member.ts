import type { ExtractedFunction, IFunction } from '../Models/index.js';
import type { ProbeMember } from './probe.service.js';

/**
 * The single place a stored or extracted function becomes a `ProbeMember`.
 * Every probe call site goes through here so a field (like `preamble`) cannot
 * be silently left out of one of them.
 */
export function toProbeMember(
  fn: Pick<IFunction | ExtractedFunction, 'body' | 'isPure' | 'language' | 'preamble'>,
  id: string
): ProbeMember & Required<Pick<ProbeMember, 'language'>> {
  return {
    id,
    body: fn.body ?? '',
    isPure: fn.isPure ?? false,
    language: fn.language ?? 'ts',
    preamble: fn.preamble,
  };
}
