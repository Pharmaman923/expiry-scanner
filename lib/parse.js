// Turning raw OCR text into one expiry date.
// Handles: EXP 12/2027, 12/2027, 2027/12, 12 2027, 12/27, 30/06/2027,
// 06.2028, JAN 2027, 12 JAN 2027, JAN27, 122027, Arabic-Indic digits and
// Arabic month names. Production dates (MFG/PROD) are pushed down, expiry
// labels and the later date win.

const MONTHS_EN = {
  JAN: 1, JANUARY: 1, JANU: 1,
  FEB: 2, FEBRUARY: 2, FEBR: 2,
  MAR: 3, MARCH: 3,
  APR: 4, APRIL: 4,
  MAY: 5,
  JUN: 6, JUNE: 6,
  JUL: 7, JULY: 7,
  AUG: 8, AUGUST: 8,
  SEP: 9, SEPT: 9, SEPTEMBER: 9,
  OCT: 10, OCTOBER: 10,
  NOV: 11, NOVEMBER: 11,
  DEC: 12, DECEMBER: 12, DECEM: 12,
};

const MONTHS_AR = {
  'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'إبريل': 4,
  'مايو': 5, 'يونيو': 6, 'يونيه': 6, 'يوليو': 7, 'يوليه': 7,
  'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10,
  'نوفمبر': 11, 'ديسمبر': 12,
};

const EXPIRY_WORDS = /(EXPIRY|EXPIRES|EXPIRE|EXP\.?\s*DATE|EXP|E\s?X\s?P|BEST\s*BEFORE|USE\s*BY|BBE|انتهاء|الانتهاء|ينتهي|صلاحية|الصلاحية|تاريخ\s*الانتهاء)/g;
const PROD_WORDS = /(MFG|MFD|MAN\s*UFACTURED?|MANUFACTURE|PROD|PRODUCTION|P\.?\s?D\.?|انتاج|الإنتاج|الانتاج|صنع|تاريخ\s*الإنتاج|تاريخ\s*الانتاج)/g;

export function normalizeText(raw) {
  let s = String(raw || '');
  // Arabic-Indic and extended Arabic-Indic digits -> ASCII
  s = s.replace(/[\u0660-\u0669]/g, (c) => String(c.codePointAt(0) - 0x0660));
  s = s.replace(/[\u06F0-\u06F9]/g, (c) => String(c.codePointAt(0) - 0x06F0));
  s = s.replace(/[\u066B\u066C]/g, '.');
  s = s.replace(/[|¦]/g, '1');
  s = s.replace(/[،؛]/g, ' ');
  return s;
}

// O->0 and friends, only for tokens that are clearly meant to be numbers.
function deconfuse(s) {
  return s.replace(/[A-Za-z0-9]{2,}/g, (tok) => {
    if (!/\d/.test(tok)) return tok;
    return tok
      .replace(/[OoQ]/g, '0')
      .replace(/[IlL]/g, '1')
      .replace(/[Ss]/g, '5')
      .replace(/[Bb]/g, '8')
      .replace(/[Zz]/g, '2')
      .replace(/[Gg]/g, '6');
  });
}

function fullYear(yy) {
  const n = parseInt(yy, 10);
  if (String(yy).length >= 3) return n;
  if (n >= 70) return 1900 + n;
  return 2000 + n;
}

function plausibleYear(y) {
  return y >= 2018 && y <= 2049;
}

function addDays(c) {
  // reject impossible days for the month
  if (c.d == null) return true;
  const dim = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][c.m - 1];
  return c.d >= 1 && c.d <= dim;
}

function monthFromWord(w) {
  const up = w.toUpperCase().replace(/\./g, '');
  if (MONTHS_EN[up]) return MONTHS_EN[up];
  if (MONTHS_AR[w]) return MONTHS_AR[w];
  // tolerate one stray character around an Arabic month name
  for (const key of Object.keys(MONTHS_AR)) {
    if (key.length > 3 && (w.includes(key) || key.includes(w)) && Math.abs(w.length - key.length) <= 2) {
      return MONTHS_AR[key];
    }
  }
  return null;
}

function keywordDistance(text, index, kind) {
  // How far back the nearest keyword of this kind sits before index, in chars.
  const re = new RegExp(kind === 'exp' ? EXPIRY_WORDS.source : PROD_WORDS.source, 'gi');
  let best = Infinity;
  let m;
  while ((m = re.exec(text))) {
    const d = index - (m.index + m[0].length);
    if (d >= -2 && d < best) best = d;
    if (m.index > index) break;
  }
  return best;
}

function collect(text, re, build) {
  const out = [];
  let m;
  const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = rx.exec(text))) {
    const c = build(m);
    if (c) {
      c.start = m.index;
      c.end = m.index + m[0].length;
      c.raw = m[0].trim();
      out.push(c);
    }
    if (m.index === rx.lastIndex) rx.lastIndex++;
  }
  return out;
}

export function findCandidates(textIn) {
  const text = normalizeText(textIn).replace(/\s+/g, ' ');
  const up = text.toUpperCase();
  const cands = [];

  // 1. three numeric parts: 30/06/2027, 30-6-27, 12 06 2027
  cands.push(...collect(up, /(\d{1,2})\s*[\/\-\.]\s*(\d{1,2})\s*[\/\-\.]\s*(\d{2,4})/g, (m) => {
    const a = +m[1], b = +m[2], y = fullYear(m[3]);
    let d, mo;
    if (a > 12 && b <= 12) { d = a; mo = b; }
    else if (b > 12 && a <= 12) { d = b; mo = a; }
    else { d = a; mo = b; }
    if (mo < 1 || mo > 12 || !plausibleYear(y)) return null;
    const c = { y, m: mo, d };
    return addDays(c) ? c : null;
  }));

  // 2. month/year: 12/2027, 12-2027, 12.2027
  cands.push(...collect(up, /(\d{1,2})\s*[\/\-\.]\s*(\d{4})/g, (m) => {
    const mo = +m[1], y = +m[2];
    if (mo < 1 || mo > 12 || !plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 3. year/month: 2027/12, 2027-12
  cands.push(...collect(up, /(\d{4})\s*[\/\-\.]\s*(\d{1,2})/g, (m) => {
    const y = +m[1], mo = +m[2];
    if (mo < 1 || mo > 12 || !plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 4. space separated month year: 12 2027
  cands.push(...collect(up, /(\d{1,2})\s+(\d{4})/g, (m) => {
    const mo = +m[1], y = +m[2];
    if (mo < 1 || mo > 12 || !plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 5. six digits: 122027 / 012027
  cands.push(...collect(up, /\b(\d{2})(\d{4})\b/g, (m) => {
    const mo = +m[1], y = +m[2];
    if (mo < 1 || mo > 12 || !plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 6. month name with year: JAN 2027, JAN2027, JAN 27, JAN27
  cands.push(...collect(up, /\b([A-Z]{3,9})\.?\s*['\/\-]?\s*(\d{2,4})\b/g, (m) => {
    const mo = monthFromWord(m[1]);
    if (!mo) return null;
    const y = fullYear(m[2]);
    if (!plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 7. day + month name: 12 JAN, 12 JAN 2027
  cands.push(...collect(up, /\b(\d{1,2})\s*[\/\-\.]?\s*([A-Z]{3,9})\.?(?:\s*[\/\-\.]?\s*(\d{2,4}))?\b/g, (m) => {
    const mo = monthFromWord(m[2]);
    if (!mo) return null;
    const d = +m[1];
    if (d < 1 || d > 31) return null;
    if (m[3]) {
      const y = fullYear(m[3]);
      if (!plausibleYear(y)) return null;
      const c = { y, m: mo, d };
      return addDays(c) ? c : null;
    }
    return { y: null, m: mo, d };
  }));

  // 8. Arabic month names with a nearby number
  const arRe = /(\d{1,2})\s*(\S*?(?:يناير|فبراير|مارس|أبريل|ابريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر)\S*)\s*(\d{2,4})?/g;
  let am;
  while ((am = arRe.exec(text))) {
    const mo = monthFromWord(am[2].replace(/[^\u0600-\u06FF]/g, ''));
    if (!mo) continue;
    const d = +am[1];
    let y = am[3] ? fullYear(am[3]) : null;
    if (y && !plausibleYear(y)) y = null;
    const c = { y, m: mo, d: d >= 1 && d <= 31 ? d : null, start: am.index, end: am.index + am[0].length, raw: am[0].trim() };
    if (addDays(c)) cands.push(c);
  }

  // 9. two-part short: 12/27 (month/year with 2-digit year)
  cands.push(...collect(up, /(\d{1,2})\s*[\/\-\.]\s*(\d{2})(?!\d)/g, (m) => {
    const mo = +m[1];
    if (mo < 1 || mo > 12) return null;
    const y = fullYear(m[2]);
    if (!plausibleYear(y)) return null;
    return { y, m: mo, d: null };
  }));

  // 10. year alone next to an expiry word
  cands.push(...collect(up, /\b(20\d{2})\b/g, (m) => {
    const y = +m[1];
    if (!plausibleYear(y)) return null;
    return { y, m: null, d: null };
  }));

  // de-duplicate candidates that point at the same span or the same date
  const seen = new Set();
  const unique = [];
  for (const c of cands) {
    const key = `${c.y || '-'}|${c.m || '-'}|${c.d || '-'}|${c.start}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
  }
  return unique;
}

export function scoreCandidate(c, text) {
  let s = 10;
  const expD = keywordDistance(text, c.start, 'exp');
  const prodD = keywordDistance(text, c.start, 'prod');
  if (expD <= 30) s += 50;
  else if (expD <= 120) s += 18;
  if (prodD <= 30) s -= 45;
  else if (prodD <= 120) s -= 15;
  if (c.y && c.y >= 2025 && c.y <= 2035) s += 20;
  else if (c.y) s += 4;
  if (c.m) s += 10;
  if (c.d) s += 3;
  if (c.y && String(c.y).length === 4) s += 5;
  if (/^(EXP|انتهاء|الانتهاء)/i.test(c.raw || '')) s += 10;
  return s;
}

export function parseExpiry(textIn) {
  const text = normalizeText(textIn).replace(/\s+/g, ' ');
  const up = text.toUpperCase();
  let cands = findCandidates(text);
  if (cands.length === 0) {
    const dc = findCandidates(deconfuse(up));
    cands = dc;
  }
  if (cands.length === 0) return { ok: false, reason: 'no-date', candidates: [] };

  for (const c of cands) c.score = scoreCandidate(c, up);
  cands.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    // same score: the later date is more likely the expiry than the production date
    const av = (a.y || 0) * 100 + (a.m || 0);
    const bv = (b.y || 0) * 100 + (b.m || 0);
    return bv - av;
  });

  const best = cands[0];
  const ok = Boolean(best.score >= 45 && best.y && best.m);
  return {
    ok,
    y: best.y || null,
    m: best.m || null,
    d: best.d || null,
    score: best.score,
    raw: best.raw,
    candidates: cands.slice(0, 5).map((c) => ({ y: c.y, m: c.m, d: c.d, score: c.score, raw: c.raw })),
  };
}
