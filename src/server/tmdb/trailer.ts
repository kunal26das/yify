import type {Video, VideoType} from '@/core/domain/title';
import {text} from '@/server/http/text';
import {record} from './dto';

export const VIDEOS_MAX = 8;

const YOUTUBE_KEY = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_TYPES: Readonly<Record<VideoType, true>> = {
  'Trailer': true,
  'Teaser': true,
  'Clip': true,
  'Featurette': true,
  'Behind the Scenes': true,
  'Bloopers': true,
  'Opening Credits': true,
};

function videoType(value: unknown): VideoType | null {
  return typeof value === 'string' && Object.hasOwn(VIDEO_TYPES, value) ? (value as VideoType) : null;
}

function publishedAt(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function projectVideo(value: unknown): Video | null {
  const raw = record(value);
  if (raw === null || raw.site !== 'YouTube' || typeof raw.key !== 'string' || !YOUTUBE_KEY.test(raw.key)) return null;
  const type = videoType(raw.type);
  if (type === null) return null;
  return {
    key: raw.key,
    type,
    name: text(raw.name, 200),
    official: raw.official === true,
    language: typeof raw.iso_639_1 === 'string' && raw.iso_639_1 ? raw.iso_639_1 : null,
    publishedAt: publishedAt(raw.published_at),
  };
}

function rank(video: Video, originalLanguage: string): number[] {
  const type = video.type === 'Trailer' ? 0 : video.type === 'Teaser' ? 1 : 2;
  const language = video.language === 'en' ? 0 : video.language !== null && video.language === originalLanguage ? 1 : 2;
  const published = video.publishedAt === null ? 0 : Date.parse(video.publishedAt);
  return [type, video.official ? 0 : 1, language, -published];
}

function compare(a: number[], b: number[]): number {
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function rankVideos(results: readonly unknown[], originalLanguage: string): Video[] {
  const candidates = results.map(projectVideo).filter((video): video is Video => video !== null);
  const ranked = candidates
    .map((video) => ({video, rank: rank(video, originalLanguage)}))
    .sort((a, b) => compare(a.rank, b.rank));
  const seen = new Set<string>();
  const videos: Video[] = [];
  for (const {video} of ranked) {
    if (seen.has(video.key)) continue;
    seen.add(video.key);
    videos.push(video);
  }
  return videos;
}

export function pickTrailer(videos: readonly Video[]): Video | null {
  return videos.find((video) => video.type === 'Trailer' || video.type === 'Teaser') ?? null;
}

export function selectVideos(results: readonly unknown[], originalLanguage: string): {videos: Video[]; trailer: Video | null} {
  const ranked = rankVideos(results, originalLanguage);
  return {videos: ranked.slice(0, VIDEOS_MAX), trailer: pickTrailer(ranked)};
}

export function needsOriginalLanguageVideos(trailer: Video | null, originalLanguage: string): boolean {
  return trailer === null && originalLanguage !== '' && originalLanguage !== 'en' && /^[a-z]{2}$/.test(originalLanguage);
}
