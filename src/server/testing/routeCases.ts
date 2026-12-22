export type RouteResponse =
  | 'home' | 'list' | 'search' | 'title' | 'releases' | 'show' | 'season' | 'shows' | 'regions' | 'providers'
  | 'availability' | 'find' | 'legacy-movie' | 'resolve' | 'geo' | 'health';

export interface RouteCase {
  name: string;
  adapter: string;
  method: 'GET' | 'POST';
  path: string;
  params: Readonly<Record<string, string>>;
  body?: unknown;
  headers?: Readonly<Record<string, string>>;
  response: RouteResponse;
}

const AVAILABILITY_KEYS = ['movie:38698', 'tv:944947'];
const TITLE = 'title/[type]/[id]+api.ts';
const SEASON = 'title/[type]/[id]/season/[season]+api.ts';

export const ROUTE_CASES: readonly RouteCase[] = [
  {name: 'home', adapter: 'home+api.ts', method: 'GET', path: '/api/v2/home', params: {}, response: 'home'},
  {name: 'browse default', adapter: 'discover+api.ts', method: 'GET', path: '/api/v2/discover', params: {}, response: 'list'},
  {name: 'browse genre rail', adapter: 'discover+api.ts', method: 'GET', path: '/api/v2/discover?genre=sci-fi&sort=download_count', params: {}, response: 'list'},
  {
    name: 'browse filtered', adapter: 'discover+api.ts', method: 'GET', params: {}, response: 'list',
    path: '/api/v2/discover?genre=action&quality=1080p&rating=7&sort=seeds&order=asc&page=2',
  },
  {name: 'search text', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=matrix', params: {}, response: 'search'},
  {name: 'search imdb', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=tt10838180', params: {}, response: 'search'},
  {name: 'title movie 38698', adapter: TITLE, method: 'GET', path: '/api/v2/title/movie/38698', params: {type: 'movie', id: '38698'}, response: 'title'},
  {
    name: 'releases movie 38698', adapter: 'title/[type]/[id]/releases+api.ts', method: 'GET', path: '/api/v2/title/movie/38698/releases',
    params: {type: 'movie', id: '38698'}, response: 'releases',
  },
  {name: 'title tv 910001', adapter: TITLE, method: 'GET', path: '/api/v2/title/tv/910001', params: {type: 'tv', id: '910001'}, response: 'show'},
  {name: 'season 2', adapter: SEASON, method: 'GET', path: '/api/v2/title/tv/910001/season/2', params: {type: 'tv', id: '910001', season: '2'}, response: 'season'},
  {name: 'season 0', adapter: SEASON, method: 'GET', path: '/api/v2/title/tv/910001/season/0', params: {type: 'tv', id: '910001', season: '0'}, response: 'season'},
  {name: 'shows', adapter: 'shows+api.ts', method: 'GET', path: '/api/v2/shows', params: {}, response: 'shows'},
  {name: 'regions', adapter: 'regions+api.ts', method: 'GET', path: '/api/v2/regions', params: {}, response: 'regions'},
  {name: 'providers US', adapter: 'providers+api.ts', method: 'GET', path: '/api/v2/providers?region=US', params: {}, response: 'providers'},
  {name: 'providers IN', adapter: 'providers+api.ts', method: 'GET', path: '/api/v2/providers?region=IN', params: {}, response: 'providers'},
  {name: 'availability US', adapter: 'availability+api.ts', method: 'POST', path: '/api/v2/availability', params: {}, body: {region: 'US', keys: AVAILABILITY_KEYS}, response: 'availability'},
  {name: 'availability IN', adapter: 'availability+api.ts', method: 'POST', path: '/api/v2/availability', params: {}, body: {region: 'IN', keys: AVAILABILITY_KEYS}, response: 'availability'},
  {name: 'find movie', adapter: 'find/[imdbId]+api.ts', method: 'GET', path: '/api/v2/find/tt0133093', params: {imdbId: 'tt0133093'}, response: 'find'},
  {name: 'find tv', adapter: 'find/[imdbId]+api.ts', method: 'GET', path: '/api/v2/find/tt0944947', params: {imdbId: 'tt0944947'}, response: 'find'},
  {name: 'legacy movie', adapter: 'legacy/movie/[v1Id]+api.ts', method: 'GET', path: '/api/v2/legacy/movie/38698', params: {v1Id: '38698'}, response: 'legacy-movie'},
  {
    name: 'resolve', adapter: 'resolve+api.ts', method: 'POST', path: '/api/v2/resolve', params: {}, response: 'resolve',
    body: {imdb: ['tt10838180'], v1: [{id: 38698, title: 'The Matrix Resurrections', year: 2021}, {id: 999999, title: 'Zzyzx Qwertyuiop', year: 2001}]},
  },
  {name: 'geo', adapter: 'geo+api.ts', method: 'GET', path: '/api/v2/geo', params: {}, headers: {'eas-ip-country': 'IN'}, response: 'geo'},
  {name: 'health', adapter: 'health+api.ts', method: 'GET', path: '/api/v2/health', params: {}, response: 'health'},
];

export function caseRequest(origin: string, routeCase: RouteCase, headers: Readonly<Record<string, string>> = {}): Request {
  const init: RequestInit = {method: routeCase.method, headers: {...routeCase.headers, ...headers}};
  if (routeCase.body !== undefined) {
    init.body = JSON.stringify(routeCase.body);
    init.headers = {'Content-Type': 'application/json', ...init.headers};
  }
  return new Request(`${origin}${routeCase.path}`, init);
}
