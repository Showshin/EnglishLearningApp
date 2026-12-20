"""Render the Engorace Domain Class Diagram matching the EXACT original sky-blue default palette
(#9AD7F2 fill, #3B5870 border, clean 4-column portrait A4 layout) with ZERO lines crossing class boxes.
"""
import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(r'c:\Users\ADMIN\Desktop\DoAn\EnglishLearningApp\docs\Engorace_UML\Word_Images\Architecture\ClassDiagram.png')
FONT_DIR = Path(os.environ.get('WINDIR', r'C:\Windows')) / 'Fonts'

SCALE = 2
WIDTH, HEIGHT = 1960, 2560

FILL_BOX = '#9AD7F2'
BORDER = '#3B5870'
INK = '#10202E'
LINE = '#263848'


def load_font(size: int, bold: bool = False):
    f = FONT_DIR / ('arialbd.ttf' if bold else 'arial.ttf')
    return ImageFont.truetype(str(f), size * SCALE)


def main():
    img = Image.new('RGB', (WIDTH * SCALE, HEIGHT * SCALE), 'white')
    draw = ImageDraw.Draw(img)

    f_title = load_font(20, True)
    f_attr = load_font(15, False)
    f_mult = load_font(14, False)

    def S(v):
        return int(v * SCALE)

    def R(x0, y0, x1, y1):
        return (S(x0), S(y0), S(x1), S(y1))

    # 4 columns with generous 125px gutters for clean orthogonal routing:
    # C0=40..405 | gutter0=405..530 (mid 468) | C1=530..895 | gutter1=895..1020 (mid 958)
    # C2=1020..1385 | gutter2=1385..1510 (mid 1448) | C3=1510..1875 | right_margin=1918
    C0, C1, C2, C3, W = 40, 530, 1020, 1510, 365
    G0, G1, G2, GR = 468, 958, 1448, 1918

    classes = {
        # Row 1: Curriculum (y=30..260)
        'Stage': (C0, 30, W, 210, [
            '- id: BIGINT (PK)',
            '- code: VARCHAR',
            '- title: VARCHAR',
            '- cefr_level: ENUM(A1..C2)',
            '- description: TEXT',
            '- sort_order: TINYINT',
        ]),
        'Lesson': (C1, 30, W, 210, [
            '- id: BIGINT (PK)',
            '- stage_id: BIGINT (FK)',
            '- code: VARCHAR',
            '- title: VARCHAR',
            '- topic: VARCHAR',
            '- sort_order: INT',
        ]),
        'Question': (C2, 30, W, 232, [
            '- id: BIGINT (PK)',
            '- lesson_id: BIGINT (FK)',
            '- question_type: VARCHAR(40)',
            '- skill: ENUM / topic: VARCHAR',
            '- grammar_point: VARCHAR',
            '- difficulty_level: TINYINT',
            '- is_for_placement / final: TINYINT',
        ]),
        'Answer': (C3, 30, W, 210, [
            '- id: BIGINT (PK)',
            '- question_id: BIGINT (FK)',
            '- answer_text: VARCHAR',
            '- is_correct: TINYINT',
            '- sort_order: INT',
        ]),

        # Row 2: Stage Tests & Review (y=345..580)
        'StageTest': (C0, 345, W, 215, [
            '- id: BIGINT (PK)',
            '- stage_id: BIGINT (FK)',
            '- title: VARCHAR',
            '- pass_score: TINYINT',
            '- time_limit_minutes: INT',
            '- question_count: INT',
        ]),
        'StageTestAttempt': (C1, 345, W, 215, [
            '- id: BIGINT (PK)',
            '- stage_test_id / user_id: FK',
            '- status: ENUM',
            '- answers_json: JSON',
            '- score: DECIMAL',
            '- skill_breakdown_json: JSON',
        ]),
        'UserStageProgress': (C2, 345, W, 215, [
            '- user_id / stage_id: PK',
            '- status: ENUM(locked..done)',
            '- best_score: DECIMAL',
            '- passed_attempt_id: FK',
            '- unlocked_at: DATETIME',
        ]),
        'ReviewItem': (C3, 345, W, 232, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- kind: ENUM(word, question)',
            '- ref_id: BIGINT',
            '- ease / interval_days: DEC',
            '- repetitions / lapses: INT',
            '- due_at: DATETIME (SM-2/HLR)',
        ]),

        # Row 3: Adaptive AI (BKT · HLR · NLP) & Placement (y=660..895)
        'UserAdaptiveDecision': (C0, 660, W, 232, [
            '- id: BIGINT (PK)',
            '- user_id / stage_id: FK',
            '- steering_mode: ENUM',
            '- primary_focus_skill: VARCHAR',
            '- focus_grammar_point: VARCHAR',
            '- evidence_snapshot_json: JSON',
            '- created_at: TIMESTAMP',
        ]),
        'LearningAnswerAttempt': (C1, 660, W, 232, [
            '- id: BIGINT (PK)',
            '- user_id / question_id: FK',
            '- submitted_answer: TEXT',
            '- is_correct: TINYINT',
            '- response_time_ms: INT',
            '- created_at: TIMESTAMP',
        ]),
        'PlacementAttempt': (C2, 660, W, 232, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- status: ENUM',
            '- current_cefr / assigned: ENUM',
            '- skill_breakdown_json: TEXT',
            '- unlocked_stage_ids: JSON',
        ]),
        'UserLearningProfile': (C3, 660, W, 232, [
            '- user_id: BIGINT (PK, FK)',
            '- goal: ENUM(general, comm...)',
            '- daily_minutes: SMALLINT',
            '- diagnosed_cefr: ENUM',
            '- focus_skills_json: JSON',
            '- placement_completed_at: DT',
        ]),

        # Row 4-5: Central User + Account + Video + Progress (y=990..1695)
        'UserProvider': (C0, 990, W, 185, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- provider: ENUM(google, fb)',
            '- provider_user_id: VARCHAR',
            '- email: VARCHAR',
        ]),
        'PendingRegistration': (C0, 1245, W, 190, [
            '- id: BIGINT (PK)',
            '- email: VARCHAR',
            '- otp_hash: CHAR(64)',
            '- attempts: TINYINT',
            '- expires_at: DATETIME',
        ]),
        'StudyReminder': (C0, 1505, W, 190, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- title / body: VARCHAR',
            '- due_at: DATETIME',
            '- target_json: JSON',
        ]),

        'User': (C1, 990, W, 705, [
            '- id: BIGINT (PK)',
            '- username: VARCHAR',
            '- email: VARCHAR',
            '- password_hash: VARCHAR',
            '- display_name: VARCHAR',
            '- avatar_url: VARCHAR',
            '- xp: INT',
            '- coins: INT',
            '- streak: SMALLINT',
            '- streak_lost: SMALLINT',
            '- league_tier: ENUM',
            '- role: ENUM(learner, admin)',
            '- password_set: TINYINT',
            '- created_at: TIMESTAMP',
            '- updated_at: TIMESTAMP',
        ]),

        'VideoLesson': (C2, 990, W, 210, [
            '- id: BIGINT (PK)',
            '- code / title: VARCHAR',
            '- cefr_level: ENUM(A1..C2)',
            '- provider: ENUM(yt, file)',
            '- duration_seconds: INT',
            '- published_at: DATETIME',
            '- owner_user_id: FK',
        ]),
        'VideoSegment': (C3, 990, W, 210, [
            '- id: BIGINT (PK)',
            '- video_id: BIGINT (FK)',
            '- start_ms / end_ms: INT',
            '- text_en: TEXT',
            '- text_vi: TEXT',
        ]),
        'SavedWord': (C2, 1255, W, 185, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- word: VARCHAR',
            '- ipa / meaning_vi: VARCHAR',
            '- video_id: FK (NULL)',
        ]),
        'Translation': (C3, 1255, W, 185, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- original_text: TEXT',
            '- translated_text: TEXT',
            '- provider: VARCHAR',
        ]),
        'EconomyLedger': (C2, 1500, W, 195, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- currency: ENUM(rc, xp, rp)',
            '- amount: INT',
            '- source_type / source_id',
        ]),
        'Progress': (C3, 1500, W, 195, [
            '- id: BIGINT (PK)',
            '- user_id / lesson_id: FK',
            '- status: ENUM',
            '- score: DECIMAL',
            '- attempts: INT',
            '- completed_at: DATETIME',
        ]),

        # Row 6: Battle & Gamification (y=1850..2060)
        'BattleWord': (C0, 1850, W, 200, [
            '- id: BIGINT (PK)',
            '- word_en: VARCHAR',
            '- translation_vi: VARCHAR',
            '- cefr_level: ENUM(A1..C2)',
            '- part_of_speech: ENUM',
        ]),
        'Match': (C1, 1850, W, 200, [
            '- id: BIGINT (PK)',
            '- player_one_id: FK',
            '- player_two_id: FK',
            '- status: ENUM',
            '- winner_user_id: FK',
            '- created_at: TIMESTAMP',
        ]),
        'SeasonStanding': (C2, 1850, W, 200, [
            '- season_id / user_id: PK',
            '- tier: ENUM(coal..diamond)',
            '- race_points: INT',
            '- lessons / videos: INT',
            '- duel_wins: INT',
        ]),
        'ShopItem': (C3, 1850, W, 200, [
            '- id: BIGINT (PK)',
            '- code / name: VARCHAR',
            '- slot: ENUM',
            '- rarity: ENUM / price: INT',
            '- unlock_type: ENUM',
        ]),

        # Row 7: AI Buddy & Config (y=2210..2410)
        'Chat': (C0, 2210, W, 195, [
            '- id: BIGINT (PK)',
            '- user_id: BIGINT (FK)',
            '- topic: ENUM',
            '- title: VARCHAR',
            '- created_at: TIMESTAMP',
        ]),
        'Message': (C1, 2210, W, 195, [
            '- id: BIGINT (PK)',
            '- chat_id: BIGINT (FK)',
            '- role: ENUM(USER, AI, SYS)',
            '- content: TEXT',
            '- created_at: TIMESTAMP',
        ]),
        'AIFeedback': (C2, 2210, W, 195, [
            '- id: BIGINT (PK)',
            '- message_id: BIGINT (FK)',
            '- type: ENUM',
            '- original_text: TEXT',
            '- corrected_text: TEXT',
        ]),
        'PlacementConfig': (C3, 2210, W, 195, [
            '- id: TINYINT (PK=1)',
            '- enabled: TINYINT',
            '- vocab / grammar / listen: INT',
            '- pass_threshold_pct: TINYINT',
            '- min_skills_passed: TINYINT',
        ]),
    }

    def arrow_line(pts: list[tuple[int, int]], mult_start='', mult_end='', ms_off=(8, -18), me_off=(-34, -20), dashed=False):
        for i in range(len(pts) - 1):
            x0, y0 = pts[i]
            x1, y1 = pts[i + 1]
            if dashed:
                dist = math.hypot(x1 - x0, y1 - y0)
                for d in range(0, int(dist), 12):
                    t0 = d / max(1, dist)
                    t1 = min(1.0, (d + 6) / max(1, dist))
                    draw.line((S(x0 + (x1 - x0) * t0), S(y0 + (y1 - y0) * t0), S(x0 + (x1 - x0) * t1), S(y0 + (y1 - y0) * t1)), fill=LINE, width=S(2))
            else:
                draw.line((S(x0), S(y0), S(x1), S(y1)), fill=LINE, width=S(2))
        ex, ey = pts[-1]
        px, py = pts[-2]
        if abs(ex - px) >= abs(ey - py):
            sgn = 1 if ex > px else -1
            draw.line((S(ex), S(ey), S(ex - sgn * 10), S(ey - 6)), fill=LINE, width=S(2))
            draw.line((S(ex), S(ey), S(ex - sgn * 10), S(ey + 6)), fill=LINE, width=S(2))
        else:
            sgn = 1 if ey > py else -1
            draw.line((S(ex), S(ey), S(ex - 6), S(ey - sgn * 10)), fill=LINE, width=S(2))
            draw.line((S(ex), S(ey), S(ex + 6), S(ey - sgn * 10)), fill=LINE, width=S(2))
        if mult_start:
            sx, sy = pts[0]
            draw.text((S(sx + ms_off[0]), S(sy + ms_off[1])), mult_start, font=f_mult, fill=INK)
        if mult_end:
            draw.text((S(ex + me_off[0]), S(ey + me_off[1])), mult_end, font=f_mult, fill=INK)

    # Draw connectors FIRST (underneath any minor boundary touches) via clean gutters!
    # Row 1 horizontal
    arrow_line([(C0 + W, 125), (C1, 125)], '1', '1..*', (10, -20), (-34, -20))
    arrow_line([(C1 + W, 125), (C2, 125)], '1', '1..*', (10, -20), (-34, -20))
    arrow_line([(C2 + W, 125), (C3, 125)], '1', '0..*', (10, -20), (-34, -20))
    # Stage -> StageTest -> StageTestAttempt -> UserStageProgress
    arrow_line([(C0 + 180, 240), (C0 + 180, 345)], '1', '0..1', (10, 6), (10, -22))
    arrow_line([(C0 + W, 450), (C1, 450)], '1', '0..*', (10, -20), (-34, -20))
    arrow_line([(C1 + W, 450), (C2, 450)], '0..1', '0..1', (10, -20), (-38, -20))
    # Question -> LearningAnswerAttempt (routed cleanly down gutter G1 between C1 & C2!)
    arrow_line([(C2 + 80, 262), (C2 + 80, 298), (G1, 298), (G1, 615), (C1 + 260, 615), (C1 + 260, 660)], '1', '0..*', (10, 4), (10, -22))
    # Question -> ReviewItem (clean right route)
    arrow_line([(C2 + 290, 262), (C2 + 290, 298), (C3 + 180, 298), (C3 + 180, 345)], '1', '0..*', (10, 4), (10, -22))

    # User -> Adaptive AI & Placement (top of User, routed in horizontal band y=920..965)
    arrow_line([(C1 + 60, 990), (C1 + 60, 922), (C0 + 180, 922), (C0 + 180, 892)], '1', '0..*', (8, -22), (10, 6))
    arrow_line([(C1 + 180, 990), (C1 + 180, 892)], '1', '0..*', (8, -22), (10, 6))
    arrow_line([(C1 + 265, 990), (C1 + 265, 922), (C2 + 180, 922), (C2 + 180, 892)], '1', '0..*', (8, -22), (10, 6))
    arrow_line([(C1 + 335, 990), (C1 + 335, 952), (C3 + 180, 952), (C3 + 180, 892)], '1', '0..1', (8, -22), (10, 6))
    # PlacementAttempt -> UserStageProgress (skip)
    arrow_line([(C2 + 180, 660), (C2 + 180, 560)], '1', '0..*', (10, -22), (10, 6), dashed=True)

    # Left side of User -> UserProvider, PendingRegistration, StudyReminder (labels clearly in gutter!)
    arrow_line([(C1, 1080), (C0 + W, 1080)], '1', '0..*', (-22, -20), (10, -20))
    arrow_line([(C1, 1340), (C0 + W, 1340)], '0..1', '1', (-38, -20), (10, -20))
    arrow_line([(C1, 1600), (C0 + W, 1600)], '1', '0..*', (-22, -20), (10, -20))

    # Right side of User -> VideoLesson, SavedWord, EconomyLedger
    arrow_line([(C1 + W, 1085), (C2, 1085)], '1', '0..*', (10, -20), (-34, -20))
    arrow_line([(C2 + W, 1085), (C3, 1085)], '1', '1..*', (10, -20), (-34, -20))
    arrow_line([(C1 + W, 1345), (C2, 1345)], '1', '0..*', (10, -20), (-34, -20))
    arrow_line([(C1 + W, 1600), (C2, 1600)], '1', '0..*', (10, -20), (-34, -20))
    # VideoLesson -> SavedWord (gutter G2) & User -> Translation / Progress (routed above each row)
    arrow_line([(C1 + W, 1230), (G1, 1230), (G1, 1228), (C3 + 180, 1228), (C3 + 180, 1255)], '', '0..*', (0, 0), (10, -20))
    arrow_line([(C1 + W, 1472), (C3 + 180, 1472), (C3 + 180, 1500)], '', '0..*', (0, 0), (10, -20))

    # Bottom of User -> Match, SeasonStanding, ShopItem
    arrow_line([(C1 + 180, 1695), (C1 + 180, 1850)], '2', '0..*', (8, 8), (8, -22))
    arrow_line([(C1 + 275, 1695), (C1 + 275, 1775), (C2 + 180, 1775), (C2 + 180, 1850)], '1', '0..*', (8, 8), (8, -22))
    arrow_line([(C1 + 335, 1695), (C1 + 335, 1742), (C3 + 180, 1742), (C3 + 180, 1850)], '0..*', '0..*', (8, 8), (8, -22))
    arrow_line([(C0 + W, 1950), (C1, 1950)], '0..*', '1', (10, -20), (-22, -20))

    # User -> Chat (routed cleanly down gutter G0 between C0 & C1 — ZERO crossing over Match!)
    arrow_line([(C1 + 60, 1695), (C1 + 60, 1755), (G0, 1755), (G0, 2125), (C0 + 180, 2125), (C0 + 180, 2210)], '1', '0..*', (8, 8), (8, -22))
    arrow_line([(C0 + W, 2310), (C1, 2310)], '1', '1..*', (10, -20), (-34, -20))
    arrow_line([(C1 + W, 2310), (C2, 2310)], '1', '0..*', (10, -20), (-34, -20))

    # PlacementConfig ..> PlacementAttempt (routed cleanly along outer right margin GR -> y=935 -> PlacementAttempt!)
    arrow_line([(C3 + W, 2310), (GR, 2310), (GR, 922), (C2 + 320, 922), (C2 + 320, 892)], '', 'config', (0, 0), (-52, 6), dashed=True)

    # Draw all class boxes cleanly on top
    for name, (x, y, w, h, attrs) in classes.items():
        hh = 42
        draw.rectangle(R(x, y, x + w, y + h), fill=FILL_BOX, outline=BORDER, width=S(2))
        draw.line((S(x), S(y + hh), S(x + w), S(y + hh)), fill=BORDER, width=S(2))
        draw.text((S(x + w / 2), S(y + hh / 2)), name, font=f_title, fill=INK, anchor='mm')
        cy = y + hh + 12
        for a in attrs:
            draw.text((S(x + 12), S(cy)), a, font=f_attr, fill=INK)
            cy += 24

    OUT.parent.mkdir(parents=True, exist_ok=True)
    img.save(OUT, dpi=(180, 180))
    print(f'Rendered polished sky-blue ClassDiagram: {OUT} ({img.size[0]}x{img.size[1]})')


if __name__ == '__main__':
    main()
