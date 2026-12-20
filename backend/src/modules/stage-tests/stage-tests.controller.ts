import type { RequestHandler } from 'express';
import { HttpError } from '../../middleware/error-handler';
import type { SubmittedAnswer } from '../learning/learning.types';
import * as service from './stage-tests.service';

function parsePositiveId(value: unknown, label: string): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, `Invalid ${label}.`);
  return id;
}

function parseSubmitAnswers(body: unknown): SubmittedAnswer[] {
  if (typeof body !== 'object' || body === null) return [];
  const raw = (body as Record<string, unknown>).answers;
  if (!Array.isArray(raw)) throw new HttpError(422, 'answers must be an array.');
  const result: SubmittedAnswer[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const qid = Number(obj.questionId ?? obj.question_id);
    if (!Number.isInteger(qid) || qid < 1) continue;
    const answer = typeof obj.answer === 'string'
      ? obj.answer
      : typeof obj.answer === 'number'
        ? String(obj.answer)
        : '';
    result.push({ questionId: qid, answer });
  }
  return result;
}

export const getStageTest: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new HttpError(401, 'Authentication required.');
    const stageId = parsePositiveId(request.params.stageId, 'stage ID');
    const data = await service.getStageTestForLearner(request.auth.userId, stageId);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

export const startStageTestAttempt: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new HttpError(401, 'Authentication required.');
    const stageId = parsePositiveId(request.params.stageId, 'stage ID');
    const rawMode = typeof request.body === 'object' && request.body !== null
      ? (request.body as Record<string, unknown>).mode
      : undefined;
    const mode = rawMode === 'jump_ahead' ? 'jump_ahead' : 'standard';
    const attempt = await service.startStageTestAttempt(request.auth.userId, stageId, mode);
    response.status(201).json({ success: true, data: { attempt } });
  } catch (error) {
    next(error);
  }
};

export const submitStageTestAttempt: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new HttpError(401, 'Authentication required.');
    const attemptId = parsePositiveId(request.params.attemptId, 'attempt ID');
    const answers = parseSubmitAnswers(request.body);
    const result = await service.submitStageTestAttempt(request.auth.userId, attemptId, answers);
    response.json({ success: true, data: { result } });
  } catch (error) {
    next(error);
  }
};

export const getAttemptResult: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new HttpError(401, 'Authentication required.');
    const attemptId = parsePositiveId(request.params.attemptId, 'attempt ID');
    const result = await service.getAttemptResult(request.auth.userId, attemptId);
    response.json({ success: true, data: { result } });
  } catch (error) {
    next(error);
  }
};

export const saveStageTestDraft: RequestHandler = async (request, response, next) => {
  try {
    if (!request.auth) throw new HttpError(401, 'Authentication required.');
    const attemptId = parsePositiveId(request.params.attemptId, 'attempt ID');
    const body = (typeof request.body === 'object' && request.body !== null
      ? request.body
      : {}) as Record<string, unknown>;
    const rawAnswers = (typeof body.answers === 'object' && body.answers !== null && !Array.isArray(body.answers))
      ? (body.answers as Record<string, string>)
      : {};
    const rawFlags = Array.isArray(body.flagged_question_ids)
      ? body.flagged_question_ids.map(Number).filter(Number.isInteger)
      : [];
    const data = await service.saveStageTestDraft(request.auth.userId, attemptId, rawAnswers, rawFlags);
    response.json({ success: true, data });
  } catch (error) {
    next(error);
  }
};
