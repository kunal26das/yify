import {useLoaderData} from 'expo-router';
import type {ImmutableRequest} from 'expo-router/server';
import {Suspense} from 'react';
import {documentLoaderData, useDocumentRender} from '@/core/ui/document/documentRender';
import {JsonLdScript} from '@/core/ui/document/JsonLdScript';
import {TitleRoute} from '@/features/title/screens/TitleRoute';

type Params = Record<string, string | string[]>;

export async function loader(request: ImmutableRequest | undefined, params: Params) {
  const {titleLoader} = await import('@/server/seo/titlePage');
  return titleLoader('movie', request, params);
}

export async function generateMetadata(request: ImmutableRequest | undefined, params: Params) {
  const {titleMetadata} = await import('@/server/seo/titlePage');
  return titleMetadata('movie', request, params);
}

function MovieDocument() {
  const data = documentLoaderData(useLoaderData<typeof loader>());
  return <><TitleRoute type="movie" initialData={data?.title ?? null}/><JsonLdScript json={data?.jsonLd ?? null}/></>;
}

export default function MovieRoute() {
  const fromDocument = useDocumentRender();
  console.log('P8DEBUG twin render', fromDocument, typeof window, JSON.stringify(Object.keys(globalThis.__EXPO_ROUTER_LOADER_DATA__ ?? {})));
  const page = <TitleRoute type="movie"/>;
  return fromDocument ? <Suspense fallback={page}><MovieDocument/></Suspense> : page;
}
