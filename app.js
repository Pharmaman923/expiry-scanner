import { toGray, prepareRegion, REGIONS, toRGBA } from './lib/prep.js?v=9';
import { parseExpiry } from './lib/parse.js?v=9';
import { Voice } from './lib/speech.js?v=9';
import * as db from './lib/db.js?v=9';

/* ------------------------------------------------------------------ i18n */
const MONTHS_AR = ['', 'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const I18N = {
  ar: {
    title: 'تاريخ الانتهاء', scan: 'صوّر العلبة', gallery: 'من صور الموبايل',
    history: 'التواريخ المحفوظة', empty: 'لسه ما صوّرت حاجة',
    label: 'تاريخ الانتهاء', replay: 'اسمع تاني', save: 'أيوه صح', retry: 'صوّر تاني',
    scanning: 'بحلل الصورة…', scanningSub: 'استنى شوية', cancel: 'إلغاء',
    safe: 'سليمة', soon: 'قربت تخلص', expired: 'خلصانة', monthLeft: 'فاضل', months: 'شهور',
    failed: 'مش قادر أقرأ التاريخ', failedSub: 'قرّب الكاميرا من التاريخ وصوّر تاني',
    manual: 'اختار بنفسك', chooseMonth: 'اختار الشهر', chooseYear: 'اختار السنة', next: 'التالي',
    detail: 'التاريخ', verify: 'تحقق من التاريخ', verifying: 'بتحقق…', delete: 'امسح', deleted: 'اتمسح',
    ok: 'التاريخ صح', diff: 'فيه اختلاف', saved: 'اتحفظ', settings: 'إعدادات', lang: 'اللغة',
    testVoice: 'اختبار الصوت', clearAll: 'امسح كل التواريخ', sure: 'متأكد؟', about: 'التطبيق بيشتغل من غير إنترنت بعد أول مرة.',
    readAs: 'اللي اتقرأ', storedAs: 'المحفوظ', scannedOn: 'اتصور',
    voiceModeLabel: 'نطق التاريخ', modeNames: 'بأسماء الشهور', modeNumbers: 'بأرقام',
  },
  en: {
    title: 'Expiry date', scan: 'Photograph the box', gallery: 'From phone photos',
    history: 'Saved dates', empty: 'Nothing scanned yet',
    label: 'Expiry date', replay: 'Hear it again', save: 'Yes, correct', retry: 'Scan again',
    scanning: 'Reading the photo…', scanningSub: 'One moment', cancel: 'Cancel',
    safe: 'OK', soon: 'Expiring soon', expired: 'Expired', monthLeft: '', months: 'months left',
    failed: 'Could not read the date', failedSub: 'Move the camera closer and scan again',
    manual: 'Pick it myself', chooseMonth: 'Pick the month', chooseYear: 'Pick the year', next: 'Next',
    detail: 'Date', verify: 'Check this date', verifying: 'Checking…', delete: 'Delete', deleted: 'Deleted',
    ok: 'The date is correct', diff: 'They differ', saved: 'Saved', settings: 'Settings', lang: 'Language',
    testVoice: 'Test the voice', clearAll: 'Delete all dates', sure: 'Sure?', about: 'Works offline after the first load.',
    readAs: 'Read as', storedAs: 'Saved', scannedOn: 'Photo',
    voiceModeLabel: 'Spoken date', modeNames: 'Month names', modeNumbers: 'Numbers',
  },
};

let lang = localStorage.getItem('expiry.lang') === 'en' ? 'en' : 'ar';
// spoken month: 'names' (نوفمبر) or 'numbers' (شهر ١١)
let voiceMode = localStorage.getItem('expiry.voiceMode') === 'numbers' ? 'numbers' : 'names';
const t = (k) => (I18N[lang][k] ?? I18N.ar[k] ?? k);

/* --------------------------------------------------------------- helpers */
const AR_D = '٠١٢٣٤٥٦٧٨٩';
const toAr = (s) => String(s).replace(/[0-9]/g, (d) => AR_D[+d]);
const num = (s) => (lang === 'ar' ? toAr(s) : String(s));
const $ = (id) => document.getElementById(id);

function monthName(m) {
  return lang === 'ar' ? MONTHS_AR[m] : MONTHS_EN[m];
}

function dateText(d) {
  if (!d || !d.y) return '—';
  const parts = [];
  if (d.d) parts.push(num(d.d));
  if (d.m) parts.push(voiceMode === 'numbers' ? num(d.m) : monthName(d.m));
  parts.push(num(d.y));
  return parts.join(voiceMode === 'numbers' ? ' / ' : ' ');
}

function dateSub(d) {
  if (!d || !d.m) return num(d && d.y ? d.y : '');
  const mm = String(d.m).padStart(2, '0');
  const dd = d.d ? String(d.d).padStart(2, '0') + ' / ' : '';
  return num(`${dd}${mm} / ${d.y}`);
}

function monthsLeft(d) {
  const now = new Date();
  const nowIdx = now.getFullYear() * 12 + now.getMonth();
  const endIdx = d.y * 12 + (d.m - 1);
  return endIdx - nowIdx;
}

function statusOf(d) {
  const left = monthsLeft(d);
  if (left < 0) return 'expired';
  if (left <= 6) return 'soon';
  return 'safe';
}

// "شهر ١١" when numbers are chosen, "نوفمبر" when names are
function monthSeq(m) {
  return voiceMode === 'numbers' ? ['w_month', 'd' + m] : ['m' + m];
}

function speechSeq(d) {
  const seq = ['w_expiry'];
  if (d.d) seq.push('w_day', 'd' + d.d);
  if (d.m) seq.push(...monthSeq(d.m));
  seq.push('y' + d.y);
  const st = statusOf(d);
  if (st === 'expired') seq.push('st_expired');
  else if (st === 'soon') {
    const left = monthsLeft(d);
    seq.push('st_soon');
    if (left > 0) {
      seq.push('st_remain');
      if (left === 1) seq.push('w_month_one');
      else if (left === 2) seq.push('w_month_two');
      else seq.push('d' + Math.min(31, left), 'w_months');
    }
  } else seq.push('st_safe');
  return seq;
}

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ----------------------------------------------------------------- voice */
const voice = new Voice('./audio/');

/* ------------------------------------------------------------------- OCR */
const PASSES = [
  { region: 'full', mode: 'gray', psm: '11', lang: 'eng+ara' },
  { region: 'full', mode: 'gray', psm: '6', lang: 'eng+ara' },
  { region: 'full', mode: 'sharp', psm: '11', lang: 'eng' },
  { region: 'full', mode: 'gray', psm: '11', lang: 'eng', whitelist: '0123456789/-. ' },
  { region: 'mid', mode: 'gray', psm: '6', lang: 'eng+ara' },
  { region: 'low', mode: 'gray', psm: '11', lang: 'eng+ara' },
  { region: 'full', mode: 'bin', psm: '11', lang: 'eng' },
];

let workerPromise = null;
let workerLang = null;

function makeCanvas(gray) {
  const rgba = toRGBA(gray);
  const c = document.createElement('canvas');
  c.width = rgba.width;
  c.height = rgba.height;
  const ctx = c.getContext('2d');
  ctx.putImageData(new ImageData(rgba.data, rgba.width, rgba.height), 0, 0);
  return c;
}

async function getWorker(onStatus) {
  if (!workerPromise) {
    onStatus && onStatus('init');
    workerPromise = Tesseract.createWorker('eng+ara', 1, {
      workerPath: './vendor/tesseract/worker.min.js',
      corePath: './vendor/tesseract/core',
      langPath: './vendor/tesseract/lang',
      gzip: true,
      logger: () => {},
    });
    workerLang = 'eng+ara';
  }
  const w = await workerPromise;
  return w;
}

// Read the photo: several crops and settings, stop as soon as a date with a
// nearby EXP label is found.
async function readPhoto(bitmap, onProgress, shouldStop) {
  const frame = frameFromImage(bitmap);
  const w = await getWorker();
  let best = null;
  let bestPass = null;
  let texts = [];
  for (let i = 0; i < PASSES.length; i++) {
    if (shouldStop && shouldStop()) return { cancelled: true };
    const p = PASSES[i];
    onProgress(i / PASSES.length, `${t('scanning')}`);
    try {
      if (workerLang !== p.lang) {
        await w.reinitialize(p.lang, 1);
        workerLang = p.lang;
      }
      await w.setParameters({
        tessedit_pageseg_mode: p.psm,
        preserve_interword_spaces: '1',
        tessedit_char_whitelist: p.whitelist || '',
      });
      const region = REGIONS.find((r) => r.name === p.region) || REGIONS[0];
      const gray = prepareRegion(frame, region, p.region === 'full' ? 1400 : 1200, p.mode);
      const { data } = await w.recognize(makeCanvas(gray));
      const text = (data && data.text) || '';
      texts.push(text.trim());
      const parsed = parseExpiry(text);
      const strong = parsed.ok && parsed.score >= 60;
      if (parsed.ok && (!best || parsed.score > best.score)) {
        best = parsed;
        bestPass = `${p.region}/${p.mode}`;
      }
      if (strong) break;
      if (parsed.ok && /EXP|EXPIRE|انتهاء|صلاحية/i.test(text) && parsed.score >= 45) break;
    } catch (err) {
      console.warn('pass failed', p, err);
    }
  }
  onProgress(1, t('scanning'));
  return { result: best, pass: bestPass, texts };
}

function frameFromImage(img) {
  const maxW = 1500;
  const scale = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return toGray(ctx.getImageData(0, 0, c.width, c.height));
}

function photoBlobs(img) {
  const maxW = 1400;
  const scale = Math.min(1, maxW / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const thumbCanvas = document.createElement('canvas');
  const tw = 220;
  thumbCanvas.width = tw;
  thumbCanvas.height = Math.round((c.height / c.width) * tw);
  thumbCanvas.getContext('2d').drawImage(c, 0, 0, thumbCanvas.width, thumbCanvas.height);
  return new Promise((resolve) => {
    c.toBlob((blob) => resolve({ photo: blob, thumb: thumbCanvas.toDataURL('image/jpeg', 0.72) }), 'image/jpeg', 0.82);
  });
}

/* ------------------------------------------------------------------ state */
let pending = null;      // scan waiting for the worker's yes
let cancelFlag = false;
let manual = { m: null, y: null };

/* -------------------------------------------------------------------- ui */
function show(id) {
  for (const s of ['scanning', 'result', 'manual', 'detail', 'settings']) {
    $(s).hidden = s !== id;
  }
  if (!id) {
    for (const s of ['scanning', 'result', 'manual', 'detail', 'settings']) $(s).hidden = true;
  }
}

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  $('app-title').textContent = t('title');
  $('scan-label').textContent = t('scan');
  $('btn-gallery').textContent = t('gallery');
  $('history-title').textContent = t('history');
  $('empty').textContent = t('empty');
  $('result-label').textContent = t('label');
  $('replay-label').textContent = t('replay');
  $('save-label').textContent = t('save');
  $('retry-label').textContent = t('retry');
  $('scanning-sub').textContent = t('scanningSub');
  $('btn-cancel-scan').textContent = t('cancel');
  $('detail-title').textContent = t('detail');
  $('detail-replay-label').textContent = t('replay');
  $('verify-label').textContent = t('verify');
  $('delete-label').textContent = t('delete');
  $('settings-title').textContent = t('settings');
  $('lang-label').textContent = t('lang');
  $('test-voice-label').textContent = t('testVoice');
  $('clear-label').textContent = t('clearAll');
  $('about-hint').textContent = t('about');
  for (const b of document.querySelectorAll('#lang-seg button')) {
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  }
  $('voice-mode-label').textContent = t('voiceModeLabel');
  for (const b of document.querySelectorAll('#mode-seg button')) {
    b.textContent = b.dataset.mode === 'names' ? t('modeNames') : t('modeNumbers');
    b.setAttribute('aria-pressed', String(b.dataset.mode === voiceMode));
  }
  renderList();
}

function pillFor(status) {
  const el = document.createElement('span');
  el.className = 'pill ' + status;
  el.textContent = t(status);
  return el;
}

async function renderList() {
  const rows = await db.all();
  $('count').textContent = num(rows.length);
  $('empty').hidden = rows.length > 0;
  const list = $('list');
  list.innerHTML = '';
  for (const r of rows) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'card';
    btn.innerHTML = `
      ${r.thumb ? `<img src="${r.thumb}" alt="">` : `<span class="nothumb">✎</span>`}
      <span class="when">
        <b>${dateText(r)}</b>
        <small>${dateSub(r)}</small>
      </span>
      <span class="speak">🔊</span>`;
    const status = statusOf(r);
    const pill = pillFor(status);
    pill.style.gridColumn = '2 / 3';
    btn.querySelector('.when').appendChild(pill);
    btn.addEventListener('click', () => openDetail(r));
    li.appendChild(btn);
    list.appendChild(li);
  }
}

/* ------------------------------------------------------------- scanning */
async function handleFile(file) {
  if (!file) return;
  cancelFlag = false;
  show('scanning');
  setRing(0.02);
  $('scanning-title').textContent = t('scanning');
  try {
    const bitmap = await createImageBitmap(file);
    const { result, pass, texts } = await readPhoto(bitmap, (p) => setRing(Math.max(0.03, p * 0.9)), () => cancelFlag);
    if (cancelFlag) { show(null); return; }
    const { photo, thumb } = await photoBlobs(bitmap);
    if (result && result.ok) {
      pending = { y: result.y, m: result.m, d: result.d, score: result.score, raw: result.raw || '', texts: texts.join('\n'), photo, thumb, manual: false };
      showResult(pending, true);
    } else {
      pending = { photo, thumb, failed: true };
      showFailed();
    }
  } catch (err) {
    console.error(err);
    showFailed();
  }
}

function setRing(p) {
  const c = 2 * Math.PI * 82;
  $('ring-bar').style.strokeDashoffset = String(c * (1 - Math.min(1, Math.max(0, p))));
  $('pct').textContent = num(Math.round(p * 100)) + '٪';
}

function showResult(rec, fresh) {
  show('result');
  // a previous failed read leaves the button in "pick it myself" mode: reset it
  $('result-date').style.fontSize = '';
  $('btn-save').innerHTML = '✔ <span>' + t('save') + '</span>';
  $('result-date').textContent = dateText(rec);
  $('result-sub').textContent = dateSub(rec);
  $('result-sub').hidden = voiceMode === 'numbers';
  const pill = $('result-pill');
  const st = statusOf(rec);
  pill.className = 'pill ' + st;
  pill.textContent = t(st) + (st === 'soon' ? ' · ' + leftText(rec) : '');
  $('result-photo').src = rec.thumb || '';
  $('result-photo').hidden = !rec.thumb;
  $('btn-save').dataset.fresh = fresh ? '1' : '0';
  voice.say(speechSeq(rec));
}

function leftText(rec) {
  const left = monthsLeft(rec);
  if (left <= 0) return '';
  if (left === 1) return lang === 'ar' ? 'شهر واحد' : '1 month';
  if (left === 2) return lang === 'ar' ? 'شهرين' : '2 months';
  return lang === 'ar' ? `${num(left)} شهور` : `${left} months`;
}

function showFailed() {
  show('result');
  $('result-date').textContent = '؟';
  $('result-sub').textContent = '';
  $('result-photo').src = pending && pending.thumb ? pending.thumb : '';
  $('result-photo').hidden = !(pending && pending.thumb);
  const pill = $('result-pill');
  pill.className = 'pill expired';
  pill.textContent = t('failed');
  $('result-date').style.fontSize = 'clamp(34px, 11vw, 58px)';
  $('btn-save').innerHTML = '✎ <span>' + t('manual') + '</span>';
  $('btn-save').dataset.fresh = 'manual';
  voice.say(['ui_fail']);
}

/* --------------------------------------------------------------- actions */
$('btn-scan').addEventListener('click', async () => {
  await voice.unlock();
  $('file-cam').click();
});
$('btn-gallery').addEventListener('click', async () => {
  await voice.unlock();
  $('file-gal').click();
});
$('file-cam').addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; });
$('file-gal').addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; });

$('btn-cancel-scan').addEventListener('click', () => { cancelFlag = true; show(null); });

$('btn-replay').addEventListener('click', () => {
  if (pending && pending.y) voice.say(speechSeq(pending));
});

$('btn-retry').addEventListener('click', () => {
  show(null);
  $('result-date').style.fontSize = '';
  $('btn-save').innerHTML = '✔ <span id="save-label">' + t('save') + '</span>';
  $('file-cam').click();
});

$('btn-save').addEventListener('click', async () => {
  const mode = $('btn-save').dataset.fresh;
  if (mode === 'manual' || !pending || !pending.y) {
    startManual();
    return;
  }
  const rec = {
    id: 's' + Date.now(),
    ts: Date.now(),
    y: pending.y, m: pending.m, d: pending.d || null,
    score: pending.score || 0,
    raw: pending.raw || '',
    thumb: pending.thumb || '',
    photo: pending.photo || null,
    manual: false,
  };
  await db.put(rec);
  await renderList();
  toast(t('saved'));
  $('result-date').style.fontSize = '';
  $('btn-save').innerHTML = '✔ <span id="save-label">' + t('save') + '</span>';
  setTimeout(() => show(null), 500);
});

/* --------------------------------------------------------------- manual */
function startManual() {
  manual = { m: null, y: null };
  show('manual');
  $('manual-title').textContent = t('chooseMonth');
  $('month-grid').hidden = false;
  $('year-grid').hidden = true;
  $('btn-manual-next').textContent = t('next');
  const mg = $('month-grid');
  mg.innerHTML = '';
  for (let m = 1; m <= 12; m++) {
    const b = document.createElement('button');
    b.textContent = voiceMode === 'numbers' ? num(m) : monthName(m);
    b.addEventListener('click', () => {
      manual.m = m;
      for (const x of mg.children) x.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      voice.say(monthSeq(m));
    });
    mg.appendChild(b);
  }
  const yg = $('year-grid');
  yg.innerHTML = '';
  const nowY = new Date().getFullYear();
  for (let y = nowY; y <= nowY + 12; y++) {
    const b = document.createElement('button');
    b.textContent = num(y);
    b.addEventListener('click', () => {
      manual.y = y;
      for (const x of yg.children) x.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true');
      voice.say(['y' + y]);
    });
    yg.appendChild(b);
  }
  voice.say(['ui_choose_month']);
}

$('btn-manual-next').addEventListener('click', () => {
  if ($('month-grid').hidden === false && manual.m) {
    $('month-grid').hidden = true;
    $('year-grid').hidden = false;
    $('manual-title').textContent = t('chooseYear');
    voice.say(['ui_choose_year']);
    return;
  }
  if (manual.m && manual.y) {
    const rec = { y: manual.y, m: manual.m, d: null, score: 100, raw: '', thumb: '', photo: null, manual: true };
    pending = rec;
    $('result-date').style.fontSize = '';
    $('btn-save').innerHTML = '✔ <span>' + t('save') + '</span>';
    showResult(rec, true);
  }
});

$('btn-manual-back').addEventListener('click', () => { show(null); });

/* --------------------------------------------------------------- detail */
let detailRec = null;

async function openDetail(rec) {
  detailRec = rec;
  show('detail');
  $('detail-date').textContent = dateText(rec);
  $('detail-sub').textContent = dateSub(rec);
  $('detail-sub').hidden = voiceMode === 'numbers';
  const pill = $('detail-pill');
  const st = statusOf(rec);
  pill.className = 'pill ' + st;
  pill.textContent = t(st);
  $('verdict').hidden = true;
  if (rec.thumb) {
    $('detail-photo').src = rec.thumb;
    $('detail-photo').hidden = false;
  } else {
    $('detail-photo').hidden = true;
  }
  voice.say(speechSeq(rec));
}

$('btn-detail-back').addEventListener('click', () => { show(null); });
$('btn-detail-replay').addEventListener('click', () => { if (detailRec) voice.say(speechSeq(detailRec)); });

$('btn-verify').addEventListener('click', async () => {
  if (!detailRec || !detailRec.photo) {
    toast(t('failed'));
    voice.say(['ui_fail']);
    return;
  }
  const btn = $('btn-verify');
  btn.disabled = true;
  $('verify-label').textContent = t('verifying');
  try {
    const bitmap = await createImageBitmap(detailRec.photo);
    const { result } = await readPhoto(bitmap, () => {}, () => false);
    const box = $('verdict');
    box.hidden = false;
    if (result && result.ok && result.y === detailRec.y && result.m === detailRec.m) {
      box.innerHTML = `<b>✔ ${t('ok')}</b><span>${t('readAs')}: ${dateText(result)}</span>`;
      voice.say(['ui_ok']);
    } else if (result && result.ok) {
      box.innerHTML = `<b>⚠ ${t('diff')}</b><span>${t('storedAs')}: ${dateText(detailRec)}<br>${t('readAs')}: ${dateText(result)}</span>`;
      voice.say(['ui_diff']);
    } else {
      box.innerHTML = `<b>⚠ ${t('failed')}</b>`;
      voice.say(['ui_fail']);
    }
  } catch (e) {
    console.error(e);
    toast(t('failed'));
  } finally {
    btn.disabled = false;
    $('verify-label').textContent = t('verify');
  }
});

$('btn-delete').addEventListener('click', async () => {
  if (!detailRec) return;
  const btn = $('btn-delete');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    $('delete-label').textContent = t('sure');
    setTimeout(() => { btn.dataset.armed = '0'; $('delete-label').textContent = t('delete'); }, 3000);
    return;
  }
  await db.del(detailRec.id);
  await renderList();
  toast(t('deleted'));
  show(null);
});

/* ------------------------------------------------------------- settings */
$('btn-settings').addEventListener('click', () => { show('settings'); });
$('btn-settings-back').addEventListener('click', () => { show(null); });
for (const b of document.querySelectorAll('#lang-seg button')) {
  b.addEventListener('click', () => {
    lang = b.dataset.lang;
    localStorage.setItem('expiry.lang', lang);
    applyLang();
  });
}
for (const b of document.querySelectorAll('#mode-seg button')) {
  b.addEventListener('click', async () => {
    voiceMode = b.dataset.mode === 'numbers' ? 'numbers' : 'names';
    localStorage.setItem('expiry.voiceMode', voiceMode);
    applyLang();
    await renderList();
    await voice.unlock();
    const now = new Date();
    voice.say(speechSeq({ y: now.getFullYear() + 2, m: ((now.getMonth() + 5) % 12) + 1, d: null }));
  });
}

$('btn-test-voice').addEventListener('click', async () => {
  await voice.unlock();
  const now = new Date();
  const sample = { y: now.getFullYear() + 2, m: ((now.getMonth() + 5) % 12) + 1, d: null };
  voice.say(speechSeq(sample));
});
$('btn-clear').addEventListener('click', async () => {
  const btn = $('btn-clear');
  if (btn.dataset.armed !== '1') {
    btn.dataset.armed = '1';
    $('clear-label').textContent = t('sure');
    setTimeout(() => { btn.dataset.armed = '0'; $('clear-label').textContent = t('clearAll'); }, 3000);
    return;
  }
  await db.clear();
  await renderList();
  btn.dataset.armed = '0';
  $('clear-label').textContent = t('clearAll');
  toast(t('deleted'));
});

if (location.search.includes('debug')) {
  window.__debug = { speechSeq, dateText, monthSeq, mode: () => voiceMode, lang: () => lang };
}

/* ----------------------------------------------------------------- boot */
applyLang();
voice.preload(['w_expiry']);
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}
// keep the screen awake while scanning, when the browser allows it
let wakeLock = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && 'wakeLock' in navigator) {
    navigator.wakeLock.request('screen').then((l) => { wakeLock = l; }).catch(() => {});
  }
});
