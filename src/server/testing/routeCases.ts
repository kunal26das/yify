export type RouteResponse =
  | 'home' | 'discover' | 'search' | 'title' | 'season' | 'person' | 'genres' | 'regions' | 'providers'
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

const AVAILABILITY_KEYS = ['movie:603', 'movie:299536', 'tv:1399'];

export const ROUTE_CASES: readonly RouteCase[] = [
  {name: 'home US', adapter: 'home+api.ts', method: 'GET', path: '/api/v2/home?region=US', params: {}, response: 'home'},
  {name: 'home IN', adapter: 'home+api.ts', method: 'GET', path: '/api/v2/home?region=IN', params: {}, response: 'home'},
  {name: 'discover movie', adapter: 'discover+api.ts', method: 'GET', path: '/api/v2/discover?type=movie', params: {}, response: 'discover'},
  {name: 'discover tv', adapter: 'discover+api.ts', method: 'GET', path: '/api/v2/discover?type=tv', params: {}, response: 'discover'},
  {name: 'search all', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=dune&type=all', params: {}, response: 'search'},
  {name: 'search movie', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=dune&type=movie', params: {}, response: 'search'},
  {name: 'search tv', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=dune&type=tv', params: {}, response: 'search'},
  {name: 'search person', adapter: 'search+api.ts', method: 'GET', path: '/api/v2/search?q=keanu&type=person', params: {}, response: 'search'},
  {name: 'title movie 603', adapter: 'title/[type]/[id]+api.ts', method: 'GET', path: '/api/v2/title/movie/603?region=US', params: {type: 'movie', id: '603'}, response: 'title'},
  {name: 'title movie 603 without region', adapter: 'title/[type]/[id]+api.ts', method: 'GET', path: '/api/v2/title/movie/603', params: {type: 'movie', id: '603'}, response: 'title'},
  {name: 'title movie 299536', adapter: 'title/[type]/[id]+api.ts', method: 'GET', path: '/api/v2/title/movie/299536?region=IN', params: {type: 'movie', id: '299536'}, response: 'title'},
  {name: 'title tv 1399', adapter: 'title/[type]/[id]+api.ts', method: 'GET', path: '/api/v2/title/tv/1399?region=US', params: {type: 'tv', id: '1399'}, response: 'title'},
  {name: 'season', adapter: 'title/[type]/[id]/season/[season]+api.ts', method: 'GET', path: '/api/v2/title/tv/1399/season/1', params: {type: 'tv', id: '1399', season: '1'}, response: 'season'},
  {name: 'person', adapter: 'person/[id]+api.ts', method: 'GET', path: '/api/v2/person/6384', params: {id: '6384'}, response: 'person'},
  {name: 'genres', adapter: 'genres+api.ts', method: 'GET', path: '/api/v2/genres', params: {}, response: 'genres'},
  {name: 'regions', adapter: 'regions+api.ts', method: 'GET', path: '/api/v2/regions', params: {}, response: 'regions'},
  {name: 'providers US', adapter: 'providers+api.ts', method: 'GET', path: '/api/v2/providers?region=US', params: {}, response: 'providers'},
  {name: 'providers IN', adapter: 'providers+api.ts', method: 'GET', path: '/api/v2/providers?region=IN', params: {}, response: 'providers'},
  {name: 'availability US', adapter: 'availability+api.ts', method: 'POST', path: '/api/v2/availability', params: {}, body: {region: 'US', keys: AVAILABILITY_KEYS}, response: 'availability'},
  {name: 'availability IN', adapter: 'availability+api.ts', method: 'POST', path: '/api/v2/availability', params: {}, body: {region: 'IN', keys: AVAILABILITY_KEYS}, response: 'availability'},
  {name: 'find movie', adapter: 'find/[imdbId]+api.ts', method: 'GET', path: '/api/v2/find/tt0133093', params: {imdbId: 'tt0133093'}, response: 'find'},
  {name: 'find tv', adapter: 'find/[imdbId]+api.ts', method: 'GET', path: '/api/v2/find/tt0944947', params: {imdbId: 'tt0944947'}, response: 'find'},
  {name: 'legacy movie', adapter: 'legacy/movie/[v1Id]+api.ts', method: 'GET', path: '/api/v2/legacy/movie/8462', params: {v1Id: '8462'}, response: 'legacy-movie'},
  {
    name: 'resolve', adapter: 'resolve+api.ts', method: 'POST', path: '/api/v2/resolve', params: {}, response: 'resolve',
    body: {imdb: ['tt0133093', 'tt0944947'], v1: [
      {id: 8462, title: 'Avengers: Infinity War', year: 2018}, {id: 5523, title: 'Home', year: 2015}, {id: 7, title: 'Zzyzx Qwertyuiop', year: 2001},
    ]},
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
