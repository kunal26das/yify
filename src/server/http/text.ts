export const HASH = /\b(?:[a-f\d]{32,64}|[a-z2-7]{32})\b/gi;

const ENTITIES: Readonly<Record<string, string>> = {amp: '&', colon: ':', sol: '/', bsol: '\\', tab: '', newline: ''};

export function decoded(value: string): string {
  let result = value;
  for (let attempt = 0; attempt < 3; attempt++) {
    let next = result.replace(/&#(?:x([a-f\d]+)|(\d+));?/gi, (_, hex: string, decimal: string) => {
      const code = Number.parseInt(hex || decimal, hex ? 16 : 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }).replace(/&(amp|colon|sol|bsol|tab|newline);/gi, (_, entity: string) => ENTITIES[entity.toLowerCase()] ?? '');
    try {
      next = decodeURIComponent(next);
    } catch {
      next = next.replace(/%([a-f\d]{2})/gi, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
    }
    if (next === result) break;
    result = next;
  }
  return result.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
}

export function text(value: unknown, maximum: number = 20_000, strip?: RegExp): string {
  if (typeof value !== 'string') return '';
  const inspected = decoded(value.slice(0, maximum * 4));
  if (/%[a-f\d]{2}|&#(?:x[a-f\d]+|\d+);?|&(amp|colon|sol|bsol);/i.test(inspected)) return '';
  const unlinked = inspected
    .replace(/<[^>]*>/g, '')
    .replace(/(?:[a-z][a-z\d+.-]*:\/\/|(?:magnet|urn|https?|ftp|ed2k|thunder)\s*:|www\.)[^\s<>"']*/gi, '')
    .replace(/(?:^|\s)\/\/[^\s<>"']*/g, ' ');
  return (strip === undefined ? unlinked : unlinked.replace(strip, ''))
    .replace(HASH, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, maximum);
}

export function cut(value: string, maximum: number): string {
  if (value.length <= maximum) return value;
  const head = value.slice(0, maximum - 1);
  const space = head.lastIndexOf(' ');
  return `${(space > 0 ? head.slice(0, space) : head).trimEnd()}…`;
}
