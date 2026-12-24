import {animeAccessRoute} from '@/server/endpoints/animeAccess';
import {methodNotAllowed, preflight} from '@/server/http/respond';

export function GET(request: Request, params: Record<string, string>) {
  return animeAccessRoute(request, params);
}

export const HEAD = GET;

export function OPTIONS() {
  return preflight('GET', 'private');
}

export function POST() {
  return methodNotAllowed('GET', 'private');
}

export const PUT = POST;
export const PATCH = POST;
export const DELETE = POST;
