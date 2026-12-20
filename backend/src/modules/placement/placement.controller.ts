import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../../middleware/error-handler';
import * as service from './placement.service';
import {
  parseAttemptId,
  parsePlacementAnswerInput,
  parseUpdateProfileInput,
} from './placement.validation';

function requireUserId(req: Request): number {
  const userId = req.auth?.userId;
  if (!userId) throw new HttpError(401, 'Unauthorized');
  return userId;
}

export async function getConfig(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const config = await service.getPublicPlacementConfig();
    res.json({ success: true, data: { config } });
  } catch (err) {
    next(err);
  }
}

export async function getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await service.getProfile(requireUserId(req));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const input = parseUpdateProfileInput(req.body);
    const profile = await service.updateProfile(requireUserId(req), input);
    res.json({ success: true, data: { profile } });
  } catch (err) {
    next(err);
  }
}

export async function startPlacementAttempt(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = await service.startPlacementAttempt(requireUserId(req));
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function submitPlacementAnswer(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const attemptId = parseAttemptId(req.params.attemptId);
    const { questionId, answer } = parsePlacementAnswerInput(req.body);
    const data = await service.submitPlacementAnswer(requireUserId(req), attemptId, questionId, answer);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function finishPlacementAttempt(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const attemptId = parseAttemptId(req.params.attemptId);
    const data = await service.finishPlacementAttempt(requireUserId(req), attemptId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
