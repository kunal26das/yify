import type {Metadata} from 'expo-router/server';
import type {PersonDetails} from '@/core/domain/person';
import {getPerson} from '@/server/tmdb/titles';
import {personJsonLd} from './jsonLd';
import {canonicalPersonPath, personPageMetadata} from './metadata';
import type {PageParams, PageRequest} from './page';
import {
  isLoaderDataRequest,
  loadForDocument,
  loaderDataResponse,
  notFoundResponse,
  parseIdParam,
  publicHost,
  redirectResponse,
  requestSearch,
  signalOf,
} from './page';

export interface PersonPageData {
  person: PersonDetails;
  jsonLd: string;
}

export async function personDocument(request: PageRequest, params: PageParams): Promise<PersonDetails> {
  const parsed = parseIdParam(params);
  if (parsed === null) throw notFoundResponse('person');
  const signal = signalOf(request);
  const person = await loadForDocument<PersonDetails>(request, () => getPerson(parsed.id, signal));
  if (person === null) throw notFoundResponse('person');
  const canonical = canonicalPersonPath(person);
  if (`/person/${parsed.raw}` !== canonical) throw redirectResponse(`${canonical}${requestSearch(request)}`);
  return person;
}

export async function personLoader(request: PageRequest, params: PageParams): Promise<PersonPageData | Response> {
  if (isLoaderDataRequest(request)) return loaderDataResponse();
  const person = await personDocument(request, params);
  return {person, jsonLd: personJsonLd(person)};
}

export async function personMetadata(request: PageRequest, params: PageParams): Promise<Metadata | null> {
  if (isLoaderDataRequest(request)) return null;
  return personPageMetadata(await personDocument(request, params), publicHost(request));
}
