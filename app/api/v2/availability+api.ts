import {availabilityRoute} from '@/server/endpoints/availability';
import {methodNotAllowed, preflight} from '@/server/http/respond';

export function POST(request: Request, params: Record<string, string>) {
  return availabilityRoute(request, params);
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
