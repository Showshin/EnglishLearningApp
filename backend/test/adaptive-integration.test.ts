import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { app } from '../src/app';
import { pool } from '../src/db/pool';

let server: Server;
let baseUrl: string;
let token: string;
let userId: number;
const email = `adaptive_it_${Date.now()}@example.com`;

describe('Mastery-Driven Flexible Roadmap HTTP Integration', () => {
  before(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Adaptive Learner',
        email,
        password: 'Password123!',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as { data: { user: { id: number } } };
    userId = regBody.data.user.id;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Password123!' }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as { data: { token: string } };
    token = loginBody.data.token;
  });

  after(async () => {
    if (userId) {
      await pool.execute('DELETE FROM users WHERE id = ?', [userId]).catch(() => { /* ignore */ });
    }
    if (server) {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await pool.end();
  });

  it('completes CAT placement, serves flexible lesson + PPP briefing, updates mastery live, and confirms old remedial routes are removed', async () => {
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 0. Legacy AI Robot Node route is removed
    const oldRemRes = await fetch(`${baseUrl}/api/remediation/lessons`, { headers });
    assert.equal(oldRemRes.status, 404, 'Removed /api/remediation endpoint must return 404');

    // 1. Update learning profile
    const putProfile = await fetch(`${baseUrl}/api/placement/profile`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        goal: 'school',
        daily_minutes: 15,
        target_cefr: 'B1',
        focus_skills: ['listening', 'speaking'],
      }),
    });
    assert.equal(putProfile.status, 200);

    // 2. Start & finish CAT Placement Test
    const startRes = await fetch(`${baseUrl}/api/placement/attempts`, { method: 'POST', headers });
    assert.equal(startRes.status, 201);
    const startBody = (await startRes.json()) as {
      data: {
        attempt_id: number;
        max_questions: number;
        question: { id: number; question_type: string; skill: string; answers: Array<{ id: number }> };
      };
    };
    const attemptId = startBody.data.attempt_id;
    let currentQ = startBody.data.question;
    const seenTypes = new Set<string>();
    const seenSkills = new Set<string>();

    for (let step = 0; step < startBody.data.max_questions; step += 1) {
      seenTypes.add(currentQ.question_type);
      seenSkills.add(currentQ.skill);
      const [ansRows] = await pool.execute(
        'SELECT id, answer_text FROM answers WHERE question_id = ? AND is_correct = 1 LIMIT 1',
        [currentQ.id],
      );
      const correct = (ansRows as Array<{ id: number; answer_text: string }>)[0];
      const submitted = ['multiple_choice', 'fill_choice', 'listen_choice'].includes(currentQ.question_type)
        ? String(correct.id)
        : correct.answer_text;

      const ansRes = await fetch(`${baseUrl}/api/placement/attempts/${attemptId}/answer`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ questionId: currentQ.id, answer: submitted }),
      });
      assert.equal(ansRes.status, 200);
      const ansBody = (await ansRes.json()) as {
        data: { is_correct: boolean; ready_to_finish: boolean; next_question: typeof currentQ | null };
      };
      assert.equal(ansBody.data.is_correct, true);
      if (ansBody.data.ready_to_finish || !ansBody.data.next_question) break;
      currentQ = ansBody.data.next_question;
    }

    assert.ok(seenTypes.size >= 3);
    assert.ok(seenSkills.size >= 3);

    const finishRes = await fetch(`${baseUrl}/api/placement/attempts/${attemptId}/finish`, {
      method: 'POST',
      headers,
    });
    assert.equal(finishRes.status, 200);
    const finishBody = (await finishRes.json()) as {
      data: {
        assigned_cefr: string;
        skipped_stage_ids: number[];
        unlocked_stage_ids: number[];
        ai_summary: string;
      };
    };
    assert.equal(finishBody.data.assigned_cefr, 'C2', '20/20 placement must diagnose true C2');
    assert.equal(finishBody.data.skipped_stage_ids.length, 8, 'Stage jump must cap at B1 (skipping all 8 A1+A2 topic stages)');
    assert.equal(finishBody.data.unlocked_stage_ids.length, 9, 'Unlocked stages must be 8 skipped A1+A2 stages + first B1 start stage');

    // 3. Verify /api/progress exposes stage_mastery (5 skills) and no remedial_lessons
    const progRes = await fetch(`${baseUrl}/api/progress`, { headers });
    assert.equal(progRes.status, 200);
    const progBody = (await progRes.json()) as {
      data: {
        profile: { diagnosed_cefr: string | null; goal: string };
        stages: Array<{
          id: number;
          lesson_count: number;
          stage_mastery: { skills: Array<{ skill: string; threshold: number }>; gate_ready: boolean } | null;
          lessons: Array<{ id: number; state: { status: string } }>;
        }>;
      };
    };
    const activeStageId = finishBody.data.unlocked_stage_ids.find(
      (sid) => !finishBody.data.skipped_stage_ids.includes(sid),
    ) ?? finishBody.data.unlocked_stage_ids[0];
    const activeStage = progBody.data.stages.find((s) => s.id === activeStageId)!;
    assert.ok(activeStage.stage_mastery, 'Stage must include multi-skill mastery summary');
    assert.equal(activeStage.stage_mastery!.skills.length, 5);

    // 4. Verify /api/ai/study-plan points to the active placed stage lesson (NOT skipped Stage 1!)
    const activeLesson = activeStage.lessons.find((l) => l.state.status === 'unlocked')!;
    const planRes = await fetch(`${baseUrl}/api/ai/study-plan`, { headers });
    assert.equal(planRes.status, 200);
    const planBody = (await planRes.json()) as {
      data: { steps: Array<{ kind: string; target: { lessonId?: number } }> };
    };
    assert.equal(planBody.data.steps[0].kind, 'lesson');
    assert.equal(planBody.data.steps[0].target.lessonId, activeLesson.id);

    // 5. Load flexible lesson session -> includes questions + PPP briefing
    const sessionRes = await fetch(`${baseUrl}/api/lessons/${activeLesson.id}/questions`, { headers });
    assert.equal(sessionRes.status, 200);
    const sessionBody = (await sessionRes.json()) as {
      data: {
        questions: Array<{ id: number; question_type: string; skill?: string }>;
        briefing: { cefr_level: string; adaptive_mode: string; key_items: unknown[] };
      };
    };
    assert.ok(sessionBody.data.questions.length >= 8);
    assert.ok(sessionBody.data.briefing);
    assert.ok(sessionBody.data.briefing.key_items.length >= 1);

    // 6. Check a speaking question -> must now be logged in learning_answer_attempts
    const speakingQ = sessionBody.data.questions.find((q) => q.question_type === 'speaking');
    if (speakingQ) {
      const spRes = await fetch(`${baseUrl}/api/lessons/${activeLesson.id}/questions/${speakingQ.id}/check`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ answer: 'wrong transcript here' }),
      });
      assert.equal(spRes.status, 200);
      const [attemptRows] = await pool.execute(
        'SELECT COUNT(*) AS cnt FROM learning_answer_attempts WHERE user_id = ? AND question_id = ?',
        [userId, speakingQ.id],
      );
      assert.ok(Number((attemptRows as Array<{ cnt: number }>)[0].cnt) >= 1, 'Speaking attempt must be persisted for mastery tracking');
    }

    // 6a. Verify Jump Ahead (Học vượt chủ đề) lets learner start a skip-topic test right at 0 completed lessons
    const jumpRes = await fetch(`${baseUrl}/api/stages/${activeStageId}/test/attempts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ mode: 'jump_ahead' }),
    });
    assert.equal(jumpRes.status, 201, 'Jump-ahead test must start cleanly on an unlocked topic at 0/9 lessons');
    const jumpBody = (await jumpRes.json()) as {
      data: { attempt: { attempt_id: number; questions: Array<{ id: number }> } };
    };
    assert.ok(jumpBody.data.attempt.questions.length >= 10, 'Jump-ahead test must serve full topic test bank');

    // 6b. Complete the active lesson -> verifies user_adaptive_decisions audit row is persisted
    const completeAnswers: Array<{ questionId: number; answer: string }> = [];
    for (const q of sessionBody.data.questions) {
      const [ansRows] = await pool.execute(
        'SELECT id, answer_text FROM answers WHERE question_id = ? AND is_correct = 1 LIMIT 1',
        [q.id],
      );
      const correct = (ansRows as Array<{ id: number; answer_text: string }>)[0];
      if (!correct) continue;
      completeAnswers.push({
        questionId: q.id,
        answer: ['multiple_choice', 'fill_choice', 'listen_choice'].includes(q.question_type)
          ? String(correct.id)
          : correct.answer_text,
      });
    }
    const completeRes = await fetch(`${baseUrl}/api/lessons/${activeLesson.id}/complete`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ answers: completeAnswers, practiceSeconds: 45 }),
    });
    assert.equal(completeRes.status, 200);
    const [decisionRows] = await pool.execute(
      'SELECT source, steering_mode, primary_focus_skill, difficulty_band FROM user_adaptive_decisions WHERE user_id = ? AND stage_id = ? ORDER BY id DESC LIMIT 1',
      [userId, activeStageId],
    );
    assert.equal((decisionRows as unknown[]).length, 1, 'Completing a lesson must persist a closed-set steering decision in user_adaptive_decisions');

    // 7. Admin Placement Overview works cleanly without remedial stats
    await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [userId]);
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Password123!' }),
    });
    const adminToken = ((await adminLoginRes.json()) as { data: { token: string } }).data.token;
    const ovRes = await fetch(`${baseUrl}/api/admin/placement/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(ovRes.status, 200);
    const ovBody = (await ovRes.json()) as {
      data: { coverage_matrix: unknown[]; stats: { total_completed: number } };
    };
    assert.equal(ovBody.data.coverage_matrix.length, 6);
    assert.ok(ovBody.data.stats.total_completed >= 1);
  });
});
