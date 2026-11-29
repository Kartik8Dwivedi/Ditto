import { afterEach, describe, expect, it, vi } from 'vitest';

import { GITHUB_REPO_URL, isRestrictedMode, liveMaxFunctions } from '@/lib/config';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isRestrictedMode', () => {
  it('accepts every truthy spelling parseBool recognises', () => {
    for (const value of ['1', 'true', 'yes', 'on', ' TRUE ', 'Yes', 'ON']) {
      vi.stubEnv('RESTRICTED_MODE', value);
      vi.stubEnv('NEXT_PUBLIC_RESTRICTED_MODE', undefined);
      expect(isRestrictedMode(), `RESTRICTED_MODE=${value}`).toBe(true);
    }
  });

  it('accepts the NEXT_PUBLIC spelling when the runtime variable is absent', () => {
    vi.stubEnv('RESTRICTED_MODE', undefined);
    vi.stubEnv('NEXT_PUBLIC_RESTRICTED_MODE', 'yes');
    expect(isRestrictedMode()).toBe(true);
  });

  it('treats every other spelling as false', () => {
    for (const value of ['0', 'false', 'no', 'off', 'enabled', '2']) {
      vi.stubEnv('RESTRICTED_MODE', value);
      vi.stubEnv('NEXT_PUBLIC_RESTRICTED_MODE', undefined);
      expect(isRestrictedMode(), `RESTRICTED_MODE=${value}`).toBe(false);
    }
  });

  it('is false when the variable is completely unset', () => {
    vi.stubEnv('RESTRICTED_MODE', undefined);
    vi.stubEnv('NEXT_PUBLIC_RESTRICTED_MODE', undefined);
    expect(isRestrictedMode()).toBe(false);
  });
});

describe('liveMaxFunctions', () => {
  it('returns the parsed value for a valid number', () => {
    vi.stubEnv('LIVE_MAX_FUNCTIONS', '450');
    vi.stubEnv('NEXT_PUBLIC_LIVE_MAX_FUNCTIONS', undefined);
    expect(liveMaxFunctions()).toBe(450);
  });

  it('floors rather than rounds a fractional value', () => {
    vi.stubEnv('LIVE_MAX_FUNCTIONS', '600.9');
    vi.stubEnv('NEXT_PUBLIC_LIVE_MAX_FUNCTIONS', undefined);
    expect(liveMaxFunctions()).toBe(600);
  });

  it.each([
    ['unset', undefined],
    ['empty string', ''],
    ['not a number', 'abc'],
    ['zero', '0'],
    ['negative', '-5'],
    ['Infinity', 'Infinity'],
  ])('falls back to the documented cap for %s', (_label, value) => {
    vi.stubEnv('LIVE_MAX_FUNCTIONS', value);
    vi.stubEnv('NEXT_PUBLIC_LIVE_MAX_FUNCTIONS', undefined);
    // This 600 is the restricted-mode cap documented in docs/ONDEMAND.md and
    // mirrored by the guard in lib/config.ts. Keeping the assertion here stops
    // the UI and the documented cap from drifting apart silently.
    expect(liveMaxFunctions()).toBe(600);
  });

  it('reads the fallback from the runtime variable before the public one', () => {
    vi.stubEnv('LIVE_MAX_FUNCTIONS', undefined);
    vi.stubEnv('NEXT_PUBLIC_LIVE_MAX_FUNCTIONS', '321');
    expect(liveMaxFunctions()).toBe(321);
  });
});

describe('GITHUB_REPO_URL', () => {
  it('points at the final public repo with canonical casing and no stale TODO', () => {
    expect(GITHUB_REPO_URL).toBe('https://github.com/Kartik8Dwivedi/Ditto');
  });
});
