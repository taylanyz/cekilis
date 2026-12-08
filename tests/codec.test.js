import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeReveal, decodeReveal } from '../js/core/codec.js';

const sample = {
  giver: 'Çağrı Şükrü',
  receiver: 'İpek Öztürk 🎅',
  wishlist: 'Kitap 📚, ğüşıöç ĞÜŞİÖÇ, atkı 🧣',
  event: { title: 'Yılbaşı 🎄', budget: '500 ₺', date: '2026-12-31', note: 'Sürpriz!' },
};

test('gidiş-dönüş (Türkçe + emoji)', () => {
  const t = encodeReveal(sample);
  assert.deepEqual(decodeReveal(t), sample);
});

test('token URL güvenli ve okunamaz', () => {
  const t = encodeReveal(sample);
  assert.match(t, /^[A-Za-z0-9._-]+$/);
  assert.ok(!t.includes('eyJ')); // düz base64 JSON değil
  const raw = Buffer.from(t.slice(3), 'base64url').toString('latin1');
  assert.ok(!raw.includes('giver') && !raw.includes('receiver'));
});

test('eksik alanlar', () => {
  assert.deepEqual(decodeReveal(encodeReveal({ giver: 'A', receiver: 'B' })), { giver: 'A', receiver: 'B', wishlist: '', event: {} });
});

test('bozuk token null döner, exception yok', () => {
  const t = encodeReveal(sample);
  const flip = t.slice(0, 10) + (t[10] === 'A' ? 'B' : 'A') + t.slice(11);
  for (const bad of [null, undefined, 42, '', 'c1.', 'abc', 'c1.!!!', 'x1.' + t.slice(3), t.slice(0, -5), flip, t + 'A', 'c1.%E0%A4%A', {}]) {
    assert.equal(decodeReveal(bad), null, String(bad));
  }
});

test('URL-encoded token da çözülür', () => {
  const t = encodeReveal(sample);
  assert.deepEqual(decodeReveal(encodeURIComponent(t)), sample);
});
