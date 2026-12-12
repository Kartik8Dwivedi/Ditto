import { z } from 'zod';

import { objectId } from './common.js';

export const repoIdSchema = {
  params: z.object({ repoId: objectId }),
};

export type RepoIdParams = z.infer<typeof repoIdSchema.params>;
