import type { Request, Response } from 'express';

import { IntelligenceService } from '../Services/index.js';
import { sendSuccess } from '../Utils/index.js';
import type { RepoBadgeParams, RepoIdParams } from '../Validators/repo.validator.js';

/**
 * Repo endpoints — the Intelligence Map's data source.
 *
 * Stateless HTTP adapters: read validated input, call the service, shape the
 * response. No try/catch — asyncHandler forwards rejections to the error
 * middleware.
 */
let intelligenceService: IntelligenceService | null = null;

export const listRepos = async (_req: Request, res: Response): Promise<void> => {
  intelligenceService ??= new IntelligenceService();
  const repos = await intelligenceService.listRepos();
  sendSuccess(res, { data: repos, message: 'Repos fetched' });
};

export const getRepo = async (req: Request, res: Response): Promise<void> => {
  intelligenceService ??= new IntelligenceService();
  const { repoId } = req.params as unknown as RepoIdParams;
  const detail = await intelligenceService.getRepoDetail(repoId);
  sendSuccess(res, { data: detail, message: 'Repo fetched' });
};

/**
 * Shields.io endpoint badge. Returns the flat shields schema (not our API
 * envelope) because shields.io fetches and renders this JSON directly.
 */
export const getRepoBadge = async (req: Request, res: Response): Promise<void> => {
  intelligenceService ??= new IntelligenceService();
  const { owner, name } = req.params as unknown as RepoBadgeParams;
  const badge = await intelligenceService.getHealthBadge(owner, name);
  res.json(badge);
};
