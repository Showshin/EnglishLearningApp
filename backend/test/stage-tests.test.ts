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
let testPool: typeof import('../src/db/pool').pool;
const createdEmails: string[] = [];
const createdTestIds: number[] = [];

async function createAccount(role: 'learner' | 'admin'): Promise<{ id: number; token: string; email: string }> {
  const email = `stagetest-${role}-${randomUUID()}@example.test`;
  createdEmails.push(email);
  const reg = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `Test ${role}`, email, password: 'correct-horse-7' }),
  });
  assert.equal(reg.status, 201);
  const regBody = await reg.json() as { data: { user: { id: number } } };
  const userId = regBody.data.user.id;
  if (role === 'admin') {
    await testPool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [userId]);
  }
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'correct-horse-7' }),
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json() as { data: { token: string } };
  return { id: userId, token: loginBody.data.token, email };
}

before(async () => {
  const [{ app }, db] = await Promise.all([
    import('../src/app'),
    import('../src/db/pool'),
  ]);
  testPool = db.pool;
  server = app.listen(0);
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Failed to bind test server');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  for (const tid of createdTestIds) {
    await testPool.execute('DELETE FROM stage_test_attempts WHERE stage_test_id = ?', [tid]);
    await testPool.execute('DELETE FROM stage_tests WHERE id = ?', [tid]);
  }
  for (const email of createdEmails) {
    await testPool.execute('DELETE FROM users WHERE email = ?', [email]);
  }
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
  await testPool.end();
});

test('Stage Gate enforces 403 on locked Stage 2 until Stage 1 test is passed, with cooldown & question rotation', async () => {
  const learner = await createAccount('learner');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${learner.token}` };

  const [stages] = await testPool.execute<RowDataPacket[]>('SELECT id FROM stages ORDER BY sort_order ASC LIMIT 2');
  const stage1Id = Number(stages[0].id);
  const stage2Id = Number(stages[1].id);

  const [stage2Lessons] = await testPool.execute<RowDataPacket[]>(
    'SELECT id FROM lessons WHERE stage_id = ? ORDER BY sort_order ASC LIMIT 1',
    [stage2Id],
  );
  const stage2LessonId = Number(stage2Lessons[0].id);

  // 1. Direct API calls to locked Stage 2 must all return 403 STAGE_LOCKED
  for (const url of [
    `/api/stages/${stage2Id}/lessons`,
    `/api/lessons/${stage2LessonId}`,
    `/api/lessons/${stage2LessonId}/questions`,
    `/api/stages/${stage2Id}/test`,
  ]) {
    const res = await fetch(`${baseUrl}${url}`, { headers });
    assert.equal(res.status, 403, `Expected 403 for locked ${url}, got ${res.status}`);
  }
  const lockedAttempt = await fetch(`${baseUrl}/api/stages/${stage2Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(lockedAttempt.status, 403);

  // 2. Starting Stage 1 test before completing 80% lessons must return 403 LESSONS_INCOMPLETE
  const earlyAttempt = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(earlyAttempt.status, 403);

  // 3. Complete all lessons in Stage 1 directly in progress table
  const [stage1Lessons] = await testPool.execute<RowDataPacket[]>(
    'SELECT l.id FROM lessons l WHERE l.stage_id = ? AND EXISTS (SELECT 1 FROM questions q WHERE q.lesson_id = l.id)',
    [stage1Id],
  );
  for (const l of stage1Lessons) {
    await testPool.execute(
      `INSERT INTO progress (user_id, lesson_id, status, score, attempts, completed_at)
       VALUES (?, ?, 'completed', 100, 1, NOW())
       ON DUPLICATE KEY UPDATE status = 'completed', score = 100`,
      [learner.id, Number(l.id)],
    );
  }

  // Stage 2 MUST STILL BE LOCKED (403) because Stage 1 gate test has not been passed!
  const stillLocked = await fetch(`${baseUrl}/api/stages/${stage2Id}/lessons`, { headers });
  assert.equal(stillLocked.status, 403, 'Completing lessons alone must NOT unlock Stage 2');

  // 4. Start Stage 1 test: verify strict stage ownership and zero answer leaks
  const startRes = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(startRes.status, 201);
  const startBody = await startRes.json() as {
    data: {
      attempt: {
        attempt_id: number;
        questions: Array<{ id: number; answers: Array<Record<string, unknown>> }>;
      };
    };
  };
  const attempt1 = startBody.data.attempt;
  assert.equal(attempt1.questions.length, 10);

  // Ensure no is_correct or explanation leaked
  for (const q of attempt1.questions) {
    assert.equal('explanation' in q, false, 'explanation must not be sent during active attempt');
    for (const opt of q.answers) {
      assert.equal('is_correct' in opt, false, 'is_correct must not be sent during active attempt');
    }
  }
  // Ensure every question belongs strictly to Stage 1
  const qIds1 = attempt1.questions.map((q) => q.id);
  const [qStageRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT DISTINCT stage_id FROM questions WHERE id IN (${qIds1.map(() => '?').join(',')})`,
    qIds1,
  );
  assert.deepEqual(qStageRows.map((r) => Number(r.stage_id)), [stage1Id]);

  // 5. Fail attempt 1 -> Stage 2 stays locked, cooldown blocks immediate retake (429)
  const failRes = await fetch(`${baseUrl}/api/stage-tests/attempts/${attempt1.attempt_id}/submit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      answers: attempt1.questions.map((q) => ({ questionId: q.id, answer: '__wrong__' })),
    }),
  });
  assert.equal(failRes.status, 200);
  const failBody = await failRes.json() as { data: { result: { passed: boolean; score: number; cooldown_remaining_seconds: number } } };
  assert.equal(failBody.data.result.passed, false);
  assert.equal(failBody.data.result.score, 0);
  assert.ok(failBody.data.result.cooldown_remaining_seconds > 0);

  const cooldownBlocked = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(cooldownBlocked.status, 429, 'Immediate retake after failing must hit cooldown');

  // 6. Fast-forward cooldown -> retake draws a DIFFERENT set of questions
  await testPool.execute(
    'UPDATE stage_test_attempts SET submitted_at = DATE_SUB(NOW(), INTERVAL 30 MINUTE) WHERE id = ?',
    [attempt1.attempt_id],
  );
  const startRes2 = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(startRes2.status, 201);
  const attempt2 = (await startRes2.json() as typeof startBody).data.attempt;
  const qIds2 = attempt2.questions.map((q) => q.id);
  const overlap = qIds2.filter((id) => qIds1.includes(id)).length;
  assert.ok(overlap < qIds2.length, 'Retake must draw fresh questions from the stage bank');

  // 7. Submit all correct answers -> pass & unlock Stage 2!
  const [correctRows] = await testPool.execute<RowDataPacket[]>(
    `SELECT question_id, id AS answer_id FROM answers WHERE is_correct = 1 AND question_id IN (${qIds2.map(() => '?').join(',')})`,
    qIds2,
  );
  const correctByQ = new Map(correctRows.map((r) => [Number(r.question_id), String(r.answer_id)]));

  const passRes = await fetch(`${baseUrl}/api/stage-tests/attempts/${attempt2.attempt_id}/submit`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      answers: qIds2.map((qid) => ({ questionId: qid, answer: correctByQ.get(qid) ?? '' })),
    }),
  });
  assert.equal(passRes.status, 200);
  const passBody = await passRes.json() as {
    data: { result: { passed: boolean; score: number; unlocked_next_stage: { id: number } | null } };
  };
  assert.equal(passBody.data.result.passed, true);
  assert.equal(passBody.data.result.score, 100);
  assert.equal(passBody.data.result.unlocked_next_stage?.id, stage2Id);

  // 8. Stage 2 is NOW unlocked via API!
  const unlockedStage2 = await fetch(`${baseUrl}/api/stages/${stage2Id}/lessons`, { headers });
  assert.equal(unlockedStage2.status, 200);
});

test('Admin Stage Tests CRUD, RBAC, cross-stage rejection, soft-delete, and Item Analysis', async () => {
  const learner = await createAccount('learner');
  const admin = await createAccount('admin');
  const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${admin.token}` };
  const learnerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${learner.token}` };

  // Non-admin is rejected with 403
  const forbidden = await fetch(`${baseUrl}/api/admin/stage-tests`, { headers: learnerHeaders });
  assert.equal(forbidden.status, 403);

  const [stages] = await testPool.execute<RowDataPacket[]>('SELECT id FROM stages ORDER BY sort_order ASC LIMIT 2');
  const stage1Id = Number(stages[0].id);
  const stage2Id = Number(stages[1].id);

  // Create draft stage test
  const createRes = await fetch(`${baseUrl}/api/admin/stage-tests`, {
    method: 'POST',
    headers: adminHeaders,
    body: JSON.stringify({
      stage_id: stage1Id,
      title: 'Draft Test Stage 1',
      description: 'Test for automated suite',
      pass_score: 75,
      min_lesson_completion_pct: 80,
      time_limit_minutes: 10,
      question_count: 10,
      retake_cooldown_minutes: 5,
    }),
  });
  assert.equal(createRes.status, 201);
  const createdId = ((await createRes.json()) as { data: { test: { id: number } } }).data.test.id;
  createdTestIds.push(createdId);

  // Cross-stage question assignment must be rejected with 422
  const [s2Q] = await testPool.execute<RowDataPacket[]>(
    'SELECT id FROM questions WHERE stage_id = ? AND archived_at IS NULL LIMIT 1',
    [stage2Id],
  );
  const crossStageRes = await fetch(`${baseUrl}/api/admin/stage-tests/${createdId}/questions`, {
    method: 'PUT',
    headers: adminHeaders,
    body: JSON.stringify({ question_ids: [Number(s2Q[0].id)] }),
  });
  assert.equal(crossStageRes.status, 422, 'Cross-stage question must be rejected');

  // Duplicate test
  const dupRes = await fetch(`${baseUrl}/api/admin/stage-tests/${createdId}/duplicate`, {
    method: 'POST',
    headers: adminHeaders,
  });
  assert.equal(dupRes.status, 201);
  const dupId = ((await dupRes.json()) as { data: { test: { id: number } } }).data.test.id;
  createdTestIds.push(dupId);

  // Hard delete duplicate (no attempts)
  const hardDel = await fetch(`${baseUrl}/api/admin/stage-tests/${dupId}`, {
    method: 'DELETE',
    headers: adminHeaders,
  });
  assert.equal(hardDel.status, 200);
  const hardDelBody = await hardDel.json() as { data: { archived: boolean } };
  assert.equal(hardDelBody.data.archived, false);

  // Analytics endpoint on published Stage 1 test
  const listRes = await fetch(`${baseUrl}/api/admin/stage-tests?stageId=${stage1Id}&status=published`, {
    headers: adminHeaders,
  });
  assert.equal(listRes.status, 200);
  const publishedId = ((await listRes.json()) as { data: { items: Array<{ id: number }> } }).data.items[0].id;
  const analyticsRes = await fetch(`${baseUrl}/api/admin/stage-tests/${publishedId}/analytics`, {
    headers: adminHeaders,
  });
  assert.equal(analyticsRes.status, 200);
  const analyticsBody = await analyticsRes.json() as { data: { analytics: { items: unknown[] } } };
  assert.ok(Array.isArray(analyticsBody.data.analytics.items));
});


test('Stage test filters out uncompleted lesson topics and restores draft answers/flags on F5 resume', async () => {
  const learner = await createAccount('learner');
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${learner.token}` };

  const [stages] = await testPool.execute<RowDataPacket[]>('SELECT id FROM stages ORDER BY sort_order ASC LIMIT 1');
  const stage1Id = Number(stages[0].id);

  // Complete all Stage 1 lessons EXCEPT the last one ('Time & Dates') so completion is >= 80%
  const [stage1Lessons] = await testPool.execute<RowDataPacket[]>(
    `SELECT l.id, l.topic FROM lessons l
     WHERE l.stage_id = ? AND EXISTS (SELECT 1 FROM questions q WHERE q.lesson_id = l.id)
     ORDER BY l.sort_order ASC`,
    [stage1Id],
  );
  assert.ok(stage1Lessons.length >= 6);
  const unstudiedLesson = stage1Lessons[stage1Lessons.length - 1];
  const unstudiedTopic = String(unstudiedLesson.topic).trim().toLowerCase();

  const studiedIds = stage1Lessons.slice(0, -1).map((l) => Number(l.id));
  for (const lid of studiedIds) {
    await testPool.execute(
      `INSERT INTO progress (user_id, lesson_id, status, score, attempts, completed_at)
       VALUES (?, ?, 'completed', 100, 1, NOW())
       ON DUPLICATE KEY UPDATE status = 'completed', score = 100`,
      [learner.id, lid],
    );
  }
  // Seed fluent correct attempts across those studied lessons so all 5 skills clear A1 mastery floor
  const placeholders = studiedIds.map(() => '?').join(', ');
  const [studiedQuestions] = await testPool.execute<RowDataPacket[]>(
    `SELECT id FROM questions WHERE lesson_id IN (${placeholders})`,
    studiedIds,
  );
  for (const sq of studiedQuestions) {
    await testPool.execute(
      `INSERT INTO learning_answer_attempts (user_id, question_id, submitted_answer, is_correct, response_time_ms)
       VALUES (?, ?, 'ok', 1, 3000)`,
      [learner.id, Number(sq.id)],
    );
  }

  // Start attempt -> every drawn question must NOT belong to the unstudied lesson's topic
  const startRes = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(startRes.status, 201);
  const startBody = await startRes.json() as {
    data: {
      attempt: {
        attempt_id: number;
        questions: Array<{ id: number; topic: string | null }>;
      };
    };
  };
  const attempt = startBody.data.attempt;
  assert.equal(attempt.questions.length, 10);
  for (const q of attempt.questions) {
    assert.notEqual(
      (q.topic ?? '').trim().toLowerCase(),
      unstudiedTopic,
      `Question #${q.id} should not test unstudied topic "${unstudiedTopic}"`,
    );
  }

  // Save draft answers & flags, then simulate F5 resume
  const q1 = attempt.questions[0].id;
  const q2 = attempt.questions[1].id;
  const draftRes = await fetch(`${baseUrl}/api/stage-tests/attempts/${attempt.attempt_id}/draft`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      answers: { [q1]: '999' },
      flagged_question_ids: [q2],
    }),
  });
  assert.equal(draftRes.status, 200);

  const resumeRes = await fetch(`${baseUrl}/api/stages/${stage1Id}/test/attempts`, { method: 'POST', headers });
  assert.equal(resumeRes.status, 201);
  const resumed = ((await resumeRes.json()) as {
    data: { attempt: { attempt_id: number; saved_answers: Record<string, string>; flagged_question_ids: number[] } };
  }).data.attempt;
  assert.equal(resumed.attempt_id, attempt.attempt_id);
  assert.equal(resumed.saved_answers[String(q1)], '999');
  assert.deepEqual(resumed.flagged_question_ids, [q2]);
});
