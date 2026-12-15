import { arenaPlates, studyCss, studyScenery, studyScript } from './study-document';
import { translateCss, translateScript } from './translate-document';
import { rankingCss, rankingScript } from './ranking-document';
import { garaCss, garaScript } from './gara-document';
import { profileCss, profileScript } from './profile-document';
import { garaPlateStyles } from './gara-art';
import type { StudyRuntime } from './runtime';
import Colors, { tabHeaderLayout } from '../constants/Colors';

const layout = `
  *, *::before, *::after { box-sizing: border-box; }
  body { margin: 0; }
  button, input, textarea { font: inherit; }
  button { cursor: pointer; }
  button:disabled { cursor: default; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
  .app-shell.embedded-learning { display: block; padding-bottom: 0; }
  .embedded-learning .app-main { width: 100%; height: 100%; }
  .embedded-learning .learning-page-map { margin-inline: auto; }
  .embedded-learning .roadmap-stop-card [disabled] { cursor: default; }
  html:has(.app-shell .mobile-tab-page) { scrollbar-gutter: auto; }
  body:has(.mobile-tab-header) {
    --font-sans: "Be Vietnam Pro", system-ui, "Segoe UI", sans-serif;
    font-family: var(--font-sans);
  }
  .embedded-learning :is(.mobile-tab-page, .learning-page-map) {
    --learning-inline-padding: ${tabHeaderLayout.paddingHorizontal}px;
    padding: 0 var(--learning-inline-padding) 28px;
    max-width: none;
  }
  .embedded-learning .mobile-tab-header {
    position: sticky;
    top: 0;
    z-index: 15;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: ${tabHeaderLayout.minHeight}px;
    margin-inline: calc(-1 * var(--learning-inline-padding));
    padding: 8px var(--learning-inline-padding);
    border-bottom: 1px solid var(--mobile-header-border);
    background: var(--mobile-header-surface);
    color: var(--mobile-header-ink);
  }
  :root {
    --mobile-header-surface: ${Colors.light.cardBackground};
    --mobile-header-ink: ${Colors.light.text};
    --mobile-header-border: ${Colors.light.tabHeaderBorder};
    --mobile-header-control: ${Colors.light.tabHeaderControl};
    --mobile-coin-ink: #936016;
  }
  :root[data-theme='dark'] {
    --mobile-header-surface: ${Colors.dark.cardBackground};
    --mobile-header-ink: ${Colors.dark.text};
    --mobile-header-border: ${Colors.dark.tabHeaderBorder};
    --mobile-header-control: ${Colors.dark.tabHeaderControl};
    --mobile-coin-ink: #FFD563;
  }
  .embedded-learning .mobile-tab-title {
    min-width: 0; margin: 0;
    color: inherit; font: 800 ${tabHeaderLayout.titleSize}px/1.2 var(--font-sans); letter-spacing: -.7px;
  }
  .mobile-tab-actions, .mobile-header-stat {
    display: flex; align-items: center; white-space: nowrap; font-variant-numeric: tabular-nums;
  }
  .mobile-tab-actions { flex: none; padding: 4px; border-radius: ${tabHeaderLayout.radius}px; background: var(--mobile-header-control); }
  .mobile-header-stat { min-height: 28px; gap: 5px; padding-inline: 8px; font-size: 13px; font-weight: 750; }
  .mobile-tab-actions > :last-child:not(:first-child) { border-inline-start: 1px solid var(--mobile-header-border); }
  .mobile-header-stat > svg { flex: none; color: #D36A30; }
  .mobile-coins > svg { color: var(--mobile-coin-ink); }
  .mobile-tab-page > .tab-view-container { animation: none; }
  .mobile-tab-page > .gara-v2 { gap: 16px; }
  .mobile-tab-page > .rank-view { padding-top: 12px; }
  .embedded-profile > .profile-view { padding-top: 16px; }
  .embedded-profile .profile-hero .profile-numbers {
    gap: 0; margin-inline: clamp(12px, 4cqi, 24px); padding: 12px 0 15px;
    border-top: 1px solid var(--mobile-header-border);
  }
  .embedded-profile .profile-hero .profile-numbers > li {
    display: grid; justify-items: center; align-content: start; gap: 5px; padding: 0 4px;
    text-align: center; border: 0; border-radius: 0; box-shadow: none;
  }
  .embedded-profile .profile-hero .profile-numbers > li + li { border-inline-start: 1px solid var(--mobile-header-border); }
  .embedded-profile .profile-numbers svg { width: 20px; height: 20px; }
  .embedded-profile .profile-stat-copy strong { font-size: 22px; }
  .embedded-profile .profile-stat-copy small { font-size: 11px; }
  .embedded-profile-settings { position: relative; flex: none; }
  .embedded-profile-settings summary {
    display: grid; place-items: center; min-width: ${tabHeaderLayout.actionSize}px; min-height: ${tabHeaderLayout.actionSize}px;
    border-radius: ${tabHeaderLayout.radius}px; background: var(--mobile-header-control); color: inherit;
    cursor: pointer; list-style: none;
  }
  .embedded-profile-settings summary:focus-visible { outline: 2px solid var(--brand-600); outline-offset: 2px; }
  .embedded-profile-settings summary::-webkit-details-marker { display: none; }
  .embedded-profile-settings > div {
    position: absolute; top: calc(100% + 5px); right: 0; width: 205px; padding: 8px 12px;
    background: var(--paper); color: var(--ink); border: 1px solid var(--line); border-radius: 12px;
  }
  @media (max-width: 1080px) {
    .translate-page .translate-pair { align-self: center; margin-inline: auto; }
  }
  @media (max-width: 960px) {
    .embedded-learning .roadmap-stop-card {
      position: fixed;
      z-index: 10;
      inset: auto 12px max(8px, env(safe-area-inset-bottom));
      width: auto;
      max-width: 380px;
      margin: 0 auto;
    }
  }
`;

const roadmapLayout = `
  .embedded-learning .learning-page-map {
    padding: 0 var(--learning-inline-padding);
  }
  .embedded-learning .learning-page-map .study-map-greeting { display: none; }
  .embedded-learning .tab-view-container { animation: none; }
  .mobile-tab-actions .streak-summary.is-compact { min-height: 28px; padding: 0 8px; color: inherit; background: transparent; }
  .mobile-tab-actions .streak-summary.is-compact .streak-summary-line { gap: 4px; }
  .mobile-tab-actions .streak-summary-line strong { font-size: 13px; }
  .mobile-stage-summary { display: grid; flex: none; gap: 7px; padding: 9px 0 12px; }
  .mobile-stage-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .mobile-stage-heading > div { display: grid; min-width: 0; gap: 4px; }
  .mobile-stage-meta { display: flex; flex-wrap: wrap; gap: 2px 10px; color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .mobile-stage-heading > div > strong { color: var(--ink); font-size: 15px; line-height: 1.25; overflow-wrap: anywhere; }
  .mobile-stage-review {
    display: inline-flex;
    min-height: 44px;
    flex: none;
    align-items: center;
    gap: 5px;
    padding: 0 2px 0 8px;
    border: 0;
    background: transparent;
    color: var(--brand-700);
    font-size: 12px;
    font-weight: 700;
  }
  .mobile-stage-review:focus-visible { outline: 2px solid var(--brand-600); outline-offset: 2px; }
  .mobile-course-progress { height: 4px; overflow: hidden; border-radius: 2px; background: var(--line); }
  .mobile-course-progress > span { display: block; height: 100%; border-radius: inherit; background: var(--brand-600); }
`;
const defaultDocument = { script: escapeScript(studyScript), css: studyCss };
const featureDocuments = {
  translate: { script: escapeScript(translateScript), css: translateCss },
  ranking: { script: escapeScript(rankingScript), css: rankingCss },
  gara: { script: escapeScript(garaScript), css: garaCss },
  profile: { script: escapeScript(profileScript), css: profileCss },
};
const scenery = JSON.stringify(studyScenery);
const plates = JSON.stringify(arenaPlates);

function escapeScript(script: string) {
  return script.replace(/<\/script/gi, '<\\/script');
}

export function buildStudyDocument(config: StudyRuntime, embedScenery: boolean) {
  const settings = JSON.stringify(config).replace(/</g, '\\u003c');
  const images = config.mode === 'roadmap' ? scenery
    : config.mode === 'arena' || config.mode === 'profile' ? plates : '';
  const assets = images && embedScenery ? `window.studyScenery=${images};` : '';
  const { css, script } = featureDocuments[config.mode as keyof typeof featureDocuments] ?? defaultDocument;
  const extraLayout = config.mode === 'roadmap' ? roadmapLayout : '';
  const garaArt = config.mode === 'gara' && embedScenery
    ? `:root{${garaPlateStyles().map(([key, value]) => `${key}:${value};`).join('')}}` : '';
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <style>${css}\n${layout}${extraLayout}${garaArt}</style>
    <script>window.studyRuntime=${settings};${assets}</script>
    <script type="module">${script}</script></head><body><div id="root"></div></body></html>`;
}
