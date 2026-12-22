export const MAX_IMAGE_URL_LENGTH = 300;

const HTTPS = 'https://';
const TMDB_RASTER_PATH = /^\/[A-Za-z0-9_-]{6,80}\.(?:jpg|jpeg|png)$/;
const TMDB_VECTOR_PATH = /^\/[A-Za-z0-9_-]{6,80}\.svg$/;
const SAFE_URL = /^https:\/\/(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}(?:\/(?:[A-Za-z\d\-._~!$&'()*+,;=:@]|%[\dA-Fa-f]{2})+)+$/;
const RESERVED_HOST = /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/;
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;
const IMAGE_FILE = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const UNSAFE_TOKEN = /magnet\s*:|urn\s*:|btih|btmh|(?:^|[/_.?&=-])downloads?(?:[/_.?&=-]|$)/i;
const CONTENT_HASH = /\b(?:[a-f\d]{32,64}|[a-z2-7]{32})\b/i;
const ESCAPED = /%[a-f\d]{2}/i;
const NUMERIC_ENTITY = /&#(?:x([a-f\d]+)|(\d+));?/gi;
const NAMED_ENTITY = /&(amp|colon|sol|bsol|tab|newline);/gi;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {amp: '&', colon: ':', sol: '/', bsol: '\\', tab: '', newline: ''};
const PERCENT_BYTE = /%([a-f\d]{2})/gi;
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const DECODE_ROUNDS = 3;
const MAX_CODE_POINT = 0x10ffff;

function decodeEntities(value: string): string {
  return value
    .replace(NUMERIC_ENTITY, (_match: string, hex: string | undefined, decimal: string | undefined) => {
      const code = hex === undefined ? Number.parseInt(decimal ?? '', 10) : Number.parseInt(hex, 16);
      return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : '';
    })
    .replace(NAMED_ENTITY, (_match: string, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? '');
}

function decodePercents(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replace(PERCENT_BYTE, (_match: string, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
  }
}

function decoded(value: string): string {
  let result = value;
  for (let round = 0; round < DECODE_ROUNDS; round += 1) {
    const next = decodePercents(decodeEntities(result));
    if (next === result) break;
    result = next;
  }
  return result.replace(INVISIBLE, '');
}

export function isTmdbRasterPath(value: string): boolean {
  return TMDB_RASTER_PATH.test(value);
}

export function isTmdbVectorPath(value: string): boolean {
  return TMDB_VECTOR_PATH.test(value);
}

export function isTmdbImagePath(value: string): boolean {
  return isTmdbRasterPath(value) || isTmdbVectorPath(value);
}

export function isSafeImageUrl(value: string): boolean {
  if (value.length > MAX_IMAGE_URL_LENGTH || !SAFE_URL.test(value)) return false;
  const pathStart = value.indexOf('/', HTTPS.length);
  if (RESERVED_HOST.test(value.slice(HTTPS.length, pathStart))) return false;
  const segments = value.slice(pathStart + 1).split('/');
  if (segments.some((segment) => DOT_SEGMENT.test(segment)) || !IMAGE_FILE.test(segments[segments.length - 1])) return false;
  const inspected = decoded(value);
  return !UNSAFE_TOKEN.test(inspected) && !CONTENT_HASH.test(inspected) && !ESCAPED.test(inspected);
}

export function isImageRef(value: string): boolean {
  return isTmdbImagePath(value) || isSafeImageUrl(value);
}
