import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, loadState, saveState, exportJSON, importJSON, uid } from '../js/core/storage.js';

test('defaultState şekli', () => {
  const s = defaultState();
  assert.equal(s.version, 1);
  assert.deepEqual(s.participants, []);
  assert.equal(s.result, null);
  assert.deepEqual(s.rules, { exclusions: [], groups: [], noReciprocal: false, singleCycle: false });
});

test('export/import gidiş-dönüş', () => {
  const s = defaultState();
  s.event.title = 'Yılbaşı 🎄';
  s.participants = [{ id: 'a', name: 'Ayşe', wishlist: 'Çiçek' }, { id: 'b', name: 'Ömer' }];
  s.rules.exclusions = [{ from: 'a', to: 'b', mutual: true }];
  s.rules.groups = [{ id: 'g', name: 'Çift', memberIds: ['a', 'b'] }];
  s.rules.noReciprocal = true;
  s.result = { createdAt: '2026-12-09T10:00:00Z', assignments: { a: 'b', b: 'a' }, seen: {} };
  assert.deepEqual(importJSON(exportJSON(s)), s);
});

test('import result.seen korur, sadece true değerleri alır', () => {
  const s = importJSON(JSON.stringify({
    participants: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    result: { createdAt: 'x', assignments: { a: 'b', b: 'a' }, seen: { a: true, b: 'evet', c: 1 } },
  }));
  assert.deepEqual(s.result.seen, { a: true });
  const noSeen = importJSON(JSON.stringify({ result: { createdAt: 'x', assignments: { a: 'b' } } }));
  assert.deepEqual(noSeen.result.seen, {});
  const badSeen = importJSON(JSON.stringify({ result: { createdAt: 'x', assignments: { a: 'b' }, seen: [true] } }));
  assert.deepEqual(badSeen.result.seen, {});
});

test('import eksik alanları defaultla doldurur', () => {
  const s = importJSON(JSON.stringify({ participants: [{ name: 'Ali' }], rules: { singleCycle: true } }));
  assert.equal(s.version, 1);
  assert.equal(s.event.title, '');
  assert.equal(s.participants[0].name, 'Ali');
  assert.equal(typeof s.participants[0].id, 'string');
  assert.deepEqual(s.rules.exclusions, []);
  assert.equal(s.rules.singleCycle, true);
  assert.equal(s.rules.noReciprocal, false);
  assert.equal(s.result, null);
});

test('import geçersiz girdide Türkçe hata fırlatır', () => {
  assert.throws(() => importJSON('{bozuk'), /JSON/);
  assert.throws(() => importJSON('[1,2]'), /geçerli/);
  assert.throws(() => importJSON('{"version":2}'), /sürüm/);
  assert.throws(() => importJSON('{"participants":"x"}'), /liste/);
  assert.throws(() => importJSON('{"participants":[{"id":"a"}]}'), /isim/);
  assert.throws(() => importJSON('{"participants":[{"id":"a","name":"x"},{"id":"a","name":"y"}]}'), /Tekrarlı/);
});

test('localStorage yoksa no-op', () => {
  saveState(defaultState());
  assert.deepEqual(loadState(), defaultState());
});

test('localStorage varsa kaydet/yükle, bozuksa default', () => {
  const mem = new Map();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) },
  });
  try {
    const s = defaultState(); s.event.title = 'Test'; s.participants = [{ id: 'x', name: 'Şule' }];
    saveState(s);
    assert.ok(mem.has('cekilis-state-v1'));
    assert.deepEqual(loadState(), s);
    mem.set('cekilis-state-v1', '{bozuk');
    assert.deepEqual(loadState(), defaultState());
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
});

test('uid benzersiz', () => {
  const set = new Set(Array.from({ length: 1000 }, uid));
  assert.equal(set.size, 1000);
});
