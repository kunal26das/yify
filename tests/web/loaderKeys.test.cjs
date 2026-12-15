const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');

const root = path.resolve(__dirname, '../..');
const {resolveLoaderPath} = require(path.join(root, 'node_modules/expo-router/build/loaders/resolveLoaderPath.js'));
const {getLoaderModulePath} = require(path.join(root, 'node_modules/expo-router/build/loaders/utils.js'));

const SHARED = '/(tabs)/(home,search,library,you)';

function routeInfo(params, search = '') {
  return {params, searchParams: new URLSearchParams(search)};
}

test('the client key of a shared route equals the key the server renders under any concrete group', () => {
  for (const [file, id] of [['title/movie/[id]', '603-the-matrix'], ['title/tv/[id]/index', '1399-game-of-thrones'], ['person/[id]', '6384-keanu-reeves']]) {
    const client = resolveLoaderPath(`${SHARED}/${file}`, routeInfo({id}));
    assert.equal(client.includes('('), false, `${client} still carries a group segment`);
    for (const group of ['home', 'search', 'library', 'you']) {
      assert.equal(resolveLoaderPath(`/(tabs)/(${group})/${file}`, routeInfo({id})), client);
    }
  }
  assert.equal(resolveLoaderPath(`${SHARED}/title/movie/[id]`, routeInfo({id: '603-the-matrix'})), '/title/movie/603-the-matrix');
});

test('client navigation fetches a loader path that the server route patterns match', () => {
  assert.equal(getLoaderModulePath(resolveLoaderPath(`${SHARED}/title/movie/[id]`, routeInfo({id: '603'}))), '/_expo/loaders/title/movie/603');
  assert.equal(getLoaderModulePath(resolveLoaderPath(`${SHARED}/title/tv/[id]/index`, routeInfo({id: '1399'}))), '/_expo/loaders/title/tv/1399/index');
  assert.equal(getLoaderModulePath(resolveLoaderPath(`${SHARED}/person/[id]`, routeInfo({id: '6384'}))), '/_expo/loaders/person/6384');
});

test('only template group segments are dropped, never parameter values or the query', () => {
  assert.equal(resolveLoaderPath(`${SHARED}/person/[id]`, routeInfo({id: '6384-(x)'}, 'a=(b)')), '/person/6384-(x)?a=%28b%29');
  assert.equal(resolveLoaderPath('/(tabs)/(home)/index', routeInfo({})), '/index');
});
