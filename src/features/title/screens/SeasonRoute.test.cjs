const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, findByProp, hosts, press, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');

const SHOW = require('../../../server/fixtures/v2/title.tv.1399.json').title;
const SEASON = require('../../../server/fixtures/v2/season.tv.1399.1.json').season;

function setup(options = {}) {
  const kit = createKit({web: options.web === true});
  const params = options.params ?? {id: '1399-game-of-thrones', season: '1'};
  const state = {
    show: options.show ?? {key: 'tv:1399', details: SHOW, header: SHOW, status: 'ready', availabilityStatus: 'ready', refreshFailed: false, retry: spy()},
    season: options.season ?? {season: SEASON, status: 'ready', retry: spy()},
  };
  const requested = [];
  const pickers = [];
  function Picker(props) {
    pickers.push(props);
    return React.createElement('SeasonPickerSheet', props);
  }
  const mod = kit.load('src/features/title/screens/SeasonRoute.tsx', {
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: () => params},
    '../hooks/useTitle': {useTitle: (key) => {
      requested.push(['title', key]);
      return state.show;
    }},
    '../hooks/useSeason': {useSeason: (key, number) => {
      requested.push(['season', key, number]);
      return state.season;
    }},
    '../components/SeasonPickerSheet': {SeasonPickerSheet: Picker},
  });
  return {kit, mod, state, requested, pickers, element: () => React.createElement(mod.SeasonRoute)};
}

function headings(root) {
  return hosts(root, 'Text').filter((node) => node.props.role === 'heading').map((node) => [].concat(node.props.children).join(''));
}

test('the season page titles itself by season, links back to the show and lists every episode', () => {
  const {element, requested} = setup({web: true});
  const view = render(element());
  assert.deepEqual(requested.slice(0, 2), [['title', 'tv:1399'], ['season', 'tv:1399', 1]]);
  assert.deepEqual(new Set(headings(view.root)), new Set(['Season 1']));
  const pageTitle = hosts(view.root, 'View').find((node) => node.props.dataSet && node.props.dataSet.pageTitle === '');
  assert.equal(hosts(pageTitle, 'Text')[0].props['aria-level'], 1);
  const show = findByProp(view.root, 'href', '/title/tv/1399-game-of-thrones');
  assert.equal(show.length, 1);
  assert.ok(texts(show[0]).includes('Game of Thrones'));
  const shown = texts(view.root);
  assert.ok(shown.includes('2011 · 10 episodes'));
  assert.equal(findByProp(view.root, 'role', 'listitem').length, 10);
  assert.ok(shown.includes('1. Winter Is Coming'));
  assert.ok(shown.includes('17 Apr 2011 · 1h 2m · ★ 8.2'));
  const [head] = hosts(view.root, 'Head');
  assert.match(head.props.children.props.children, /^Season 1 — Game of Thrones/);
});

test('episode rows expand in place and announce their state', () => {
  const {element} = setup();
  const view = render(element());
  const [row] = findByProp(view.root, 'aria-label', '1. Winter Is Coming. 17 Apr 2011, 1h 2m, rated 8.2 out of 10. ' + SEASON.episodes[0].overview);
  assert.equal(row.props['aria-expanded'], false);
  const clamped = hosts(row, 'Text').filter((node) => node.props.numberOfLines === 3);
  assert.equal(clamped.length, 1);
  press(row);
  const [open] = findByProp(view.root, 'aria-expanded', true);
  assert.ok(open);
  assert.equal(hosts(open, 'Text').filter((node) => node.props.numberOfLines === 3).length, 0);
});

test('the season chip opens the picker and choosing another season replaces the route', () => {
  const {element, pickers, kit} = setup();
  const view = render(element());
  const [chip] = findByProp(view.root, 'aria-label', 'Season 1. Change season');
  assert.equal(pickers.at(-1).open, false);
  press(chip);
  assert.equal(pickers.at(-1).open, true);
  assert.equal(pickers.at(-1).current, 1);
  assert.equal(pickers.at(-1).seasons.length, 9);
  act(() => pickers.at(-1).onSelect(1));
  assert.deepEqual(kit.router.replace.calls, []);
  press(chip);
  act(() => pickers.at(-1).onSelect(0));
  assert.deepEqual(kit.router.replace.calls, [['/title/tv/1399-game-of-thrones/season/0']]);
  assert.equal(pickers.at(-1).open, false);
});

test('unaired episodes say when they air and hide their overview', () => {
  const future = {...SEASON, episodes: [{...SEASON.episodes[0], airDate: '2999-01-02', overview: 'A spoiler.'}]};
  const {element} = setup({season: {season: future, status: 'ready', retry: spy()}});
  const view = render(element());
  const shown = texts(view.root);
  assert.ok(shown.includes('Airs 2 Jan 2999'));
  assert.ok(shown.includes('Not yet aired.'));
  assert.equal(shown.includes('A spoiler.'), false);
});

test('a season with no episodes says so, and loading shows busy skeletons', () => {
  const empty = setup({season: {season: {...SEASON, episodes: []}, status: 'ready', retry: spy()}});
  assert.ok(texts(render(empty.element()).root).includes('No episodes listed yet.'));
  const loading = setup({season: {season: null, status: 'loading', retry: spy()}});
  const view = render(loading.element());
  assert.ok(findByProp(view.root, 'aria-busy', true).length >= 1);
  assert.ok(texts(view.root).includes('Loading episodes'));
});

test('bad route params and a missing season show Season not found; a failed load offers Try again', () => {
  for (const params of [{id: '1399', season: 'one'}, {id: 'abc', season: '1'}, {id: '1399', season: '1000'}]) {
    const {element, requested} = setup({params});
    assert.ok(texts(render(element()).root).includes('Season not found'), JSON.stringify(params));
    assert.deepEqual(requested, []);
  }
  const missing = setup({season: {season: null, status: 'not_found', retry: spy()}});
  assert.ok(texts(render(missing.element()).root).includes('Season not found'));
  const failed = setup({season: {season: null, status: 'error', retry: spy()}});
  const view = render(failed.element());
  assert.ok(texts(view.root).includes("Couldn't load this season"));
  press(hosts(view.root, 'Pressable').find((node) => texts(node).includes('Try again')));
  assert.equal(failed.state.season.retry.calls.length, 1);
});

test('before the show loads the page keeps the route slug for the season links', () => {
  const pending = {key: 'tv:1399', details: null, header: null, status: 'loading', availabilityStatus: 'loading', refreshFailed: false, retry: spy()};
  const {element, pickers} = setup({show: pending, params: {id: '1399-game-of-thrones', season: '2'}});
  const view = render(element());
  assert.deepEqual(headings(view.root), ['Season 2']);
  assert.equal(pickers.at(-1).seasons.length, 0);
});
