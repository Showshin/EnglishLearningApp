"""Render the Engorace overview Use Case diagram:
- 3 unique actors (Khách, Người học, Quản trị viên) — no duplicates
- Clean layout with NO floating group headings inside the system boundary
- Clean <<include>> dashed bus from all authenticated Use Cases to UC02 (Đăng nhập hệ thống)
- Public Use Cases (UC01, UC20, UC19) do NOT include UC02
"""
from pathlib import Path
from math import atan2, cos, hypot, sin
import os
import re

from PIL import Image, ImageDraw, ImageFont

SOURCE = Path(__file__).with_name("UseCase_TongQuat.puml")
OUTPUT = SOURCE.parent.parent / "Word_Images" / "UseCase" / "UseCase_TongQuat.png"
SCALE = 2
WIDTH, HEIGHT = 1920, 1430
INK, EDGE = "#102638", "#37566B"
FONT_DIRECTORY = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"


def font(size, bold=False):
    arial = FONT_DIRECTORY / ("arialbd.ttf" if bold else "arial.ttf")
    file = str(arial) if arial.exists() else ("DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf")
    return ImageFont.truetype(file, size * SCALE)


def pos(coords):
    return tuple(round(v * SCALE) for v in coords)


def arrow_point(source, target, radii):
    dx, dy = source[0] - target[0], source[1] - target[1]
    factor = ((dx / radii[0]) ** 2 + (dy / radii[1]) ** 2) ** -0.5
    return target[0] + dx * factor, target[1] + dy * factor


def point_at(start, angle, distance):
    return start[0] + cos(angle) * distance, start[1] + sin(angle) * distance


def render(text):
    actors, cases, associations, dependencies = {}, {}, [], []
    for raw in text.splitlines():
        line = raw.strip()
        if m := re.fullmatch(r'actor "([^"]+)" as (\w+)', line):
            actors[m.group(2)] = m.group(1)
        elif m := re.fullmatch(r'usecase "([^"]+)" as (\w+)', line):
            cases[m.group(2)] = m.group(1).split(r"\n")
        elif m := re.fullmatch(r"(\w+) -- (\w+)", line):
            associations.append(m.groups())
        elif m := re.fullmatch(r"(\w+) \.\.> (\w+) : <<(include|extend)>>", line):
            dependencies.append(m.groups())

    layout = {
        "Khach": (72, 225),
        "NguoiHoc": (72, 855),
        "QuanTri": (1848, 820),
        # Top public UCs (no login required)
        "UC01": (445, 165),
        "UC20": (445, 232),
        "UC19": (445, 299),
        # Central Login hub (prominent oval, just like reference diagram)
        "UC02": (1120, 420),
        "UC03": (1120, 315),
        # Learner authenticated UCs — Left column (x = 445)
        "UC04": (445, 378),
        "UC05": (445, 443),
        "UC06": (445, 508),
        "UC21": (445, 573),
        "UC08": (445, 650),
        "UC12": (845, 650),
        "UC09": (445, 725),
        "UC10": (445, 790),
        "UC11": (445, 855),
        "UC13": (445, 920),
        "UC07": (445, 995),
        "UC14": (445, 1060),
        "UC15": (445, 1125),
        "UC23": (445, 1190),
        # Learner authenticated UCs — Middle-bottom column (x = 975)
        "UC32": (975, 850),
        "UC16": (975, 920),
        "UC17": (975, 990),
        "UC18": (975, 1060),
        "UC22": (975, 1130),
        "UC30": (975, 1200),
        # Admin authenticated UCs — Right column (x = 1495)
        "UC24": (1495, 610),
        "UC25": (1495, 685),
        "UC26": (1495, 760),
        "UC27": (1495, 835),
        "UC28": (1495, 910),
        "UC29": (1495, 985),
        "UC31": (1495, 1060),
        "UC33": (1495, 1135),
    }

    image = Image.new("RGB", pos((WIDTH, HEIGHT)), "white")
    draw = ImageDraw.Draw(image)
    title_font = font(34, True)
    heading_font = font(21, True)
    id_font = font(16, True)
    case_font = font(18)
    dep_font = font(16)
    actor_font = font(21, True)

    def rule(start, end, color=EDGE, width=2):
        draw.line((pos(start), pos(end)), fill=color, width=width * SCALE)

    def dashed(start, end, color="#64748B", width=2, step=10, dash=5):
        angle = atan2(end[1] - start[1], end[0] - start[0])
        length = hypot(end[0] - start[0], end[1] - start[1])
        for dist in range(0, int(length), step):
            rule(point_at(start, angle, dist), point_at(start, angle, min(length, dist + dash)), color, width)

    def arrowhead(tip, angle, color="#64748B", size=12):
        for delta in (-0.43, 0.43):
            rule(tip, point_at(tip, angle + 3.14159265 + delta, size), color, 2)

    def label(at, value, style, color=INK, anchor="mm"):
        draw.text(pos(at), value, font=style, fill=color, anchor=anchor)

    def radius(name):
        if name == "UC02":
            return (178, 34)
        return (154 if re.fullmatch(r"UC\d\d", name) else 126, 25)

    # Title
    label((WIDTH // 2, 40), "Sơ đồ Use Case tổng quát — Engorace (33 Use Cases)", title_font)

    # System boundary
    bx0, by0, bx1, by1 = 190, 78, 1720, 1390
    boundary = "#AF8559"
    draw.rectangle(pos((bx0, by0, bx1, by0 + 44)), fill="#F9E9D5")
    for origin, end in [((bx0, by0), (bx1, by0)), ((bx0, by1), (bx1, by1)), ((bx0, by0), (bx0, by1)), ((bx1, by0), (bx1, by1))]:
        dashed(origin, end, boundary, 1, step=8, dash=4)
    rule((bx0, by0 + 44), (bx1, by0 + 44), boundary, 1)
    label(((bx0 + bx1) // 2, by0 + 22), "Hệ thống học tiếng Anh trực tuyến Engorace", heading_font)

    actor_colors = {
        "Khach": "#4A8B5C",
        "NguoiHoc": "#3B73B9",
        "QuanTri": "#C87D32",
    }

    # 1. Draw clean <<include>> dashed bus lines to UC02 (Đăng nhập hệ thống)
    uc02_x, uc02_y = layout["UC02"]
    uc02_rx, uc02_ry = radius("UC02")

    # Left learner UCs -> vertical dashed bus at x=642 -> horizontal to UC02 left port
    left_auth = ["UC04", "UC05", "UC06", "UC21", "UC08", "UC09", "UC10", "UC11", "UC13", "UC07", "UC14", "UC15", "UC23"]
    bus_left_x = 642
    for u in left_auth:
        ux, uy = layout[u]
        urx, _ = radius(u)
        dashed((ux + urx, uy), (bus_left_x, uy), "#64748B", 1, step=9, dash=4)
    dashed((bus_left_x, layout["UC04"][1]), (bus_left_x, layout["UC23"][1]), "#64748B", 2, step=9, dash=5)
    dashed((bus_left_x, uc02_y), (uc02_x - uc02_rx, uc02_y), "#64748B", 2, step=9, dash=5)
    arrowhead((uc02_x - uc02_rx, uc02_y), 0.0, "#64748B", 12)
    label((795, uc02_y - 16), "«include»", dep_font, color="#475569")

    # Middle-bottom learner UCs (UC32, UC16,17,18,22,30) -> vertical dashed bus at x=1162 -> up into UC02 bottom-left
    mid_auth = ["UC32", "UC16", "UC17", "UC18", "UC22", "UC30"]
    bus_mid_x = 1162
    for u in mid_auth:
        ux, uy = layout[u]
        urx, _ = radius(u)
        dashed((ux + urx, uy), (bus_mid_x, uy), "#64748B", 1, step=9, dash=4)
    dashed((bus_mid_x, uc02_y + uc02_ry), (bus_mid_x, layout["UC30"][1]), "#64748B", 2, step=9, dash=5)
    arrowhead((bus_mid_x, uc02_y + uc02_ry), -1.5708, "#64748B", 12)
    label((bus_mid_x - 48, 760), "«include»", dep_font, color="#475569")

    # Right admin UCs (UC24..UC31, UC33) -> vertical dashed bus at x=1300 -> up & left into UC02 bottom-right
    admin_auth = ["UC24", "UC25", "UC26", "UC27", "UC28", "UC29", "UC31", "UC33"]
    bus_admin_x = 1300
    for u in admin_auth:
        ux, uy = layout[u]
        urx, _ = radius(u)
        dashed((ux - urx, uy), (bus_admin_x, uy), "#9A6B3E", 1, step=9, dash=4)
    dashed((bus_admin_x, uc02_y), (bus_admin_x, layout["UC33"][1]), "#9A6B3E", 2, step=9, dash=5)
    dashed((bus_admin_x, uc02_y), (uc02_x + uc02_rx, uc02_y), "#9A6B3E", 2, step=9, dash=5)
    arrowhead((uc02_x + uc02_rx, uc02_y), 3.14159265, "#9A6B3E", 12)
    label((1355, 515), "«include»", dep_font, color="#9A6B3E")

    # UC03 -> UC02 <<include>> (vertical down)
    u3x, u3y = layout["UC03"]
    _, u3ry = radius("UC03")
    dashed((u3x, u3y + u3ry), (uc02_x, uc02_y - uc02_ry), "#64748B", 2, step=8, dash=4)
    arrowhead((uc02_x, uc02_y - uc02_ry), 1.5708, "#64748B", 11)
    label((uc02_x + 56, (u3y + u3ry + uc02_y - uc02_ry) / 2), "«include»", dep_font, color="#475569")

    # 2. Draw actor associations (color-coded by actor)
    for first, second in associations:
        actor, case = (first, second) if first in actors else (second, first)
        col = actor_colors.get(actor, "#556C7D")
        ax, ay = layout[actor]
        cx, cy = layout[case]
        rx, ry = radius(case)
        if actor == "Khach":
            rule((ax + 20, ay - 3), (cx - rx, cy), col, 2)
        elif actor == "NguoiHoc":
            port = (ax + 20, ay - 3)
            if case in {"UC32", "UC16", "UC17", "UC18", "UC22", "UC30"}:
                rule(port, (230, 1285), col, 2)
                rule((230, 1285), (765, 1285), col, 2)
                rule((765, 1285), (765, cy), col, 2)
                rule((765, cy), (cx - rx, cy), col, 2)
            elif case == "UC03":
                rule(port, (230, 338), col, 2)
                rule((230, 338), (885, 338), col, 2)
                rule((885, 338), (885, cy), col, 2)
                rule((885, cy), (cx - rx, cy), col, 2)
            else:
                rule(port, (cx - rx, cy), col, 2)
        elif actor == "QuanTri":
            port = (ax - 20, ay - 3)
            if case == "UC03":
                rule(port, (1675, cy), col, 2)
                rule((1675, cy), (cx + rx, cy), col, 2)
            else:
                rule(port, (cx + rx, cy), col, 2)

    # 3. Draw internal <<include>> / <<extend>> dependencies (non-UC02)
    for origin, destination, stereotype in dependencies:
        if destination == "UC02":
            continue
        start = arrow_point(layout[destination], layout[origin], radius(origin))
        end = arrow_point(layout[origin], layout[destination], radius(destination))
        angle = atan2(end[1] - start[1], end[0] - start[0])
        dashed(start, end, EDGE, 2, step=10, dash=5)
        arrowhead(end, angle, EDGE, 12)
        mx, my = (start[0] + end[0]) / 2, (start[1] + end[1]) / 2 - 14
        if origin == "UC08a":
            my += 28
        label((mx, my), f"«{stereotype}»", dep_font, color="#334155")

    # 4. Draw Use Case ovals
    for name, lines in cases.items():
        x, y = layout[name]
        rx, ry = radius(name)
        if name in {"UC01", "UC20"}:
            fill = "#DDEED7"
        elif name in {"UC02", "UC03", "UC19"}:
            fill = "#F9D8D2"
        elif len(name) > 4:
            fill = "#F8EAC6"
        elif int(name[2:]) >= 24 and name not in {"UC30", "UC32"}:
            fill = "#FCE5C9"
        else:
            fill = "#DBE8F8"
        outline_w = 3 * SCALE if name == "UC02" else 2 * SCALE
        draw.ellipse(pos((x - rx, y - ry, x + rx, y + ry)), fill=fill, outline=EDGE, width=outline_w)
        if len(lines) == 2:
            label((x, y - 10), lines[0], id_font)
            max_w = (rx * 2 - 26) * SCALE
            tf = case_font
            for sz in (17, 16, 15):
                if tf.getlength(lines[1]) <= max_w:
                    break
                tf = font(sz)
            label((x, y + 9), lines[1], tf)
        else:
            label((x, y), " ".join(lines), case_font)

    # 5. Draw 3 unique Actors
    for name, actor_label in actors.items():
        x, y = layout[name]
        col = actor_colors.get(name, INK)
        draw.ellipse(pos((x - 11, y - 36, x + 11, y - 14)), fill="white", outline=col, width=2 * SCALE)
        rule((x, y - 14), (x, y + 18), col, 2)
        rule((x - 21, y - 3), (x + 21, y - 3), col, 2)
        rule((x - 17, y + 40), (x, y + 18), col, 2)
        rule((x, y + 18), (x + 17, y + 40), col, 2)
        label((x, y + 58), actor_label, actor_font, color=col)

    return image


if __name__ == "__main__":
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    render(SOURCE.read_text(encoding="utf-8")).save(OUTPUT, dpi=(180, 180))
    print("Rendered:", OUTPUT)
