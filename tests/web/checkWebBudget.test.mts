import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {RequestListener} from 'node:http';
import type {AddressInfo, Socket} from 'node:net';
import {test} from 'node:test';
import type {TestContext} from 'node:test';

const budget = import('../../scripts/check-web-budget.mts');
const checker = import('../../scripts/check-web-export.mts');

function listen(t: TestContext, handler: RequestListener): Promise<string> {
  const server = createServer(handler);
  server.keepAliveTimeout = 25;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
}

test('the budget pages are all read, in order and unredirected, before any measuring starts', async (t) => {
  const {fetchPages} = await budget;
  const seen: (string | undefined)[] = [];
  const origin = await listen(t, (request, response) => {
    seen.push(request.url);
    if (request.url === '/moved') {
      response.writeHead(301, {location: '/search'}).end();
      return;
    }
    response.writeHead(request.url === '/missing' ? 404 : 200, {'content-type': 'text/html'}).end(`<html>${request.url}</html>`);
  });
  const pages = await fetchPages(origin, ['/', '/search', '/missing', '/moved']);
  assert.deepEqual(seen, ['/', '/search', '/missing', '/moved']);
  const busyUntil = Date.now() + 100;
  while (Date.now() < busyUntil);
  assert.deepEqual(pages, [
    {route: '/', status: 200, html: '<html>/</html>'},
    {route: '/search', status: 200, html: '<html>/search</html>'},
    {route: '/missing', status: 404, html: '<html>/missing</html>'},
    {route: '/moved', status: 301, html: ''},
  ]);
});

test('every page asks the server to close its connection, so no request rides a socket the server has already given up', async (t) => {
  const {fetchPages} = await budget;
  const served = new WeakMap<Socket, number>();
  const connections: (string | undefined)[] = [];
  const origin = await listen(t, (request, response) => {
    const count = (served.get(request.socket) ?? 0) + 1;
    served.set(request.socket, count);
    if (count > 1) {
      request.socket.resetAndDestroy();
      return;
    }
    connections.push(request.headers.connection);
    response.writeHead(200, {'content-type': 'text/html'}).end(request.url);
  });
  const routes = ['/', '/search', '/title/movie/1', '/'];
  const pages = await fetchPages(origin, routes);
  assert.deepEqual(pages.map((page) => `${page.status} ${page.html}`), routes.map((route) => `200 ${route}`));
  assert.deepEqual(connections, ['close', 'close', 'close', 'close']);
});

test('a page that cannot be fetched names its route and the socket error underneath', async () => {
  const {fetchPages} = await budget;
  const {describeError, freePort} = await checker;
  const origin = `http://127.0.0.1:${await freePort()}`;
  const failure = await fetchPages(origin, ['/search']).catch((error: unknown) => error);
  assert.ok(failure instanceof Error);
  assert.match(describeError(failure), /^\/search could not be fetched <- fetch failed <- connect ECONNREFUSED 127\.0\.0\.1:\d+$/);
});

test('the command line takes the production export and an optional fixture export', async () => {
  const {parseArguments} = await budget;
  assert.deepEqual(parseArguments(['dist']), {distDirectory: 'dist', fixtures: null});
  assert.deepEqual(parseArguments(['dist', '--fixtures', 'dist-f']), {distDirectory: 'dist', fixtures: 'dist-f'});
  for (const argv of [[], ['--fixtures', 'dist-f'], ['dist', '--fixtures'], ['dist', '--fixtures', '--x'], ['dist', 'extra'], ['dist', '--strict']]) {
    assert.equal(parseArguments(argv), null, argv.join(' '));
  }
});
