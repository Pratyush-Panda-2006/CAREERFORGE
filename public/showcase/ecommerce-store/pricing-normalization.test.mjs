import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
// Exercise the actual production class without initializing unrelated page widgets.
const code = fs.readFileSync(new URL('./script.js', import.meta.url), 'utf8');
const engine = vm.runInNewContext(code.slice(0, code.indexOf('const promoEngine =')) + '\nnew PromoDiscountEngine()');
test('preserves zero, catalog fallback, numeric strings and caller data', () => {
  const cart = [{id:'p1',price:0,qty:1},{id:'p2',qty:'2'}];
  const before = JSON.stringify(cart);
  assert.equal(engine.normalizeCart(cart)[0].price,0);
  assert.equal(engine.normalizeCart(cart)[1].price,199);
  assert.equal(JSON.stringify(cart),before);
});
test('rejects malformed quantities and prices without producing invalid totals', () => {
  for (const qty of [undefined,null,'',false,0,-1,1.5,10001,Infinity,NaN,Number.MAX_VALUE])
    assert.equal(engine.normalizeCart([{price:1,qty}]).length,0);
  for (const price of [null,'',false,-1,Infinity,NaN,Number.MAX_VALUE])
    assert.equal(engine.normalizeCart([{price,qty:1}]).length,0);
  for (const input of [null,undefined,'bad',42]) assert.equal(engine.normalizeCart(input).length,0);
});
test('rounds unit prices to cents and produces a consistent quote', () => {
  const result = engine.calculateOrderSummary([{id:'custom',price:1.005,qty:3}], '', 'OR');
  assert.equal(result.subtotal,3.03);
  assert.equal(result.grandTotal,17.03);
});
test('existing catalog coupon, tier and tax behavior remains intact', () => {
  const quote=engine.calculateOrderSummary([{id:'p1',price:249,qty:2}], 'CYBER20','CA');
  assert.equal(quote.subtotal,498);
  assert.equal(quote.totalDiscount,124.5);
  assert.equal(quote.taxAndShipping.taxAmount,30.81);
  assert.equal(quote.grandTotal,416.31);
});
test('discount never exceeds subtotal and empty cart remains zero', () => {
  const old=engine.coupons.AUDIO25.value;
  engine.coupons.AUDIO25.value=10000;
  const quote=engine.calculateOrderSummary([{price:200,qty:1,category:'audio'}],'AUDIO25','OR');
  assert.equal(quote.totalDiscount,200);
  assert.ok(quote.grandTotal>=0);
  engine.coupons.AUDIO25.value=old;
  assert.equal(engine.calculateOrderSummary([],'','CA').grandTotal,0);
});
