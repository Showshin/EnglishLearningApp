import { HttpError } from '../../middleware/error-handler';
import type { CheckAnswerInput, CompleteLessonInput, QuestionType, SubmittedAnswer } from './learning.types';

const VALID_RENDERED_TYPES = new Set<QuestionType>([
  'multiple_choice',
  'fill_choice',
  'listen_choice',
  'word_order',
  'listening',
  'fill_blank',
  'translate',
  'speaking',
]);

function parseRenderedType(value: unknown): QuestionType | undefined {
  if (typeof value === 'string' && VALID_RENDERED_TYPES.has(value as QuestionType)) {
    return value as QuestionType;
  }
  return undefined;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : {};
}

export function parseCompleteLessonInput(value: unknown): CompleteLessonInput {
  const body = asObject(value);
  const errors: string[] = [];

  if (!Array.isArray(body.answers)) {
    errors.push('answers must be an array.');
  } else if (body.answers.length === 0) {
    errors.push('answers must contain at least one answer.');
  } else {
    for (let i = 0; i < body.answers.length; i++) {
      const item = body.answers[i] as Record<string, unknown>;
      if (typeof item !== 'object' || item === null) {
        errors.push(`answers[${i}] must be an object.`);
        continue;
      }
      if (typeof item.questionId !== 'number' || !Number.isInteger(item.questionId) || item.questionId < 1) {
        errors.push(`answers[${i}].questionId must be a positive integer.`);
      }
      if (typeof item.answer !== 'string') {
        errors.push(`answers[${i}].answer must be a string.`);
      }
    }
  }

  const practiceSeconds = typeof body.practiceSeconds === 'number' && Number.isFinite(body.practiceSeconds) && body.practiceSeconds >= 0
    ? Math.min(Math.round(body.practiceSeconds), 24 * 3600)
    : undefined;

  if (errors.length) throw new HttpError(422, 'Validation failed', errors);

  return {
    answers: (body.answers as unknown[]).map((item) => {
      const a = item as Record<string, unknown>;
      return {
        questionId: a.questionId as number,
        answer: (a.answer as string).trim(),
        ...(parseRenderedType(a.renderedType) ? { renderedType: parseRenderedType(a.renderedType) } : {}),
      } as SubmittedAnswer;
    }),
    practiceSeconds,
  };
}

export function parseCheckAnswerInput(value: unknown): CheckAnswerInput {
  const body = asObject(value);
  if (typeof body.answer !== 'string' || body.answer.trim().length === 0) {
    throw new HttpError(422, 'Validation failed', ['answer must be a non-empty string.']);
  }
  // Response time is optional telemetry: a client that omits it (or sends a
  // nonsense value) still gets a normal check, just without a timing sample.
  const responseMs = typeof body.responseMs === 'number' && Number.isFinite(body.responseMs)
    ? Math.max(0, Math.min(Math.round(body.responseMs), 10 * 60_000))
    : undefined;
  const renderedType = parseRenderedType(body.renderedType);
  return { answer: body.answer.trim(), responseMs, ...(renderedType ? { renderedType } : {}) };
}

export function parseStageId(value: unknown): number {
  const str = Array.isArray(value) ? value[0] : typeof value === 'string' ? value : String(value ?? '');
  const id = Number(str);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid stage ID.');
  return id;
}

export function parseLessonId(value: unknown): number {
  const str = Array.isArray(value) ? value[0] : typeof value === 'string' ? value : String(value ?? '');
  const id = Number(str);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid lesson ID.');
  return id;
}

export function parseQuestionId(value: unknown): number {
  const str = Array.isArray(value) ? value[0] : typeof value === 'string' ? value : String(value ?? '');
  const id = Number(str);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid question ID.');
  return id;
}
