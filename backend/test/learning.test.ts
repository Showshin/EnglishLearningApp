import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';
import type { RowDataPacket } from 'mysql2';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
}

let server: Server;
let baseUrl: string;
let email: string;
let token: string;
let testPool: typeof import('../src/db/pool').pool;

before(async () => {
  const [{ app }, db] = await Promise.all([
    import('../src/app'),
    import('../src/db/pool'),
  ]);
  testPool = db.pool;
  server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test server failed to bind.');
  baseUrl = `http://127.0.0.1:${address.port}`;
  email = `learning-test-${randomUUID()}@example.test`;

  const response = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Learning Test', email, password: 'correct-horse-7' }),
  });
  assert.equal(response.status, 201);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'correct-horse-7' }),
  });
  assert.equal(login.status, 200);
  const body = await login.json() as { data: { token: string } };
  token = body.data.token;
});

after(async () => {
  if (email) await testPool.execute('DELETE FROM users WHERE email = ?', [email]);
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
  await testPool.end();
});

test('lesson completion requires every answer to be correct before unlocking the next lesson', async () => {
  interface AnswerRow extends RowDataPacket {
    question_id: number;
    question_type: string;
    answer_id: number;
    answer_text: string;
    is_correct: boolean | 0 | 1;
  }

  const [lessonRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id, l.stage_id
     FROM lessons l JOIN stages s ON s.id = l.stage_id
     ORDER BY s.sort_order, l.sort_order LIMIT 1`,
  );
  assert.ok(lessonRows[0], 'Seed at least one lesson before running learning tests.');
  const lessonId = Number(lessonRows[0].id);
  const stageId = Number(lessonRows[0].stage_id);
  const [stageLessonRows] = await testPool.execute<RowDataPacket[]>(
    'SELECT id FROM lessons WHERE stage_id = ? ORDER BY sort_order',
    [stageId],
  );
  const stageLessonIds = stageLessonRows.map((row) => Number(row.id));

  const [answerRows] = await testPool.execute<AnswerRow[]>(
    `SELECT q.id AS question_id, q.question_type, a.id AS answer_id, a.answer_text, a.is_correct
     FROM questions q JOIN answers a ON a.question_id = q.id
     WHERE q.lesson_id = ? ORDER BY q.sort_order, a.sort_order`,
    [lessonId],
  );
  const questionIds = [...new Set(answerRows.map((row) => row.question_id))];
  assert.ok(questionIds.length > 0, 'The first lesson must have questions.');

  // Choice questions submit the answer id; every text-graded type submits the text.
  const submittedAnswer = (row: { question_type: string; answer_id: number; answer_text: string }) =>
    row.question_type === 'multiple_choice' || row.question_type === 'fill_choice' || row.question_type === 'listen_choice'
      ? String(row.answer_id)
      : row.answer_text;

  const correctSubmission = questionIds.map((questionId) => {
    const correct = answerRows.find((row) => row.question_id === questionId && (row.is_correct === true || row.is_correct === 1));
    assert.ok(correct, `Question ${questionId} must have a correct answer.`);
    return { questionId, answer: submittedAnswer(correct) };
  });
  const incorrectSubmission = correctSubmission.map((answer, index) => {
    if (index > 0) return answer;
    return { questionId: answer.questionId, answer: '__definitely_incorrect__' };
  });

  const firstQuestionId = questionIds[0];
  const correctAnswer = answerRows.find((row) => row.question_id === firstQuestionId && (row.is_correct === true || row.is_correct === 1));
  assert.ok(correctAnswer);
  const checkAnswer = (answer: string) => fetch(
    `${baseUrl}/api/lessons/${lessonId}/questions/${firstQuestionId}/check`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ answer }),
    },
  );

  const correctCheck = await checkAnswer(correctSubmission[0].answer);
  assert.equal(correctCheck.status, 200);
  const correctFeedback = await correctCheck.json() as {
    data: { is_correct: boolean; correct_answer: string; meaning_vi: string | null };
  };
  assert.equal(correctFeedback.data.is_correct, true);
  assert.equal(correctFeedback.data.correct_answer, correctAnswer.answer_text);

  const [explainedRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT q.id AS question_id, q.question_type, a.id AS answer_id, a.answer_text, q.explanation
     FROM questions q JOIN answers a ON a.question_id = q.id
     WHERE q.lesson_id = ? AND q.explanation IS NOT NULL AND a.is_correct = TRUE
     ORDER BY q.sort_order LIMIT 1`,
    [lessonId],
  );
  assert.ok(explainedRows[0], 'The first lesson must keep an explained question.');
  const explained = explainedRows[0];
  const explainedAnswer = submittedAnswer(explained as { question_type: string; answer_id: number; answer_text: string });
  const explainedCheck = await fetch(
    `${baseUrl}/api/lessons/${lessonId}/questions/${Number(explained.question_id)}/check`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ answer: explainedAnswer }),
    },
  );
  assert.equal(explainedCheck.status, 200);
  const explainedFeedback = await explainedCheck.json() as { data: { is_correct: boolean; meaning_vi: string | null } };
  assert.equal(explainedFeedback.data.is_correct, true);
  assert.equal(explainedFeedback.data.meaning_vi, String(explained.explanation));

  const incorrectCheck = await checkAnswer(incorrectSubmission[0].answer);
  assert.equal(incorrectCheck.status, 200);
  const incorrectFeedback = await incorrectCheck.json() as { data: { is_correct: boolean; correct_answer: string } };
  assert.equal(incorrectFeedback.data.is_correct, false);
  assert.equal(incorrectFeedback.data.correct_answer, correctAnswer.answer_text);

  const submit = (targetLessonId: number, answers: typeof correctSubmission) => fetch(`${baseUrl}/api/lessons/${targetLessonId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ answers }),
  });

  const failedAttempt = await submit(lessonId, incorrectSubmission);
  assert.equal(failedAttempt.status, 200);
  const failedResult = await failedAttempt.json() as { data: { lesson_status: string; xp_earned: number; score: number } };
  assert.equal(failedResult.data.lesson_status, 'retry');
  assert.equal(failedResult.data.xp_earned, 0);
  assert.ok(failedResult.data.score < 100);

  const progressAfterFailure = await fetch(`${baseUrl}/api/progress`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const failedProgress = await progressAfterFailure.json() as { data: { completed_lesson_ids: number[]; total_xp: number } };
  assert.equal(failedProgress.data.completed_lesson_ids.includes(lessonId), false);
  assert.equal(failedProgress.data.total_xp, 0);

  const speaking = answerRows.find((row) => row.question_type === 'speaking' && row.is_correct);
  if (speaking) {
    const speakingCheck = await fetch(`${baseUrl}/api/lessons/${lessonId}/questions/${speaking.question_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ answer: speaking.answer_text }),
    });
    assert.equal(speakingCheck.status, 200);
    const speakingResult = await speakingCheck.json() as { data: { is_correct: boolean } };
    assert.equal(speakingResult.data.is_correct, true);
    const [[row]] = await testPool.execute<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM learning_answer_attempts a JOIN users u ON u.id = a.user_id
       WHERE u.email = ? AND a.question_id = ?`,
      [email, speaking.question_id],
    );
    assert.equal(Number(row.total), 1, 'Speaking attempts are recorded for multi-skill mastery tracking.');
    // The API rejects an empty answers array, so a missing answer can only be exercised
    // when the lesson has another question to submit.
    if (questionIds.length > 1) {
      const incomplete = await submit(lessonId, correctSubmission.filter(({ questionId }) => questionId !== speaking.question_id));
      assert.equal(incomplete.status, 200);
      const incompleteBody = await incomplete.json() as { data?: { lesson_status: string } };
      assert.equal(incompleteBody.data?.lesson_status, 'retry', JSON.stringify(incompleteBody));
    }
  }

  const successfulAttempt = await submit(lessonId, correctSubmission);
  assert.equal(successfulAttempt.status, 200);
  const successfulResult = await successfulAttempt.json() as { data: { lesson_status: string; stage_completed: boolean; xp_earned: number; score: number; is_first_completion: boolean } };
  assert.equal(successfulResult.data.lesson_status, 'completed');
  assert.equal(successfulResult.data.score, 100);
  assert.equal(successfulResult.data.xp_earned, 20);
  assert.equal(successfulResult.data.is_first_completion, true);
  assert.equal(successfulResult.data.stage_completed, stageLessonIds.length === 1);

  const [nextLessonRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id
     FROM lessons l JOIN stages s ON s.id = l.stage_id
     ORDER BY s.sort_order, l.sort_order LIMIT 1 OFFSET 1`,
  );
  if (nextLessonRows[0]) {
    const nextLessonId = Number(nextLessonRows[0].id);
    const nextLessonResponse = await fetch(`${baseUrl}/api/lessons/${nextLessonId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const nextLesson = await nextLessonResponse.json() as { data: { lesson: { state: { status: string } } } };
    assert.equal(nextLesson.data.lesson.state.status, 'unlocked');
  }

  for (const [index, stageLessonId] of stageLessonIds.slice(1).entries()) {
    const [stageAnswerRows] = await testPool.execute<AnswerRow[]>(
      `SELECT q.id AS question_id, q.question_type, a.id AS answer_id, a.answer_text, a.is_correct
       FROM questions q JOIN answers a ON a.question_id = q.id
       WHERE q.lesson_id = ? ORDER BY q.sort_order, a.sort_order`,
      [stageLessonId],
    );
    const stageQuestionIds = [...new Set(stageAnswerRows.map((row) => row.question_id))];
    const stageSubmission = stageQuestionIds.map((questionId) => {
      const correct = stageAnswerRows.find((row) => row.question_id === questionId && (row.is_correct === true || row.is_correct === 1));
      assert.ok(correct, `Question ${questionId} must have a correct answer.`);
      return {
        questionId,
        answer: submittedAnswer(correct),
      };
    });

    const stageAttempt = await submit(stageLessonId, stageSubmission);
    assert.equal(stageAttempt.status, 200);
    const stageResult = await stageAttempt.json() as { data: { lesson_status: string; stage_completed: boolean } };
    assert.equal(stageResult.data.lesson_status, 'completed');
    assert.equal(stageResult.data.stage_completed, index === stageLessonIds.length - 2);
  }

  const [nextStageRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id
     FROM lessons l JOIN stages s ON s.id = l.stage_id
     ORDER BY s.sort_order, l.sort_order LIMIT 1 OFFSET ?`,
    [stageLessonIds.length],
  );
  if (nextStageRows[0]) {
    const nextStageResponse = await fetch(`${baseUrl}/api/lessons/${Number(nextStageRows[0].id)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    // With Stage Gate Tests enabled, Stage 2 remains locked (403) until Stage 1's gate test is passed.
    assert.equal(nextStageResponse.status, 403);
  }

  const replayAttempt = await submit(lessonId, correctSubmission);
  assert.equal(replayAttempt.status, 200);
  const replayResult = await replayAttempt.json() as { data: { lesson_status: string; stage_completed: boolean; xp_earned: number; is_first_completion: boolean } };
  assert.equal(replayResult.data.lesson_status, 'completed');
  assert.equal(replayResult.data.stage_completed, false);
  assert.equal(replayResult.data.is_first_completion, false);
  assert.equal(replayResult.data.xp_earned, 10);
});

test('listening questions return playable audio plus a shuffled word bank to rebuild the sentence', async () => {
  const [lessonRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id
     FROM lessons l
     JOIN questions q ON q.lesson_id = l.id
     WHERE q.question_type = 'listening' AND q.audio_url IS NOT NULL
     ORDER BY l.id, q.sort_order
     LIMIT 1`,
  );
  assert.ok(lessonRows[0], 'Seed at least one listening question before running this test.');
  const lessonId = Number(lessonRows[0].id);

  const response = await fetch(`${baseUrl}/api/lessons/${lessonId}/questions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as {
    data: {
      questions: Array<{
        id: number;
        question_type: string;
        question_text: string;
        audio_url: string | null;
        word_bank: string[];
        answers: unknown[];
      }>;
    };
  };
  const listening = body.data.questions.find((question) => question.question_type === 'listening');
  assert.ok(listening);
  assert.equal(listening.answers.length, 0);
  assert.match(
    String(listening.audio_url),
    /^https:\/\/[^/]+\/storage\/v1\/object\/public\/english-media\//,
  );

  const [answerRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT answer_text FROM answers WHERE question_id = ? AND is_correct = TRUE`,
    [listening.id],
  );
  assert.ok(answerRows[0], 'The listening question must keep a correct transcript answer.');
  const strip = (word: string) => word.toLowerCase().replace(/[^a-z']/g, '');
  const sentenceWords = String(answerRows[0].answer_text).trim().split(/\s+/).map(strip);
  const bankWords = listening.word_bank.map(strip);
  assert.ok(bankWords.length >= sentenceWords.length + 3, 'Word bank needs distractor tiles.');
  for (const word of sentenceWords) {
    assert.ok(bankWords.includes(word), `Word bank is missing "${word}" from the transcript.`);
  }
  assert.ok(
    bankWords.some((word) => !sentenceWords.includes(word)),
    'Word bank must contain at least one word that is not in the sentence.',
  );
  assert.equal(listening.question_text.includes('Nghe và sắp xếp'), true);

  const audioHead = await fetch(String(listening.audio_url), { method: 'HEAD' });
  assert.equal(audioHead.status, 200);
});

test('listen_choice questions hide one word and offer 4 options with playable audio', async () => {
  const [lessonRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id
     FROM lessons l
     JOIN questions q ON q.lesson_id = l.id
     WHERE q.question_type = 'listen_choice' AND q.audio_url IS NOT NULL
     ORDER BY l.id, q.sort_order
     LIMIT 1`,
  );
  assert.ok(lessonRows[0], 'Seed at least one listen_choice question before running this test.');
  const lessonId = Number(lessonRows[0].id);

  const response = await fetch(`${baseUrl}/api/lessons/${lessonId}/questions`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 200);
  const body = await response.json() as {
    data: { questions: Array<{ question_type: string; question_text: string; audio_url: string | null; answers: Array<{ answer_text: string }> }> };
  };
  const question = body.data.questions.find((item) => item.question_type === 'listen_choice');
  assert.ok(question);
  assert.equal(question.answers.length, 4);
  assert.ok(question.question_text.includes('___'), 'listen_choice prompt must hide one word');
  assert.ok(question.answers.every((option) => !option.answer_text.includes('___')));
  assert.match(
    String(question.audio_url),
    /^https:\/\/[^/]+\/storage\/v1\/object\/public\/english-media\//,
  );

  const audioHead = await fetch(String(question.audio_url), { method: 'HEAD' });
  assert.equal(audioHead.status, 200);
});
test('read-aloud grading requires 80 percent in order or every word for short sentences', async () => {
  const { isAnswerCorrect } = await import('../src/modules/learning/learning.service');
  const check = (expected: string, answer: string) => isAnswerCorrect(
    { id: 1, question_type: 'speaking' },
    { questionId: 1, answer },
    [{ id: 1, question_id: 1, answer_text: expected, is_correct: 1 }],
  );
  assert.equal(check('We have a lovely day.', 'we have a day'), true);
  assert.equal(check('We have a lovely day.', 'day lovely a have we'), false);
  assert.equal(check('Have a seat.', 'have seat'), false);
  assert.equal(check('Have a seat.', 'HAVE A SEAT!'), true);
});
