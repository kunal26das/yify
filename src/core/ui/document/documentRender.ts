import {useState} from 'react';
import {useHydrated} from '../layout/useWindowClass';

export function useDocumentRender(): boolean {
  const hydrated = useHydrated();
  const [documentRender] = useState(!hydrated);
  return documentRender;
}

export function documentLoaderData<T extends object>(value: T | Response | null | undefined): T | null {
  if (value === null || value === undefined || value instanceof Response) return null;
  return value;
}
