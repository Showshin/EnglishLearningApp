import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import * as controller from './placement.controller';

export const placementRouter = Router();

placementRouter.use(authenticate);

placementRouter.get('/config', controller.getConfig);
placementRouter.get('/profile', controller.getProfile);
placementRouter.put('/profile', controller.updateProfile);

placementRouter.post('/attempts', controller.startPlacementAttempt);
placementRouter.post('/attempts/:attemptId/answer', controller.submitPlacementAnswer);
placementRouter.post('/attempts/:attemptId/finish', controller.finishPlacementAttempt);
