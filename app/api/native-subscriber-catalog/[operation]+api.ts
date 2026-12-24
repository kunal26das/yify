import {handleNativeSubscriberCatalogRequest} from '@/server/catalog/routes/nativeSubscriberCatalog';

export function GET(request: Request, {operation}: Record<string, string>): Promise<Response> {
  return handleNativeSubscriberCatalogRequest(request, operation);
}

export const OPTIONS = GET;
export const POST = GET;
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
export const HEAD = GET;
