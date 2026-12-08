import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draw, verify, validate, allowedMatrix, cryptoRandom } from '../js/core/draw.js';

const people = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Kişi ' + i }));
const R = (o = {}) => ({ exclusions: [], groups: [], noReciprocal: false, singleCycle: false, ...o });
const REPS = 200;

function drawMany(ps, rules, reps = REPS) {
  for (let i = 0; i < reps; i++) {
    const res = draw(ps, rules);
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    const v = verify(ps, rules, res.assignments);
    assert.equal(v.ok, true, JSON.stringify(v.errors));
  }
}

function cycleCount(a) {
  const seen = new Set(); let cycles = 0;
  for (const k of Object.keys(a)) {
    if (seen.has(k)) continue;
    cycles++; let c = k;
    while (!seen.has(c)) { seen.add(c); c = a[c]; }
  }
  return cycles;
}

const scenarios = {
  'kuralsız 3 kişi': [people(3), R()],
  'kuralsız 10 kişi': [people(10), R()],
  'tek yön dışlamalar': [people(6), R({ exclusions: [{ from: 'p0', to: 'p1', mutual: false }, { from: 'p2', to: 'p3', mutual: false }] })],
  'karşılıklı dışlama': [people(5), R({ exclusions: [{ from: 'p0', to: 'p1', mutual: true }] })],
  'gruplar': [people(8), R({ groups: [{ id: 'g1', name: 'Aile', memberIds: ['p0', 'p1', 'p2'] }, { id: 'g2', name: 'Çift', memberIds: ['p3', 'p4'] }] })],
  'noReciprocal': [people(4), R({ noReciprocal: true })],
  'singleCycle': [people(7), R({ singleCycle: true })],
  'hepsi birden': [people(12), R({
    noReciprocal: true,
    groups: [{ id: 'g', name: 'Aile', memberIds: ['p0', 'p1', 'p2', 'p3'] }],
    exclusions: [{ from: 'p4', to: 'p5', mutual: true }, { from: 'p6', to: 'p7', mutual: false }],
  })],
  'tek zincir + gruplar': [people(10), R({ singleCycle: true, groups: [{ id: 'g', name: 'A', memberIds: ['p0', 'p1', 'p2', 'p3', 'p4'] }] })],
};

for (const [name, [ps, rules]] of Object.entries(scenarios)) {
  test(`kural ihlali yok (${REPS} tekrar): ${name}`, () => drawMany(ps, rules));
}

test('noReciprocal: hiç 2li döngü yok', () => {
  const ps = people(4); const rules = R({ noReciprocal: true });
  for (let i = 0; i < REPS; i++) {
    const { assignments: a } = draw(ps, rules);
    for (const k in a) assert.notEqual(a[a[k]], k);
  }
});

test('singleCycle: sonuç gerçekten tek döngü', () => {
  const ps = people(9); const rules = R({ singleCycle: true });
  for (let i = 0; i < REPS; i++) assert.equal(cycleCount(draw(ps, rules).assignments), 1);
});

test('gruplar: aynı grup üyeleri birbirine çıkmaz', () => {
  const ps = people(6);
  const rules = R({ groups: [{ id: 'g', name: 'Aile', memberIds: ['p0', 'p1', 'p2'] }] });
  const g = new Set(['p0', 'p1', 'p2']);
  for (let i = 0; i < REPS; i++) {
    const { assignments: a } = draw(ps, rules);
    for (const k of g) assert.ok(!g.has(a[k]));
  }
});

test('karşılıklı dışlama iki yönü de yasaklar', () => {
  const m = allowedMatrix(people(3), R({ exclusions: [{ from: 'p0', to: 'p1', mutual: true }] }));
  assert.ok(!m.p0.includes('p1')); assert.ok(!m.p1.includes('p0'));
  const m2 = allowedMatrix(people(3), R({ exclusions: [{ from: 'p0', to: 'p1', mutual: false }] }));
  assert.ok(!m2.p0.includes('p1')); assert.ok(m2.p1.includes('p0'));
});

test('çözümsüz: kimseye çıkamayan kişi', () => {
  const ps = people(3);
  const rules = R({ exclusions: [{ from: 'p0', to: 'p1', mutual: false }, { from: 'p0', to: 'p2', mutual: false }] });
  const res = draw(ps, rules);
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /Kişi 0.*hiç kimseye çıkamıyor/);
});

test('çözümsüz: kimsenin çekemediği kişi', () => {
  const ps = people(4);
  const rules = R({ exclusions: ['p1', 'p2', 'p3'].map((f) => ({ from: f, to: 'p0', mutual: false })) });
  const res = draw(ps, rules);
  assert.equal(res.ok, false);
  assert.match(res.errors.join(' '), /Kimse "Kişi 0" kişisini çekemiyor/);
});

test('çözümsüz: grup yarıdan büyük', () => {
  const ps = people(5);
  const res = draw(ps, R({ groups: [{ id: 'g', name: 'Dev Aile', memberIds: ['p0', 'p1', 'p2'] }] }));
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /Dev Aile/);
});

test('çözümsüz: genel (yapısal olmayan) durum kesin tespit edilir', () => {
  // 3 kişide noReciprocal + bir dışlama: tek 3-döngü yönü engelli, diğer yön de engelli
  const ps = people(3);
  const rules = R({ noReciprocal: true, exclusions: [{ from: 'p0', to: 'p1', mutual: false }, { from: 'p1', to: 'p0', mutual: false }] });
  const res = draw(ps, rules);
  assert.equal(res.ok, false);
  assert.match(res.errors[0], /geçerli bir eşleşme yok/);
  // singleCycle: 4 kişi, p0 sadece p1'e, p1 sadece p0'a verebilir -> döngü imkansız
  const ps4 = people(4);
  const r4 = R({ singleCycle: true, exclusions: [
    { from: 'p0', to: 'p2', mutual: false }, { from: 'p0', to: 'p3', mutual: false },
    { from: 'p1', to: 'p2', mutual: false }, { from: 'p1', to: 'p3', mutual: false }] });
  const res4 = draw(ps4, r4);
  assert.equal(res4.ok, false);
  assert.match(res4.errors[0], /Tek zincir/);
});

test('çözümsüz büyük senaryolar hızlı ve kesin tespit edilir', () => {
  const ps = people(30);
  const halves = [];
  for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) if ((i < 15) !== (j < 15)) halves.push({ from: 'p' + i, to: 'p' + j, mutual: false });
  // Hall ihlali: p0..p4 sadece p5,p6'ya çıkabilir
  const hall = [];
  for (let i = 0; i < 5; i++) for (let j = 7; j < 30; j++) hall.push({ from: 'p' + i, to: 'p' + j, mutual: false });
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (i !== j) hall.push({ from: 'p' + i, to: 'p' + j, mutual: false });
  // noReciprocal: p0 ve p1 sadece birbirine çıkabilir
  const pair = [];
  for (let j = 2; j < 30; j++) pair.push({ from: 'p0', to: 'p' + j, mutual: false }, { from: 'p1', to: 'p' + j, mutual: false });
  const cases = [
    [R({ singleCycle: true, exclusions: halves }), /Tek zincir/],
    [R({ exclusions: hall }), /geçerli bir eşleşme yok/],
    [R({ noReciprocal: true, exclusions: pair }), /geçerli bir eşleşme yok/],
  ];
  for (const [rules, re] of cases) {
    const t0 = performance.now();
    const res = draw(ps, rules);
    assert.equal(res.ok, false);
    assert.match(res.errors.join(' '), re);
    assert.ok(performance.now() - t0 < 200);
  }
  // Aynı senaryo singleCycle olmadan çözülebilir olmalı
  assert.equal(draw(ps, R({ exclusions: halves })).ok, true);
});

test('validate: az katılımcı, boş/tekrarlı isim, kendine kural', () => {
  assert.equal(validate(people(2), R()).ok, false);
  const ps = [{ id: 'a', name: 'Ayşe' }, { id: 'b', name: 'ayşe ' }, { id: 'c', name: '' }];
  const v = validate(ps, R({ exclusions: [{ from: 'a', to: 'a', mutual: false }] }));
  assert.equal(v.ok, false);
  assert.ok(v.errors.length >= 3);
  assert.equal(validate(people(5), R()).ok, true);
});

test('bilinmeyen id içeren kurallar yok sayılır', () => {
  const ps = people(4);
  const rules = R({
    exclusions: [{ from: 'silinmis', to: 'p0', mutual: true }],
    groups: [{ id: 'g', name: 'X', memberIds: ['p0', 'silinmis', 'yok'] }],
  });
  assert.deepEqual(validate(ps, rules), { ok: true });
  assert.equal(allowedMatrix(ps, rules).p0.length, 3);
  drawMany(ps, rules, 50);
});

test('verify ihlalleri yakalar', () => {
  const ps = people(4);
  assert.equal(verify(ps, R(), { p0: 'p0', p1: 'p2', p2: 'p3', p3: 'p1' }).ok, false); // kendine
  assert.equal(verify(ps, R(), { p0: 'p1', p1: 'p1', p2: 'p3', p3: 'p0' }).ok, false); // iki kişi aynı alıcı
  assert.equal(verify(ps, R(), { p0: 'p1', p1: 'p2', p2: 'p3' }).ok, false); // eksik
  assert.equal(verify(ps, R({ noReciprocal: true }), { p0: 'p1', p1: 'p0', p2: 'p3', p3: 'p2' }).ok, false);
  assert.equal(verify(ps, R({ singleCycle: true }), { p0: 'p1', p1: 'p0', p2: 'p3', p3: 'p2' }).ok, false);
  assert.equal(verify(ps, R({ exclusions: [{ from: 'p1', to: 'p0', mutual: true }] }), { p0: 'p1', p1: 'p2', p2: 'p3', p3: 'p0' }).ok, false);
  assert.equal(verify(ps, R(), { p0: 'p1', p1: 'p2', p2: 'p3', p3: 'p0' }).ok, true);
});

test('dağılım kabaca dengeli (4 kişi, kuralsız)', () => {
  // 4 kişilik 9 düzensizlik permütasyonu; p0 her alıcıya 3/9 = 1/3 olasılıkla çıkmalı
  const ps = people(4); const N = 3000;
  const counts = { p1: 0, p2: 0, p3: 0 };
  for (let i = 0; i < N; i++) counts[draw(ps, R()).assignments.p0]++;
  for (const k in counts) assert.ok(Math.abs(counts[k] / N - 1 / 3) < 0.06, JSON.stringify(counts));
});

test('dağılım kabaca dengeli (4 kişi, singleCycle)', () => {
  const ps = people(4); const N = 3000;
  const seen = new Map();
  for (let i = 0; i < N; i++) {
    const a = draw(ps, R({ singleCycle: true })).assignments;
    const key = ['p0', 'p1', 'p2', 'p3'].map((k) => a[k]).join();
    seen.set(key, (seen.get(key) || 0) + 1);
  }
  assert.equal(seen.size, 6); // 4 kişide (4-1)! = 6 Hamilton döngüsü
  for (const c of seen.values()) assert.ok(Math.abs(c / N - 1 / 6) < 0.05);
});

test('özel rng kullanılabilir ve deterministik', () => {
  const seeded = (s) => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const a = draw(people(6), R(), { rng: seeded(42) }).assignments;
  const b = draw(people(6), R(), { rng: seeded(42) }).assignments;
  assert.deepEqual(a, b);
});

test('cryptoRandom [0,1) aralığında', () => {
  for (let i = 0; i < 1000; i++) { const x = cryptoRandom(); assert.ok(x >= 0 && x < 1); }
});

test('performans: 30 kişi + yoğun kurallar < 200ms', () => {
  const ps = people(30);
  const exclusions = [];
  for (let i = 0; i < 30; i++) for (let k = 1; k <= 8; k++) exclusions.push({ from: 'p' + i, to: 'p' + ((i + k * 3) % 30), mutual: false });
  const groups = [0, 1, 2, 3, 4].map((g) => ({ id: 'g' + g, name: 'G' + g, memberIds: [0, 1, 2, 3].map((j) => 'p' + (g * 4 + j)) }));
  for (const extra of [{}, { noReciprocal: true }, { singleCycle: true }]) {
    const rules = R({ exclusions: exclusions.filter((e) => e.from !== e.to), groups, ...extra });
    const t0 = performance.now();
    const res = draw(ps, rules);
    const dt = performance.now() - t0;
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(verify(ps, rules, res.assignments).ok, true);
    assert.ok(dt < 200, `${JSON.stringify(extra)} ${dt.toFixed(1)}ms`);
  }
});

test('performans: 30 kişi, seyrek kısıt (sadece backtracking yolu)', () => {
  // Her kişi sadece i+1 ve i+2'ye çıkabilir -> rastgele örnekleme neredeyse imkansız, arama gerekir
  const ps = people(30);
  const exclusions = [];
  for (let i = 0; i < 30; i++) for (let j = 0; j < 30; j++) {
    if (i !== j && j !== (i + 1) % 30 && j !== (i + 2) % 30) exclusions.push({ from: 'p' + i, to: 'p' + j, mutual: false });
  }
  for (const extra of [{}, { singleCycle: true }]) {
    const rules = R({ exclusions, ...extra });
    const t0 = performance.now();
    const res = draw(ps, rules);
    const dt = performance.now() - t0;
    assert.equal(res.ok, true, JSON.stringify(res.errors));
    assert.equal(verify(ps, rules, res.assignments).ok, true);
    assert.ok(dt < 200, `${dt.toFixed(1)}ms`);
  }
});
