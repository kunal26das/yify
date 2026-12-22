import {useLoaderData} from 'expo-router';
import type {ImmutableRequest} from 'expo-router/server';
import {Suspense} from 'react';
import {documentLoaderData, useDocumentRender} from '@/core/ui/document/documentRender';
import {JsonLdScript} from '@/core/ui/document/JsonLdScript';
import {MovieRoute as MovieScreenRoute} from '@/features/title/screens/MovieRoute';

type Params = Record<string, string | string[]>;

export async function loader(request: ImmutableRequest | undefined, params: Params) {
  const {movieLoader} = await import('@/server/seo/titlePage');
  return movieLoader(request, params);
}

export async function generateMetadata(request: ImmutableRequest | undefined, params: Params) {
  const {movieMetadata} = await import('@/server/seo/titlePage');
  return movieMetadata(request, params);
}

function MovieDocument() {
  const data = documentLoaderData(useLoaderData<typeof loader>());
  return <><MovieScreenRoute initialData={data?.title ?? null}/><JsonLdScript json={data?.jsonLd ?? null}/></>;
}

export default function MovieRoute() {
  const fromDocument = useDocumentRender();
  const page = <MovieScreenRoute/>;
  return fromDocument ? <Suspense fallback={page}><MovieDocument/></Suspense> : page;
}
