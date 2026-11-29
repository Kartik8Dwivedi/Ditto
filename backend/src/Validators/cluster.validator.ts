import { z } from 'zod';

import { objectId } from './common.js';

export const clusterIdSchema = {
  params: z.object({ clusterId: objectId }),
};

export type ClusterIdParams = z.infer<typeof clusterIdSchema.params>;
