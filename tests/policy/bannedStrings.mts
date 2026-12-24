export const BANNED_STRINGS: readonly RegExp[] = Object.freeze([
    /\byts\b/i,
    /yts\.(mx|pw|lt|am|ag|to)/i,
    /img\.yts\./i,
    /accel\.li/i,
    /eztv/i,
    /nyaa/i,
    /wsrv\.nl/i,
    /torrent/i,
    /magnet:/i,
    /urn:btih:/i,
    /8b6ff243/,
    /buymeacoffee/i,
    /adsbygoogle/i,
    /googlesyndication/i,
]);

export function bannedMatches(text: string): string[] {
    return BANNED_STRINGS.filter((pattern) => pattern.test(text)).map((pattern) => pattern.toString());
}
