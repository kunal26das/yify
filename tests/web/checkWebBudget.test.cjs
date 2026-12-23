const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {test} = require('node:test');

const budget = import('../../scripts/check-web-budget.mjs');

function listen(t, handler) {
  const server = createServer(handler);
  server.keepAliveTimeout = 25;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
}

test('the budget pages are all read, in order and unredirected, before any measuring starts', async (t) => {
  const {fetchPages} = await budget;
  const seen = [];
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
