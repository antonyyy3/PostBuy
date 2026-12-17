import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../src/store.js';

function fixture(t, path = ':memory:') {
  const store = openStore(path);
  t.after(() => store.close());
  const seller = store.createUser('Продавець', 'seller@example.test', 'fixture').id;
  const item = store.publish(seller, 'Алгебра', '10 клас', 25050).id;
  return { store, seller, item };
}

test('failed order creation restores the listing and leaves no order', t => {
  const { store, seller, item } = fixture(t);
  assert.throws(() => store.reserve(item, seller + 1), /FOREIGN KEY/);
  assert.equal(store.ownListings(seller)[0].status, 'available');
  assert.deepEqual(store.incoming(seller), []);
});

test('only a different buyer can reserve and only the seller can confirm once', t => {
  const { store, seller, item } = fixture(t);
  const buyer = store.createUser('Покупець', 'buyer@example.test', 'fixture').id;
  assert.throws(() => store.reserve(item, seller), { status: 403 });
  const order = store.reserve(item, buyer);
  assert.throws(() => store.reserve(item, buyer), { status: 409 });
  assert.throws(() => store.confirm(order.id, buyer), { status: 404 });
  assert.equal(store.ownListings(seller)[0].status, 'reserved');
  store.confirm(order.id, seller);
  assert.throws(() => store.confirm(order.id, seller), { status: 409 });
  assert.equal(store.ownListings(seller)[0].status, 'sold');
  assert.equal(store.purchases(buyer)[0].status, 'confirmed');
});

test('a mismatched listing state rolls back the entire order edit', t => {
  const dir = mkdtempSync(join(tmpdir(), 'postbuy-status-'));
  const path = join(dir, 'test.sqlite');
  const { store, item } = fixture(t, path);
  t.after(() => { unlinkSync(path); rmdirSync(dir); });
  const buyer = store.createUser('Покупець', 'buyer@example.test', 'fixture').id;
  const order = store.reserve(item, buyer);
  const db = new DatabaseSync(path);
  try {
    db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(item);
  } finally {
    db.close();
  }
  const edit = { priceMinor: 42000, status: 'confirmed', expectedStatus: 'pending' };
  assert.throws(() => store.editOrder(order.id, edit), { status: 409 });
  const saved = store.purchases(buyer)[0];
  assert.equal(saved.status, 'pending');
  assert.equal(saved.price_minor, 25050);
  assert.equal(saved.confirmed_at, null);
});
