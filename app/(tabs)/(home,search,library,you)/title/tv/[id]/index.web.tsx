import {useLoaderData} from 'expo-router';
import type {ImmutableRequest} from 'expo-router/server';
import {Suspense} from 'react';
import {documentLoaderData, useDocumentRender} from '@/core/ui/document/documentRender';
import {JsonLdScript} from '@/core/ui/document/JsonLdScript';
import {TitleRoute} from '@/features/title/screens/TitleRoute';

type Params = Record<string, string | string[]>;

export async function loader(request: ImmutableRequest | undefined, params: Params) {
  const {titleLoader} = await import('@/server/seo/titlePage');
  return titleLoader('tv', request, params);
}

export async function generateMetadata(request: ImmutableRequest | undefined, params: Params) {
  const {titleMetadata} = await import('@/server/seo/titlePage');
  return titleMetadata('tv', request, params);
}

function TvDocument() {
  const data = documentLoaderData(useLoaderData<typeof loader>());
  return <><TitleRoute type="tv" initialData={data?.title ?? null}/><JsonLdScript json={data?.jsonLd ?? null}/></>;
}

export default function TvRoute() {
  const fromDocument = useDocumentRender();
  const page = <TitleRoute type="tv"/>;
  return fromDocument ? <Suspense fallback={page}><TvDocument/></Suspense> : page;
}
