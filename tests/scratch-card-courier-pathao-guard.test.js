const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequire } = require('node:module');

const card = (Id, referenceCode, note = null) => ({
  Id, referenceCode, note, status: 'Approved', courier: null, fullName: 'A', phone: '01700000000', address: 'Somewhere far away', prize: 'Rice Cooker',
  saved: null,
  setDataValue(key, value) { this[key] = value; },
  async update(values) { this.saved = values; },
});

// `parcels` maps an invoice to its Steadfast status; a missing invoice answers 401, as
// Steadfast does, and "down" fails the lookup.
function setup(cards, parcels = {}) {
  const pathaoOrders = [];
  const lookups = [];
  const db = { scratchCard: { async findAll() { return cards; } } };
  const courierClient = {
    async steadfastRequest(path) {
      const invoice = path.split('/').pop();
      lookups.push(invoice);
      if (parcels[invoice] === 'down') throw Object.assign(new Error('Steadfast timed out'), { statusCode: 504 });
      if (!parcels[invoice]) throw Object.assign(new Error('Not found'), { statusCode: 401 });
      return { status: 200, delivery_status: parcels[invoice] };
    },
    mapSteadfastStatusToOrderStatus: (status) => (status.startsWith('cancelled') ? 'cancelled' : 'in_courier'),
    mapPathaoStatusToOrderStatus: () => 'in_courier',
    async getPathaoConfig() { return { storeId: 1 }; },
    async pathaoToken() { return 'token'; },
    async pathaoRequest(_path, { body }) {
      pathaoOrders.push(body.merchant_order_id);
      return { data: { consignment_id: `P-${body.merchant_order_id}`, order_status: 'Pending' } };
    },
    compactObject: (value) => value,
    normalizeCourierPhone: (value) => value,
  };
  const file = require.resolve('../app/modules/scratchCard/scratchCard.courier');
  const localRequire = createRequire(file);
  const context = { module: { exports: {} }, require(name) {
    if (name === '../../../models') return db;
    if (name === '../order/order.service') return { courierClient };
    if (name === './scratchCard.delivery') return { async getDeliveryCharges() { return {}; }, chargeFor: () => 150 };
    if (name === './scratchCard.pricing') return { async withCrossProductPrices(rows) { return rows; }, collectionTotal: () => 150 };
    return localRequire(name);
  } };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context);
  return { send: (ids) => context.module.exports.sendToCourier('pathao', ids), pathaoOrders, lookups };
}

test('a card with a live Steadfast parcel is not sent to Pathao', async () => {
  const booked = card(1, 'SC-BOOKED');
  const fresh = card(2, 'SC-NEW');
  const api = setup([booked, fresh], { 'SC-BOOKED': 'in_review' });
  const result = await api.send([1, 2]);

  assert.deepEqual(api.pathaoOrders, ['SC-NEW']);
  assert.equal(booked.saved, null);
  assert.equal(fresh.saved.courier, 'Pathao');
  assert.deepEqual(Array.from(result.sent.map((row) => row.reference)), ['SC-NEW']);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].reference, 'SC-BOOKED');
  assert.match(result.skipped[0].message, /Already booked at Steadfast \(In Review\)/);
});

test('when Steadfast cannot be checked the card waits', async () => {
  const unknown = card(1, 'SC-DOWN');
  const api = setup([unknown], { 'SC-DOWN': 'down' });
  const result = await api.send([1]);

  assert.deepEqual(api.pathaoOrders, []);
  assert.equal(unknown.saved, null);
  assert.match(result.skipped[0].message, /Could not check Steadfast/);
});

test('a card unlinked from Steadfast goes to Pathao without a lookup', async () => {
  const unlinked = card(1, 'SC-GONE', '[2026-10-30 10:00] Unlinked from Steadfast (CID 1, status In Review) by Admin');
  const api = setup([unlinked], { 'SC-GONE': 'in_review' });
  await api.send([1]);

  assert.deepEqual(api.lookups, []);
  assert.deepEqual(api.pathaoOrders, ['SC-GONE']);
});

test('a parcel Steadfast has cancelled does not block the card, one waiting for approval does', async () => {
  const cancelled = card(1, 'SC-CANCELLED');
  const waiting = card(2, 'SC-WAITING');
  const api = setup([cancelled, waiting], { 'SC-CANCELLED': 'cancelled', 'SC-WAITING': 'cancelled_approval_pending' });
  const result = await api.send([1, 2]);

  assert.deepEqual(api.pathaoOrders, ['SC-CANCELLED']);
  assert.deepEqual(Array.from(result.skipped.map((row) => row.reference)), ['SC-WAITING']);
});
