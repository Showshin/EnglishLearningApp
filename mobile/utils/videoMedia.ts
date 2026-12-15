import type { VideoLessonSummary } from '@/services/video';

export function youtubeId(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.replace(/^(?:www|m)\./, '');
    const [, route, pathId] = url.pathname.split('/');
    let id: string | null | undefined;
    if (host === 'youtu.be') id = route;
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (route === 'watch') id = url.searchParams.get('v');
      else if (route === 'embed' || route === 'shorts' || route === 'live') id = pathId;
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function videoMediaUrl(value: string | null, apiUrl: string): string | null {
  const address = value?.trim();
  if (!address || /^(?!https?:)[a-z][a-z\d+.-]*:/i.test(address)) return null;
  try {
    const api = new URL(apiUrl);
    const url = new URL(address.startsWith('//') ? api.protocol + address : address, api.origin);
    return url.hostname && (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : null;
  } catch {
    return null;
  }
}

export function videoThumbnailUrls(
  video: Pick<VideoLessonSummary, 'provider' | 'video_url' | 'thumbnail_url'>,
  apiUrl: string,
): string[] {
  const stored = videoMediaUrl(video.thumbnail_url, apiUrl);
  const id = video.provider === 'youtube' ? youtubeId(video.video_url) : null;
  if (!id) return stored ? [stored] : [];

  const standard = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  const fallback = `https://img.youtube.com/vi/${id}/hqdefault.jpg`;
  // Prefer the widely supported JPEG when YouTube import stored a max-res WebP.
  const candidates = stored?.startsWith(`https://i.ytimg.com/vi_webp/${id}/`)
    ? [standard, stored, fallback]
    : [stored, standard, fallback];
  return [...new Set(candidates.filter((url): url is string => url !== null))];
}
