import { memo, useId, useLayoutEffect, useMemo, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import {
  ROADMAP_LAYOUT,
  STAGE_VISUALS,
  buildMapNodes,
  buildRoadmapGeometry,
  buildRoadPath,
  stageBand,
} from '../../roadmap'
import type {
  MapNode,
  RoadmapLesson,
  RoadmapStage,
} from '../../roadmap'
import { CarArt } from '../cosmetics/CarArt'
import { StageScene, StageTransition } from './RoadmapScenery'

export type RoadmapLang = 'vi' | 'en'

interface RouteMapCardProps {
  stages: RoadmapStage[]
  selectedLessonId?: number
  selectedGateStageId?: number | null
  onSelect?: (lesson: RoadmapLesson) => void
  onSelectStageGate?: (stage: RoadmapStage) => void
  lang?: RoadmapLang
  markerLabel?: (lesson: RoadmapLesson) => string
  className?: string
  fullBleed?: boolean
  /** `visual_key` of the equipped car skin; omitted falls back to the classic car. */
  carKey?: string | null
  carStyle?: Record<string, string | null> | null
  /** Currently visible stage index for windowed lazy rendering of offscreen stage scenes. */
  visibleStageIndex?: number
}

function luminance(hex: string): number {
  const channels = hex.slice(1).match(/../g)?.map((channel) => parseInt(channel, 16) / 255) ?? [0, 0, 0]
  const [red, green, blue] = channels.map((channel) => (
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  ))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function readableInk(background: string): string {
  return luminance(background) > 0.34 ? '#13202C' : '#FFFFFF'
}

const CAR_STOP_GAP = 36

type MarkerIconName =
  | 'chat'
  | 'person'
  | 'family'
  | 'calculator'
  | 'food'
  | 'clock'
  | 'bag'
  | 'star'
  | 'bus'
  | 'gamepad'
  | 'heart'
  | 'plane'
  | 'book'
  | 'laptop'
  | 'leaf'
  | 'phone'
  | 'mail'
  | 'briefcase'
  | 'chart'
  | 'target'
  | 'check'
  | 'megaphone'
  | 'pencil'
  | 'trophy'
  | 'palette'
  | 'paw'
  | 'home'
  | 'sun'
  | 'music'
  | 'rocket'
  | 'globe'

const MARKER_ICONS: Record<string, MarkerIconName> = {
  Greetings: 'chat',
  Introductions: 'person',
  Numbers: 'calculator',
  Family: 'family',
  Food: 'food',
  'Time & Dates': 'clock',
  Shopping: 'bag',
  'Daily Activities': 'star',
  Transportation: 'bus',
  Hobbies: 'gamepad',
  Health: 'heart',
  Travel: 'plane',
  School: 'book',
  'Job Interview': 'person',
  Technology: 'laptop',
  Environment: 'leaf',
  'Telephone Calls': 'phone',
  Meetings: 'person',
  Emails: 'mail',
  'At the Workplace': 'briefcase',
  Negotiation: 'briefcase',
  Presentations: 'chart',
  'Sharing Opinions': 'chat',
  Storytelling: 'book',
  'Plans and Goals': 'target',
  Discussion: 'chat',
  'Everyday Review': 'check',
  'Media & Society': 'megaphone',
  Idioms: 'chat',
  Academic: 'book',
  Grammar: 'pencil',
  Rhetoric: 'megaphone',
  Masterclass: 'trophy',
  Literature: 'book',
  // Expanded CEFR curriculum topics (18 additional lessons)
  'Colors & Animals': 'star',
  'Home & Classroom': 'book',
  'Basic Actions & Can': 'check',
  'Weather & Clothes': 'leaf',
  'Places & Directions': 'bus',
  'Past Stories': 'book',
  'Life Experiences': 'plane',
  'Future Plans': 'target',
  'Sports & Advice': 'heart',
  'Passive & Reporting': 'megaphone',
  'Imaginary Worlds': 'star',
  'Relative Clauses': 'pencil',
  'Inversion & Emphasis': 'megaphone',
  'Science & Innovation': 'laptop',
  'Critical Reading': 'book',
  'Nuance & Precision': 'target',
  'Idiomatic Syntax': 'chat',
  'Proficiency Synthesis': 'trophy',
  'Grand Mastery Synthesis': 'trophy',
}

function resolveMarkerIcon(topic: string, title = ''): MarkerIconName {
  if (MARKER_ICONS[topic]) return MARKER_ICONS[topic]
  const s = `${topic} ${title}`.toLowerCase()
  if (/\b(review|synthesis|mastery|recap|tổng hợp|ôn tập)\b/.test(s)) return 'trophy'
  if (/\b(color|shape|art|craft|fabric|pattern|màu|hình dạng|thủ công)\b/.test(s)) return 'palette'
  if (/\b(pet|animal|farm|zoo|dinosaur|species|marine|thú cưng|động vật|khủng long)\b/.test(s)) return 'paw'
  if (/\b(room|house|home|furniture|kitchen|desk|garden|balcony|nhà|phòng|bếp)\b/.test(s)) return 'home'
  if (/\b(weather|season|sun|rain|wind|climate|forecast|thời tiết|mùa)\b/.test(s)) return 'sun'
  if (/\b(cloth|costume|wear|trang phục|quần áo)\b/.test(s)) return 'bag'
  if (/\b(music|instrument|festival|tet|christmas|birthday|party|mid-autumn|cinema|lễ hội|nhạc|sinh nhật)\b/.test(s)) return 'music'
  if (/\b(space|solar|planet|experiment|invention|science|vũ trụ|khoa học|thí nghiệm)\b/.test(s)) return 'rocket'
  if (/\b(global|society|civic|world|culture|etiquette|xã hội|toàn cầu|văn hóa)\b/.test(s)) return 'globe'
  if (/\b(family|friend|feeling|personality|appearance|gia đình|bạn bè|cảm xúc)\b/.test(s)) return 'family'
  if (/\b(food|meal|snack|eat|drink|ẩm thực|ăn)\b/.test(s)) return 'food'
  if (/\b(health|doctor|sleep|hygiene|first aid|exercise|body|wellness|sức khỏe|bác sĩ)\b/.test(s)) return 'heart'
  if (/\b(sport|hobby|toy|game|park|playground|outdoor|weekend|thể thao|đồ chơi|sở thích)\b/.test(s)) return 'gamepad'
  if (/\b(bus|metro|traffic|street|direction|town|city|giao thông|đường phố)\b/.test(s)) return 'bus'
  if (/\b(airport|travel|abroad|du lịch|sân bay)\b/.test(s)) return 'plane'
  if (/\b(school|class|study|book|comic|comic|education|scholarship|learning|học|lớp|sách)\b/.test(s)) return 'book'
  if (/\b(tech|digital|device|online|ai|data|smart|internet|công nghệ|số)\b/.test(s)) return 'laptop'
  if (/\b(nature|eco|forest|ocean|water|energy|recycl|green|plant|thiên nhiên|môi trường|tái chế)\b/.test(s)) return 'leaf'
  if (/\b(career|cv|interview|entrepreneur|work|team|nghề|phỏng vấn)\b/.test(s)) return 'briefcase'
  if (/\b(argument|rhetoric|fallac|negotiat|disagree|defense|media|lập luận|phản biện)\b/.test(s)) return 'megaphone'
  if (/\b(time|schedule|thời gian)\b/.test(s)) return 'clock'
  return 'star'
}

function MarkerIcon({ name, color }: { name: MarkerIconName; color: string }) {
  const line = {
    fill: 'none',
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (name) {
    case 'chat':
      return (
        <g {...line}>
          <path d="M-8-7H8C9.1-7 10-6.1 10-5V4C10 5.1 9.1 6 8 6H-1L-5 9V6H-8C-9.1 6-10 5.1-10 4V-5C-10-6.1-9.1-7-8-7Z" />
          <circle cx="-4" cy="0" r=".9" fill={color} stroke="none" />
          <circle cx="0" cy="0" r=".9" fill={color} stroke="none" />
          <circle cx="4" cy="0" r=".9" fill={color} stroke="none" />
        </g>
      )
    case 'person':
      return (
        <g {...line}>
          <circle cx="0" cy="-4.5" r="3.2" />
          <path d="M-7 8.5C-7 3-4 0.5 0 0.5C4 0.5 7 3 7 8.5" />
        </g>
      )
    case 'family':
      return (
        <g {...line}>
          <circle cx="-4" cy="-3.5" r="2.6" />
          <circle cx="4" cy="-3.5" r="2.6" />
          <circle cx="0" cy="-6.5" r="2.1" />
          <path d="M-8 8C-8 3-6 1-4 1C-2 1 0 3 0 8M0 8C0 3 2 1 4 1C6 1 8 3 8 8" />
        </g>
      )
    case 'calculator':
      return (
        <g {...line}>
          <rect x="-6" y="-9" width="12" height="18" rx="2" />
          <rect x="-4" y="-6" width="8" height="4" rx=".8" />
          <circle cx="-3" cy="1" r=".8" fill={color} stroke="none" />
          <circle cx="0" cy="1" r=".8" fill={color} stroke="none" />
          <circle cx="3" cy="1" r=".8" fill={color} stroke="none" />
          <circle cx="-3" cy="4.5" r=".8" fill={color} stroke="none" />
          <circle cx="0" cy="4.5" r=".8" fill={color} stroke="none" />
          <circle cx="3" cy="4.5" r=".8" fill={color} stroke="none" />
        </g>
      )
    case 'food':
      return (
        <g {...line}>
          <path d="M-5-8V-2M-3-8V-2M-1-8V-2M-3-2V8" />
          <path d="M3-8C5-5 5-1 3 1V8" />
        </g>
      )
    case 'clock':
      return (
        <g {...line}>
          <circle r="8" />
          <path d="M0-4V0L3 2" />
        </g>
      )
    case 'bag':
      return (
        <g {...line}>
          <path d="M-7-3H7L8 8H-8Z" />
          <path d="M-3-3V-5C-3-7-1-8 0-8C1-8 3-7 3-5V-3" />
        </g>
      )
    case 'star':
      return (
        <path
          {...line}
          d="M0-8L2.4-2.4L8-2L4 2L5 8L0 5L-5 8L-4 2L-8-2L-2.4-2.4Z"
        />
      )
    case 'palette':
      return (
        <g {...line}>
          <path d="M0-8.5C4.8-8.5 8.5-4.8 8.5 0C8.5 2.4 6.8 3.6 4.8 3.6H3.4C2.2 3.6 1.5 4.4 1.5 5.4C1.5 6.9.4 8.2-1.4 8.2C-5.6 8.2-8.5 4.6-8.5 0C-8.5-4.8-4.8-8.5 0-8.5Z" />
          <circle cx="-3.5" cy="-2.5" r="1.1" fill={color} stroke="none" />
          <circle cx="0" cy="-4.3" r="1.1" fill={color} stroke="none" />
          <circle cx="3.6" cy="-2.2" r="1.1" fill={color} stroke="none" />
        </g>
      )
    case 'paw':
      return (
        <g {...line}>
          <path d="M-4.5 5C-4.5 1.8-2.4 0 0 0C2.4 0 4.5 1.8 4.5 5C4.5 6.8 3 7.8 0 7.8C-3 7.8-4.5 6.8-4.5 5Z" />
          <circle cx="-5.5" cy="-1.5" r="1.7" />
          <circle cx="-2" cy="-4.8" r="1.7" />
          <circle cx="2" cy="-4.8" r="1.7" />
          <circle cx="5.5" cy="-1.5" r="1.7" />
        </g>
      )
    case 'home':
      return (
        <g {...line}>
          <path d="M-8 0L0-7.5L8 0" />
          <path d="M-6-1.5V7.5H6V-1.5" />
          <path d="M-2 7.5V2.5H2V7.5" />
        </g>
      )
    case 'sun':
      return (
        <g {...line}>
          <circle r="4" />
          <path d="M0-8.5V-6.5M0 6.5V8.5M-8.5 0H-6.5M6.5 0H8.5M-6-6L-4.6-4.6M4.6 4.6L6 6M6-6L4.6-4.6M-4.6 4.6L-6 6" />
        </g>
      )
    case 'music':
      return (
        <g {...line}>
          <path d="M-3 5V-5.5L6-7.5V3" />
          <circle cx="-5" cy="5" r="2.2" />
          <circle cx="4" cy="3" r="2.2" />
        </g>
      )
    case 'rocket':
      return (
        <g {...line}>
          <path d="M0-8.5C3.2-5.5 4.2-1.5 3.6 3.5H-3.6C-4.2-1.5-3.2-5.5 0-8.5Z" />
          <path d="M-3.6 1.5L-6.5 4.8H-3.4M3.6 1.5L6.5 4.8H3.4M0 3.5V7.5" />
          <circle cx="0" cy="-2" r="1.3" />
        </g>
      )
    case 'globe':
      return (
        <g {...line}>
          <circle r="8" />
          <ellipse cx="0" cy="0" rx="3.8" ry="8" />
          <path d="M-7.5-2.5H7.5M-7.5 2.5H7.5" />
        </g>
      )
    case 'bus':
      return (
        <g {...line}>
          <rect x="-7" y="-8" width="14" height="14" rx="3" />
          <path d="M-4-8V-4M4-8V-4M-7 2H7" />
          <circle cx="-4" cy="8" r="1.5" fill={color} stroke="none" />
          <circle cx="4" cy="8" r="1.5" fill={color} stroke="none" />
        </g>
      )
    case 'gamepad':
      return (
        <g {...line}>
          <rect x="-9" y="-5" width="18" height="10" rx="5" />
          <path d="M-5 0H-1M-3-2V2" />
          <circle cx="4" cy="-1" r="1" fill={color} stroke="none" />
          <circle cx="7" cy="1" r="1" fill={color} stroke="none" />
        </g>
      )
    case 'heart':
      return (
        <path
          {...line}
          d="M0 8C-8 2-9-4-4-6C-1-7 0-4 0-4C0-4 1-7 4-6C9-4 8 2 0 8Z"
        />
      )
    case 'plane':
      return (
        <g {...line}>
          <path d="M-9 2L9-8L3 8L-1 3L-9 2Z" />
          <path d="M-1 3L9-8" />
        </g>
      )
    case 'book':
      return (
        <g {...line}>
          <path d="M-9 8V-4C-6-6-3-6 0-4C3-6 6-6 9-4V8C6 6 3 6 0 8C-3 6-6 6-9 8Z" />
          <path d="M0-4V8" />
        </g>
      )
    case 'laptop':
      return (
        <g {...line}>
          <rect x="-7" y="-7" width="14" height="10" rx="1.5" />
          <path d="M-9 5H9L7 8H-7Z" />
        </g>
      )
    case 'leaf':
      return (
        <g {...line}>
          <path d="M-7 7C-7-2 0-8 9-8C9 1 2 8-7 7Z" />
          <path d="M-7 7C-2 2 2 0 6-2" />
        </g>
      )
    case 'phone':
      return (
        <g {...line}>
          <rect x="-5" y="-8" width="10" height="16" rx="2" />
          <path d="M-1 5H1" />
        </g>
      )
    case 'mail':
      return (
        <g {...line}>
          <rect x="-9" y="-6" width="18" height="12" rx="1.5" />
          <path d="M-9-6L0 1L9-6" />
        </g>
      )
    case 'briefcase':
      return (
        <g {...line}>
          <rect x="-8" y="-4" width="16" height="11" rx="2" />
          <path d="M-3-4V-6C-3-7-2-8 0-8C2-8 3-7 3-6V-4" />
          <path d="M-8 1H8" />
        </g>
      )
    case 'chart':
      return (
        <g {...line}>
          <path d="M-8 8V-2H-4V8M-1 8V-7H3V8M6 8V2H9V8" />
        </g>
      )
    case 'target':
      return (
        <g {...line}>
          <circle r="8" />
          <circle r="4.8" />
          <circle r="1.6" fill={color} stroke="none" />
        </g>
      )
    case 'check':
      return (
        <g {...line}>
          <circle r="8" />
          <path d="M-4 0L-1 3L5-4" />
        </g>
      )
    case 'megaphone':
      return (
        <g {...line}>
          <path d="M-7-3H-4L4-8V8L-4 3H-7Z" />
          <path d="M-4 3V7H-1V4" />
          <path d="M7 0H9" />
        </g>
      )
    case 'pencil':
      return (
        <g {...line}>
          <path d="M-7 7L-5 2L5-8L8-5L-2 5Z" />
          <path d="M-7 7L-2 5" />
        </g>
      )
    case 'trophy':
      return (
        <g {...line}>
          <path d="M-5-8H5V-3C5 2 2 4 0 4C-2 4-5 2-5-3Z" />
          <path d="M-5-5H-8C-8 0-6 2-3 2M5-5H8C8 0 6 2 3 2" />
          <path d="M0 4V8M-4 8H4" />
        </g>
      )
  }
}

const TOPIC_LABELS_VI: Record<string, string> = {
  Greetings: 'Chào hỏi',
  Introductions: 'Giới thiệu',
  Numbers: 'Số đếm',
  Family: 'Gia đình',
  Food: 'Ăn uống',
  'Time & Dates': 'Thời gian',
  Shopping: 'Mua sắm',
  'Daily Activities': 'Hằng ngày',
  Transportation: 'Giao thông',
  Hobbies: 'Sở thích',
  Health: 'Sức khỏe',
  Travel: 'Du lịch',
  School: 'Trường học',
  'Job Interview': 'Phỏng vấn',
  Technology: 'Công nghệ',
  Environment: 'Môi trường',
  'Telephone Calls': 'Điện thoại',
  Meetings: 'Cuộc họp',
  Emails: 'Viết Email',
  'At the Workplace': 'Công sở',
  Negotiation: 'Đàm phán',
  Presentations: 'Thuyết trình',
  'Sharing Opinions': 'Quan điểm',
  Storytelling: 'Kể chuyện',
  'Plans and Goals': 'Mục tiêu',
  Discussion: 'Tranh luận',
  'Everyday Review': 'Ôn nâng cao',
  'Media & Society': 'Truyền thông',
  Idioms: 'Thành ngữ',
  Academic: 'Học thuật',
  Grammar: 'Ngữ pháp',
  Rhetoric: 'Hùng biện',
  Masterclass: 'Tinh hoa',
  Literature: 'Văn học',
  'Colors & Animals': 'Màu & Con vật',
  'Home & Classroom': 'Nhà & Lớp học',
  'Basic Actions & Can': 'Động từ Can',
  'Weather & Clothes': 'Thời tiết',
  'Places & Directions': 'Hỏi đường',
  'Past Stories': 'Quá khứ đơn',
  'Life Experiences': 'Trải nghiệm',
  'Future Plans': 'Tương lai',
  'Sports & Advice': 'Thể thao',
  'Passive & Reporting': 'Câu bị động',
  'Imaginary Worlds': 'Điều kiện',
  'Relative Clauses': 'Mệnh đề QH',
  'Inversion & Emphasis': 'Đảo ngữ',
  'Science & Innovation': 'Khoa học',
  'Critical Reading': 'Đọc suy luận',
  'Nuance & Precision': 'Sắc thái từ',
  'Idiomatic Syntax': 'Cú pháp',
  'Proficiency Synthesis': 'Tổng hợp',
}

function markerCaptionText(node: MapNode, isNew: boolean, lang: RoadmapLang): string {
  const raw = lang === 'en'
    ? (node.lesson.topic || node.lesson.title)
    : (TOPIC_LABELS_VI[node.lesson.topic] ?? node.lesson.title.split(/[&(–-]/)[0].trim())
  const base = raw.length > 16 ? `${raw.slice(0, 15).trimEnd()}…` : raw
  return isNew ? `${base}${lang === 'en' ? ' · NEW' : ' · MỚI'}` : base
}

function LessonMarker({
  node,
  isSelected,
  isUnderFog = false,
  onSelect,
  label,
  lang,
}: {
  node: MapNode
  isSelected: boolean
  isUnderFog?: boolean
  onSelect?: (lesson: RoadmapLesson) => void
  label: string
  lang: RoadmapLang
}) {
  const isDone = node.lesson.status === 'done'
  const isCurrent = node.lesson.status === 'current'
  const isNew = node.lesson.status === 'new'
  const markerX = node.x + node.side * 82
  const roadEdgeX = node.x + node.side * 27
  const markerEdgeX = markerX - node.side * 27
  const palette = STAGE_VISUALS[node.stage.theme]
  const fill = isDone
    ? node.stage.accent
    : isCurrent
      ? '#FFD563'
      : isNew
        ? '#FFFFFF'
        : '#DDE5EC'
  const iconInk = isNew ? palette.ink : readableInk(fill)
  const outline = isCurrent ? '#996510' : isNew || isDone ? palette.ink : '#62758A'

  function handleKeyDown(event: KeyboardEvent<SVGGElement>) {
    if (!onSelect) return
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    onSelect(node.lesson)
  }

  return (
    <g
      className={`roadmap-marker roadmap-marker-${node.lesson.status}${isSelected ? ' is-selected' : ''}${isUnderFog ? ' is-under-fog' : ''}`}
      transform={`translate(0 ${node.y})`}
      data-lesson-id={node.lesson.id}
      data-buddy-target={`lesson:${node.lesson.id}`}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      aria-label={label}
      aria-pressed={onSelect ? isSelected : undefined}
      onClick={onSelect ? () => onSelect(node.lesson) : undefined}
      onKeyDown={onSelect ? handleKeyDown : undefined}
      style={{ color: node.stage.accent }}
    >
      <path
        d={`M${roadEdgeX} 0H${markerEdgeX}`}
        fill="none"
        stroke={outline}
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      <circle className="roadmap-marker-hit" cx={markerX} r="39" fill="transparent" />
      {isCurrent && <circle className="roadmap-marker-pulse" cx={markerX} r="36" stroke={outline} />}
      <circle className="roadmap-marker-halo" cx={markerX} r="35" />
      <circle cx={markerX} cy="4" r="27" fill={outline} opacity=".25" />
      <circle
        cx={markerX}
        r="27"
        fill={fill}
        stroke={outline}
        strokeWidth="2.5"
        strokeDasharray={isNew ? '6 4' : undefined}
      />
      <circle cx={markerX} r="23" fill="none" stroke="#FFFFFF" strokeOpacity=".36" />
      <g transform={`translate(${markerX} 0) scale(1.16)`} aria-hidden="true">
        <MarkerIcon name={resolveMarkerIcon(node.lesson.topic, node.lesson.title)} color={iconInk} />
      </g>
      <g transform={`translate(${markerX} 33)`}>
        <g className="roadmap-marker-caption">
          {(() => {
            const caption = markerCaptionText(node, isNew, lang)
            const pillW = Math.max(72, Math.min(168, Math.round(caption.length * 7.1 + 22)))
            return (
              <>
                <rect
                  x={-pillW / 2}
                  width={pillW}
                  height="20"
                  rx="10"
                  fill={isNew ? '#FFF0B8' : '#FFFFFF'}
                  fillOpacity=".95"
                  stroke={outline}
                  strokeOpacity=".62"
                />
                <text
                  y="13.5"
                  textAnchor="middle"
                  fill={palette.ink}
                  fontSize="11.5"
                  fontWeight="800"
                >
                  {caption}
                </text>
              </>
            )
          })()}
        </g>
      </g>
    </g>
  )
}

function fallbackMarkerLabel(lesson: RoadmapLesson, lang: RoadmapLang): string {
  const stageNumber = lesson.stageIndex + 1
  const lessonNumber = lesson.lessonIndex + 1
  const suffix =
    lesson.status === 'locked'
      ? (lang === 'en' ? ', locked' : ', đang khóa')
      : lesson.status === 'new'
        ? (lang === 'en' ? ', new lesson' : ', bài mới')
        : ''
  if (lang === 'en') {
    return `Stage ${stageNumber}, lesson ${lessonNumber}: ${lesson.title}${suffix}`
  }
  return `Chặng ${stageNumber}, bài ${lessonNumber}: ${lesson.title}${suffix}`
}

function normalizeAngle(value: number): number {
  let angle = value
  while (angle > 180) angle -= 360
  while (angle < -180) angle += 360
  return angle
}

export const RouteMapCard = memo(function RouteMapCard({
  stages,
  selectedLessonId,
  selectedGateStageId = null,
  onSelect,
  onSelectStageGate,
  lang = 'vi',
  markerLabel,
  className,
  fullBleed = false,
  carKey,
  carStyle,
  visibleStageIndex,
}: RouteMapCardProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const clipId = `roadmap-clip-${uid}`
  const roadShadowId = `roadmap-road-shadow-${uid}`
  const carGlowId = `roadmap-car-glow-${uid}`
  const fogLightId = `roadmap-fog-light-${uid}`
  const fogDenseId = `roadmap-fog-dense-${uid}`
  const fogWispId = `roadmap-fog-wisp-${uid}`
  const titleId = `roadmap-title-${uid}`
  const descriptionId = `roadmap-description-${uid}`

  const geometry = useMemo(() => buildRoadmapGeometry(stages), [stages])
  const nodes = useMemo(() => buildMapNodes(stages, geometry), [stages, geometry])
  const height = geometry.height
  const roadPath = useMemo(() => buildRoadPath(nodes, geometry), [nodes, geometry])

  const currentNode = nodes.find((node) => node.lesson.status === 'current')
    ?? [...nodes].reverse().find((node) => node.lesson.status === 'done')
    ?? nodes[0]
  const selectedNode = nodes.find((node) => node.lesson.id === selectedLessonId) ?? currentNode

  // Classic Stage-End Barrier + Post-Barrier Fog of War:
  // - All 9 lessons of the current unlocked stage + its Stage Gate Barrier at the end
  //   are completely clear and visible.
  // - Rolling mist begins immediately AFTER the active stage's barrier, hiding locked
  //   future stages cleanly until unlocked (lazy-mounted on demand by StudyView).
  const fog = useMemo(() => {
    let currentIndex = stages.findIndex((stage) => (
      stage.lessons.some((lesson) => lesson.status === 'current')
    ))
    if (currentIndex < 0) {
      currentIndex = stages.findIndex((stage) => (
        stage.stageStatus !== 'locked' && stage.stageStatus !== 'completed'
      ))
    }
    if (currentIndex < 0) return null

    const untouchedIndex = stages.findIndex((stage, index) => (
      index > currentIndex
      && (stage.stageStatus === 'locked' || stage.lessons.every((lesson) => lesson.status === 'locked'))
    ))

    if (untouchedIndex < 0) return null

    const firstLockedBand = stageBand(geometry, untouchedIndex)
    const denseStart = firstLockedBand.top + 8

    const wisps: Array<{ key: string; cx: number; cy: number; rx: number; ry: number; delay: string }> = [
      { key: 'horizon-0', cx: 110, cy: denseStart + 28, rx: 210, ry: 52, delay: '0s' },
      { key: 'horizon-1', cx: 360, cy: denseStart + 20, rx: 240, ry: 56, delay: '1.2s' },
      { key: 'horizon-2', cx: 610, cy: denseStart + 26, rx: 250, ry: 54, delay: '2.4s' },
      { key: 'horizon-3', cx: 860, cy: denseStart + 20, rx: 240, ry: 56, delay: '0.8s' },
      { key: 'horizon-4', cx: 1050, cy: denseStart + 30, rx: 210, ry: 50, delay: '1.8s' },
    ]

    let row = 0
    for (let y = denseStart + 72; y < height + 40; y += 165) {
      const alt = row % 2 === 0
      wisps.push(
        {
          key: `fog-l-${row}`,
          cx: alt ? 210 : 340,
          cy: y,
          rx: 380,
          ry: 95,
          delay: `${((row * 1.7) % 9).toFixed(1)}s`,
        },
        {
          key: `fog-r-${row}`,
          cx: alt ? 880 : 760,
          cy: y + 72,
          rx: 390,
          ry: 102,
          delay: `${((row * 2.1 + 1.1) % 9).toFixed(1)}s`,
        },
        {
          key: `fog-c-${row}`,
          cx: 560,
          cy: y + 32,
          rx: 340,
          ry: 86,
          delay: `${((row * 1.3 + 0.6) % 9).toFixed(1)}s`,
        },
      )
      row += 1
    }

    const sceneState = stages.map((_stage, index) => (
      index >= untouchedIndex ? 'is-foggy' : ''
    ))

    return {
      untouchedIndex,
      denseStart,
      wisps,
      sceneState,
    }
  }, [stages, geometry, height])

  // If the learner cleared mastery or finished every lesson in their active stage and is
  // ready for its Stage Gate Test, drive the car up and park right in front of the barrier.
  const waitingGateStageIndex = useMemo(() => {
    const masteryReadyIdx = stages.findIndex(
      (stage) =>
        stage.stageStatus !== 'locked'
        && stage.stageStatus !== 'completed'
        && stage.stageTest
        && !stage.stageTest.passed
        && (Boolean(stage.stageMastery?.gate_ready) || (stage.totalCount > 0 && stage.completedCount >= stage.totalCount)),
    )
    if (masteryReadyIdx >= 0) return masteryReadyIdx
    const hasCurrent = nodes.some((node) => node.lesson.status === 'current')
    if (hasCurrent) return -1
    return -1
  }, [nodes, stages])

  const waitingGateY = waitingGateStageIndex >= 0
    ? stageBand(geometry, waitingGateStageIndex).top + stageBand(geometry, waitingGateStageIndex).height - 14
    : null

  const currentLength = currentNode ? roadPath.nodeLengths[currentNode.lesson.id] ?? 0 : 0
  const progressLength = waitingGateY !== null && currentNode
    ? Math.max(0, currentLength + Math.max(0, waitingGateY - currentNode.y) - 52)
    : Math.max(0, currentLength - CAR_STOP_GAP)

  const roadRef = useRef<SVGPathElement | null>(null)
  const carRef = useRef<SVGGElement | null>(null)
  const carLengthRef = useRef<number>(0)
  const carAnimationRef = useRef<number | null>(null)
  const hasPositionedCar = useRef(false)

  useLayoutEffect(() => {
    const road = roadRef.current
    const car = carRef.current
    if (!road || !car || !currentNode) return
    const roadEl = road
    const carEl = car

    const totalLength = roadEl.getTotalLength()
    let targetLength = Math.min(
      totalLength,
      Math.max(0, (roadPath.nodeLengths[currentNode.lesson.id] ?? 0) - CAR_STOP_GAP),
    )

    if (waitingGateY !== null) {
      // Binary-search the exact SVG path length where y reaches (waitingGateY - 56) so the car nose stops cleanly before the barrier.
      const stopY = waitingGateY - 56
      let lo = 0
      let hi = totalLength
      for (let i = 0; i < 18; i += 1) {
        const mid = (lo + hi) / 2
        if (roadEl.getPointAtLength(mid).y < stopY) lo = mid
        else hi = mid
      }
      targetLength = Math.min(totalLength, Math.max(0, (lo + hi) / 2))
    }

    function tangentAt(length: number): number {
      const before = roadEl.getPointAtLength(Math.max(0, length - 8))
      const after = roadEl.getPointAtLength(Math.min(totalLength, length + 8))
      return Math.atan2(after.y - before.y, after.x - before.x) * 180 / Math.PI
    }

    function pose(length: number, moving: boolean) {
      const clamped = Math.min(totalLength, Math.max(0, length))
      carLengthRef.current = clamped
      const point = roadEl.getPointAtLength(clamped)
      const angle = tangentAt(clamped) + 90
      let lean = 0
      if (moving) {
        const ahead = tangentAt(clamped + 28)
        const behind = tangentAt(clamped - 28)
        lean = Math.max(-7, Math.min(7, normalizeAngle(ahead - behind) * 0.22))
      }
      carEl.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${angle + lean})`)
    }

    if (!hasPositionedCar.current) {
      carLengthRef.current = targetLength
      pose(targetLength, false)
      hasPositionedCar.current = true
      return
    }

    const from = carLengthRef.current
    const distance = Math.abs(targetLength - from)
    if (distance < 0.6) {
      carLengthRef.current = targetLength
      pose(targetLength, false)
      return
    }

    const duration = Math.min(2600, 950 + distance * 1.25)
    const startedAt = performance.now()
    carEl.classList.add('is-moving')
    if (carAnimationRef.current !== null) cancelAnimationFrame(carAnimationRef.current)

    function frame(now: number) {
      const progress = Math.min(1, (now - startedAt) / duration)
      const eased = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - ((-2 * progress + 2) ** 3) / 2
      pose(from + (targetLength - from) * eased, true)

      if (progress < 1) {
        carAnimationRef.current = requestAnimationFrame(frame)
      } else {
        pose(targetLength, false)
        carLengthRef.current = targetLength
        carEl.classList.remove('is-moving')
        carAnimationRef.current = null
      }
    }

    carAnimationRef.current = requestAnimationFrame(frame)

    return () => {
      if (carAnimationRef.current !== null) cancelAnimationFrame(carAnimationRef.current)
      carAnimationRef.current = null
      carEl.classList.remove('is-moving')
    }
  }, [roadPath, currentNode, waitingGateY])

  const copy = lang === 'en'
    ? {
        title: 'Engorace English learning roadmap',
        description: 'Your stages and lessons. The yellow car marks the current lesson; a dashed pin with a NEW badge is a lesson added behind you that you can still study.',
      }
    : {
        title: 'Bản đồ lộ trình học tiếng Anh Engorace',
        description: 'Các chặng và bài học của bạn. Xe vàng đánh dấu bài đang học; ghim viền nét đứt có nhãn MỚI là bài mới thêm phía sau mà bạn vẫn có thể học.',
      }

  const getMarkerLabel = (lesson: RoadmapLesson) => (
    markerLabel ? markerLabel(lesson) : fallbackMarkerLabel(lesson, lang)
  )

  return (
    <div className={`roadmap-card${className ? ` ${className}` : ''}`}>
      <svg
        className="roadmap-map"
        viewBox={`0 0 ${ROADMAP_LAYOUT.width} ${height}`}
        role="group"
        aria-label={copy.title}
        aria-describedby={descriptionId}
      >
        <title id={titleId}>{copy.title}</title>
        <desc id={descriptionId}>{copy.description}</desc>
        <defs>
          <clipPath id={clipId}>
            <rect width={ROADMAP_LAYOUT.width} height={height} rx={fullBleed ? 0 : 20} />
          </clipPath>
          <filter id={roadShadowId} filterUnits="userSpaceOnUse" x="0" y="0" width={ROADMAP_LAYOUT.width} height={height}>
            <feDropShadow dx="0" dy="7" stdDeviation="6" floodColor="#526779" floodOpacity=".18" />
          </filter>
          <radialGradient id={carGlowId}>
            <stop offset="0" stopColor="#F2B544" stopOpacity=".42" />
            <stop offset=".55" stopColor="#F2B544" stopOpacity=".18" />
            <stop offset="1" stopColor="#F2B544" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={fogLightId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#EDF5FB" stopOpacity="0" />
            <stop offset="1" stopColor="#E1EEF7" stopOpacity=".75" />
          </linearGradient>
          <linearGradient id={fogDenseId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#F2F8FC" stopOpacity="0" />
            <stop offset=".06" stopColor="#EBF4FA" stopOpacity=".82" />
            <stop offset=".18" stopColor="#E1EEF8" stopOpacity=".91" />
            <stop offset=".6" stopColor="#D9E8F4" stopOpacity=".94" />
            <stop offset="1" stopColor="#D1E3F1" stopOpacity=".96" />
          </linearGradient>
          <radialGradient id={fogWispId}>
            <stop offset="0" stopColor="#FFFFFF" stopOpacity=".92" />
            <stop offset=".5" stopColor="#E6F1F9" stopOpacity=".58" />
            <stop offset="1" stopColor="#D6E8F5" stopOpacity="0" />
          </radialGradient>
        </defs>

        <g clipPath={`url(#${clipId})`}>
          <rect width={ROADMAP_LAYOUT.width} height={height} fill="#EDF7FA" />

          {stages.map((stage, stageIndex) => {
            const sceneState = fog?.sceneState[stageIndex] ?? ''
            const band = stageBand(geometry, stageIndex)
            const sceneHeight = stageIndex === stages.length - 1 ? height - band.top : band.height
            const mountScene = visibleStageIndex === undefined
              || Math.abs(stageIndex - visibleStageIndex) <= 1
            return (
              <g key={stage.id}>
                <rect x="0" y={band.top} width={ROADMAP_LAYOUT.width} height={sceneHeight} fill={STAGE_VISUALS[stage.theme].bg} />
                {mountScene && (
                  <g className={`roadmap-stage-scene${sceneState ? ` ${sceneState}` : ''}`}>
                    <StageScene id={`${uid}-scene-${stageIndex}`} theme={stage.theme} y={band.top} height={sceneHeight} />
                  </g>
                )}
              </g>
            )
          })}

          {stages.slice(1).map((stage, index) => {
            const mountTransition = visibleStageIndex === undefined
              || Math.abs(index + 1 - visibleStageIndex) <= 1
              || Math.abs(index - visibleStageIndex) <= 1
            if (!mountTransition) return null
            return (
              <StageTransition
                key={stage.id}
                id={`${uid}-transition-${index}`}
                y={stageBand(geometry, index + 1).top}
                from={stages[index].theme}
                to={stage.theme}
              />
            )
          })}

          <g filter={`url(#${roadShadowId})`}>
            <path d={roadPath.d} fill="none" stroke="#A9B6C3" strokeWidth="58" strokeLinecap="butt" />
            <path ref={roadRef} d={roadPath.d} fill="none" stroke="#C7D1DC" strokeWidth="52" strokeLinecap="butt" />
            <g>
              <path
                d={roadPath.d}
                fill="none"
                stroke="#1FB6E8"
                strokeWidth="58"
                strokeLinecap="butt"
                strokeDasharray={`${progressLength} 99999`}
              />
              <path
                d={roadPath.d}
                fill="none"
                stroke="#5FD8FF"
                strokeWidth="52"
                strokeLinecap="butt"
                strokeDasharray={`${progressLength} 99999`}
              />
            </g>
            <path
              d={roadPath.d}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="16 20"
            />
          </g>

          {nodes[0] && (
            <g
              className="roadmap-start-line"
              transform={`translate(${nodes[0].x}, ${ROADMAP_LAYOUT.topPad + 8})`}
              aria-hidden="true"
            >
              <rect x="-29" y="-2" width="58" height="18" rx="3" fill="#14203A" />
              {[0, 1].map((row) =>
                [0, 1, 2, 3, 4, 5].map((col) => (
                  <rect
                    key={`${row}-${col}`}
                    x={-26 + col * 8.66}
                    y={row * 7}
                    width="8.67"
                    height="7"
                    fill={(row + col) % 2 === 0 ? '#FFFFFF' : '#14203A'}
                  />
                )),
              )}
            </g>
          )}

          {nodes.map((node) => {
            const isUnderFog = fog !== null && node.stageIndex >= fog.untouchedIndex
            // Completely hide future fogged stage nodes so nothing peeks through under the mist
            if (isUnderFog && node.lesson.status === 'locked') return null
            return (
              <LessonMarker
                key={node.lesson.id}
                node={node}
                isSelected={
                  node.lesson.id === selectedNode?.lesson.id
                  && selectedGateStageId === null
                }
                isUnderFog={isUnderFog}
                onSelect={onSelect}
                label={getMarkerLabel(node.lesson)}
                lang={lang}
              />
            )
          })}

          {stages.map((stage, stageIndex) => {
            if (!stage.stageTest) return null
            if (fog && stageIndex >= fog.untouchedIndex) return null
            const band = stageBand(geometry, stageIndex)
            const gateY = band.top + band.height - 14
            const stageNodes = nodes.filter((n) => n.stageIndex === stageIndex)
            const lastNode = stageNodes[stageNodes.length - 1]
            const nextNode = nodes.find((n) => n.stageIndex === stageIndex + 1)

            // Evaluate the exact road cubic Bezier center X at gateY
            let gateX = lastNode ? lastNode.x : 560
            if (lastNode && nextNode && gateY > lastNode.y && gateY < nextNode.y) {
              const y0 = lastNode.y
              const y3 = nextNode.y
              const midY = (y0 + y3) / 2
              const x0 = lastNode.x
              const x3 = nextNode.x
              let lo = 0
              let hi = 1
              for (let i = 0; i < 16; i += 1) {
                const t = (lo + hi) / 2
                const mt = 1 - t
                const yAtT = mt * mt * mt * y0 + 3 * mt * mt * t * midY + 3 * mt * t * t * midY + t * t * t * y3
                if (yAtT < gateY) lo = t
                else hi = t
              }
              const t = (lo + hi) / 2
              const mt = 1 - t
              gateX = mt * mt * mt * x0 + 3 * mt * mt * t * x0 + 3 * mt * t * t * x3 + t * t * t * x3
            }

            const test = stage.stageTest
            const isSelected = selectedGateStageId === stage.id
            const isLocked = stage.stageStatus === 'locked'
            const isPassed = test.passed || stage.stageStatus === 'completed'
            const isCooldown = !isLocked && !isPassed && test.cooldown_remaining_seconds > 0
            const isReady = !isLocked && !isPassed && test.eligible

            const stripeColor = isReady
              ? '#FFD23F'
              : isCooldown
                ? '#FF5A5F'
                : isLocked
                  ? '#9DB2CF'
                  : '#FF5A5F'
            const stripeAlt = isReady ? '#14203A' : '#FFFFFF'
            const lampColor = isPassed
              ? '#38C98A'
              : isReady
                ? '#FFD23F'
                : isCooldown
                  ? '#FF5A5F'
                  : isLocked
                    ? '#9DB2CF'
                    : '#FF8A5C'
            const barClipId = `${uid}-gate-bar-${stage.id}`

            return (
              <g
                key={`gate-${stage.id}`}
                className={`roadmap-gate-marker${isSelected ? ' is-selected' : ''}`}
                data-gate-stage-id={stage.id}
                transform={`translate(${gateX.toFixed(1)}, ${gateY})`}
                role="button"
                tabIndex={0}
                aria-label={`${test.title} (${isPassed ? 'Đã mở' : isReady ? 'Sẵn sàng thi' : 'Đang chặn'})`}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectStageGate?.(stage)}
                onKeyDown={(e: KeyboardEvent<SVGGElement>) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onSelectStageGate?.(stage)
                  }
                }}
              >
                <defs>
                  <clipPath id={barClipId}>
                    <rect x="-42" y="-6" width="84" height="12" rx="5" />
                  </clipPath>
                </defs>

                {/* Invisible generous click hit-area across the road */}
                <rect
                  className="roadmap-gate-hit"
                  x="-58"
                  y="-24"
                  width="116"
                  height="44"
                  rx="14"
                  fill="transparent"
                />

                {/* Selection ring */}
                {isSelected && (
                  <rect
                    x="-60"
                    y="-22"
                    width="120"
                    height="42"
                    rx="14"
                    fill="none"
                    stroke="#14203A"
                    strokeWidth="2.5"
                    strokeDasharray="5 4"
                  />
                )}

                {/* Barrier arm: smoothly pivots open around the left hinge post (-44, 0) when passed */}
                <g className={`roadmap-gate-arm${isPassed ? ' is-open' : ''}`}>
                  <g clipPath={`url(#${barClipId})`}>
                    <rect x="-42" y="-6" width="84" height="12" fill={stripeAlt} />
                    {[-40, -24, -8, 8, 24, 40].map((sx) => (
                      <polygon
                        key={sx}
                        points={`${sx},-6 ${sx + 9},-6 ${sx + 3},6 ${sx - 6},6`}
                        fill={isPassed ? '#38C98A' : stripeColor}
                      />
                    ))}
                  </g>
                  <rect x="-42" y="-6" width="84" height="12" rx="5" fill="none" stroke="#14203A" strokeWidth="2.4" />
                </g>

                {/* Left barrier post (hinge side — cleanly outside left road curb) */}
                <g transform="translate(-44, 0)">
                  <rect x="-7" y="-12" width="14" height="24" rx="4" fill="#EEF5FB" stroke="#14203A" strokeWidth="2.4" />
                  <rect x="-9" y="8" width="18" height="6" rx="2.5" fill="#4A5B78" stroke="#14203A" strokeWidth="2.2" />
                  <circle cx="0" cy="-14" r="5" fill={lampColor} stroke="#14203A" strokeWidth="2.2" />
                  <circle cx="0" cy="0" r="3" fill="#14203A" />
                </g>

                {/* Right barrier post (latch side — cleanly outside right road curb) */}
                <g transform="translate(44, 0)">
                  <rect x="-7" y="-12" width="14" height="24" rx="4" fill="#EEF5FB" stroke="#14203A" strokeWidth="2.4" />
                  <rect x="-9" y="8" width="18" height="6" rx="2.5" fill="#4A5B78" stroke="#14203A" strokeWidth="2.2" />
                  <circle cx="0" cy="-14" r="5" fill={lampColor} stroke="#14203A" strokeWidth="2.2" />
                </g>

                {/* Center status medallion on the barrier (fades out smoothly as bar raises) */}
                <g className={`roadmap-gate-medallion${isPassed ? ' is-open' : ''}`}>
                  <circle r="13" fill={lampColor} stroke="#14203A" strokeWidth="2.5" />
                  {isReady ? (
                    <path
                      d="M-4 -4H4V0C4 2.5 2.2 4 0 4C-2.2 4 -4 2.5 -4 0Z M0 4V7 M-3 7H3"
                      fill="none"
                      stroke="#14203A"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : isCooldown ? (
                    <g fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle r="5.5" />
                      <path d="M0 -3V0L2.2 1.5" />
                    </g>
                  ) : (
                    <g fill="none" stroke="#14203A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="-4.5" y="-1" width="9" height="6.5" rx="1.5" />
                      <path d="M-2.5 -1V-3.2A2.5 2.5 0 0 1 2.5 -3.2V-1" />
                    </g>
                  )}
                </g>

                {isPassed && (
                  <g transform="translate(44, -14)">
                    <path d="M-2.2 0L-0.6 1.8L2.6 -1.8" fill="none" stroke="#14203A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                )}
              </g>
            )
          })}

          {fog && (
            <g className="roadmap-fog" pointerEvents="none" aria-hidden="true">
              {/* Seamless dense Fog of War blanket covering all locked future stages */}
              <rect
                x="0"
                y={fog.denseStart}
                width={ROADMAP_LAYOUT.width}
                height={height - fog.denseStart}
                fill={`url(#${fogDenseId})`}
              />
              {/* Billowing drifting cloud banks across the fogged road ahead */}
              {fog.wisps.map((wisp) => (
                <ellipse
                  key={wisp.key}
                  className="roadmap-fog-wisp"
                  cx={wisp.cx}
                  cy={wisp.cy}
                  rx={wisp.rx}
                  ry={wisp.ry}
                  fill={`url(#${fogWispId})`}
                  style={{ animationDelay: wisp.delay }}
                />
              ))}
            </g>
          )}

          {currentNode && (
            <g
              ref={carRef}
              className="roadmap-car"
              aria-hidden="true"
            >
              <CarArt glowId={carGlowId} visualKey={carKey} style={carStyle} />
            </g>
          )}
        </g>
        {!fullBleed && (
          <rect x="1" y="1" width={ROADMAP_LAYOUT.width - 2} height={height - 2} rx="19" fill="none" stroke="var(--line-strong)" strokeWidth="2" />
        )}
      </svg>
    </div>
  )
})
