const assert = require('node:assert/strict');
const {test} = require('node:test');
const {QueryClient, QueryClientProvider} = require('@tanstack/react-query');
const {React, createKit} = require('../../../core/ui/testing/kit.cjs');
const {assertHydrates} = require('../../../../tests/helpers/hydration.cjs');

const SERVER_NOW = Date.parse('2027-06-01T12:00:00.000Z');
const CLIENT_NOW = Date.parse('2026-06-01T12:00:00.000Z');

function probeApp(year) {
  const kit = createKit({web: true});
  const {useDiaryInsights} = kit.load('src/features/library/hooks/useDiaryInsights.ts', {
    '../public/diary': {useDiary: (select) => select([])},
    '@/features/title/public/titleQuery': {movieQueryOptions: (key) => ({queryKey: ['movie', key], queryFn: () => new Promise(() => undefined)})},
  });
  function Probe() {
    const {insights} = useDiaryInsights('year', {year, facts: false});
    return React.createElement('p', null, insights === null ? 'pending' : `${insights.year} with ${insights.watches} watches`);
  }
  const client = new QueryClient();
  return React.createElement(QueryClientProvider, {client}, React.createElement(Probe));
}

function onClocks(t) {
  t.mock.timers.enable({apis: ['Date'], now: SERVER_NOW});
  return (side) => t.mock.timers.setTime(side === 'server' ? SERVER_NOW : CLIENT_NOW);
}

test('the default insights year waits for hydration, so a server clock in another year never reaches the page', async (t) => {
  const clock = onClocks(t);
  const view = await assertHydrates({
    render: (side) => {
      clock(side);
      return probeApp(null);
    },
  });
  try {
    assert.match(view.serverHtml, /pending/);
    await view.settle();
    assert.match(view.html(), /2026 with 0 watches/);
  } finally {
    view.unmount();
  }
});

test('a year from the URL renders in every pass', async (t) => {
  const clock = onClocks(t);
  const view = await assertHydrates({
    render: (side) => {
      clock(side);
      return probeApp(2025);
    },
  });
  try {
    assert.match(view.serverHtml, /2025 with 0 watches/);
    await view.settle();
    assert.match(view.html(), /2025 with 0 watches/);
  } finally {
    view.unmount();
  }
});
