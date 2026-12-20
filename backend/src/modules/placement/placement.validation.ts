import { HttpError } from '../../middleware/error-handler';
import type { CefrLevel, QuestionSkill } from '../stage-tests/stage-tests.types';
import {
  CEFR_ORDER,
  FOCUS_SKILLS,
  LEARNING_GOALS,
  type LearningGoal,
  type UpdateProfileInput,
} from './placement.types';

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

export function parseUpdateProfileInput(value: unknown): UpdateProfileInput {
  const body = asObject(value);
  const errors: string[] = [];
  const result: UpdateProfileInput = {};

  if (body.goal !== undefined) {
    if (typeof body.goal !== 'string' || !LEARNING_GOALS.includes(body.goal as LearningGoal)) {
      errors.push(`goal must be one of: ${LEARNING_GOALS.join(', ')}.`);
    } else {
      result.goal = body.goal as LearningGoal;
    }
  }

  if (body.daily_minutes !== undefined) {
    const mins = Number(body.daily_minutes);
    if (!Number.isInteger(mins) || mins < 5 || mins > 180) {
      errors.push('daily_minutes must be an integer between 5 and 180.');
    } else {
      result.daily_minutes = mins;
    }
  }

  if (body.target_cefr !== undefined) {
    if (typeof body.target_cefr !== 'string' || !CEFR_ORDER.includes(body.target_cefr as CefrLevel)) {
      errors.push(`target_cefr must be one of: ${CEFR_ORDER.join(', ')}.`);
    } else {
      result.target_cefr = body.target_cefr as CefrLevel;
    }
  }

  if (body.focus_skills !== undefined) {
    if (!Array.isArray(body.focus_skills)) {
      errors.push('focus_skills must be an array of skills.');
    } else {
      const unique = new Set<QuestionSkill>();
      for (const s of body.focus_skills) {
        if (typeof s !== 'string' || !FOCUS_SKILLS.includes(s as QuestionSkill)) {
          errors.push(`Invalid skill in focus_skills: ${String(s)}.`);
        } else {
          unique.add(s as QuestionSkill);
        }
      }
      result.focus_skills = Array.from(unique);
    }
  }

  if (errors.length > 0) {
    throw new HttpError(422, 'Validation failed', errors);
  }
  return result;
}

export function parseAttemptId(value: unknown): number {
  const str = Array.isArray(value) ? value[0] : typeof value === 'string' ? value : String(value ?? '');
  const id = Number(str);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid placement attempt ID.');
  return id;
}

export function parsePlacementAnswerInput(value: unknown): { questionId: number; answer: string } {
  const body = asObject(value);
  const questionId = Number(body.questionId);
  if (!Number.isInteger(questionId) || questionId < 1) {
    throw new HttpError(422, 'Validation failed', ['questionId must be a positive integer.']);
  }
  if (typeof body.answer !== 'string' || body.answer.trim().length === 0) {
    throw new HttpError(422, 'Validation failed', ['answer must be a non-empty string.']);
  }
  return { questionId, answer: body.answer.trim() };
}
