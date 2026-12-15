import {resolveRoute} from '@/server/endpoints/resolve';
import {methodNotAllowed, preflight} from '@/server/http/respond';

export function POST(request: Request, params: Record<string, string>) {
  return resolveRoute(request, params);
}

export function OPTIONS() {
  return preflight('POST');
}

export function GET() {
  return methodNotAllowed('POST');
}

export const HEAD = GET;
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
