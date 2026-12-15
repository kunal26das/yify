const assert = require('node:assert/strict');
const {test} = require('node:test');
const {React, act, createKit, findByProp, hosts, press, render, spy, texts} = require('../../../core/ui/testing/kit.cjs');

const KEANU = require('../../../server/fixtures/v2/person.6384.json').person;
const {appName: APP_NAME} = require('../../../../config/brand.json');

function withListHeader(FlatList) {
  return React.forwardRef(function FlatListWithHeader(props, ref) {
    const Header = props.ListHeaderComponent;
    const header = Header === undefined || Header === null ? null : React.isValidElement(Header) ? Header : React.createElement(Header);
    return React.createElement(React.Fragment, null, header, React.createElement(FlatList, {...props, ref}));
  });
}

function setup(options = {}) {
  const kit = createKit({web: options.web === true});
  kit.rn.FlatList = withListHeader(kit.rn.FlatList);
  if (options.size) kit.rn.setWindowDimensions(options.size);
  const params = options.params ?? {id: '6384-keanu-reeves'};
  const state = {view: options.view ?? {person: KEANU, status: 'ready', retry: spy()}};
  const requested = [];
  const calls = {track: spy(), showSnackbar: spy(), shareLink: spy(() => Promise.resolve(options.shareOutcome ?? 'shared')), openMedia: spy()};
  const extra = {
    'expo-router': {...kit.mocks['expo-router'], useLocalSearchParams: () => params},
    '../hooks/usePerson': {usePerson: (key, initialData) => {
      requested.push([key, initialData]);
      return state.view;
    }},
    '@/features/title/public/useOpenMedia': {useOpenMedia: () => calls.openMedia},
    '@/core/platform/telemetry/events': {track: calls.track, contentId: (type, id) => `${type}:${id}`},
    '@/core/platform/share': {shareLink: calls.shareLink},
    '@/core/ui/components/SnackbarHost': {showSnackbar: calls.showSnackbar},
  };
  if (options.web) extra['../platform/personPlatform'] = kit.load('src/features/person/platform/personPlatform.web.ts');
  const mod = kit.load('src/features/person/screens/PersonRoute.tsx', extra);
  return {kit, mod, state, calls, requested, element: (props = {}) => React.createElement(mod.PersonRoute, props)};
}

function headings(root, level) {
  return hosts(root, 'Text')
    .filter((node) => node.props.role === 'heading' && (level === undefined || node.props['aria-level'] === level))
    .map((node) => [].concat(node.props.children).join(''));
}

function creditRows(root) {
  return root.findAll((node) => typeof node.type === 'string' && typeof node.props.onPress === 'function' && /, (Movie|TV show)$/.test(node.props['aria-label'] ?? ''));
}

test('the person page has one H1, the facts, biography, Known for and a Filmography grouped by year', () => {
  const {element, requested} = setup({web: true});
  const view = render(element({initialData: KEANU}));
  assert.deepEqual(requested[0], ['person:6384', KEANU]);
  assert.deepEqual(headings(view.root, 1), ['Keanu Reeves']);
  const shown = texts(view.root);
  assert.ok(shown.includes('Known for Acting'));
  assert.ok(shown.includes('Born 2 Sep 1964 in Beirut, Lebanon'));
  assert.deepEqual(headings(view.root, 2).filter((name) => name !== 'Keanu Reeves'), ['Biography', 'Known for', 'Filmography']);
  const groups = headings(view.root, 3);
  assert.equal(groups[0], 'Upcoming');
  const years = groups.slice(1).map(Number);
  assert.deepEqual(years, [...years].sort((a, b) => b - a));
  assert.ok(findByProp(view.root, 'aria-label', 'Department').length > 0);
  const [head] = hosts(view.root, 'Head');
  assert.match(head.props.children.props.children, /^Keanu Reeves/);
});

test('department segments switch the filmography and only list departments the person has', () => {
  const {element} = setup();
  const view = render(element());
  const labels = hosts(view.root, 'Pressable').map((node) => texts(node).join('')).filter((label) => ['Acting', 'Directing', 'Writing', 'Production', 'Crew'].includes(label));
  assert.deepEqual(labels, ['Acting', 'Directing', 'Writing', 'Production', 'Crew']);
  const acting = creditRows(view.root).length;
  assert.equal(acting, 195);
  press(hosts(view.root, 'Pressable').find((node) => texts(node).join('') === 'Directing'));
  const directing = creditRows(view.root);
  assert.ok(directing.length > 0 && directing.length < 10);
  for (const row of directing) assert.match(row.props['aria-label'], /Director/);
});

test('a person with one department shows no segmented control', () => {
  const solo = {...KEANU, credits: KEANU.credits.filter((credit) => credit.character !== null && credit.jobs.length === 0), knownForDepartment: 'Acting'};
  const {element} = setup({view: {person: solo, status: 'ready', retry: spy()}});
  const view = render(element());
  assert.equal(findByProp(view.root, 'aria-label', 'Department').length, 0);
});

test('credit rows open the title through the person surface', () => {
  const {element, calls} = setup({web: true});
  const view = render(element());
  const [first] = creditRows(view.root);
  press(first);
  const [[item]] = calls.openMedia.calls;
  assert.equal(item.kind, 'title');
  assert.equal(first.props.href, `/title/${item.title.type}/${item.title.id}-${item.title.slug}`);
});

test('Share in the top bar shares the person and tracks a completed share', async () => {
  const {element, calls} = setup();
  const view = render(element());
  press(findByProp(view.root, 'aria-label', 'Share')[0]);
  await act(async () => undefined);
  assert.deepEqual(calls.shareLink.calls, [[{title: 'Keanu Reeves', message: `Keanu Reeves on ${APP_NAME}`, url: 'https://yify.expo.app/person/6384-keanu-reeves'}]]);
  assert.deepEqual(calls.track.calls, [[{name: 'share', params: {method: 'system_sheet', content_type: 'person', item_id: 'person:6384'}}]]);
});

test('an empty biography says so', () => {
  const {element} = setup({view: {person: {...KEANU, biography: ''}, status: 'ready', retry: spy()}});
  assert.ok(texts(render(element()).root).includes('No biography available.'));
});

test('loading, not found, error and offline states', () => {
  const loading = setup({view: {person: null, status: 'loading', retry: spy()}});
  const busy = render(loading.element());
  assert.ok(findByProp(busy.root, 'aria-busy', true).length > 0);
  assert.ok(texts(busy.root).includes('Loading person'));
  const missing = setup({view: {person: null, status: 'not_found', retry: spy()}});
  assert.ok(texts(render(missing.element()).root).includes('Person not found'));
  const bad = setup({params: {id: 'keanu'}});
  assert.ok(texts(render(bad.element()).root).includes('Person not found'));
  assert.deepEqual(bad.requested, []);
  const failed = setup({view: {person: null, status: 'error', retry: spy()}});
  const error = render(failed.element());
  assert.ok(texts(error.root).includes("Couldn't load this person"));
  press(hosts(error.root, 'Pressable').find((node) => texts(node).includes('Try again')));
  assert.equal(failed.state.view.retry.calls.length, 1);
  const offline = setup({view: {person: null, status: 'offline', retry: spy()}});
  assert.ok(texts(render(offline.element()).root).includes('Open Library'));
});

test('on expanded web the share action moves into the header because the bar is hidden', () => {
  const {element} = setup({web: true, size: {width: 1440, height: 900}});
  const view = render(element());
  const shares = findByProp(view.root, 'aria-label', 'Share');
  assert.equal(shares.length, 2);
});
