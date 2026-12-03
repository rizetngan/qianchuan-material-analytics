import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../demo/selling-point-review/'+path, import.meta.url));
const box = vm.createContext({window:{}});
vm.runInContext(read('fixtures.js').toString('utf8'), box);
const fixture=box.window.REVIEW_FIXTURES;
const {records,products}=fixture;
const cup=records.filter(r=>r.product==='cup');
const defaultScope=cup.filter(r=>r.age<30);
const add = (rows,key) => rows.reduce((n,r)=>n+r[key],0);

test('selling-point fixture has distinct material IDs, valid primary/secondary and synchronized local media', () => {
  assert.equal(new Set(records.map(r=>r.id)).size,records.length);
  assert.equal(cup.length,150);
  assert.equal(products.cup.points.length,8);
  assert.equal(defaultScope.length,142);
  for (const r of records) {
    assert.ok(r.age>=1 && ['a','b'].includes(r.account));
    assert.ok(r.orders<=r.clicks && r.clicks>0 && r.spend>=0);
    assert.ok(!r.primary || products[r.product].points.some(([p])=>p===r.primary));
    assert.ok(!r.secondary.includes(r.primary));
    assert.ok(r.lines.every(([second],i)=>second<r.duration && (!i || second>r.lines[i-1][0])));
    assert.equal(read('media/'+r.media+'.mp4').subarray(4,8).toString(),'ftyp');
    assert.equal(read('media/'+r.media+'.webp').subarray(8,12).toString(),'WEBP');
  }
});

test('confirming QC-137 moves one creative into the distribution and conversion falls by 0.05 pp', () => {
  const active = defaultScope.filter(r=>r.primary==='防漏');
  const review = defaultScope.find(r=>r.id==='QC-137');
  assert.equal(review.primary,null);
  assert.equal(defaultScope.filter(r=>!r.primary).length,12);
  assert.equal(active.length,26);
  assert.equal(add(active,'clicks'),8400);
  assert.equal(add(active,'orders'),294);
  const after=[...active,review];
  assert.equal(add(after,'clicks'),8820);
  assert.equal(add(after,'orders'),304);
  const delta=add(after,'orders')/add(after,'clicks')*100-add(active,'orders')/add(active,'clicks')*100;
  assert.equal(delta.toFixed(2),'-0.05');
  assert.ok(defaultScope.filter(r=>r.primary==='外观').length<10);
});
