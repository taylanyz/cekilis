// Yılbaşı Çekilişi — Frontend uygulama mantığı.
// Sadece CONTRACT.md'deki core API'leri kullanır.
import { validate, draw, verify } from './core/draw.js';
import { encodeReveal, decodeReveal } from './core/codec.js';
import { defaultState, loadState, saveState, exportJSON, importJSON, uid } from './core/storage.js';
import { $, $$, el, clear, prefersReducedMotion } from './ui/dom.js';
import { openModal, confirmDialog } from './ui/modal.js';
import { toast } from './ui/toast.js';
import { createSnow } from './ui/snow.js';
import { confettiBurst } from './ui/confetti.js';

const STEPS = ['Etkinlik', 'Katılımcılar', 'Kurallar', 'Çekiliş'];
const STEP_KEY = 'cekilis:step';
const SNOW_KEY = 'cekilis:snow';
const SEEN_KEY = 'cekilis:seen'; // eski sürümlerle uyum için; core storage artık result.seen'i de koruyor
const MIN_PEOPLE = 3;

let state = null;
let step = 0;
let distTab = 'links';
let appInited = false;
let drawing = false;
let snow = null;
let snowOn = false;
const groupDraft = new Set();

/* =========================================================
   Yardımcılar
   ========================================================= */

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
const nameKey = (s) => norm(s).toLocaleLowerCase('tr');
const byId = (id) => state.participants.find((p) => p.id === id);
const nameOf = (id) => byId(id)?.name ?? '(silinmiş kişi)';
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

function emptyRules() {
  return { exclusions: [], groups: [], noReciprocal: false, singleCycle: false };
}

/** Core'dan gelen state'i UI'ın güvenle kullanabileceği hale getirir. */
function normalize(s) {
  let d;
  try {
    d = defaultState();
  } catch {
    d = null;
  }
  d = d && typeof d === 'object' ? d : { version: 1, event: { title: '' }, participants: [], rules: emptyRules(), result: null };
  if (!s || typeof s !== 'object') s = d;
  s.version = s.version ?? 1;
  s.event = { ...(d.event || {}), ...(s.event || {}) };
  s.participants = Array.isArray(s.participants) ? s.participants.filter((p) => p && p.id) : [];
  s.rules = { ...emptyRules(), ...(d.rules || {}), ...(s.rules || {}) };
  if (!Array.isArray(s.rules.exclusions)) s.rules.exclusions = [];
  if (!Array.isArray(s.rules.groups)) s.rules.groups = [];
  s.rules.groups.forEach((g) => {
    if (!Array.isArray(g.memberIds)) g.memberIds = [];
  });
  if (!s.result || typeof s.result !== 'object' || !s.result.assignments) s.result = null;
  if (s.result && (typeof s.result.seen !== 'object' || !s.result.seen)) s.result.seen = {};
  // Katılımcı/kurallarla tutarsız sonuç (bozuk/elle düzenlenmiş yedek) boş link üretir: geçersiz say
  if (s.result) {
    let ok = false;
    try {
      ok = !!verify(s.participants, s.rules, s.result.assignments)?.ok;
    } catch {
      ok = false;
    }
    if (!ok) s.result = null;
  }
  return s;
}

function saveSeen() {
  try {
    if (state.result) {
      localStorage.setItem(SEEN_KEY, JSON.stringify({ createdAt: state.result.createdAt, seen: state.result.seen || {} }));
    } else {
      localStorage.removeItem(SEEN_KEY);
    }
  } catch {
    /* yok say */
  }
}

function restoreSeen() {
  if (!state.result) return;
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || 'null');
    if (raw && raw.createdAt === state.result.createdAt && raw.seen && typeof raw.seen === 'object') {
      state.result.seen = { ...raw.seen, ...(state.result.seen || {}) };
    }
  } catch {
    /* yok say */
  }
}

function persist() {
  saveSeen();
  try {
    saveState(state);
  } catch (e) {
    console.error(e);
    toast('Değişiklikler kaydedilemedi.', { type: 'error' });
  }
}

function commit() {
  persist();
  renderAll();
}

/**
 * Durumu değiştirir. Yapısal değişiklikte (katılımcı/kural) mevcut sonuç varsa
 * kullanıcıdan onay alır ve sonucu geçersiz sayar.
 */
async function mutate(fn, { structural = true } = {}) {
  if (structural && state.result) {
    const ok = await confirmDialog({
      title: 'Çekiliş sonucu silinecek',
      icon: '⚠️',
      message:
        'Bu değişiklik mevcut çekiliş sonucunu geçersiz kılar. Daha önce paylaştığın linkler artık doğru olmayacak ve yeniden çekiliş yapman gerekecek. Devam edilsin mi?',
      confirmLabel: 'Evet, değiştir',
      danger: true,
    });
    if (!ok) {
      renderAll();
      return false;
    }
    fn();
    state.result = null;
    commit();
    toast('Önceki çekiliş sonucu geçersiz sayıldı. Yeniden çekiliş yapmalısın.', { type: 'warn', timeout: 4500 });
    return true;
  }
  fn();
  commit();
  return true;
}

function runValidate() {
  try {
    const v = validate(state.participants, state.rules);
    if (v && typeof v === 'object') return { ok: !!v.ok, errors: Array.isArray(v.errors) ? v.errors : [] };
    return { ok: false, errors: ['Doğrulama sonucu okunamadı.'] };
  } catch (e) {
    return { ok: false, errors: [`Doğrulama yapılamadı: ${e?.message || e}`] };
  }
}

function avatar(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  const initial = [...norm(name)][0]?.toLocaleUpperCase('tr') || '?';
  return el('span', { class: 'avatar', 'aria-hidden': 'true', style: `--h:${h}`, text: initial });
}

function fmtDate(s) {
  if (!s) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function alertBox(node, v, { okTitle = 'Her şey yolunda!', okText = 'Kurallar uygun, çekiliş yapılabilir.' } = {}) {
  clear(node);
  node.className = `alert ${v.ok ? 'alert-ok' : 'alert-warn'}`;
  node.append(
    el('span', { class: 'alert-icon', 'aria-hidden': 'true', text: v.ok ? '✅' : '⚠️' }),
    v.ok
      ? el('div', {}, el('strong', { text: okTitle }), el('p', { text: okText }))
      : el(
          'div',
          {},
          el('strong', { text: 'Çekilişten önce düzeltilmesi gerekenler' }),
          el('ul', {}, v.errors.map((m) => el('li', { text: m }))),
        ),
  );
  return node;
}

async function copyText(text, okMsg) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    const ta = el('textarea', { value: text, readonly: true, style: 'position:fixed;top:-1000px;left:0;opacity:0' });
    document.body.append(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
  }
  if (ok) toast(okMsg, { type: 'success' });
  else toast('Kopyalanamadı. Linki elle seçip kopyalayabilirsin.', { type: 'error', timeout: 4500 });
  return ok;
}

/* =========================================================
   Kar efekti
   ========================================================= */

function readSnowPref() {
  try {
    const v = localStorage.getItem(SNOW_KEY);
    if (v === 'on') return true;
    if (v === 'off') return false;
  } catch {
    /* yok say */
  }
  return !prefersReducedMotion();
}

function setSnow(on, save = true) {
  snowOn = !!on;
  if (save) {
    try {
      localStorage.setItem(SNOW_KEY, snowOn ? 'on' : 'off');
    } catch {
      /* yok say */
    }
  }
  if (snowOn) snow.start();
  else snow.stop();
  $$('.snow-toggle').forEach((b) => {
    const label = snowOn ? 'Kar efektini kapat' : 'Kar efektini aç';
    b.setAttribute('aria-pressed', String(snowOn));
    b.setAttribute('aria-label', label);
    b.title = label;
  });
  $$('.snow-switch').forEach((i) => {
    i.checked = snowOn;
  });
}

/* =========================================================
   Yönlendirme
   ========================================================= */

function route() {
  if (/^#r=/.test(location.hash)) {
    $('#app').hidden = true;
    renderReveal(location.hash.slice(3));
  } else {
    document.body.classList.remove('is-reveal');
    const r = $('#reveal');
    r.hidden = true;
    clear(r);
    $('#app').hidden = false;
    if (!appInited) initApp();
    else renderAll();
  }
}

function boot() {
  snow = createSnow($('#snow'));
  $$('.snow-toggle').forEach((b) => b.addEventListener('click', () => setSnow(!snowOn)));
  setSnow(readSnowPref(), false);
  window.addEventListener('hashchange', route);
  route();
}

/* =========================================================
   Organizatör uygulaması
   ========================================================= */

function initApp() {
  appInited = true;
  try {
    state = normalize(loadState());
  } catch (e) {
    console.error(e);
    state = normalize(null);
  }
  restoreSeen();
  try {
    step = clamp(Number(sessionStorage.getItem(STEP_KEY)) || 0, 0, 3);
  } catch {
    step = 0;
  }
  bindStepper();
  bindEvent();
  bindPeople();
  bindRules();
  bindTools();
  renderAll();
  setStep(step, { scroll: false });
}

function renderAll() {
  renderHeader();
  renderEvent();
  renderPeople();
  renderRules();
  renderDraw();
  renderStepper();
}

function renderHeader() {
  const t = norm(state.event.title);
  $('#brand-sub').textContent = t || 'Arkadaşlarla gizli hediyeleşme';
  document.title = t ? `${t} · Yılbaşı Çekilişi 🎁` : 'Yılbaşı Çekilişi 🎁';
}

/* ---------- Stepper ---------- */

function stepDone(i) {
  switch (i) {
    case 0:
      return !!norm(state.event.title);
    case 1:
      return state.participants.length >= MIN_PEOPLE;
    case 2:
      return state.participants.length >= MIN_PEOPLE && runValidate().ok;
    case 3:
      return !!state.result;
    default:
      return false;
  }
}

function bindStepper() {
  const tabs = $$('.step[role="tab"]');
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => setStep(i));
    t.addEventListener('keydown', (e) => {
      let n = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') n = 0;
      else if (e.key === 'End') n = tabs.length - 1;
      if (n != null) {
        e.preventDefault();
        setStep(n, { focusTab: true });
      }
    });
  });
  $('#prev-step').addEventListener('click', () => setStep(step - 1));
  $('#next-step').addEventListener('click', () => setStep(step + 1));
}

function setStep(i, { focusTab = false, scroll = true } = {}) {
  step = clamp(i, 0, STEPS.length - 1);
  try {
    sessionStorage.setItem(STEP_KEY, String(step));
  } catch {
    /* yok say */
  }
  $$('.step[role="tab"]').forEach((t, j) => {
    const sel = j === step;
    t.setAttribute('aria-selected', String(sel));
    t.tabIndex = sel ? 0 : -1;
    t.classList.toggle('active', sel);
  });
  $$('.panel[role="tabpanel"]').forEach((p, j) => {
    p.hidden = j !== step;
    if (j === step) {
      p.classList.remove('enter');
      void p.offsetWidth; // animasyonu yeniden tetikle
      p.classList.add('enter');
    }
  });
  if (focusTab) $(`#tab-${step}`).focus();

  const prev = $('#prev-step');
  const next = $('#next-step');
  prev.hidden = step === 0;
  next.hidden = step === STEPS.length - 1;
  if (step < STEPS.length - 1) next.textContent = `${STEPS[step + 1]} →`;
  if (step > 0) prev.textContent = `← ${STEPS[step - 1]}`;
  $('#step-progress-bar').style.width = `${(step / (STEPS.length - 1)) * 100}%`;

  if (step === 3) renderDraw();
  if (scroll) window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function renderStepper() {
  $$('.step[role="tab"]').forEach((t, i) => t.classList.toggle('done', stepDone(i)));
  $('#badge-people').textContent = String(state.participants.length);
  const r = state.rules;
  const nRules = r.exclusions.length + r.groups.length + (r.noReciprocal ? 1 : 0) + (r.singleCycle ? 1 : 0);
  $('#badge-rules').textContent = String(nRules);
}

/* ---------- 1. Etkinlik ---------- */

const EVENT_FIELDS = { title: '#ev-title', budget: '#ev-budget', date: '#ev-date', note: '#ev-note' };

function bindEvent() {
  for (const [key, sel] of Object.entries(EVENT_FIELDS)) {
    $(sel).addEventListener('input', (e) => {
      state.event[key] = e.target.value;
      persist();
      if (key === 'title') {
        renderHeader();
        renderStepper();
      }
    });
  }
}

function renderEvent() {
  for (const [key, sel] of Object.entries(EVENT_FIELDS)) {
    const f = $(sel);
    if (document.activeElement !== f) f.value = state.event[key] ?? '';
  }
}

/* ---------- 2. Katılımcılar ---------- */

function bindPeople() {
  $('#add-person-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('#person-name');
    const added = await addPeople([input.value]);
    if (added) input.value = '';
    input.focus();
  });
  $('#bulk-add').addEventListener('click', async () => {
    const ta = $('#bulk-input');
    const lines = ta.value.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''));
    if (!lines.some((l) => norm(l))) {
      toast('Önce her satıra bir isim gelecek şekilde liste yapıştır.', { type: 'warn' });
      ta.focus();
      return;
    }
    const added = await addPeople(lines);
    if (added) ta.value = '';
  });
}

async function addPeople(rawNames) {
  const existing = new Set(state.participants.map((p) => nameKey(p.name)));
  const toAdd = [];
  let dup = 0;
  for (const raw of rawNames) {
    const n = norm(raw).slice(0, 40);
    if (!n) continue;
    const k = nameKey(n);
    if (existing.has(k)) {
      dup++;
      continue;
    }
    existing.add(k);
    toAdd.push({ id: uid(), name: n });
  }
  if (!toAdd.length) {
    if (dup) toast(dup === 1 ? 'Bu isim zaten listede.' : `${dup} isim zaten listede.`, { type: 'warn' });
    else toast('Lütfen bir isim yaz.', { type: 'warn' });
    return 0;
  }
  const ok = await mutate(() => state.participants.push(...toAdd));
  if (!ok) return 0;
  const msg = toAdd.length === 1 ? `${toAdd[0].name} eklendi 🎉` : `${toAdd.length} kişi eklendi 🎉`;
  toast(dup ? `${msg} (${dup} tekrar eden isim atlandı)` : msg, { type: 'success' });
  return toAdd.length;
}

function renderPeople() {
  const list = clear($('#people-list'));
  const n = state.participants.length;
  $('#people-empty').hidden = n > 0;
  list.hidden = n === 0;
  const hint = $('#people-hint');
  hint.textContent =
    n >= MIN_PEOPLE ? `${n} katılımcı hazır ✓` : `En az ${MIN_PEOPLE} katılımcı gerekli (${MIN_PEOPLE - n} kişi daha ekle).`;
  hint.classList.toggle('hint-ok', n >= MIN_PEOPLE);

  state.participants.forEach((p, i) => {
    list.append(
      el(
        'li',
        { class: 'person', style: `--i:${Math.min(i, 12)}` },
        avatar(p.name),
        el(
          'div',
          { class: 'person-main' },
          el('span', { class: 'person-name', text: p.name }),
          p.wishlist
            ? el('span', { class: 'person-wish', text: `🎁 ${p.wishlist}` })
            : el('span', { class: 'person-wish muted', text: 'Dilek listesi yok' }),
        ),
        el(
          'div',
          { class: 'person-actions' },
          el('button', {
            class: 'icon-btn',
            type: 'button',
            title: 'Düzenle',
            'aria-label': `${p.name}: düzenle`,
            onclick: () => editPerson(p.id),
          }, '✏️'),
          el('button', {
            class: 'icon-btn icon-danger',
            type: 'button',
            title: 'Sil',
            'aria-label': `${p.name}: sil`,
            onclick: () => removePerson(p.id),
          }, '🗑️'),
        ),
      ),
    );
  });
}

function field(id, labelText, control, help) {
  return el(
    'div',
    { class: 'field' },
    el('label', { for: id }, labelText),
    control,
    help ? el('small', { class: 'help', text: help }) : null,
  );
}

async function editPerson(id) {
  const p = byId(id);
  if (!p) return;
  const nameIn = el('input', { id: 'edit-name', type: 'text', maxlength: '40', value: p.name, autocomplete: 'off' });
  const wishIn = el('textarea', {
    id: 'edit-wish',
    rows: '4',
    maxlength: '500',
    placeholder: 'Örn. kitap, kupa, bitki, sıcak çorap… 🧦',
    value: p.wishlist || '',
  });
  const err = el('p', { class: 'field-error', role: 'alert' });

  const res = await openModal({
    title: 'Katılımcıyı düzenle',
    initialFocus: nameIn,
    body: (close) =>
      el(
        'form',
        {
          id: 'edit-form',
          class: 'modal-form',
          novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const n = norm(nameIn.value);
            if (!n) {
              err.textContent = 'İsim boş olamaz.';
              nameIn.focus();
              return;
            }
            if (state.participants.some((x) => x.id !== id && nameKey(x.name) === nameKey(n))) {
              err.textContent = 'Bu isimde başka bir katılımcı var.';
              nameIn.focus();
              return;
            }
            close({ name: n, wishlist: wishIn.value.trim() });
          },
        },
        field('edit-name', 'İsim', nameIn),
        field('edit-wish', 'Dilek listesi (opsiyonel)', wishIn, 'Ona hediye alacak kişinin linkinde görünecek.'),
        err,
      ),
    actions: [
      { label: 'Vazgeç', value: null, variant: 'ghost' },
      { label: 'Kaydet', variant: 'primary', submit: 'edit-form' },
    ],
  });
  if (!res) return;
  const wishChanged = (p.wishlist || '') !== res.wishlist;
  await mutate(
    () => {
      p.name = res.name;
      p.wishlist = res.wishlist;
    },
    { structural: false },
  );
  toast('Kaydedildi ✓', { type: 'success' });
  if (state.result && wishChanged) {
    toast('Linkleri zaten paylaştıysan, güncel dilek listesi için ilgili linki yeniden gönder.', { type: 'info', timeout: 5000 });
  }
}

async function removePerson(id) {
  const p = byId(id);
  if (!p) return;
  const snapshot = JSON.stringify({ participants: state.participants, rules: state.rules });
  const hadResult = !!state.result;
  const ok = await mutate(() => {
    state.participants = state.participants.filter((x) => x.id !== id);
    state.rules.exclusions = state.rules.exclusions.filter((x) => x.from !== id && x.to !== id);
    state.rules.groups = state.rules.groups
      .map((g) => ({ ...g, memberIds: g.memberIds.filter((m) => m !== id) }))
      .filter((g) => g.memberIds.length > 0);
    groupDraft.delete(id);
  });
  if (!ok) return;
  if (hadResult) {
    toast(`${p.name} silindi.`, { type: 'info' });
    return;
  }
  toast(`${p.name} silindi.`, {
    type: 'info',
    action: {
      label: 'Geri al',
      onClick: async () => {
        const s = JSON.parse(snapshot);
        const done = await mutate(() => {
          state.participants = s.participants;
          state.rules = s.rules;
        });
        if (done) toast('Geri alındı ✓', { type: 'success' });
      },
    },
  });
}

/* ---------- 3. Kurallar ---------- */

function bindRules() {
  $('#ex-form').addEventListener('submit', addExclusion);
  $('#group-form').addEventListener('submit', addGroup);
  for (const k of ['noReciprocal', 'singleCycle']) {
    $(`#rule-${k}`).addEventListener('change', async (e) => {
      const v = e.target.checked;
      const ok = await mutate(() => {
        state.rules[k] = v;
      });
      if (ok) toast(v ? 'Kural açıldı ✓' : 'Kural kapatıldı', { type: 'info', timeout: 1800 });
    });
  }
}

function exclusionSentence(x) {
  const a = nameOf(x.from);
  const b = nameOf(x.to);
  return x.mutual ? `${a} ve ${b} birbirine çıkmasın` : `${a} için ${b} çıkmasın`;
}

async function addExclusion(e) {
  e.preventDefault();
  const from = $('#ex-from').value;
  const to = $('#ex-to').value;
  const mutual = $('#ex-mutual').checked;
  if (!from || !to) {
    toast('Önce iki kişi seç.', { type: 'warn' });
    (from ? $('#ex-to') : $('#ex-from')).focus();
    return;
  }
  if (from === to) {
    toast('Kimse zaten kendine çıkmaz 🙂 Farklı iki kişi seç.', { type: 'warn' });
    return;
  }
  const ex = state.rules.exclusions;
  const existing = ex.find(
    (x) => (x.from === from && x.to === to) || (x.from === to && x.to === from && (x.mutual || mutual)),
  );
  if (existing) {
    const covers = existing.mutual || (existing.from === from && existing.to === to && !mutual);
    if (covers) {
      toast('Bu kural zaten var.', { type: 'warn' });
      return;
    }
    const ok = await mutate(() => {
      existing.mutual = true;
    });
    if (ok) toast('Kural karşılıklı olarak güncellendi ✓', { type: 'success' });
    return;
  }
  const ok = await mutate(() => ex.push({ from, to, mutual }));
  if (ok) {
    toast(`Kural eklendi: ${exclusionSentence({ from, to, mutual })}`, { type: 'success' });
    $('#ex-from').value = '';
    $('#ex-to').value = '';
    $('#ex-mutual').checked = false;
    $('#ex-from').focus();
  }
}

async function removeExclusion(x) {
  await mutate(() => {
    state.rules.exclusions = state.rules.exclusions.filter((r) => r !== x);
  });
}

async function addGroup(e) {
  e.preventDefault();
  const nameIn = $('#group-name');
  const members = [...groupDraft].filter((id) => byId(id));
  if (members.length < 2) {
    toast('Grupta en az 2 kişi olmalı. Üyeleri seçmek için isimlere dokun.', { type: 'warn' });
    $('#group-picker button')?.focus();
    return;
  }
  const name = norm(nameIn.value) || `Grup ${state.rules.groups.length + 1}`;
  const ok = await mutate(() => state.rules.groups.push({ id: uid(), name, memberIds: members }));
  if (ok) {
    groupDraft.clear();
    nameIn.value = '';
    renderRules();
    toast(`"${name}" grubu oluşturuldu ✓`, { type: 'success' });
  }
}

async function toggleGroupMember(gid, pid) {
  const g = state.rules.groups.find((x) => x.id === gid);
  if (!g) return;
  const ok = await mutate(() => {
    g.memberIds = g.memberIds.includes(pid) ? g.memberIds.filter((m) => m !== pid) : [...g.memberIds, pid];
  });
  if (ok) {
    $(`[data-g="${CSS.escape(gid)}"][data-p="${CSS.escape(pid)}"]`)?.focus();
  }
}

async function removeGroup(g) {
  const ok = await mutate(() => {
    state.rules.groups = state.rules.groups.filter((x) => x.id !== g.id);
  });
  if (ok) toast(`"${g.name}" grubu silindi.`, { type: 'info' });
}

function fillSelect(sel, placeholder) {
  const cur = sel.value;
  clear(sel);
  sel.append(el('option', { value: '', text: placeholder }));
  state.participants.forEach((p) => sel.append(el('option', { value: p.id, text: p.name })));
  sel.value = state.participants.some((p) => p.id === cur) ? cur : '';
}

function renderRules() {
  const people = state.participants;
  const r = state.rules;

  // Uyarı kutusu
  alertBox($('#rules-alert'), runValidate());

  // Hariç tutma formu
  fillSelect($('#ex-from'), 'Kişi seç…');
  fillSelect($('#ex-to'), 'Kişi seç…');
  const tooFew = people.length < 2;
  $$('#ex-form select, #ex-form input, #ex-form button').forEach((c) => {
    c.disabled = tooFew;
  });

  const exList = clear($('#ex-list'));
  if (!r.exclusions.length) {
    exList.append(el('li', { class: 'rule-empty muted', text: 'Henüz kural yok. Herkes herkese çıkabilir.' }));
  }
  r.exclusions.forEach((x) => {
    const sentence = exclusionSentence(x);
    exList.append(
      el(
        'li',
        { class: 'rule' },
        el(
          'div',
          { class: 'rule-main' },
          el(
            'div',
            { class: 'rule-line', 'aria-hidden': 'true' },
            el('strong', { text: nameOf(x.from) }),
            el('span', { class: `rule-arrow${x.mutual ? ' mutual' : ''}`, text: x.mutual ? '⇹' : '↛' }),
            el('strong', { text: nameOf(x.to) }),
          ),
          el('small', { class: 'rule-sentence', text: sentence }),
        ),
        el('span', { class: `tag${x.mutual ? ' tag-gold' : ''}`, text: x.mutual ? 'karşılıklı' : 'tek yön' }),
        el('button', {
          class: 'icon-btn icon-danger',
          type: 'button',
          title: 'Kuralı sil',
          'aria-label': `Kuralı sil: ${sentence}`,
          onclick: () => removeExclusion(x),
        }, '✕'),
      ),
    );
  });

  // Grup seçici (taslak)
  for (const id of [...groupDraft]) if (!byId(id)) groupDraft.delete(id);
  const picker = clear($('#group-picker'));
  if (!people.length) picker.append(el('p', { class: 'muted small', text: 'Önce katılımcı ekle.' }));
  people.forEach((p) => {
    const btn = el('button', {
      class: 'chip',
      type: 'button',
      'aria-pressed': String(groupDraft.has(p.id)),
      onclick: () => {
        const on = !groupDraft.has(p.id);
        if (on) groupDraft.add(p.id);
        else groupDraft.delete(p.id);
        btn.setAttribute('aria-pressed', String(on));
      },
    }, el('span', { class: 'chip-check', 'aria-hidden': 'true', text: '✓' }), p.name);
    picker.append(btn);
  });

  // Grup listesi
  const gl = clear($('#group-list'));
  r.groups.forEach((g) => {
    gl.append(
      el(
        'div',
        { class: 'group-card' },
        el(
          'div',
          { class: 'group-head' },
          el('strong', { class: 'group-name', text: g.name }),
          el('span', { class: 'tag', text: `${g.memberIds.length} kişi` }),
          el('button', {
            class: 'icon-btn icon-danger',
            type: 'button',
            title: 'Grubu sil',
            'aria-label': `${g.name} grubunu sil`,
            onclick: () => removeGroup(g),
          }, '✕'),
        ),
        el(
          'div',
          { class: 'chips', role: 'group', 'aria-label': `${g.name} üyeleri` },
          people.map((p) =>
            el('button', {
              class: 'chip chip-sm',
              type: 'button',
              'data-g': g.id,
              'data-p': p.id,
              'aria-pressed': String(g.memberIds.includes(p.id)),
              onclick: () => toggleGroupMember(g.id, p.id),
            }, el('span', { class: 'chip-check', 'aria-hidden': 'true', text: '✓' }), p.name),
          ),
        ),
      ),
    );
  });

  $('#rule-noReciprocal').checked = !!r.noReciprocal;
  $('#rule-singleCycle').checked = !!r.singleCycle;
}

/* ---------- 4. Çekiliş ---------- */

function givers() {
  if (!state.result) return [];
  return state.participants.filter((p) => state.result.assignments[p.id] != null);
}

function revealData(giverId) {
  const g = byId(giverId);
  const r = byId(state.result?.assignments?.[giverId]);
  if (!g || !r) return null;
  return { giver: g.name, receiver: r.name, wishlist: r.wishlist || '', event: { ...state.event } };
}

function revealLink(giverId) {
  const data = revealData(giverId);
  if (!data) return '';
  return `${location.origin}${location.pathname}#r=${encodeReveal(data)}`;
}

function renderDraw() {
  const root = clear($('#draw-root'));
  if (!root) return;
  if (!state.result) renderDrawIntro(root);
  else renderDistribution(root);
}

function renderDrawIntro(root) {
  const v = runValidate();
  const ev = state.event;
  const r = state.rules;
  const nRules = r.exclusions.length + r.groups.length;
  const chips = [
    `👥 ${state.participants.length} katılımcı`,
    `🚫 ${nRules} kural`,
    ev.budget ? `💰 ${ev.budget}` : null,
    ev.date ? `📅 ${fmtDate(ev.date)}` : null,
    r.noReciprocal ? '🔁 Karşılıklı yok' : null,
    r.singleCycle ? '⛓️ Tek zincir' : null,
  ].filter(Boolean);

  const btn = el('button', {
    class: 'btn btn-draw',
    type: 'button',
    disabled: !v.ok || drawing,
    onclick: () => doDraw(),
  }, el('span', { class: 'btn-draw-icon', 'aria-hidden': 'true', text: '🎁' }), el('span', { text: 'Çekilişi Yap' }));

  root.append(
    el(
      'div',
      { class: 'card glass draw-hero' },
      el('div', { class: 'draw-orb', 'aria-hidden': 'true' }, el('span', { text: '🎅' })),
      el('h2', { class: 'draw-title', text: norm(ev.title) || 'Her şey hazır mı?' }),
      el('ul', { class: 'meta-chips', 'aria-label': 'Özet' }, chips.map((c) => el('li', { text: c }))),
      btn,
      el('p', { class: 'muted draw-note', text: 'Sonuçlar sana gösterilmeyecek — sürpriz bozulmasın diye 🤫 Ardından herkese kendi gizli linkini gönderebilirsin.' }),
    ),
    alertBox(el('div', { class: 'alert', role: 'status' }), v, {
      okTitle: 'Çekilişe hazır!',
      okText: 'Tüm kurallar uygun. Büyük butona basabilirsin.',
    }),
  );
}

async function doDraw() {
  if (drawing) return;
  const v = runValidate();
  if (!v.ok) {
    renderDraw();
    toast('Çekilişten önce uyarıları düzeltmelisin.', { type: 'warn' });
    return;
  }
  drawing = true;
  let res;
  try {
    res = draw(state.participants, state.rules);
  } catch (e) {
    res = { ok: false, errors: [`Beklenmeyen hata: ${e?.message || e}`] };
  }
  if (!res || typeof res !== 'object') res = { ok: false, errors: ['Çekiliş sonucu okunamadı.'] };
  await playShuffle(!!res.ok);
  drawing = false;

  if (!res.ok) {
    renderDraw();
    await openModal({
      title: 'Çekiliş yapılamadı 😕',
      body: el(
        'div',
        {},
        el('p', { text: 'Bu kurallarla herkesin birine hediye alabileceği bir eşleşme bulunamadı:' }),
        el('ul', { class: 'error-list' }, (res.errors || []).map((m) => el('li', { text: m }))),
        el('p', { class: 'muted', text: 'Bazı kuralları gevşetip tekrar deneyebilirsin.' }),
      ),
      actions: [
        { label: 'Kapat', value: false, variant: 'ghost' },
        { label: 'Kurallara git', value: true, variant: 'primary' },
      ],
    }).then((go) => go && setStep(2));
    return;
  }

  state.result = { createdAt: new Date().toISOString(), assignments: res.assignments, seen: {} };
  distTab = 'links';
  commit();
  toast('Çekiliş tamamlandı! 🎉 Şimdi linkleri dağıt.', { type: 'success', timeout: 3500 });
  const c = $('#confetti');
  confettiBurst(c, { count: 120 });
}

function playShuffle(success) {
  return new Promise((resolve) => {
    const names = state.participants.map((p) => p.name);
    const n = Math.min(7, names.length);
    const cards = Array.from({ length: n }, (_, i) =>
      el('div', { class: 'shuffle-card', style: `--i:${i};--dir:${i % 2 ? -1 : 1}` }, el('span', { text: names[i] })),
    );
    const label = el('p', { class: 'shuffle-label', text: 'İsimler karıştırılıyor…' });
    const ov = el(
      'div',
      { class: 'shuffle-overlay', role: 'status', 'aria-live': 'assertive' },
      el('div', { class: 'shuffle-deck', 'aria-hidden': 'true' }, cards),
      label,
    );
    document.body.append(ov);
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));

    const quick = prefersReducedMotion();
    const total = quick ? 700 : 2400;
    let k = 0;
    const iv = quick
      ? 0
      : setInterval(() => {
          k++;
          cards.forEach((c, i) => {
            c.firstChild.textContent = names[(i + k) % names.length];
          });
        }, 150);
    setTimeout(() => {
      clearInterval(iv);
      label.textContent = success ? 'Eşleşmeler hazır! 🎉' : 'Hmm, bir sorun var…';
      ov.classList.add('done');
    }, total - 600);
    setTimeout(() => {
      ov.classList.remove('show');
      setTimeout(() => {
        ov.remove();
        resolve();
      }, quick ? 0 : 280);
    }, total);
  });
}

function renderDistribution(root) {
  const res = state.result;
  const created = new Date(res.createdAt);
  const when = Number.isNaN(created.getTime())
    ? ''
    : created.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  root.append(
    el(
      'div',
      { class: 'card glass done-banner' },
      el('span', { class: 'done-icon', 'aria-hidden': 'true', text: '🎉' }),
      el(
        'div',
        {},
        el('h2', { text: 'Çekiliş tamamlandı!' }),
        el('p', { class: 'muted', text: `${when ? `${when} · ` : ''}Sonuçlar gizli. Şimdi herkese kendi eşleşmesini ilet.` }),
      ),
    ),
  );

  // Dağıtım sekmeleri
  const tabDefs = [
    { id: 'links', label: '🔗 Linkler' },
    { id: 'device', label: '📱 Tek cihaz' },
  ];
  const tablist = el('div', { class: 'seg', role: 'tablist', 'aria-label': 'Dağıtım yöntemi' });
  tabDefs.forEach((t, i) => {
    const sel = distTab === t.id;
    tablist.append(
      el('button', {
        class: 'seg-btn',
        type: 'button',
        role: 'tab',
        id: `dist-tab-${t.id}`,
        'aria-controls': 'dist-panel',
        'aria-selected': String(sel),
        tabindex: sel ? '0' : '-1',
        onclick: () => {
          distTab = t.id;
          renderDraw();
          $(`#dist-tab-${t.id}`)?.focus();
        },
        onkeydown: (e) => {
          if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const n = tabDefs.length;
            const j = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowLeft' ? (i - 1 + n) % n : (i + 1) % n;
            distTab = tabDefs[j].id;
            renderDraw();
            $(`#dist-tab-${distTab}`)?.focus();
          }
        },
      }, t.label),
    );
  });

  const panel = el('div', {
    class: 'card glass dist-panel',
    id: 'dist-panel',
    role: 'tabpanel',
    'aria-labelledby': `dist-tab-${distTab}`,
  });
  if (distTab === 'links') renderLinksPanel(panel);
  else renderDevicePanel(panel);

  root.append(
    tablist,
    panel,
    el(
      'div',
      { class: 'danger-zone' },
      el('button', { class: 'btn btn-ghost', type: 'button', onclick: showAllResults }, '👁️ Tüm sonuçları göster'),
      el('button', { class: 'btn btn-ghost btn-ghost-danger', type: 'button', onclick: redraw }, '🔄 Yeniden çek'),
    ),
  );
}

function waLink(giver, link) {
  const title = norm(state.event.title) || 'Yılbaşı Çekilişi';
  const msg = `🎄 ${title}\nMerhaba ${giver}! Çekilişte kime hediye alacağını görmek için bu linke tıkla (kimseye gösterme 🤫):\n${link}`;
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

function renderLinksPanel(panel) {
  const list = givers();
  let links;
  try {
    links = list.map((g) => ({ g, link: revealLink(g.id) }));
  } catch (e) {
    panel.append(el('p', { class: 'field-error', text: `Linkler oluşturulamadı: ${e?.message || e}` }));
    return;
  }

  panel.append(
    el(
      'div',
      { class: 'panel-head' },
      el(
        'div',
        {},
        el('h3', { text: 'Kişiye özel gizli linkler' }),
        el('p', { class: 'muted small', text: 'Her linki sadece sahibine gönder. Linkin içeriği gizlenmiş durumda, açmadıkça kimin çıktığını göremezsin.' }),
      ),
      el('button', {
        class: 'btn btn-secondary',
        type: 'button',
        onclick: () => copyText(links.map(({ g, link }) => `${g.name}: ${link}`).join('\n'), 'Tüm linkler kopyalandı 📋'),
      }, '📋 Tüm linkleri kopyala'),
    ),
  );

  const ul = el('ul', { class: 'link-list' });
  links.forEach(({ g, link }, i) => {
    ul.append(
      el(
        'li',
        { class: 'link-row', style: `--i:${Math.min(i, 12)}` },
        avatar(g.name),
        el(
          'div',
          { class: 'link-main' },
          el('span', { class: 'link-name', text: g.name }),
          el('input', {
            class: 'link-input',
            type: 'text',
            readonly: true,
            value: link,
            'aria-label': `${g.name} için gizli link`,
            onfocus: (e) => e.target.select(),
          }),
        ),
        el(
          'div',
          { class: 'link-actions' },
          el('button', {
            class: 'btn btn-sm btn-secondary',
            type: 'button',
            'aria-label': `${g.name} linkini kopyala`,
            onclick: () => copyText(link, `${g.name} için link kopyalandı 📋`),
          }, '📋 Kopyala'),
          el('a', {
            class: 'btn btn-sm btn-whatsapp',
            href: waLink(g.name, link),
            target: '_blank',
            rel: 'noopener noreferrer',
            'aria-label': `${g.name} linkini WhatsApp ile gönder`,
          }, '💬 WhatsApp'),
        ),
      ),
    );
  });
  panel.append(ul);
}

function renderDevicePanel(panel) {
  const list = givers();
  const seen = state.result.seen || (state.result.seen = {});
  const nSeen = list.filter((g) => seen[g.id]).length;

  panel.append(
    el(
      'div',
      { class: 'panel-head' },
      el(
        'div',
        {},
        el('h3', { text: 'Telefonu elden ele dolaştır' }),
        el('p', { class: 'muted small', text: 'Herkes kendi adına dokunur, eşleşmesini görür ve kapatır. Kart bir kez açılabilir.' }),
      ),
      nSeen
        ? el('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: resetSeen }, '↺ Görülmeleri sıfırla')
        : null,
    ),
    el(
      'div',
      { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(list.length), 'aria-valuenow': String(nSeen), 'aria-label': 'Kartını gören kişi sayısı' },
      el('span', { class: 'progress-bar', style: `width:${list.length ? (nSeen / list.length) * 100 : 0}%` }),
    ),
    el('p', { class: 'small muted progress-text', text: `${nSeen} / ${list.length} kişi kartını gördü` + (nSeen === list.length && list.length ? ' 🎉' : '') }),
  );

  const grid = el('div', { class: 'device-grid' });
  list.forEach((g) => {
    const isSeen = !!seen[g.id];
    grid.append(
      el('button', {
        class: `device-btn${isSeen ? ' seen' : ''}`,
        type: 'button',
        disabled: isSeen,
        'aria-label': isSeen ? `${g.name}: görüldü` : `${g.name}: kartını aç`,
        onclick: () => openDeviceReveal(g.id),
      }, avatar(g.name), el('span', { class: 'device-name', text: g.name }), el('span', { class: 'device-status', text: isSeen ? 'görüldü ✓' : 'Dokun ve aç' })),
    );
  });
  panel.append(grid);
}

async function openDeviceReveal(id) {
  const g = byId(id);
  if (!g || !state.result || state.result.seen?.[id]) return;
  const sure = await openModal({
    title: `Sen gerçekten ${g.name} misin?`,
    body: el(
      'div',
      { class: 'confirm-body' },
      el('p', { class: 'confirm-icon', 'aria-hidden': 'true', text: '👀' }),
      el('p', { text: `Başkaları bakmasın! Ekranı sadece ${g.name} görsün. Kart kapandıktan sonra bir daha açılamaz.` }),
    ),
    dismissValue: false,
    actions: [
      { label: 'Hayır, değilim', value: false, variant: 'ghost' },
      { label: 'Evet, benim', value: true, variant: 'primary', autofocus: true },
    ],
  });
  if (!sure) return;
  const data = revealData(id);
  if (!data) return;
  const fx = el('canvas', { class: 'modal-confetti', 'aria-hidden': 'true' });
  await openModal({
    title: `${g.name}, işte eşleşmen! 🎁`,
    className: 'modal-reveal',
    body: el('div', { class: 'modal-reveal-body' }, fx, buildRevealCard(data)),
    actions: [{ label: 'Gördüm, kapat 🤫', value: true, variant: 'primary' }],
    onOpen: () => setTimeout(() => confettiBurst(fx, { count: 90, duration: 2600 }), 80),
  });
  state.result.seen = { ...(state.result.seen || {}), [id]: true };
  persist();
  renderDraw();
  renderStepper();
  toast(`${g.name} kartını gördü ✓ Telefonu sıradaki kişiye ver.`, { type: 'success' });
}

async function resetSeen() {
  const ok = await confirmDialog({
    title: 'Görülmeler sıfırlansın mı?',
    message: 'Herkesin kartı yeniden açılabilir hale gelecek. Eşleşmeler değişmez.',
    confirmLabel: 'Sıfırla',
  });
  if (!ok) return;
  state.result.seen = {};
  persist();
  renderDraw();
  toast('Görülmeler sıfırlandı.', { type: 'info' });
}

async function showAllResults() {
  const a = await confirmDialog({
    title: 'Tüm sonuçları göster?',
    icon: '🙈',
    message: 'Eğer sen de çekilişe katılıyorsan sürprizin bozulacak. Yalnızca gerçekten gerekiyorsa devam et.',
    confirmLabel: 'Devam et',
    danger: true,
  });
  if (!a) return;
  const b = await confirmDialog({
    title: 'Emin misin?',
    icon: '🫣',
    message: 'Son kez soruyoruz: tüm eşleşmeler ekranda görünecek. Etrafta kimsenin bakmadığından emin ol.',
    confirmLabel: 'Evet, göster',
    danger: true,
  });
  if (!b) return;
  const assign = state.result.assignments;
  await openModal({
    title: 'Tüm eşleşmeler',
    body: el(
      'ol',
      { class: 'all-results' },
      givers().map((g) =>
        el(
          'li',
          {},
          el('span', { text: g.name }),
          el('span', { class: 'arrow', 'aria-hidden': 'true', text: '→' }),
          el('span', { class: 'sr-only', text: ' hediye alacak: ' }),
          el('strong', { text: nameOf(assign[g.id]) }),
        ),
      ),
    ),
    actions: [{ label: 'Kapat', value: true, variant: 'primary' }],
  });
}

async function redraw() {
  const ok = await confirmDialog({
    title: 'Yeniden çekilsin mi?',
    icon: '🔄',
    message: 'Mevcut sonuç silinecek ve yeni bir çekiliş yapılacak. Daha önce paylaştığın linkler geçersiz olur.',
    confirmLabel: 'Yeniden çek',
    danger: true,
  });
  if (!ok) return;
  state.result = null;
  persist();
  renderAll();
  doDraw();
}

/* ---------- Araçlar ---------- */

function bindTools() {
  $('#tools-btn').addEventListener('click', openTools);
  $('#import-file').addEventListener('change', onImportFile);
}

function toolButton(icon, title, desc, onclick, danger = false) {
  return el(
    'button',
    { class: `tool-btn${danger ? ' tool-danger' : ''}`, type: 'button', onclick },
    el('span', { class: 'tool-icon', 'aria-hidden': 'true', text: icon }),
    el('span', { class: 'tool-text' }, el('strong', { text: title }), el('small', { text: desc })),
  );
}

async function openTools() {
  const choice = await openModal({
    title: 'Araçlar',
    body: (close) =>
      el(
        'div',
        { class: 'tools' },
        toolButton('📤', 'JSON olarak dışa aktar', 'Tüm verileri yedek dosyası olarak indir. (Çekiliş sonucunu da içerir!)', () => close('export')),
        toolButton('📥', 'JSON içe aktar', 'Daha önce indirdiğin bir yedeği yükle.', () => close('import')),
        el(
          'label',
          { class: 'switch-row' },
          el('input', { type: 'checkbox', role: 'switch', class: 'snow-switch', checked: snowOn, onchange: (e) => setSnow(e.target.checked) }),
          el('span', { class: 'switch', 'aria-hidden': 'true' }),
          el('span', { class: 'switch-text' }, el('strong', { text: '❄️ Kar yağışı efekti' }), el('small', { text: 'Arka planda hafifçe kar yağar.' })),
        ),
        toolButton('🗑️', 'Her şeyi sıfırla', 'Etkinlik, katılımcılar, kurallar ve sonuç silinir.', () => close('reset'), true),
      ),
    actions: [{ label: 'Kapat', value: null, variant: 'ghost' }],
  });
  if (choice === 'export') doExport();
  else if (choice === 'import') $('#import-file').click();
  else if (choice === 'reset') doReset();
}

function doExport() {
  try {
    const text = exportJSON(state);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const a = el('a', { href: url, download: `cekilis-yedek-${stamp}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('Yedek dosyası indirildi 📤', { type: 'success' });
  } catch (e) {
    toast(`Dışa aktarılamadı: ${e?.message || e}`, { type: 'error' });
  }
}

async function onImportFile(e) {
  const input = e.target;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  let imported;
  try {
    const text = await file.text();
    imported = importJSON(text);
  } catch (err) {
    toast(err?.message || 'Dosya okunamadı.', { type: 'error', timeout: 5000 });
    return;
  }
  const hasData = state.participants.length || norm(state.event.title) || state.result;
  if (hasData) {
    const ok = await confirmDialog({
      title: 'Yedek yüklensin mi?',
      icon: '📥',
      message: 'Mevcut tüm veriler bu dosyadaki verilerle değiştirilecek.',
      confirmLabel: 'Yükle',
      danger: true,
    });
    if (!ok) return;
  }
  state = normalize(imported);
  groupDraft.clear();
  commit();
  toast('Yedek yüklendi ✓', { type: 'success' });
}

async function doReset() {
  const ok = await confirmDialog({
    title: 'Her şey sıfırlansın mı?',
    icon: '🗑️',
    message: 'Etkinlik bilgileri, katılımcılar, kurallar ve çekiliş sonucu kalıcı olarak silinecek. Bu işlem geri alınamaz.',
    confirmLabel: 'Evet, sıfırla',
    danger: true,
  });
  if (!ok) return;
  state = normalize(null);
  groupDraft.clear();
  commit();
  setStep(0);
  toast('Her şey sıfırlandı. Yeni bir çekilişe hazırsın! 🎄', { type: 'info' });
}

/* =========================================================
   Reveal (kişiye özel sonuç) ekranı
   ========================================================= */

function buildRevealCard(data) {
  const ev = data.event && typeof data.event === 'object' ? data.event : {};
  const meta = [
    ev.budget ? `💰 Bütçe: ${ev.budget}` : null,
    ev.date ? `📅 ${fmtDate(ev.date)}` : null,
  ].filter(Boolean);
  return el(
    'div',
    { class: 'reveal-card' },
    el('p', { class: 'reveal-label', text: 'Hediye alacağın kişi' }),
    el('p', { class: 'reveal-name', tabindex: '-1', text: data.receiver }),
    data.wishlist
      ? el('div', { class: 'wish' }, el('h3', { text: '🎁 Dilek listesi' }), el('p', { class: 'wish-text', text: data.wishlist }))
      : el('p', { class: 'wish-empty muted', text: 'Dilek listesi eklenmemiş — yaratıcılığını konuştur! ✨' }),
    meta.length ? el('ul', { class: 'meta-chips' }, meta.map((m) => el('li', { text: m }))) : null,
    ev.note ? el('p', { class: 'reveal-note', text: `📝 ${ev.note}` }) : null,
  );
}

function revealSnowButton() {
  const label = snowOn ? 'Kar efektini kapat' : 'Kar efektini aç';
  return el('button', {
    class: 'icon-btn snow-toggle reveal-snow',
    type: 'button',
    'aria-pressed': String(snowOn),
    'aria-label': label,
    title: label,
    onclick: () => setSnow(!snowOn),
  }, '❄️');
}

function safeDecode(token) {
  try {
    let d = decodeReveal(token);
    if (!d) {
      const dec = decodeURIComponent(token);
      if (dec !== token) d = decodeReveal(dec);
    }
    return d && typeof d === 'object' && d.receiver ? d : null;
  } catch {
    return null;
  }
}

function renderReveal(token) {
  document.body.classList.add('is-reveal');
  const root = clear($('#reveal'));
  root.hidden = false;
  const data = safeDecode(token);

  if (!data) {
    document.title = 'Link bozuk · Yılbaşı Çekilişi';
    root.append(
      revealSnowButton(),
      el(
        'main',
        { class: 'reveal-wrap reveal-broken' },
        el('div', { class: 'broken-emoji', 'aria-hidden': 'true', text: '🧩' }),
        el('h1', { class: 'reveal-title', text: 'Link bozuk' }),
        el('p', { class: 'lead', text: 'Bu link eksik ya da hatalı kopyalanmış görünüyor. Organizatörden linki yeniden göndermesini isteyebilirsin.' }),
        el('a', { class: 'btn btn-primary', href: location.pathname }, '🏠 Ana sayfaya git'),
      ),
    );
    return;
  }

  const ev = data.event && typeof data.event === 'object' ? data.event : {};
  document.title = '🎁 Çekiliş sonucun';

  // Alıcı adı kutu açılana kadar DOM'a yazılmaz
  const result = el('div', { class: 'reveal-result', hidden: true });
  const hint = el('p', { class: 'gift-hint', text: 'Kutuyu açmak için dokun 👆' });
  const gift = el(
    'button',
    { class: 'gift', type: 'button', 'aria-label': 'Hediye kutusunu aç' },
    el('span', { class: 'gift-glow', 'aria-hidden': 'true' }),
    el('span', { class: 'gift-body', 'aria-hidden': 'true' }),
    el('span', { class: 'gift-lid', 'aria-hidden': 'true' }, el('span', { class: 'gift-bow' })),
  );

  gift.addEventListener('click', () => {
    if (gift.classList.contains('open')) return;
    gift.classList.add('open');
    gift.setAttribute('aria-disabled', 'true');
    gift.setAttribute('aria-label', 'Hediye kutusu açıldı');
    hint.hidden = true;
    const delay = prefersReducedMotion() ? 0 : 650;
    setTimeout(() => {
      result.append(buildRevealCard(data));
      result.hidden = false;
      root.classList.add('opened');
      const r = gift.getBoundingClientRect();
      confettiBurst($('#confetti'), { x: r.left + r.width / 2, y: r.top + r.height / 3 });
      const nameEl = result.querySelector('.reveal-name');
      nameEl?.focus({ preventScroll: true });
      result.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    }, delay);
  });

  root.append(
    revealSnowButton(),
    el(
      'main',
      { class: 'reveal-wrap' },
      el('p', { class: 'eyebrow', text: norm(ev.title) || 'Yılbaşı Çekilişi' }),
      el('h1', { class: 'reveal-title' }, 'Merhaba ', el('span', { class: 'gold', text: data.giver || 'dostum' }), '! 👋'),
      el('p', { class: 'lead', text: 'Gizli Noel Baba görevin hazır. Bakalım bu yıl kime hediye alacaksın?' }),
      el('div', { class: 'gift-stage' }, gift),
      hint,
      result,
      el('p', { class: 'reveal-foot', text: '🤫 Bu linki kimseyle paylaşma — sürpriz bozulmasın!' }),
    ),
  );
}

/* ========================================================= */

boot();
