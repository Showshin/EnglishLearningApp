"""Render high-DPI 44-table ERD for Engorace straight from live MariaDB schema (erd_schema.json).
Matches the clean grouped 2D architectural style of the thesis ERD while adding the 8th group:
ADAPTIVE AI (BKT · HLR · NLP) & PLACEMENT (4 BẢNG).
"""
import json
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

SCHEMA_JSON = Path(
    r'C:\Users\ADMIN\.gemini\antigravity\brain\2d778924-7f2a-4020-953f-a504eff8fc39\scratch\erd_schema.json'
)
OUT_DIR = Path(r'c:\Users\ADMIN\Desktop\DoAn\EnglishLearningApp\docs\Engorace_UML\Word_Images\Architecture')
OUT_44 = OUT_DIR / 'DatabaseERD_44Tables.png'
FONT_DIR = Path(os.environ.get('WINDIR', r'C:\Windows')) / 'Fonts'

SCALE = 2
WIDTH, HEIGHT = 2600, 2120


def load_font(size: int, bold: bool = False):
    f = FONT_DIR / ('arialbd.ttf' if bold else 'arial.ttf')
    return ImageFont.truetype(str(f), size * SCALE)


def simplify_type(col_type: str) -> str:
    t = col_type.lower()
    if t.startswith('bigint') or t.startswith('int') or t.startswith('smallint') or t.startswith('tinyint'):
        return t.split('(')[0].split()[0]
    if t.startswith('varchar') or t.startswith('char'):
        return 'varchar'
    if t.startswith('enum'):
        return 'enum'
    if t.startswith('decimal'):
        return 'decimal'
    if 'text' in t:
        return 'text'
    if 'json' in t:
        return 'json'
    if 'timestamp' in t or 'datetime' in t:
        return 'timestamp'
    if t == 'date':
        return 'date'
    return t.split('(')[0]


def main():
    raw = json.loads(SCHEMA_JSON.read_text(encoding='utf-8'))
    cols_by_tbl: dict[str, list[dict]] = {}
    for c in raw['cols']:
        cols_by_tbl.setdefault(c['TABLE_NAME'], []).append(c)

    fk_cols: dict[str, set[str]] = {}
    for fk in raw['fks']:
        fk_cols.setdefault(fk['TABLE_NAME'], set()).add(fk['COLUMN_NAME'])

    assert len(cols_by_tbl) == 44, f'Expected 44 tables, got {len(cols_by_tbl)}'

    # Define 8 clean domain groups covering ALL 44 tables
    groups = [
        {
            'title': 'ACCOUNTS & AUTH SERVICE (3 BẢNG)',
            'box': (35, 115, 360, 895),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('users', 55, 155, 285, 220, '#EBF3FC', '#2563EB'),
                ('user_providers', 55, 405, 285, 215, '#FFFFFF', '#64748B'),
                ('pending_registrations', 55, 650, 285, 225, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'CURRICULUM (20 CHỦ ĐỀ · 180 BÀI) & STAGE TESTS (11 BẢNG)',
            'box': (415, 115, 1690, 895),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#1E3A5F',
            'tables': [
                # Row 1: Core curriculum
                ('stages', 435, 155, 285, 215, '#FFFFFF', '#64748B'),
                ('lessons', 755, 155, 285, 215, '#FFFFFF', '#64748B'),
                ('questions', 1075, 155, 290, 215, '#FFFFFF', '#64748B'),
                ('answers', 1395, 155, 275, 215, '#FFFFFF', '#64748B'),
                # Row 2: Stage Gate / Skip Tests
                ('stage_tests', 435, 400, 285, 225, '#FEF2F2', '#DC2626'),
                ('stage_test_questions', 755, 400, 285, 225, '#FEF2F2', '#DC2626'),
                ('stage_test_attempts', 1075, 400, 290, 225, '#FEF2F2', '#DC2626'),
                ('user_stage_progress', 1395, 400, 275, 225, '#FEF2F2', '#DC2626'),
                # Row 3: Progress, Raw Attempts, SRS Review
                ('progress', 435, 655, 285, 220, '#FFFFFF', '#64748B'),
                ('learning_answer_attempts', 755, 655, 285, 220, '#ECFEFF', '#0891B2'),
                ('review_items', 1075, 655, 290, 220, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'ADAPTIVE AI (BKT · HLR · NLP) & PLACEMENT (4 BẢNG)',
            'box': (1735, 115, 2565, 895),
            'bg': '#F0FDFA',
            'border': '#5EEAD4',
            'accent': '#0F766E',
            'tables': [
                ('user_learning_profiles', 1760, 155, 380, 340, '#FFFFFF', '#0D9488'),
                ('user_adaptive_decisions', 2165, 155, 380, 340, '#FFFFFF', '#0D9488'),
                ('placement_attempts', 1760, 525, 380, 350, '#FFFFFF', '#0D9488'),
                ('placement_config', 2165, 525, 380, 350, '#FFFFFF', '#0D9488'),
            ],
        },
        {
            'title': 'PROFILE, BADGES & ECONOMY SERVICE (7 BẢNG)',
            'box': (35, 955, 945, 1565),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('badges', 55, 995, 275, 170, '#FFFFFF', '#64748B'),
                ('user_badges', 355, 995, 275, 170, '#FFFFFF', '#64748B'),
                ('economy_ledger', 655, 995, 270, 170, '#FFFFFF', '#64748B'),
                ('shop_items', 55, 1190, 275, 185, '#FFFFFF', '#64748B'),
                ('user_inventory', 355, 1190, 275, 185, '#FFFFFF', '#64748B'),
                ('user_equipment', 655, 1190, 270, 185, '#FFFFFF', '#64748B'),
                ('user_boosters', 355, 1400, 275, 145, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'ARENA — PVP DUEL SERVICE (4 BẢNG)',
            'box': (985, 955, 1615, 1565),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('matches', 1005, 995, 285, 265, '#FFFFFF', '#64748B'),
                ('match_answers', 1310, 995, 285, 265, '#FFFFFF', '#64748B'),
                ('battle_questions', 1005, 1295, 285, 245, '#FFFFFF', '#64748B'),
                ('battle_words', 1310, 1295, 285, 245, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'VIDEO LIBRARY SERVICE (5 BẢNG)',
            'box': (1655, 955, 2565, 1565),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('video_lessons', 1675, 995, 280, 265, '#FFFFFF', '#64748B'),
                ('video_segments', 1975, 995, 280, 265, '#FFFFFF', '#64748B'),
                ('video_vocabulary', 2275, 995, 270, 265, '#FFFFFF', '#64748B'),
                ('video_progress', 1780, 1295, 310, 245, '#FFFFFF', '#64748B'),
                ('saved_words', 2145, 1295, 310, 245, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'LEAGUE, SEASONS & ACTIVITY SERVICE (5 BẢNG)',
            'box': (35, 1615, 1245, 2030),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('seasons', 55, 1655, 225, 355, '#FFFFFF', '#64748B'),
                ('season_standings', 295, 1655, 230, 355, '#FFFFFF', '#64748B'),
                ('season_payouts', 540, 1655, 230, 355, '#FFFFFF', '#64748B'),
                ('activity_events', 785, 1655, 215, 355, '#FFFFFF', '#64748B'),
                ('quests', 1015, 1655, 210, 355, '#FFFFFF', '#64748B'),
            ],
        },
        {
            'title': 'COMMUNITY, TRANSLATION & AI BUDDY SERVICE (5 BẢNG)',
            'box': (1285, 1615, 2565, 2030),
            'bg': '#F6F8FB',
            'border': '#CBD5E1',
            'accent': '#334155',
            'tables': [
                ('chats', 1305, 1655, 235, 355, '#FFFFFF', '#64748B'),
                ('messages', 1555, 1655, 235, 355, '#FFFFFF', '#64748B'),
                ('ai_feedback', 1805, 1655, 240, 355, '#FFFFFF', '#64748B'),
                ('translations', 2060, 1655, 240, 355, '#FFFFFF', '#64748B'),
                ('study_reminders', 2315, 1655, 230, 355, '#FFFFFF', '#64748B'),
            ],
        },
    ]

    # Verify all 44 tables are placed
    placed = [t[0] for g in groups for t in g['tables']]
    assert len(placed) == 44 and set(placed) == set(cols_by_tbl.keys()), (
        f'Mismatch! Missing: {set(cols_by_tbl.keys()) - set(placed)}, Extra: {set(placed) - set(cols_by_tbl.keys())}'
    )

    img = Image.new('RGB', (WIDTH * SCALE, HEIGHT * SCALE), 'white')
    draw = ImageDraw.Draw(img)

    f_title = load_font(28, True)
    f_sub = load_font(15, False)
    f_grp = load_font(15, True)
    f_tbl = load_font(14, True)
    f_col = load_font(12, False)
    f_col_b = load_font(12, True)
    f_leg = load_font(13, False)

    def S(v):
        return int(v * SCALE)

    def R(x0, y0, x1, y1):
        return (S(x0), S(y0), S(x1), S(y1))

    # Title block
    draw.text((S(35), S(26)), 'Hình 3.69 — Sơ đồ Thực thể Kết hợp (ERD) Hệ thống Engorace (Đầy đủ 44 bảng · 8 phân hệ)', font=f_title, fill='#0F172A')
    draw.text((S(35), S(68)), 'CSDL: english_learning (MariaDB / MySQL InnoDB · chuẩn 3NF · 408 cột · 57 khóa ngoại)  |  Nét liền: quan hệ 1–n nội phân hệ  |  Nét đứt: tham chiếu liên phân hệ (FK user_id / stage_id / question_id)', font=f_sub, fill='#475569')

    # Draw domain boxes
    tbl_rects: dict[str, tuple[int, int, int, int]] = {}
    for g in groups:
        x0, y0, x1, y1 = g['box']
        draw.rounded_rectangle(R(x0, y0, x1, y1), radius=S(8), fill=g['bg'], outline=g['border'], width=S(2))
        draw.text((S(x0 + 14), S(y0 + 10)), g['title'], font=f_grp, fill=g['accent'])

        for (tname, tx, ty, tw, th, tbg, tborder) in g['tables']:
            tbl_rects[tname] = (tx, ty, tx + tw, ty + th)
            # Table card
            draw.rounded_rectangle(R(tx, ty, tx + tw, ty + th), radius=S(5), fill=tbg, outline=tborder, width=S(2))
            # Header strip
            hh = 28
            draw.rounded_rectangle(R(tx, ty, tx + tw, ty + hh), radius=S(5), fill='#EEF2F7' if tbg == '#FFFFFF' else tbg, outline=tborder, width=S(1))
            draw.line((S(tx), S(ty + hh), S(tx + tw), S(ty + hh)), fill=tborder, width=S(1))
            # Centered table name
            draw.text((S(tx + tw / 2), S(ty + hh / 2)), tname, font=f_tbl, fill='#0F172A', anchor='mm')

            # Columns
            cols = cols_by_tbl[tname]
            fks = fk_cols.get(tname, set())
            # Order PK first, then FK, then remaining
            pks = [c for c in cols if c['COLUMN_KEY'] == 'PRI']
            non_pks = [c for c in cols if c['COLUMN_KEY'] != 'PRI']
            ordered = pks + non_pks

            line_h = 18
            max_lines = max(3, int((th - hh - 10) // line_h))
            cy = ty + hh + 6
            shown = ordered[:max_lines - 1] if len(ordered) > max_lines else ordered
            for c in shown:
                cn = c['COLUMN_NAME']
                ct = simplify_type(c['COLUMN_TYPE'])
                is_pk = c['COLUMN_KEY'] == 'PRI'
                is_fk = cn in fks
                if is_pk and is_fk:
                    prefix, col_color, fnt = 'PK,FK ', '#0F766E', f_col_b
                elif is_pk:
                    prefix, col_color, fnt = 'PK ', '#1E293B', f_col_b
                elif is_fk:
                    prefix, col_color, fnt = 'FK ', '#1D4ED8', f_col_b
                else:
                    prefix, col_color, fnt = '', '#475569', f_col
                label = f'{prefix}{cn} : {ct}'
                # Truncate if wider than box
                while fnt.getlength(label) > (tw - 16) * SCALE and len(label) > 10:
                    label = label[:-2] + '…'
                draw.text((S(tx + 8), S(cy)), label, font=fnt, fill=col_color)
                cy += line_h
            if len(ordered) > max_lines:
                rem = len(ordered) - len(shown)
                draw.text((S(tx + 8), S(cy)), f'… (+{rem} cols)', font=f_col, fill='#64748B')

    # Draw key intra-group 1-n connectors
    def connect_h(t1: str, t2: str, color='#475569'):
        a = tbl_rects[t1]
        b = tbl_rects[t2]
        y = int((max(a[1], b[1]) + min(a[3], b[3])) / 2)
        draw.line((S(a[2]), S(y), S(b[0]), S(y)), fill=color, width=S(2))
        draw.polygon([(S(b[0]), S(y)), (S(b[0] - 8), S(y - 5)), (S(b[0] - 8), S(y + 5))], fill=color)

    def connect_v(t1: str, t2: str, color='#475569'):
        a = tbl_rects[t1]
        b = tbl_rects[t2]
        x = int((max(a[0], b[0]) + min(a[2], b[2])) / 2)
        draw.line((S(x), S(a[3]), S(x), S(b[1])), fill=color, width=S(2))
        draw.polygon([(S(x), S(b[1])), (S(x - 5), S(b[1] - 8)), (S(x + 5), S(b[1] - 8))], fill=color)

    # Curriculum internal links
    connect_h('stages', 'lessons')
    connect_h('lessons', 'questions')
    connect_h('questions', 'answers')
    connect_v('stages', 'stage_tests', '#DC2626')
    connect_h('stage_tests', 'stage_test_questions', '#DC2626')
    connect_h('stage_test_questions', 'stage_test_attempts', '#DC2626')
    connect_h('stage_test_attempts', 'user_stage_progress', '#DC2626')
    connect_v('questions', 'learning_answer_attempts', '#0891B2')
    # Accounts internal links
    connect_v('users', 'user_providers', '#2563EB')
    # Economy / Arena / Video / League / AI Buddy links
    connect_h('badges', 'user_badges')
    connect_h('shop_items', 'user_inventory')
    connect_h('matches', 'match_answers')
    connect_v('battle_words', 'match_answers') if False else draw.line((S(1450), S(1295), S(1450), S(1260)), fill='#475569', width=S(2))
    connect_h('video_lessons', 'video_segments')
    connect_h('video_segments', 'video_vocabulary')
    connect_v('video_lessons', 'video_progress')
    connect_h('seasons', 'season_standings')
    connect_h('season_standings', 'season_payouts')
    connect_h('chats', 'messages')
    connect_h('messages', 'ai_feedback')

    # Cross-group dashed bus from users -> other 7 groups
    def dashed_line(x0, y0, x1, y1, color='#64748B'):
        import math
        dx, dy = x1 - x0, y1 - y0
        dist = math.hypot(dx, dy)
        step = 10
        for d in range(0, int(dist), step):
            t0 = d / dist
            t1 = min(1.0, (d + 5) / dist)
            draw.line((S(x0 + dx * t0), S(y0 + dy * t0), S(x0 + dx * t1), S(y0 + dy * t1)), fill=color, width=S(2))

    # Horizontal dashed bus at y=925 connecting all services
    dashed_line(195, 895, 195, 925)
    dashed_line(195, 925, 2150, 925)
    for bx in (195, 1050, 2150):
        dashed_line(bx, 925, bx, 955 if bx != 2150 else 895)
    dashed_line(1300, 925, 1300, 955)
    dashed_line(2110, 925, 2110, 955)
    dashed_line(360, 260, 415, 260)
    dashed_line(1690, 260, 1735, 260, '#0D9488')
    dashed_line(1690, 740, 1735, 740, '#0D9488')

    # Legend bar at bottom
    ly = 2065
    draw.line((S(40), S(ly + 8), S(85), S(ly + 8)), fill='#475569', width=S(2))
    draw.text((S(95), S(ly)), 'Quan hệ 1–n nội phân hệ (FK trực tiếp)', font=f_leg, fill='#334155')
    dashed_line(400, ly + 8, 445, ly + 8)
    draw.text((S(455), S(ly)), 'Tham chiếu liên phân hệ (FK dùng chung tránh chồng chéo)', font=f_leg, fill='#334155')
    draw.rectangle(R(900, ly, 922, ly + 18), fill='#EBF3FC', outline='#2563EB', width=S(2))
    draw.text((S(932), S(ly)), 'Thực thể trung tâm (users)', font=f_leg, fill='#334155')
    draw.rectangle(R(1165, ly, 1187, ly + 18), fill='#FEF2F2', outline='#DC2626', width=S(2))
    draw.text((S(1197), S(ly)), 'Kiểm tra chuyển chặng & Học vượt (Stage Tests)', font=f_leg, fill='#334155')
    draw.rectangle(R(1560, ly, 1582, ly + 18), fill='#F0FDFA', outline='#0D9488', width=S(2))
    draw.text((S(1592), S(ly)), 'Phân hệ mới: AI Ba Chiều (BKT · HLR · NLP) & Đầu vào (4 bảng)', font=f_leg, fill='#0F766E')

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    img.save(OUT_44, dpi=(180, 180))
    print(f'Rendered 44-table ERD: {OUT_44} ({img.size[0]}x{img.size[1]})')


if __name__ == '__main__':
    main()
