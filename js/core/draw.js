// Saf çekiliş algoritması (DOM'a dokunmaz). Tarayıcı + Node 24.

const NODE_LIMIT = 300000; // backtracking arama düğümü üst sınırı
const DEFAULT_ATTEMPTS = 3000; // hızlı yol: rastgele örnekleme deneme sayısı

// Tamponlu: her çağrıda getRandomValues çağırmak pahalı.
const POOL = new Uint32Array(1024);
let poolPos = POOL.length;
export function cryptoRandom() {
  if (poolPos >= POOL.length) { globalThis.crypto.getRandomValues(POOL); poolPos = 0; }
  return POOL[poolPos++] / 4294967296;
}

const randInt = (rng, n) => Math.min(n - 1, Math.floor(rng() * n));

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const q = (name) => `"${name}"`;

// Kuralları normalize eder: listede olmayan id'leri ve kendine-kuralları yok sayar.
function normalize(participants, rules) {
  const list = Array.isArray(participants) ? participants : [];
  const ids = list.map((p) => p.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const r = rules || {};
  // banned[i] = Set(j): i, j'ye çıkamaz
  const banned = Array.from({ length: n }, () => new Set());
  for (const ex of r.exclusions || []) {
    if (!ex || !idx.has(ex.from) || !idx.has(ex.to) || ex.from === ex.to) continue;
    const a = idx.get(ex.from), b = idx.get(ex.to);
    banned[a].add(b);
    if (ex.mutual) banned[b].add(a);
  }
  const groups = [];
  for (const g of r.groups || []) {
    if (!g) continue;
    const members = [...new Set((g.memberIds || []).filter((id) => idx.has(id)))].map((id) => idx.get(id));
    groups.push({ name: g.name || '', members });
    for (const a of members) for (const b of members) if (a !== b) banned[a].add(b);
  }
  const allowed = [];
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = 0; j < n; j++) if (i !== j && !banned[i].has(j)) row.push(j);
    allowed.push(row);
  }
  const allowSet = allowed.map((row) => new Set(row));
  return {
    list, ids, idx, n, allowed, allowSet, groups,
    noReciprocal: !!r.noReciprocal,
    singleCycle: !!r.singleCycle,
    names: list.map((p) => (p && typeof p.name === 'string' ? p.name.trim() : '') || '(isimsiz)'),
  };
}

export function allowedMatrix(participants, rules) {
  const m = normalize(participants, rules);
  const out = {};
  m.allowed.forEach((row, i) => { out[m.ids[i]] = row.map((j) => m.ids[j]); });
  return out;
}

// Çözümü kesin olarak engelleyen, açıklanabilir durumlar.
function structuralErrors(m) {
  const errors = [];
  if (m.n < 3) return errors;
  const inDeg = new Array(m.n).fill(0);
  m.allowed.forEach((row) => row.forEach((j) => inDeg[j]++));
  for (let i = 0; i < m.n; i++) {
    if (m.allowed[i].length === 0) errors.push(`${q(m.names[i])} hiç kimseye çıkamıyor (tüm adaylar kurallarla engellenmiş).`);
  }
  for (let i = 0; i < m.n; i++) {
    if (inDeg[i] === 0) errors.push(`Kimse ${q(m.names[i])} kişisini çekemiyor (herkes için engellenmiş).`);
  }
  for (const g of m.groups) {
    const k = g.members.length;
    if (k > m.n - k) {
      errors.push(`${q(g.name || 'İsimsiz grup')} grubu çok kalabalık: ${k} üye var ama grup dışında yalnızca ${m.n - k} kişi var. Bir grup, katılımcıların yarısından fazlası olamaz.`);
    }
  }
  if (errors.length) return errors;
  // Hall koşulu: herkese ayrı bir alıcı atanabiliyor mu? (Kuhn eşleştirmesi, O(n^3))
  if (!hasPerfectMatching(m)) {
    errors.push('Bu kurallarla geçerli bir eşleşme yok: bazı kişilerin çıkabileceği adaylar ortak ve hepsine yetmiyor. Bazı kuralları gevşetin.');
    return errors;
  }
  if (m.singleCycle && !stronglyConnected(m)) {
    errors.push('"Tek zincir" kuralı bu kurallarla mümkün değil: katılımcılar birbirine ulaşamayan kümelere ayrılıyor. Tek zinciri kapatın veya kuralları gevşetin.');
  }
  return errors;
}

function hasPerfectMatching(m) {
  const matchR = new Array(m.n).fill(-1);
  for (let g = 0; g < m.n; g++) {
    const seen = new Array(m.n).fill(false);
    const tryKuhn = (u) => {
      for (const r of m.allowed[u]) {
        if (seen[r]) continue;
        seen[r] = true;
        if (matchR[r] === -1 || tryKuhn(matchR[r])) { matchR[r] = u; return true; }
      }
      return false;
    };
    if (!tryKuhn(g)) return false;
  }
  return true;
}

function reachAll(n, start, edges) {
  const seen = new Array(n).fill(false);
  const stack = [start]; seen[start] = true; let c = 1;
  while (stack.length) for (const v of edges[stack.pop()]) if (!seen[v]) { seen[v] = true; c++; stack.push(v); }
  return c === n;
}

function stronglyConnected(m) {
  const rev = Array.from({ length: m.n }, () => []);
  m.allowed.forEach((row, i) => row.forEach((j) => rev[j].push(i)));
  return reachAll(m.n, 0, m.allowed) && reachAll(m.n, 0, rev);
}

export function validate(participants, rules) {
  const errors = [];
  const list = Array.isArray(participants) ? participants : [];
  if (list.length < 3) errors.push('Çekiliş için en az 3 katılımcı gerekli.');
  const seenNames = new Map();
  const seenIds = new Set();
  list.forEach((p, i) => {
    const name = p && typeof p.name === 'string' ? p.name.trim() : '';
    if (!name) { errors.push(`${i + 1}. katılımcının ismi boş.`); return; }
    const key = name.toLocaleLowerCase('tr-TR');
    if (seenNames.has(key)) errors.push(`${q(name)} ismi birden fazla kez kullanılmış. İsimler benzersiz olmalı.`);
    else seenNames.set(key, true);
    if (seenIds.has(p.id)) errors.push(`${q(name)} için tekrarlı kimlik (id) var.`);
    seenIds.add(p.id);
  });
  const idSet = new Set(list.map((p) => p && p.id));
  const nameOf = (id) => {
    const p = list.find((x) => x && x.id === id);
    return (p && p.name && p.name.trim()) || '(isimsiz)';
  };
  for (const ex of (rules && rules.exclusions) || []) {
    if (ex && ex.from === ex.to && idSet.has(ex.from)) {
      errors.push(`${q(nameOf(ex.from))} için kendine yönelik kural anlamsız (zaten kimse kendine çıkmaz).`);
    }
  }
  if (errors.length) return { ok: false, errors };

  const m = normalize(list, rules);
  const structural = structuralErrors(m);
  if (structural.length) return { ok: false, errors: structural };

  const res = search(m, cryptoRandom, 20000);
  if (res.status === 'none') return { ok: false, errors: ['Bu kurallarla geçerli bir eşleşme yok. Bazı kuralları gevşetin.'] };
  return { ok: true };
}

// --- Arama ---

// Rastgele permütasyon / döngü örnekleme: geçerli sonuçlar arasında tam düzgün dağılım.
// Erken reddedilen Fisher-Yates: düzgün rastgele permütasyon üretilir, ihlal görülür görülmez
// bırakılır. Reddetme örneklemesi olduğu için geçerli sonuçlar arasında tam düzgün dağılım verir.
function sample(m, rng, attempts) {
  const { n, allowSet } = m;
  const perm = Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < attempts; t++) {
    let ok = true;
    for (let i = 0; i < n && ok; i++) {
      const k = i + randInt(rng, n - i);
      const tmp = perm[i]; perm[i] = perm[k]; perm[k] = tmp;
      if (m.singleCycle) {
        // perm sırası döngüyü tanımlar: perm[i-1] -> perm[i]
        if (i > 0 && !allowSet[perm[i - 1]].has(perm[i])) ok = false;
        else if (i === n - 1 && !allowSet[perm[i]].has(perm[0])) ok = false;
      } else {
        const j = perm[i]; // i -> j
        if (!allowSet[i].has(j)) ok = false;
        else if (m.noReciprocal && j < i && perm[j] === i) ok = false;
      }
    }
    if (!ok) continue;
    if (m.singleCycle) {
      const a = new Array(n);
      for (let i = 0; i < n; i++) a[perm[i]] = perm[(i + 1) % n];
      return a;
    }
    return perm.slice();
  }
  return null;
}

// Tam arama. Dönen: {status:'found', a} | {status:'none'} | {status:'limit'}
function search(m, rng, limit) {
  return m.singleCycle ? searchCycle(m, rng, limit) : searchPerm(m, rng, limit);
}

function searchPerm(m, rng, limit) {
  const { n, allowed } = m;
  const assign = new Array(n).fill(-1); // giver -> receiver
  const takenBy = new Array(n).fill(-1); // receiver -> giver
  let nodes = 0;
  let aborted = false;

  const ok = (g, r) => takenBy[r] === -1 && !(m.noReciprocal && assign[r] === g);

  function rec(depth) {
    if (depth === n) return true;
    if (++nodes > limit) { aborted = true; return false; }
    // MRV: en az adayı olan atanmamış verici
    let best = -1, bestCnt = Infinity, ties = 0;
    for (let g = 0; g < n; g++) {
      if (assign[g] !== -1) continue;
      let c = 0;
      for (const r of allowed[g]) if (ok(g, r)) c++;
      if (c === 0) return false;
      if (c < bestCnt) { bestCnt = c; best = g; ties = 1; }
      else if (c === bestCnt && randInt(rng, ++ties) === 0) best = g;
    }
    // İleri kontrol: her boş alıcıyı çekebilecek en az bir atanmamış verici olmalı
    for (let r = 0; r < n; r++) {
      if (takenBy[r] !== -1) continue;
      let found = false;
      for (let g = 0; g < n && !found; g++) if (assign[g] === -1 && m.allowSet[g].has(r) && ok(g, r)) found = true;
      if (!found) return false;
    }
    const cands = shuffle(allowed[best].filter((r) => ok(best, r)), rng);
    for (const r of cands) {
      assign[best] = r; takenBy[r] = best;
      if (rec(depth + 1)) return true;
      assign[best] = -1; takenBy[r] = -1;
      if (aborted) return false;
    }
    return false;
  }

  const found = rec(0);
  if (found) return { status: 'found', a: assign };
  return { status: aborted ? 'limit' : 'none' };
}

function searchCycle(m, rng, limit) {
  const { n, allowed, allowSet } = m;
  const start = randInt(rng, n);
  const visited = new Array(n).fill(false);
  const next = new Array(n).fill(-1);
  visited[start] = true;
  let nodes = 0;
  let aborted = false;

  function rec(cur, count) {
    if (count === n) return allowSet[cur].has(start);
    if (++nodes > limit) { aborted = true; return false; }
    // Budama: her ziyaret edilmemiş düğümün bir girişi (cur veya ziyaretsiz) ve çıkışı (ziyaretsiz veya start) olmalı
    for (let v = 0; v < n; v++) {
      if (visited[v]) continue;
      let out = false;
      for (const w of allowed[v]) if (!visited[w] || w === start) { out = true; break; }
      if (!out) return false;
      let inn = allowSet[cur].has(v);
      for (let u = 0; u < n && !inn; u++) if (!visited[u] && u !== v && allowSet[u].has(v)) inn = true;
      if (!inn) return false;
    }
    // Erişilebilirlik: cur'dan ziyaretsiz düğümler üzerinden hepsine ulaşılabilmeli
    const seen = new Array(n).fill(false);
    const stack = [cur]; let reached = 0;
    while (stack.length) {
      for (const w of allowed[stack.pop()]) if (!visited[w] && !seen[w]) { seen[w] = true; reached++; stack.push(w); }
    }
    if (reached !== n - count) return false;
    const cands = allowed[cur].filter((v) => !visited[v]);
    shuffle(cands, rng);
    // Warnsdorff sezgisi: devam seçeneği az olanı önce dene (eşitlikte rastgele sıra korunur)
    const deg = new Map(cands.map((v) => [v, allowed[v].filter((w) => !visited[w]).length]));
    cands.sort((a, b) => deg.get(a) - deg.get(b));
    for (const v of cands) {
      visited[v] = true; next[cur] = v;
      if (rec(v, count + 1)) return true;
      visited[v] = false; next[cur] = -1;
      if (aborted) return false;
    }
    return false;
  }

  if (rec(start, 1)) {
    // son düğümü başa bağla
    let last = start;
    while (next[last] !== -1) last = next[last];
    next[last] = start;
    return { status: 'found', a: next };
  }
  return { status: aborted ? 'limit' : 'none' };
}

export function draw(participants, rules, { rng = cryptoRandom, maxAttempts = DEFAULT_ATTEMPTS } = {}) {
  const base = validate(participants, rules);
  // validate'in "eşleşme yok" kararı da kesindir; yapısal hataları olduğu gibi döndür
  if (!base.ok) return base;
  const m = normalize(participants, rules);

  let a = sample(m, rng, maxAttempts);
  if (!a) {
    const res = search(m, rng, NODE_LIMIT);
    if (res.status === 'none') return { ok: false, errors: ['Bu kurallarla geçerli bir eşleşme yok. Bazı kuralları gevşetin.'] };
    if (res.status === 'limit') return { ok: false, errors: ['Kurallar çok sıkı: makul sürede bir eşleşme bulunamadı. Bazı kuralları gevşetip tekrar deneyin.'] };
    a = res.a;
  }
  const assignments = {};
  for (let i = 0; i < m.n; i++) assignments[m.ids[i]] = m.ids[a[i]];
  const check = verify(participants, rules, assignments);
  if (!check.ok) return { ok: false, errors: ['Beklenmeyen hata: üretilen sonuç doğrulanamadı.', ...check.errors] };
  return { ok: true, assignments };
}

// Bağımsız doğrulayıcı (arama koduna dayanmaz).
export function verify(participants, rules, assignments) {
  const errors = [];
  const list = Array.isArray(participants) ? participants : [];
  const ids = list.map((p) => p.id);
  const idSet = new Set(ids);
  const name = (id) => { const p = list.find((x) => x.id === id); return q(p ? p.name : id); };
  if (!assignments || typeof assignments !== 'object') return { ok: false, errors: ['Sonuç bulunamadı.'] };

  for (const k of Object.keys(assignments)) if (!idSet.has(k)) errors.push(`Bilinmeyen verici: ${k}`);
  const receivedCount = new Map();
  for (const id of ids) {
    const r = assignments[id];
    if (r === undefined) { errors.push(`${name(id)} kimseye hediye vermiyor.`); continue; }
    if (!idSet.has(r)) { errors.push(`${name(id)} bilinmeyen birine çıkmış.`); continue; }
    if (r === id) errors.push(`${name(id)} kendine çıkmış.`);
    receivedCount.set(r, (receivedCount.get(r) || 0) + 1);
  }
  for (const id of ids) {
    const c = receivedCount.get(id) || 0;
    if (c !== 1) errors.push(`${name(id)} ${c} kişiden hediye alıyor (tam 1 olmalı).`);
  }
  const r = rules || {};
  for (const ex of r.exclusions || []) {
    if (!ex || !idSet.has(ex.from) || !idSet.has(ex.to) || ex.from === ex.to) continue;
    if (assignments[ex.from] === ex.to) errors.push(`${name(ex.from)} → ${name(ex.to)} kuralı ihlal edildi.`);
    if (ex.mutual && assignments[ex.to] === ex.from) errors.push(`${name(ex.to)} → ${name(ex.from)} (karşılıklı) kuralı ihlal edildi.`);
  }
  for (const g of r.groups || []) {
    const mem = new Set((g.memberIds || []).filter((id) => idSet.has(id)));
    for (const id of mem) if (mem.has(assignments[id]) && assignments[id] !== id) {
      errors.push(`${name(id)} aynı gruptaki ${name(assignments[id])} kişisine çıkmış.`);
    }
  }
  if (r.noReciprocal) {
    for (const id of ids) {
      const t = assignments[id];
      if (t !== undefined && t !== id && assignments[t] === id && id < t) errors.push(`${name(id)} ile ${name(t)} birbirine çıkmış.`);
    }
  }
  if (r.singleCycle && errors.length === 0 && ids.length > 0) {
    let cur = ids[0], len = 0;
    do { cur = assignments[cur]; len++; } while (cur !== ids[0] && len <= ids.length);
    if (len !== ids.length) errors.push('Sonuç tek bir zincir oluşturmuyor.');
  }
  return errors.length ? { ok: false, errors } : { ok: true, errors: [] };
}
