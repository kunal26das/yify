import {proxyFirebase} from '@/server/auth/firebaseProxy';

export function GET(request: Request, params: Record<string, string>) {
  return proxyFirebase(request, 'firebase', params.path);
}

export const HEAD = GET;
export const POST = GET;
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
export const OPTIONS = GET;
