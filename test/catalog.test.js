import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openStore } from '../src/store.js';
import { createPostBuyServer } from '../src/server.js';

test('GET /api/listings returns only visible available listings, newest first', async t => {
  const store = openStore(':memory:');
  const server = createPostBuyServer({ store });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function catalog() {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/listings');
    assert.equal(res.status, 200);
    return (await res.json()).listings;
  }
  assert.deepEqual(await catalog(), []);
  const seller = store.createUser('Марія', 's@example.test', 'fixture').id;
  const buyer = store.createUser('Іван', 'b@example.test', 'fixture').id;
  const publish = title => store.publish(seller, title, 'Опис', 25050).id;
  const first = publish('Зошит');
  store.deleteListing(publish('Видалено'));
  store.reserve(publish('Резерв'), buyer);
  store.confirm(store.reserve(publish('Продано'), buyer).id, seller);
  const book = store.publish(seller, 'Підручник', 'Алгебра', 12090,
    { mimeType: 'image/png', bytes: Buffer.from([1]) });
  const items = await catalog();
  assert.deepEqual(items.map(item => item.id), [book.id, first]);
  assert.deepEqual(items[0], { ...book, seller_name: 'Марія' });
  assert.equal(items[1].image_url, null);
});
