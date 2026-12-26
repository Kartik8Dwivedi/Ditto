import { z } from 'zod';

/**
 * THE PINNED DATA CONTRACT.
 *
 * These shapes cross agent/session boundaries — the indexer produces
 * `ExtractedFunction`, the frontend consumes the API response types. Changing
 * anything in this file is a breaking change for someone else. Don't.
 *
 * Zod schemas live beside the types because the same shapes are used three ways:
 *   1. validating what the indexer wrote to disk (untrusted input),
 *   2. constraining LLM output via strict Structured Outputs,
 *   3. typing the rest of the application.
 */

/* ------------------------------------------------------------------ *
 * Stage 0 — extraction (produced by Services/indexer, owned elsewhere)
 * ------------------------------------------------------------------ */

/**
 * One function as lifted out of the repo by the ts-morph extractor. This is the
 * indexer's output contract; we treat it as a read-only external API.
 */
export const ExtractedFunctionSchema = z.object({
  name: z.string(),
  /** Repo-relative path. */
  file: z.string(),
  startLine: z.number().int(),
  endLine: z.number().int(),
  signature: z.string(),
  /** Raw source text of the function. */
  body: z.string(),
  /** sha256 of the whitespace-normalised body — the cache key for stages 1 & 2. */
  bodyHash: z.string(),
  loc: z.number().int(),
  isExported: z.boolean(),
  params: z.array(z.string()),
  returnTypeText: z.string(),
  /** Module specifiers the FILE imports. */
  imports: z.array(z.string()),
  /** Body references an imported identifier. */
  callsExternal: z.boolean(),
  /**
   * Safe to execute: mutates nothing outside itself, no I/O, no non-determinism,
   * no imported identifiers, no `this`/`await`, and returns a value. Reading
   * module-level state and calling same-file pure helpers are both allowed —
   * see Services/indexer/purity.ts.
   */
  isPure: z.boolean(),
  /**
   * Same-file declarations the body needs to run standalone in the prober's
   * sandbox. Additive and optional: a function with no same-file dependencies
   * has none, and only the prober reads it. `body` remains exactly the source
   * text, because that is what is displayed.
   */
  preamble: z.string().optional(),
  /** Set by each adapter (`'ts'` or `'python'`). Defaults to `'ts'` for legacy caches. */
  language: z.enum(['ts', 'python']).optional().default('ts'),
});

export type ExtractedFunction = z.infer<typeof ExtractedFunctionSchema>;

/**
 * The on-disk shape of `backend/.cache/<owner>-<repo>.json`.
 *
 * Deliberately tolerant: the extractor may write a bare array of functions or
 * wrap them with repo metadata. Accepting both means the pipeline does not
 * break if the indexer's envelope changes shape around us.
 */
export const ExtractorCacheFileSchema = z.union([
  z.array(ExtractedFunctionSchema),
  z.object({
    owner: z.string().optional(),
    name: z.string().optional(),
    repo: z.string().optional(),
    commit: z.string().optional(),
    functions: z.array(ExtractedFunctionSchema),
    dittoIgnoreContent: z.optional(z.string()),
  }),
]);

export type ExtractorCacheFile = z.infer<typeof ExtractorCacheFileSchema>;

/* ------------------------------------------------------------------ *
 * Stage 1 — fingerprint (LLM, cheap tier, one function per call)
 * ------------------------------------------------------------------ */

/**
 * A description of what a function DOES, deliberately stripped of how it is
 * written. This is the projection that lets `normalizePhone` and `formatMobile`
 * land in the same place in embedding space.
 */
export const FingerprintSchema = z.object({
  /** One line, observable behaviour. */
  intent: z.string(),
  /** e.g. ["string"] */
  inputs: z.array(z.string()),
  /** e.g. ["string"] */
  outputs: z.array(z.string()),
  /** [] for pure. */
  sideEffects: z.array(z.string()),
  /** e.g. "phone-number", "date", "currency" */
  domain: z.string(),
  /** Ordered observable steps. */
  behavior: z.array(z.string()),
  pure: z.boolean(),
});

export type Fingerprint = z.infer<typeof FingerprintSchema>;

/* ------------------------------------------------------------------ *
 * Stage 2 — adjudication (LLM, flagship, one candidate cluster per call)
 * ------------------------------------------------------------------ */

export const DisagreementRiskSchema = z.enum(['none', 'cosmetic', 'semantic']);
export type DisagreementRisk = z.infer<typeof DisagreementRiskSchema>;

/**
 * The slice of `Cluster` the flagship model actually produces. The rest
 * (`functionIds`, `divergence`) is ours: we already know who is in the cluster,
 * and divergence is measured, not predicted.
 *
 * No `.min()`/`.max()` here on purpose — numeric bounds are not reliably
 * supported by strict Structured Outputs across model versions, so `confidence`
 * is clamped in code after validation instead.
 */
export const AdjudicationSchema = z.object({
  sameBehavior: z.boolean(),
  canonicalId: z.string(),
  behaviorSummary: z.string(),
  differences: z.array(z.string()),
  disagreementRisk: DisagreementRiskSchema,
  /** 0-1. */
  confidence: z.number(),
  /** JSON-encoded ARG ARRAYS, e.g. '["00919876543210"]'. */
  probeInputs: z.array(z.string()),
});

export type Adjudication = z.infer<typeof AdjudicationSchema>;

export type DivergenceSkippedReason = 'impure' | 'unsupported-language' | 'unusable';

export interface DivergenceSkippedMember {
  functionId: string;
  reason: DivergenceSkippedReason;
}

/**
 * The result of running cluster members on the same inputs.
 *
 * `executed` is a truth flag rendered on screen. It is true ONLY when real code
 * really ran in the sandbox. A predicted table is not an executed table.
 */
export type DivergenceTable = {
  executed: boolean;
  rows: Array<{
    input: string;
    results: Array<{ functionId: string; output: string; error?: string }>;
    diverged: boolean;
  }>;
  skipped?: DivergenceSkippedMember[];
};

export type Cluster = {
  functionIds: string[];
  canonicalId: string;
  sameBehavior: boolean;
  behaviorSummary: string;
  differences: string[];
  disagreementRisk: DisagreementRisk;
  confidence: number;
  probeInputs: string[];
  divergence?: DivergenceTable;
};

/* ------------------------------------------------------------------ *
 * API response payloads (the frontend codes against these)
 * ------------------------------------------------------------------ */

export type RepoSummary = {
  id: string;
  owner: string;
  name: string;
  commit: string;
  indexedAt: string;
};

export type RepoStats = {
  functions: number;
  files: number;
  modules: number;
  semanticDuplicateClusters: number;
  /** Clusters with disagreementRisk === 'semantic'. */
  behavioralConflicts: number;
  /** Below the confidence threshold. */
  nearDuplicates: number;
  /** Pure, exported, single-implementation. */
  reusableUtilities: number;
  suspectedReinvented: number;
  /** Sum of loc of non-canonical members. */
  linesRemovable: number;
  callSitesUnifiable: number;
  /** 0-100. */
  healthScore: number;
  /**
   * How many functions the pipeline actually analysed, and how many the AST
   * index found. They are equal for a fully-analysed repo (cline); on a capped
   * live run `functionsAnalyzed < functionsTotal`, which is the ONLY honest
   * signal the frontend uses to show a truncation note — never a hardcoded one.
   */
  functionsAnalyzed: number;
  functionsTotal: number;
  /** Number of clusters marked as intentional / suppressed */
  suppressedClusters?: number;
  /** The confidence threshold used for determining semantic duplicate clusters */
  confidenceThreshold: number;
  crossLanguageClusters: number
};

/* ------------------------------------------------------------------ *
 * On-demand analysis (the live "paste a URL" path — see docs/ONDEMAND.md)
 * ------------------------------------------------------------------ */

export const JobStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);
export type JobStatus = z.infer<typeof JobStatusSchema>;

/**
 * Mirrors the frontend's PIPELINE_STAGES ids so the polled stepper can light up
 * live. `fetch`/`parse` are the indexer; the rest are the pipeline stages.
 */
export const JobStageSchema = z.enum([
  'queued',
  'fetch',
  'parse',
  'fingerprint',
  'embed',
  'cluster',
  'adjudicate',
  'probe',
  'done',
]);
export type JobStage = z.infer<typeof JobStageSchema>;

/**
 * How the indexer and pipeline report live progress to a job. Called at each
 * stage boundary so the polled stepper advances; awaited, so a slow status
 * write cannot race ahead of the work it describes.
 */
export type StageReporter = (stage: JobStage) => void | Promise<void>;

/**
 * The PR-specific block a per-PR job carries, so the ONE job/poll machinery
 * drives both "analyse a repo" and "check a PR" without a second job type. Set
 * only on jobs created by the /pr path; absent on ordinary /analyze jobs.
 */
export type JobPrBlock = {
  prNumber: number;
  headSha: string;
  baseSha: string;
  headRef: string;
  /** Count kept after the diff-range filter — the PR's changed functions. */
  changedFunctions: number;
  /** True if we had to full-index the base repo first (Stage B). */
  indexedOnDemand: boolean;
};

/** The GET /jobs/:jobId payload the frontend polls. */
export type Job = {
  id: string;
  status: JobStatus;
  stage: JobStage | null;
  /** Set when done — the repo to navigate to. */
  repoId: string | null;
  /** Human-readable, set when failed. */
  error: string | null;
  /** Total found by the AST index. */
  functionsTotal: number | null;
  /** How many we actually analysed (may be capped below the total). */
  functionsAnalyzed: number | null;
  /** Present only on a per-PR job — see {@link JobPrBlock}. */
  pr?: JobPrBlock;
  /** Set on a done PR job — the finished PrAnalysis to fetch/navigate to. */
  prAnalysisId?: string | null;
};

export type ClusterSummary = {
  id: string;
  domain: string;
  behaviorSummary: string;
  memberCount: number;
  confidence: number;
  disagreementRisk: DisagreementRisk;
  hasProvenDivergence: boolean;
  linesRemovable: number;
  languages?: Array<'ts' | 'python'>;
  /** True if the entire cluster is marked intentional in .dittoignore */
  isSuppressed?: boolean;
  suppressionReason?: string;
};

export type ClusterDetail = ClusterSummary & {
  members: Array<{
    id: string;
    name: string;
    file: string;
    startLine: number;
    endLine: number;
    body: string;
    loc: number;
    isPure: boolean;
    language: 'ts' | 'python';
    isCanonical: boolean;
    /**
     * Provenance — the ONLY additive change to an existing member shape (§3.3).
     * 'pr' marks the function this PR introduced/changed; 'baseline' the existing
     * implementation it matched. Absent on ordinary (non-PR) cluster members, so
     * every existing renderer keeps working unchanged.
     */
    origin?: 'baseline' | 'pr';
  }>;
  differences: string[];
  divergence?: DivergenceTable;
};

export type GuardResult = {
  matches: Array<{
    newFunction: string;
    existingFunction: { id: string; name: string; file: string; startLine: number };
    similarity: number;
    confidence: number;
    usedBy: string[];
    verdict: 'duplicate' | 'near-duplicate' | 'novel';
  }>;
};

/* ------------------------------------------------------------------ *
 * Per-PR analysis (the flagship "check this PR" path — see §3.4)
 * ------------------------------------------------------------------ */

/** A repo-relative code location, as shown against a PR finding. */
export type PrFunctionRef = {
  name: string;
  file: string;
  startLine: number;
  endLine: number;
};

/**
 * One changed function, judged against the repo's existing index.
 *
 * `proof` is the honesty flag that drives the truth badge and is NEVER inflated:
 *   - 'executed'  — both the PR fn and its match are pure, the sandbox ran them
 *                   on the adjudicator's inputs, and `divergence` is that real,
 *                   executed table.
 *   - 'suspected' — a match the flagship confirmed, but at least one side is
 *                   impure (or the sandbox could not materialise a comparison),
 *                   so `divergence` is null. A model opinion, never proven.
 *   - 'none'      — novel: no confirmed reinvention, `match`/`divergence` null.
 *                   With `unevaluated: true` it is not even that: nothing was checked.
 */
export type PrFinding = {
  newFunction: PrFunctionRef;
  match: PrFunctionRef | null;
  verdict: 'duplicate' | 'near-duplicate' | 'novel';
  /** Cosine similarity of the PR fn to its nearest compatible neighbour. */
  similarity: number;
  /** Adjudicator confidence in the match; 0 when novel. */
  confidence: number;
  /** Modules that already contain the matched behaviour. */
  usedBy: string[];
  /** The EXECUTED divergence table when both sides pure; null otherwise. */
  divergence: DivergenceTable | null;
  proof: 'executed' | 'suspected' | 'none';
  /**
   * True when marked as an intentional duplicate via .dittoignore suppression.
   *
   * CONTRACT RULE: A suppression mutes the duplicate/reinvention claim, NEVER a
   * proven divergence. A finding can have `suppressed: true` with `proof: 'executed'`
   * and diverged rows, and that must still surface to the user.
   */
  suppressed?: boolean;
  suppressionReason?: string;
  /**
   * Ready-to-paste suppression key (<prefixA>:<prefixB>) calculated using the
   * shortest unambiguous prefix.
   */
  suppressionKey?: string;
  /**
   * True when a tooling failure kept this function from being checked at all.
   *
   * CONTRACT RULE: `verdict` stays 'novel' only so existing readers keep working.
   * An unevaluated finding is NOT evidence that nothing was reinvented and must
   * never be presented as a clean result.
   */
  unevaluated?: boolean;
  unevaluatedReason?: string;
};

/** A finished per-PR analysis — self-contained, keyed for dedup by headSha. */
export type PrAnalysis = {
  id: string;
  owner: string;
  name: string;
  prNumber: number;
  headSha: string;
  baseSha: string;
  prUrl: string;
  /** Count kept after the diff-range filter. */
  changedFunctions: number;
  /** True when GitHub changed-file pagination hit the safety cap. */
  filesTruncated: boolean;
  /** How many of `changedFunctions` a tooling failure kept from being checked. */
  unevaluatedFunctions: number;
  /** One per changed function (novel ones included). */
  findings: PrFinding[];
  createdAt: string;
};
