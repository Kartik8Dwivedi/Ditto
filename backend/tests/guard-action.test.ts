import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * Runs the real `ditto-guard-action/scripts/guard.sh` from start to end. Only `curl` and `gh`
 * are replaced, by stubs that answer from files, so nothing touches the network.
 */
const SCRIPT = fileURLToPath(new URL('../../ditto-guard-action/scripts/guard.sh', import.meta.url));

// Not on Windows: `bash` may be WSL there, and a native jq writes CRLF.
const canRun = (() => {
  if (process.platform === 'win32') return false;
  try {
    execFileSync('bash', ['-c', 'command -v jq'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const STUBS = `
curl() {
  case "$*" in
    */api/v1/pr/pa-1*) cat analysis.json ;;
    *) echo '{"success":true,"data":{"prAnalysisId":"pa-1"}}' ;;
  esac
}
gh() {
  case "$*" in
    *--paginate*) cat comments.json ;;
    *) echo "$*" >> gh.log ;;
  esac
}
`;

const novel = (name: string) => ({
  newFunction: { name, file: `src/${name}.ts`, startLine: 1, endLine: 3 },
  match: null,
  verdict: 'novel',
  usedBy: [],
  proof: 'none',
});
const unevaluated = (name: string, unevaluatedReason = 'could not fingerprint this function') => ({
  ...novel(name),
  unevaluated: true,
  unevaluatedReason,
});
const duplicate = (name: string, overrides = {}) => ({
  ...novel(name),
  match: { name: 'x', file: 'src/x.ts', startLine: 1, endLine: 3 },
  verdict: 'duplicate',
  proof: 'suspected',
  ...overrides,
});

// CI has both tools, so there a missing one fails the tests instead of skipping them.
describe.skipIf(!canRun && !process.env.CI)('guard.sh report', { timeout: 30_000 }, () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'ditto-guard-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const runGuard = (
    findings: object[],
    { failOn = 'none', comments = [] as object[] } = {}
  ): { status: number | null; report: string; ghCalls: string; log: string } => {
    const write = (name: string, value: unknown) =>
      writeFileSync(
        path.join(dir, name),
        typeof value === 'string' ? value : JSON.stringify(value)
      );
    write('event.json', {
      repository: { name: 'r', owner: { login: 'o' } },
      pull_request: { number: 7 },
    });
    write('analysis.json', { data: { changedFunctions: findings.length, findings } });
    write('comments.json', comments);
    // The stubs are functions, so they win over the real programs. A Windows checkout may hold CRLF.
    write('guard.sh', STUBS + readFileSync(SCRIPT, 'utf8').replace(/\r\n/g, '\n'));

    const { status, error, stdout, stderr } = spawnSync('bash', ['guard.sh'], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_EVENT_PATH: 'event.json',
        GITHUB_STEP_SUMMARY: 'summary.md',
        INPUT_API_URL: 'https://ditto.invalid',
        INPUT_COMMENT: 'true',
        INPUT_FAIL_ON: failOn,
        INPUT_GITHUB_TOKEN: 'not-a-real-token',
        INPUT_TIMEOUT_SECONDS: '5',
      },
    });
    if (error) throw error;
    const read = (name: string) =>
      existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '';
    return { status, report: read('summary.md'), ghCalls: read('gh.log'), log: stdout + stderr };
  };

  it('reports a clean PR as clean', () => {
    const { status, report, ghCalls, log } = runGuard([novel('a')]);
    expect(status, log).toBe(0);
    expect(report).toContain("✅ No reinvented logic found in this PR's changed functions.");
    expect(report).toContain('_Analysed 1 changed function(s).');
    expect(report).not.toContain('not checked');
    expect(ghCalls).toBe('');
  });

  it('names every unevaluated function instead of showing ✅', () => {
    const { status, report, ghCalls, log } = runGuard(
      [novel('a'), unevaluated('b'), unevaluated('c', 'could not embed this function')],
      { failOn: 'duplicate' }
    );
    expect(report).not.toContain('✅');
    expect(report).toContain('**2** of 3 changed function(s) could not be checked');
    expect(report).toContain(
      '- ❔ not checked: `b` (`src/b.ts:1`) — could not fingerprint this function\n' +
        '- ❔ not checked: `c` (`src/c.ts:1`) — could not embed this function\n'
    );
    expect(report).toContain('_Analysed 1 of 3 changed function(s).');
    // A tooling failure neither fails the check nor starts a first comment.
    expect(status, log).toBe(0);
    expect(ghCalls).toBe('');
  });

  it.each([
    ['a duplicate', duplicate('a'), 'Found **1** function(s) that reinvent existing behaviour'],
    ['only suppressed duplicates', duplicate('a', { suppressed: true }), '**1** intentional'],
  ])('warns about an unevaluated function next to %s', (_, finding, heading) => {
    const { status, report, ghCalls, log } = runGuard([finding, unevaluated('b')]);
    expect(status, log).toBe(0);
    expect(report).toContain(heading);
    expect(report).toContain(
      '⚠️ **1** of 2 changed function(s) could not be checked, so this result is incomplete.\n\n' +
        '- ❔ not checked: `b` (`src/b.ts:1`) — could not fingerprint this function\n'
    );
    expect(ghCalls).toContain('pr comment 7');
  });

  it('does not warn when a duplicate is found and everything was checked', () => {
    const { report } = runGuard([duplicate('a'), novel('b')]);
    expect(report).not.toContain('⚠️');
    expect(report).toContain('_Analysed 2 changed function(s).');
  });

  it('still fails on a duplicate when another function was not checked', () => {
    const { status, log } = runGuard([duplicate('a'), unevaluated('b')], { failOn: 'duplicate' });
    expect(status, log).toBe(1);
  });

  it('updates an existing comment when a function could not be checked', () => {
    const { ghCalls } = runGuard([unevaluated('a')], {
      comments: [{ id: 42, body: '<!-- ditto-guard --> old report' }],
    });
    expect(ghCalls).toContain('--method PATCH repos/o/r/issues/comments/42');
    expect(ghCalls).not.toContain('pr comment');
  });

  it('lists at most 20 unevaluated functions', () => {
    const { report } = runGuard(Array.from({ length: 23 }, (_, i) => unevaluated(`f${i}`)));
    expect(report.match(/not checked: /g)).toHaveLength(20);
    expect(report).toContain('- …and 3 more\n');
    expect(report).toContain('_Analysed 0 of 23 changed function(s).');
  });
});
