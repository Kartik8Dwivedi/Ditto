import { describe, expect, it } from 'vitest';
import { PIPELINE_STAGES, stageIndex, stageStatus } from '@/lib/constants';
import type { JobStage } from '@/types/ditto';

describe('stageStatus', () => {
    it.each([
        [-1, 0, 'pending'],
        [3, 3, 'running'],
        [PIPELINE_STAGES.length, 0, 'done'],
    ])('returns %s for index=%i, active=%i', (active, index, expected) => {
        expect(stageStatus(index, active)).toBe(expected);
    });
});

const ALL_STAGES: Record<JobStage, true> = {
  queued: true,
  fetch: true,
  parse: true,
  fingerprint: true,
  embed: true,
  cluster: true,
  adjudicate: true,
  probe: true,
  done: true,
};

describe('stageIndex', () => {
  it('maps queued and missing stages before the first row', () => {
    expect(stageIndex('queued')).toBe(-1);
    expect(stageIndex(null)).toBe(-1);
    expect(stageIndex(undefined)).toBe(-1);
  });

  it('maps done past the last row', () => {
    expect(stageIndex('done')).toBe(PIPELINE_STAGES.length);
  });

  it('maps pipeline stages to their row order', () => {
    expect(stageIndex('fetch')).toBe(0);
    expect(stageIndex('probe')).toBe(PIPELINE_STAGES.length - 1);
  });

  it('returns null for an unrecognised stage', () => {
    expect(stageIndex('nonsense' as JobStage)).toBeNull();
  });
});

describe('PIPELINE_STAGES', () => {
  it('covers every JobStage in the stepper range', () => {
    for (const stage of Object.keys(ALL_STAGES) as JobStage[]) {
      const index = stageIndex(stage);
      expect(index, stage).not.toBeNull();
      expect(index!, `${stage} index`).toBeGreaterThanOrEqual(-1);
      expect(index!, `${stage} index`).toBeLessThanOrEqual(PIPELINE_STAGES.length);
    }
  });

  it('lists each row id once and leaves queued/done to the progress view', () => {
    const ids = PIPELINE_STAGES.map((stage) => stage.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('queued');
    expect(ids).not.toContain('done');
  });
});
