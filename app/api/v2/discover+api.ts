import {discoverRoute} from '@/server/endpoints/discover';
import {methodNotAllowed, preflight} from '@/server/http/respond';

export function GET(request: Request, params: Record<string, string>) {
  return discoverRoute(request, params);
}

export const HEAD = GET;

export function OPTIONS() {
  return preflight('GET');
}

export function POST() {
  return methodNotAllowed('GET');
}

export const PUT = POST;
export const PATCH = POST;
export const DELETE = POST;
