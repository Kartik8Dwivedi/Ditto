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

// يثبّت هذا القسم العقد الثلاثي الموثق لـ stageIndex، ويمنع حذف صف من
// PIPELINE_STAGES أو إضافة مرحلة إلى اتحاد JobStage دون صف مقابل لها.

describe('stageIndex', () => {
  const cases: Array<[JobStage | null | undefined, number | null]> = [
    ['queued', -1],
    [null, -1],
    [undefined, -1],
    ['done', PIPELINE_STAGES.length],
    ['fetch', 0],
    ['probe', PIPELINE_STAGES.length - 1],
    ['nonsense' as JobStage, null],
  ];

  it.each(cases)('stageIndex(%s) يساوي %s', (stage, expected) => {
    expect(stageIndex(stage)).toBe(expected);
  });

  it('كل صف في PIPELINE_STAGES يشير إلى نفسه', () => {
    PIPELINE_STAGES.forEach((stage, index) => {
      expect(stageIndex(stage.id)).toBe(index);
    });
  });
});

describe('PIPELINE_STAGES', () => {
  it('يحتوي سبعة صفوف بمعرفات فريدة، بلا queued وبلا done', () => {
    expect(PIPELINE_STAGES).toHaveLength(7);
    const ids = PIPELINE_STAGES.map((stage) => stage.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain('queued');
    expect(ids).not.toContain('done');
  });

  it('كل مرحلة JobStage لها فهرس داخل [-1, PIPELINE_STAGES.length]', () => {
    // سجل مدفوع بالنوع لا مصفوفة عادية: إضافة عضو إلى اتحاد JobStage
    // دون مفتاح هنا تجعل فحص الأنواع يفشل، لأن ملف الاختبار داخل
    // برنامج tsc في frontend/tsconfig.json.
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
    const stages = Object.keys(ALL_STAGES) as JobStage[];
    expect(stages).toHaveLength(9);
    for (const stage of stages) {
      const index = stageIndex(stage);
      expect(index).not.toBeNull();
      expect(index as number).toBeGreaterThanOrEqual(-1);
      expect(index as number).toBeLessThanOrEqual(PIPELINE_STAGES.length);
    }
    // الحدود الطرفية صراحة: queued قبل البداية وdone بعد النهاية.
    expect(stageIndex('queued')).toBe(-1);
    expect(stageIndex('done')).toBe(PIPELINE_STAGES.length);
  });
});
