/**
 * Video de un producto: enlace de YouTube, Vimeo, TikTok o Instagram. Mismo
 * criterio que el backend (common/product-video.ts). La tienda nunca incrusta
 * la URL que pegó el negocio: arma el reproductor oficial de cada plataforma a
 * partir del id que reconoce aquí.
 */
export type VideoProvider = 'youtube' | 'vimeo' | 'tiktok' | 'instagram';

export interface ParsedVideo {
  provider: VideoProvider;
  id: string;
  /** Enlace canónico. */
  url: string;
  /** Dirección del reproductor incrustado (iframe). */
  embedUrl: string;
  /** El video es vertical (reels, shorts, TikTok): se muestra 9:16. */
  vertical: boolean;
  /** Miniatura, si la plataforma la expone sin API (YouTube). */
  thumbnail: string | null;
  label: string;
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const LABELS: Record<VideoProvider, string> = { youtube: 'YouTube', vimeo: 'Vimeo', tiktok: 'TikTok', instagram: 'Instagram' };

function build(provider: VideoProvider, id: string, url: string, vertical: boolean, kind = 'reel'): ParsedVideo {
  const embedUrl = {
    youtube: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`,
    vimeo: `https://player.vimeo.com/video/${id}?dnt=1`,
    tiktok: `https://www.tiktok.com/embed/v2/${id}`,
    instagram: `https://www.instagram.com/${kind}/${id}/embed`,
  }[provider];
  return {
    provider, id, url, embedUrl, vertical, label: LABELS[provider],
    thumbnail: provider === 'youtube' ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null,
  };
}

export function parseVideoUrl(raw: unknown): ParsedVideo | null {
  const text = String(raw ?? '').trim();
  if (!text || text.length > 300) return null;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = u.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const id = u.searchParams.get('v') || (['shorts', 'embed', 'live', 'v'].includes(parts[0]) ? parts[1] : null);
    return id && YT_ID.test(id) ? build('youtube', id, `https://www.youtube.com/watch?v=${id}`, parts[0] === 'shorts') : null;
  }
  if (host === 'youtu.be') {
    const id = parts[0];
    return id && YT_ID.test(id) ? build('youtube', id, `https://www.youtube.com/watch?v=${id}`, false) : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = parts.find((p) => /^\d{5,12}$/.test(p));
    return id ? build('vimeo', id, `https://vimeo.com/${id}`, false) : null;
  }
  if (host === 'tiktok.com') {
    const i = parts.indexOf('video');
    const id = i >= 0 ? parts[i + 1] : null;
    const user = parts.find((p) => p.startsWith('@')) || '@video';
    return id && /^\d{8,25}$/.test(id) ? build('tiktok', id, `https://www.tiktok.com/${user}/video/${id}`, true) : null;
  }
  if (host === 'instagram.com') {
    const i = parts.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
    const id = i >= 0 ? parts[i + 1] : null;
    const kind = parts[i] === 'p' ? 'p' : 'reel';
    return id && /^[A-Za-z0-9_-]{5,40}$/.test(id) ? build('instagram', id, `https://www.instagram.com/${kind}/${id}/`, true, kind) : null;
  }
  return null;
}

/** Mensaje para el formulario cuando el enlace no se reconoce. */
export const VIDEO_URL_HELP = 'Pega un enlace de YouTube, Vimeo, TikTok o Instagram (reel o publicación).';
