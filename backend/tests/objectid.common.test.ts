import { describe, it, expect } from 'vitest';

import { objectId } from '../src/Validators/common.js';
import { jobIdSchema } from '../src/Validators/analysis.validator.js';
import { clusterIdSchema } from '../src/Validators/cluster.validator.js';
import { repoIdSchema } from '../src/Validators/repo.validator.js';
import { prIdSchema } from '../src/Validators/pr.validator.js';

/**
 * #185 — the objectId validator used to be copy-pasted into four files. It now
 * lives in Validators/common.ts, so pin the rule once here and prove every
 * schema that uses it still accepts a 24-hex id and rejects anything else with
 * the untouched 'Invalid id' message.
 */

const GOOD = '0123456789abcdefABCDEF01';
const BAD = ['', 'not-an-id', '0123456789abcdefABCDE', 'z123456789abcdefABCDEF01'];

describe('objectId', () => {
  it('accepts a 24-character hex string in either case', () => {
    expect(objectId.parse(GOOD)).toBe(GOOD);
  });

  it.each(BAD)('rejects %j with the unchanged message', (value) => {
    const result = objectId.safeParse(value);
    expect(result.success).toBe(false);
    expect(result.success ? [] : result.error.issues.map((i) => i.message)).toContain('Invalid id');
  });
});

describe.each([
  ['analysis.jobId', jobIdSchema, 'jobId'],
  ['cluster', clusterIdSchema, 'clusterId'],
  ['repo', repoIdSchema, 'repoId'],
  ['pr', prIdSchema, 'id'],
])('%s schema', (_name, schema, field) => {
  it('accepts the shared id and rejects a bad one through params', () => {
    expect(schema.params.safeParse({ [field]: GOOD }).success).toBe(true);
    expect(schema.params.safeParse({ [field]: 'nope' }).success).toBe(false);
  });
});
