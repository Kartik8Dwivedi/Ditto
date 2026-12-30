import { z } from 'zod';

import { objectId } from './common.js';

export const repoIdSchema = {
  params: z.object({ repoId: objectId }),
};

export type RepoIdParams = z.infer<typeof repoIdSchema.params>;

/** Owner/name route params for the owner/name-addressable badge endpoint. */
export const repoBadgeSchema = {
  params: z.object({
    owner: z.string().trim().min(1),
    name: z.string().trim().min(1),
  }),
};

export type RepoBadgeParams = z.infer<typeof repoBadgeSchema.params>;
