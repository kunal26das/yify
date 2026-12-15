import {useLoaderData} from 'expo-router';
import type {ImmutableRequest} from 'expo-router/server';
import {Suspense} from 'react';
import {documentLoaderData, useDocumentRender} from '@/core/ui/document/documentRender';
import {JsonLdScript} from '@/core/ui/document/JsonLdScript';
import {PersonRoute} from '@/features/person/screens/PersonRoute';

type Params = Record<string, string | string[]>;

export async function loader(request: ImmutableRequest | undefined, params: Params) {
  const {personLoader} = await import('@/server/seo/personPage');
  return personLoader(request, params);
}

export async function generateMetadata(request: ImmutableRequest | undefined, params: Params) {
  const {personMetadata} = await import('@/server/seo/personPage');
  return personMetadata(request, params);
}

function PersonDocument() {
  const data = documentLoaderData(useLoaderData<typeof loader>());
  return <><PersonRoute initialData={data?.person ?? null}/><JsonLdScript json={data?.jsonLd ?? null}/></>;
}

export default function PersonPage() {
  const fromDocument = useDocumentRender();
  const page = <PersonRoute/>;
  return fromDocument ? <Suspense fallback={page}><PersonDocument/></Suspense> : page;
}
