import { StatusCodes } from 'http-status-codes';
import { describe, expect, it, vi } from 'vitest';

import {
  LIVE_CANDIDATE_CAP,
  LIVE_MAX_FUNCTIONS,
  runLiveIndex,
} from '../src/Services/live-index.js';

const extraction = (count: number) => ({
  functions: Array.from({ length: count }, (_, i) => ({ id: `fn-${i}` })),
  commit: 'abc1234',
  dittoIgnoreContent: 'skip generated/',
});

const makeDeps = (count: number) => {
  const extract = vi.fn().mockResolvedValue(extraction(count));
  const run = vi.fn().mockResolvedValue({ repoId: 'repo-1', functionsTotal: count });
  return {
    extract,
    run,
    options: {
      indexerService: { extract } as never,
      pipelineService: { run } as never,
      owner: 'octo',
      name: 'repo',
    },
  };
};

describe('runLiveIndex hard ceiling', () => {
  it('refuses above the ceiling before the pipeline is ever run', async () => {
    const over = LIVE_MAX_FUNCTIONS + 1;
    const d = makeDeps(over);

    await expect(runLiveIndex(d.options)).rejects.toMatchObject({
      statusCode: StatusCodes.UNPROCESSABLE_ENTITY,
    });
    // This is the point of the issue: throwing alone is not enough.
    expect(d.run).not.toHaveBeenCalled();
  });

  it('fires onExtracted with the true count even in the throwing case', async () => {
    const over = LIVE_MAX_FUNCTIONS + 1;
    const onExtracted = vi.fn();
    const d = makeDeps(over);

    await expect(runLiveIndex({ ...d.options, onExtracted })).rejects.toBeDefined();
    expect(onExtracted).toHaveBeenCalledExactlyOnceWith(over);
  });

  it('names both the actual count and the limit in the error message', async () => {
    const over = LIVE_MAX_FUNCTIONS + 1;
    const d = makeDeps(over);

    await expect(runLiveIndex(d.options)).rejects.toThrow(
      `${over} functions, above the current live limit of ${LIVE_MAX_FUNCTIONS}`
    );
  });

  it('allows exactly the limit and returns the report identity', async () => {
    const d = makeDeps(LIVE_MAX_FUNCTIONS);

    await expect(runLiveIndex(d.options)).resolves.toEqual({
      repoId: 'repo-1',
      functionsTotal: LIVE_MAX_FUNCTIONS,
    });
    expect(d.run).toHaveBeenCalledTimes(1);
  });
});

describe('runLiveIndex wiring', () => {
  it('passes LIVE_CANDIDATE_CAP and functionsTotal to the pipeline', async () => {
    const count = LIVE_MAX_FUNCTIONS - 3;
    const d = makeDeps(count);

    await runLiveIndex(d.options);

    expect(d.run).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'octo',
        name: 'repo',
        candidateCap: LIVE_CANDIDATE_CAP,
        functionsTotal: count,
      })
    );
  });

  it('passes a null ref as undefined so the indexer uses the default branch', async () => {
    const d = makeDeps(1);

    await runLiveIndex({ ...d.options, ref: null });

    expect(d.extract).toHaveBeenCalledWith(
      expect.objectContaining({ branch: undefined, owner: 'octo', name: 'repo' })
    );
  });

  it('passes a real ref through unchanged', async () => {
    const d = makeDeps(1);

    await runLiveIndex({ ...d.options, ref: 'feature/branch' });

    expect(d.extract).toHaveBeenCalledWith(
      expect.objectContaining({ branch: 'feature/branch' })
    );
  });
});
