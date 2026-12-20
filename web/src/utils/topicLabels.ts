const TIER_VI: Record<string, { short: string; full: string }> = {
  A1: { short: 'Mức 1 · Khởi đầu', full: 'Mức 1 · Nền tảng Khởi đầu' },
  A2: { short: 'Mức 2 · Cơ bản', full: 'Mức 2 · Giao tiếp Cơ bản' },
  B1: { short: 'Mức 3 · Trung cấp', full: 'Mức 3 · Ứng dụng Đời sống' },
  B2: { short: 'Mức 4 · Thành thạo', full: 'Mức 4 · Giao tiếp Thực tế' },
  C1: { short: 'Mức 5 · Chuyên sâu', full: 'Mức 5 · Lập luận Chuyên sâu' },
  C2: { short: 'Mức 6 · Nâng cao', full: 'Mức 6 · Làm chủ Ngôn ngữ' },
}

const TIER_EN: Record<string, { short: string; full: string }> = {
  A1: { short: 'Tier 1 · Starter', full: 'Tier 1 · Starter Foundations' },
  A2: { short: 'Tier 2 · Basics', full: 'Tier 2 · Everyday Basics' },
  B1: { short: 'Tier 3 · Builder', full: 'Tier 3 · Daily Life Builder' },
  B2: { short: 'Tier 4 · Practical', full: 'Tier 4 · Practical Fluency' },
  C1: { short: 'Tier 5 · Advanced', full: 'Tier 5 · Advanced Expression' },
  C2: { short: 'Tier 6 · Mastery', full: 'Tier 6 · Language Mastery' },
}

export function formatTopicTierShort(level: string | null | undefined, lang: 'vi' | 'en' = 'vi'): string {
  const key = (level ?? 'A1').toUpperCase()
  const dict = lang === 'en' ? TIER_EN : TIER_VI
  return dict[key]?.short ?? (lang === 'en' ? 'Tier 1 · Starter' : 'Mức 1 · Khởi đầu')
}

export function formatTopicTierFull(level: string | null | undefined, lang: 'vi' | 'en' = 'vi'): string {
  const key = (level ?? 'A1').toUpperCase()
  const dict = lang === 'en' ? TIER_EN : TIER_VI
  return dict[key]?.full ?? (lang === 'en' ? 'Tier 1 · Starter Foundations' : 'Mức 1 · Nền tảng Khởi đầu')
}
