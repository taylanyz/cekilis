// State kalıcılığı (localStorage) + JSON dışa/içe aktarma.

export const STORAGE_KEY = 'cekilis-state-v1';

export function defaultState() {
  return {
    version: 1,
    event: { title: '', budget: '', date: '', note: '' },
    participants: [],
    rules: { exclusions: [], groups: [], noReciprocal: false, singleCycle: false },
    result: null,
  };
}

export function uid() {
  const b = new Uint8Array(6);
  globalThis.crypto.getRandomValues(b);
  return Array.from(b, (x) => (x % 36).toString(36)).join('') + Date.now().toString(36).slice(-3);
}

function ls() {
  try {
    const s = globalThis.localStorage;
    return s && typeof s.getItem === 'function' ? s : null;
  } catch {
    return null;
  }
}

const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Eksik alanları defaultlarla doldurur; yapısal olarak hatalıysa Türkçe Error fırlatır.
function normalizeState(raw) {
  if (!isObj(raw)) throw new Error('Dosya geçerli bir çekiliş verisi içermiyor.');
  if (raw.version !== undefined && raw.version !== 1) throw new Error(`Desteklenmeyen veri sürümü: ${raw.version}`);
  const s = defaultState();

  if (raw.event !== undefined) {
    if (!isObj(raw.event)) throw new Error('"event" alanı geçersiz.');
    for (const k of ['title', 'budget', 'date', 'note']) s.event[k] = str(raw.event[k]);
  }

  if (raw.participants !== undefined) {
    if (!Array.isArray(raw.participants)) throw new Error('"participants" alanı bir liste olmalı.');
    const seen = new Set();
    s.participants = raw.participants.map((p, i) => {
      if (!isObj(p) || typeof p.name !== 'string') throw new Error(`${i + 1}. katılımcı geçersiz (isim eksik).`);
      const id = typeof p.id === 'string' && p.id ? p.id : uid();
      if (seen.has(id)) throw new Error(`Tekrarlı katılımcı kimliği: ${id}`);
      seen.add(id);
      const out = { id, name: p.name };
      if (p.email != null) out.email = str(p.email);
      if (p.wishlist != null) out.wishlist = str(p.wishlist);
      return out;
    });
  }

  if (raw.rules !== undefined) {
    if (!isObj(raw.rules)) throw new Error('"rules" alanı geçersiz.');
    const r = raw.rules;
    if (r.exclusions !== undefined) {
      if (!Array.isArray(r.exclusions)) throw new Error('"rules.exclusions" bir liste olmalı.');
      s.rules.exclusions = r.exclusions
        .filter((e) => isObj(e) && typeof e.from === 'string' && typeof e.to === 'string')
        .map((e) => ({ from: e.from, to: e.to, mutual: !!e.mutual }));
    }
    if (r.groups !== undefined) {
      if (!Array.isArray(r.groups)) throw new Error('"rules.groups" bir liste olmalı.');
      s.rules.groups = r.groups.filter(isObj).map((g) => ({
        id: typeof g.id === 'string' && g.id ? g.id : uid(),
        name: str(g.name),
        memberIds: Array.isArray(g.memberIds) ? g.memberIds.filter((x) => typeof x === 'string') : [],
      }));
    }
    s.rules.noReciprocal = !!r.noReciprocal;
    s.rules.singleCycle = !!r.singleCycle;
  }

  if (isObj(raw.result) && isObj(raw.result.assignments)) {
    const a = {};
    for (const [k, v] of Object.entries(raw.result.assignments)) if (typeof v === 'string') a[k] = v;
    const seenMap = {};
    if (isObj(raw.result.seen)) for (const [k, v] of Object.entries(raw.result.seen)) if (v === true) seenMap[k] = true;
    s.result = { createdAt: str(raw.result.createdAt), assignments: a, seen: seenMap };
  }
  return s;
}

export function exportJSON(state) {
  return JSON.stringify(state, null, 2);
}

export function importJSON(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Dosya okunamadı: geçerli bir JSON değil.');
  }
  return normalizeState(raw);
}

export function loadState() {
  const s = ls();
  if (!s) return defaultState();
  try {
    const text = s.getItem(STORAGE_KEY);
    return text ? importJSON(text) : defaultState();
  } catch {
    return defaultState();
  }
}

export function saveState(state) {
  const s = ls();
  if (!s) return;
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* kota dolu vb. — sessizce yoksay */
  }
}
