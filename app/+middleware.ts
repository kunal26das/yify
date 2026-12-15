import type {MiddlewareFunction} from 'expo-router/server';
import {LEGACY_REDIRECT_PATTERNS, legacyRedirect} from '@/server/middleware/legacyRedirects';

export const unstable_settings = {
  matcher: {methods: ['GET', 'HEAD'], patterns: [...LEGACY_REDIRECT_PATTERNS]},
};

const middleware: MiddlewareFunction = (request) => legacyRedirect(request);

export default middleware;
