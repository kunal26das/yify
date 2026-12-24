import assert from 'node:assert/strict';
import {test} from 'node:test';
import {screenNameForSegments, screenViewPath} from './screenNames';

test('route segments map to the C5.5 screen names', () => {
  const cases: [string[], ReturnType<typeof screenNameForSegments>][] = [
    [['(tabs)', '(home)'], 'home'],
    [['(tabs)', '(home)', 'index'], 'home'],
    [['(tabs)', '(search)', 'search'], 'search'],
    [['(tabs)', '(home)', 'title', 'movie', '[id]'], 'title_movie'],
    [['(tabs)', '(library)', 'title', 'tv', '[id]'], 'title_tv'],
    [['(tabs)', '(search)', 'title', 'tv', '[id]', 'season', '[season]'], 'title_tv'],
    [['(tabs)', '(library)', 'library'], 'library'],
    [['(tabs)', '(library)', 'library', 'watched'], 'library'],
    [['(tabs)', '(library)', 'list', '[id]'], 'library'],
    [['(tabs)', '(you)', 'you'], 'you'],
    [['(tabs)', '(you)', 'plus'], 'plus'],
    [['(tabs)', '(you)', 'settings'], 'settings'],
    [['(tabs)', '(you)', 'settings', 'appearance'], 'settings'],
    [['movie', '[id]'], null],
    [['+not-found'], null],
    [[], null],
  ];
  for (const [segments, expected] of cases) assert.equal(screenNameForSegments(segments), expected, segments.join('/'));
});

test('a screen view is keyed by the title id, so a slug-only change of the same title is not a new view', () => {
  const cases: [string, string][] = [
    ['/title/movie/38698', '/title/movie/38698'],
    ['/title/movie/38698-the-matrix-resurrections', '/title/movie/38698'],
    ['/title/movie/38698-matrix', '/title/movie/38698'],
    ['/title/tv/1399-game-of-thrones/season/1', '/title/tv/1399/season/1'],
    ['/title/tv/69658', '/title/tv/69658'],
    ['/title/movie/abc', '/title/movie/abc'],
    ['/search', '/search'],
    ['/list/12-weekend', '/list/12-weekend'],
    ['/', '/'],
  ];
  for (const [pathname, expected] of cases) assert.equal(screenViewPath(pathname), expected, pathname);
});
