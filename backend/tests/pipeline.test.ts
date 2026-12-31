import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { parseArgs } from '../src/Scripts/pipeline.js';
import PipelineService from '../src/Services/pipeline.service.js';
import EmbeddingService, { EMBED_VERSION, buildEmbedText } from '../src/Services/embedding.service.js';
import type { ExtractedFunction } from '../src/Models/contracts.js';
import type { ICluster } from '../src/Models/cluster.model.js';
import type { IFunction } from '../src/Models/function.model.js';

describe('parseArgs', () => {
  it('rejects unknown flags with usage guidance', () => {
    expect(() => parseArgs(['owner/repo', '--bogus'])).toThrow('Unknown flag --bogus');
  });

  it('rejects value flags when their value is another flag', () => {
    expect(() => parseArgs(['owner/repo', '--cache-dir', '--max', '50'])).toThrow(
      '--cache-dir needs a path'
    );
  });

  it('continues to parse valid value and boolean flags', () => {
    expect(parseArgs(['owner/repo', '--cache-dir', 'tmp/cache', '--max', '50', '--json'])).toEqual({
      owner: 'owner',
      name: 'repo',
      cacheDir: 'tmp/cache',
      maxFunctions: 50,
      json: true,
    });
  });
});

describe('PipelineService with extractor cache fixture', () => {
  const HASH_A = 'e434559c8e9a1b88a0b4537b816ff972d176f1f11fd15cdb803cd26e4b8ed339';
  const HASH_B = '41cf18cc268b48dc4227b26b4020a425ad5b7e39fa7ad3ca05b833a431bb4b8e';

  const fnA: ExtractedFunction = {
    name: 'fnA',
    file: 'src/a.ts',
    startLine: 1,
    endLine: 5,
    signature: 'export function fnA(): void',
    body: 'export function fnA() {}',
    bodyHash: HASH_A,
    loc: 5,
    isExported: true,
    params: [],
    returnTypeText: 'void',
    imports: [],
    callsExternal: false,
    isPure: true,
    language: 'ts',
  };

  const fnB: ExtractedFunction = {
    name: 'fnB',
    file: 'src/b.ts',
    startLine: 1,
    endLine: 5,
    signature: 'export function fnB(): void',
    body: 'export function fnB() {}',
    bodyHash: HASH_B,
    loc: 5,
    isExported: true,
    params: [],
    returnTypeText: 'void',
    imports: [],
    callsExternal: false,
    isPure: true,
    language: 'ts',
  };

  it('reads dittoIgnoreContent from cache file and suppresses matching clusters', async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), 'pipeline-cache-test-'));

    try {
      const cachePayload = {
        owner: 'test-owner',
        name: 'test-repo',
        commit: 'abc1234',
        functions: [fnA, fnB],
        dittoIgnoreContent: `
[files]
dist/**

[suppressions]
e434559c8e9a:41cf18cc268b # intentional test pair
`,
      };

      const cacheFilePath = path.join(tempDir, 'test-owner-test-repo.json');
      await writeFile(cacheFilePath, JSON.stringify(cachePayload), 'utf8');

      // Mocked repositories and services for a hermetic unit run
      const repoId = '6a5a506029d58c7241f1fd90';
      const docA = { ...fnA, _id: { toString: () => 'id-a' }, repoId };
      const docB = { ...fnB, _id: { toString: () => 'id-b' }, repoId };

      const repoRepository = {
        upsertSnapshot: vi.fn().mockResolvedValue({ _id: { toString: () => repoId }, embedVersion: 'v2' }),
        update: vi.fn().mockResolvedValue(undefined),
        saveStats: vi.fn().mockResolvedValue(undefined),
      };

      const functionRepository = {
        findCachedDerivations: vi.fn().mockResolvedValue([]),
        replaceForRepo: vi.fn().mockResolvedValue([docA, docB]),
      };

      let savedClusterDocs: Partial<ICluster>[] = [];
      const clusterRepository = {
        replaceForRepo: vi.fn().mockImplementation((_rId: string, docs: Partial<ICluster>[]) => {
          savedClusterDocs = docs;
          return Promise.resolve(docs);
        }),
      };

      const fingerprintService = {
        fingerprintAll: vi.fn().mockResolvedValue({
          byHash: new Map([
            [HASH_A, { domain: 'math', inputs: [], outputs: [] }],
            [HASH_B, { domain: 'math', inputs: [], outputs: [] }],
          ]),
          apiCalls: 0,
          reusedFromCache: 2,
          failed: 0,
        }),
      };

      // Mock embeddings with identical vectors to ensure candidate cluster formation
      const identicalVector = new Array(1536).fill(0.1);
      const embeddingService = {
        embedAll: vi.fn().mockResolvedValue({
          byHash: new Map([
            [HASH_A, identicalVector],
            [HASH_B, identicalVector],
          ]),
          embedded: 0,
          reusedFromCache: 2,
        }),
      };

      const adjudicateService = {
        adjudicateAll: vi.fn().mockResolvedValue({
          clusters: [
            {
              memberIds: ['id-a', 'id-b'],
              canonicalId: 'id-a',
              behaviorSummary: 'test identical functions',
              domain: 'math',
              differences: [],
              disagreementRisk: 'none',
              confidence: 0.95,
              probeInputs: [],
            },
          ],
          rejected: 0,
          failed: 0,
        }),
      };

      const probeService = {
        probe: vi.fn().mockResolvedValue(undefined),
      };

      const pipeline = new PipelineService({
        repoRepository: repoRepository as never,
        functionRepository: functionRepository as never,
        clusterRepository: clusterRepository as never,
        fingerprintService: fingerprintService as never,
        embeddingService: embeddingService as never,
        adjudicateService: adjudicateService as never,
        probeService: probeService as never,
      });

      const report = await pipeline.run({
        owner: 'test-owner',
        name: 'test-repo',
        cacheDir: tempDir,
      });

      // Verify the cluster was suppressed via the cache's dittoIgnoreContent
      expect(savedClusterDocs).toHaveLength(1);
      expect(savedClusterDocs[0].isSuppressed).toBe(true);
      expect(savedClusterDocs[0].suppressionReason).toBe('intentional test pair');

      // Verify stats reflect suppressedClusters without debt
      expect(report.stats.suppressedClusters).toBe(1);
      expect(report.stats.semanticDuplicateClusters).toBe(0);
      expect(report.stats.linesRemovable).toBe(0);
      expect(report.stats.callSitesUnifiable).toBe(0);
      expect(report.stats.healthScore).toBe(100);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('recomputes cohesion over the adjudicated survivors when a candidate member is dropped', async () => {
    const HASH_C = 'c'.repeat(64);
    const fnC = { ...fnA, name: 'fnC', file: 'src/c.ts', bodyHash: HASH_C };
    const repoId = '6a5a506029d58c7241f1fd90';
    // A-B = 0.9, A-C = 0.8, B-C ≈ 0.9815, so all three form one candidate.
    const vectorA = [1, 0];
    const vectorB = [0.9, 0.4358898943540673];
    const vectorC = [0.8, 0.6];
    const makeDoc = (fn: typeof fnA, id: string, embedding: number[]) => ({
      ...fn,
      _id: { toString: () => id },
      repoId,
      embedding,
      params: [],
      fingerprint: { domain: 'math', inputs: [], outputs: [] },
    });
    const docA = makeDoc(fnA, 'id-a', vectorA);
    const docB = makeDoc(fnB, 'id-b', vectorB);
    const docC = makeDoc(fnC, 'id-c', vectorC);

    const repoRepository = {
      upsertSnapshot: vi
        .fn()
        .mockResolvedValue({ _id: { toString: () => repoId }, embedVersion: 'v2-purpose-shape' }),
      update: vi.fn().mockResolvedValue(undefined),
      saveStats: vi.fn().mockResolvedValue(undefined),
    };
    const functionRepository = {
      findCachedDerivations: vi.fn().mockResolvedValue([]),
      replaceForRepo: vi.fn().mockResolvedValue([docA, docB, docC]),
    };
    let savedClusterDocs: Partial<ICluster>[] = [];
    const clusterRepository = {
      replaceForRepo: vi.fn().mockImplementation((_rId: string, docs: Partial<ICluster>[]) => {
        savedClusterDocs = docs;
        return Promise.resolve(docs);
      }),
    };
    const fingerprint = { domain: 'math', inputs: [], outputs: [] };
    const fingerprintService = {
      fingerprintAll: vi.fn().mockResolvedValue({
        byHash: new Map([
          [HASH_A, fingerprint],
          [HASH_B, fingerprint],
          [HASH_C, fingerprint],
        ]),
        apiCalls: 0,
        reusedFromCache: 3,
        failed: 0,
      }),
    };
    const embeddingService = {
      embedAll: vi.fn().mockResolvedValue({
        byHash: new Map([
          [HASH_A, vectorA],
          [HASH_B, vectorB],
          [HASH_C, vectorC],
        ]),
        embedded: 0,
        reusedFromCache: 3,
      }),
    };
    const adjudicateService = {
      adjudicateAll: vi.fn().mockResolvedValue({
        clusters: [
          {
            memberIds: ['id-a', 'id-c'],
            canonicalId: 'id-a',
            behaviorSummary: 'same jobs',
            domain: 'math',
            differences: [],
            disagreementRisk: 'none',
            confidence: 0.95,
            probeInputs: [],
          },
        ],
        rejected: 0,
        failed: 0,
      }),
    };
    const probeService = { probe: vi.fn().mockResolvedValue(undefined) };

    const pipeline = new PipelineService({
      repoRepository: repoRepository as never,
      functionRepository: functionRepository as never,
      clusterRepository: clusterRepository as never,
      fingerprintService: fingerprintService as never,
      embeddingService: embeddingService as never,
      adjudicateService: adjudicateService as never,
      probeService: probeService as never,
    });

    await pipeline.run({
      owner: 'test-owner',
      name: 'test-repo',
      functions: [fnA, fnB, fnC],
      commit: 'abc1234',
    });

    const candidateIds = (
      adjudicateService.adjudicateAll.mock.calls[0][0][0] as Array<{
        id: string;
      }>
    ).map((member) => member.id);
    expect(new Set(candidateIds)).toEqual(new Set(['id-a', 'id-b', 'id-c']));
    expect(savedClusterDocs).toHaveLength(1);
    expect(savedClusterDocs[0].functionIds).toHaveLength(2);
    // The final cluster is {A, C}: its cohesion is cos(A,C) = 0.8. The old
    // key-lookup returned 0 because the adjudicator dropped B from the candidate.
    expect(savedClusterDocs[0].cohesion).toBeCloseTo(0.8, 10);
  });

  const runAdjudicatedPair = async (options: {
    memberIds: string[];
    mutateDocs?: (docs: Array<Record<string, unknown>>) => void;
  }): Promise<Partial<ICluster>[]> => {
    const repoId = '6a5a506029d58c7241f1fd90';
    const vector = [1, 0];
    const makeDoc = (fn: typeof fnA, id: string) => ({
      ...fn,
      _id: { toString: () => id },
      repoId,
      embedding: vector as number[] | undefined,
      params: [],
      fingerprint: { domain: 'math', inputs: [], outputs: [] },
    });
    const docA = makeDoc(fnA, 'id-a');
    const docB = makeDoc(fnB, 'id-b');
    const docs = [docA, docB];

    const repoRepository = {
      upsertSnapshot: vi
        .fn()
        .mockResolvedValue({ _id: { toString: () => repoId }, embedVersion: 'v2-purpose-shape' }),
      update: vi.fn().mockResolvedValue(undefined),
      saveStats: vi.fn().mockResolvedValue(undefined),
    };
    const functionRepository = {
      findCachedDerivations: vi.fn().mockResolvedValue([]),
      replaceForRepo: vi.fn().mockResolvedValue(docs),
    };
    let savedClusterDocs: Partial<ICluster>[] = [];
    const clusterRepository = {
      replaceForRepo: vi
        .fn()
        .mockImplementation((_rId: string, clusterDocs: Partial<ICluster>[]) => {
          savedClusterDocs = clusterDocs;
          return Promise.resolve(clusterDocs);
        }),
    };
    const fingerprint = { domain: 'math', inputs: [], outputs: [] };
    const fingerprintService = {
      fingerprintAll: vi.fn().mockResolvedValue({
        byHash: new Map([
          [HASH_A, fingerprint],
          [HASH_B, fingerprint],
        ]),
        apiCalls: 0,
        reusedFromCache: 2,
        failed: 0,
      }),
    };
    const embeddingService = {
      embedAll: vi.fn().mockResolvedValue({
        byHash: new Map([
          [HASH_A, vector],
          [HASH_B, vector],
        ]),
        embedded: 0,
        reusedFromCache: 2,
      }),
    };
    const adjudicateService = {
      adjudicateAll: vi.fn().mockImplementation(async () => {
        options.mutateDocs?.(docs);
        return {
          clusters: [
            {
              memberIds: options.memberIds,
              canonicalId: options.memberIds[0],
              behaviorSummary: 'same jobs',
              domain: 'math',
              differences: [],
              disagreementRisk: 'none',
              confidence: 0.95,
              probeInputs: [],
            },
          ],
          rejected: 0,
          failed: 0,
        };
      }),
    };
    const probeService = { probe: vi.fn().mockResolvedValue(undefined) };

    const pipeline = new PipelineService({
      repoRepository: repoRepository as never,
      functionRepository: functionRepository as never,
      clusterRepository: clusterRepository as never,
      fingerprintService: fingerprintService as never,
      embeddingService: embeddingService as never,
      adjudicateService: adjudicateService as never,
      probeService: probeService as never,
    });

    await pipeline.run({
      owner: 'test-owner',
      name: 'test-repo',
      functions: [fnA, fnB],
      commit: 'abc1234',
    });

    return savedClusterDocs;
  };

  it('omits cohesion when fewer than two members survive adjudication', async () => {
    const savedClusterDocs = await runAdjudicatedPair({ memberIds: ['id-a'] });

    expect(savedClusterDocs).toHaveLength(1);
    expect(savedClusterDocs[0].functionIds).toHaveLength(1);
    expect(savedClusterDocs[0]).not.toHaveProperty('cohesion');
  });

  it('omits cohesion when a surviving member has no embedding', async () => {
    const savedClusterDocs = await runAdjudicatedPair({
      memberIds: ['id-a', 'id-b'],
      mutateDocs: (docs) => {
        (docs[1] as { embedding?: number[] }).embedding = undefined;
      },
    });

    expect(savedClusterDocs).toHaveLength(1);
    expect(savedClusterDocs[0]).not.toHaveProperty('cohesion');
  });
});

describe('PipelineService embedding cache gating', () => {
  const HASH_A = 'e434559c8e9a1b88a0b4537b816ff972d176f1f11fd15cdb803cd26e4b8ed339';
  const HASH_B = '41cf18cc268b48dc4227b26b4020a425ad5b7e39fa7ad3ca05b833a431bb4b8e';

  const fingerprintA = {
    intent: 'Add two numbers',
    domain: 'math',
    inputs: ['number', 'number'],
    outputs: ['number'],
    sideEffects: [],
    behavior: [],
    pure: true,
  };
  const fingerprintB = {
    intent: 'Multiply two numbers',
    domain: 'math',
    inputs: ['number', 'number'],
    outputs: ['number'],
    sideEffects: [],
    behavior: [],
    pure: true,
  };

  const fnA: ExtractedFunction = {
    name: 'fnA',
    file: 'src/a.ts',
    startLine: 1,
    endLine: 5,
    signature: 'export function fnA(): void',
    body: 'export function fnA() {}',
    bodyHash: HASH_A,
    loc: 5,
    isExported: true,
    params: [],
    returnTypeText: 'void',
    imports: [],
    callsExternal: false,
    isPure: true,
    language: 'ts',
  };
  const fnB: ExtractedFunction = {
    ...fnA,
    name: 'fnB',
    file: 'src/b.ts',
    body: 'export function fnB() {}',
    bodyHash: HASH_B,
  };

  const unitVector = (index: number) =>
    Array.from({ length: 1536 }, (_value, position) => (position === index ? 1 : 0));

  const currentVector = unitVector(0);
  const staleVector = unitVector(1);
  const freshVector = unitVector(2);

  const runWithRepoStamp = async (repoEmbedVersion: string | undefined) => {
    const repoId = '6a5a506029d58c7241f1fd90';
    const openai = { embed: vi.fn().mockResolvedValue([freshVector]) };
    const embeddingService = new EmbeddingService({ openai: openai as never });

    let savedDocs: Partial<IFunction>[] = [];

    const repoRepository = {
      upsertSnapshot: vi
        .fn()
        .mockResolvedValue({ _id: { toString: () => repoId }, embedVersion: repoEmbedVersion }),
      update: vi.fn().mockResolvedValue(undefined),
      saveStats: vi.fn().mockResolvedValue(undefined),
    };

    const functionRepository = {
      findCachedDerivations: vi.fn().mockResolvedValue([
        {
          bodyHash: HASH_A,
          fingerprint: fingerprintA,
          embedding: currentVector,
          embedVersion: EMBED_VERSION,
        },
        {
          bodyHash: HASH_B,
          fingerprint: fingerprintB,
          embedding: staleVector,
          embedVersion: 'v1-old-recipe',
        },
      ]),
      replaceForRepo: vi.fn().mockImplementation(
        (_repoId: string, docs: Partial<IFunction>[]) => {
          savedDocs = docs;
          return Promise.resolve(
            docs.map((doc, index) => ({
              ...doc,
              _id: { toString: () => (index === 0 ? 'id-a' : 'id-b') },
            }))
          );
        }
      ),
    };

    const fingerprintService = {
      fingerprintAll: vi.fn().mockResolvedValue({
        byHash: new Map([
          [HASH_A, fingerprintA],
          [HASH_B, fingerprintB],
        ]),
        apiCalls: 0,
        reusedFromCache: 2,
        failed: 0,
      }),
    };

    const clusterRepository = { replaceForRepo: vi.fn().mockResolvedValue([]) };
    const adjudicateService = {
      adjudicateAll: vi.fn().mockResolvedValue({ clusters: [], rejected: 0, failed: 0 }),
    };
    const probeService = { probe: vi.fn() };

    const pipeline = new PipelineService({
      repoRepository: repoRepository as never,
      functionRepository: functionRepository as never,
      clusterRepository: clusterRepository as never,
      fingerprintService: fingerprintService as never,
      embeddingService: embeddingService as never,
      adjudicateService: adjudicateService as never,
      probeService: probeService as never,
    });

    await pipeline.run({
      owner: 'test-owner',
      name: 'test-repo',
      functions: [fnA, fnB],
      commit: 'abc1234',
    });

    return { openai, savedDocs };
  };

  it.each([
    ['a fresh commit with no repo stamp', undefined],
    ['a repo already stamped with the current recipe', EMBED_VERSION],
  ])('reuses current-recipe cache rows and recomputes stale ones on %s', async (_label, stamp) => {
    const { openai, savedDocs } = await runWithRepoStamp(stamp);

    // HASH_A is at the current recipe, so it is reused for free.
    // HASH_B's cached vector was built under v1-old-recipe, so it must be re-bought.
    expect(openai.embed).toHaveBeenCalledTimes(1);
    expect(openai.embed.mock.calls[0][0]).toEqual([buildEmbedText(fingerprintB)]);

    const savedA = savedDocs.find((doc) => doc.bodyHash === HASH_A);
    const savedB = savedDocs.find((doc) => doc.bodyHash === HASH_B);

    expect(savedA?.embedding).toEqual(currentVector);
    expect(savedA?.embedVersion).toBe(EMBED_VERSION);

    expect(savedB?.embedding).toEqual(freshVector);
    expect(savedB?.embedding).not.toEqual(staleVector);
    expect(savedB?.embedVersion).toBe(EMBED_VERSION);
  });
});
