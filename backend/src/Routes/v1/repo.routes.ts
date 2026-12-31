import express from 'express';

import { RepoController } from '../../Controllers/index.js';
import { asyncHandler, validate } from '../../Middlewares/index.js';
import { repoBadgeSchema, repoIdSchema } from '../../Validators/repo.validator.js';

const router = express.Router();

router.route('/').get(asyncHandler(RepoController.listRepos));

router
  .route('/:owner/:name/badge.json')
  .get(validate(repoBadgeSchema), asyncHandler(RepoController.getRepoBadge));

router.route('/:repoId').get(validate(repoIdSchema), asyncHandler(RepoController.getRepo));

export default router;
