// Voice output. The app ships short pre-recorded Arabic clips so it sounds the
// same on every phone and works offline; if a clip cannot be fetched, it falls
// back to the device's own Arabic voice.

const TEXT = {
  w_expiry: 'تاريخ الانتهاء',
  w_day: 'يوم',
  w_month: 'شهر',
  w_year: 'سنة',
  w_months: 'شهور',
  w_month_one: 'شهر واحد',
  w_month_two: 'شهرين',
  st_safe: 'العلبة سليمة',
  st_soon: 'قربت تخلص',
  st_expired: 'خد بالك، العلبة دي خلصانة، متستعملهاش',
  st_remain: 'فاضل',
  ui_tap: 'اضغط على الزرار الكبير وصوّر العلبة',
  ui_wait: 'استنى، بحلل الصورة',
  ui_fail: 'مش قادر أقرأ التاريخ، قرّب الكاميرا وصوّر تاني',
  ui_saved: 'اتحفظ',
  ui_confirm: 'لو التاريخ صح اضغط علامة الصح',
  ui_ok: 'التاريخ صح',
  ui_diff: 'فيه اختلاف، صوّر تاني',
  ui_again: 'اسمع تاني',
  ui_choose_month: 'اختار الشهر',
  ui_choose_year: 'اختار السنة',
  ui_listen: 'دوس على أي تاريخ تسمعه تاني',
  ui_saved_list: 'التواريخ اللي اتخزنت',
  ui_verify: 'بتحقق من التاريخ',
  ui_deleted: 'اتمسح',
  ui_retry: 'صوّر تاني',
};

export class Voice {
  constructor(base = './audio/') {
    this.base = base;
    this.ctx = null;
    this.cache = new Map();
    this.token = 0;
    this.enabled = true;
  }

  // Must be called from a user gesture the first time.
  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  async load(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const p = (async () => {
      const res = await fetch(this.base + id + '.mp3');
      if (!res.ok) throw new Error('clip ' + id);
      const buf = await res.arrayBuffer();
      if (!this.ctx) await this.unlock();
      return await this.ctx.decodeAudioData(buf);
    })();
    this.cache.set(id, p);
    try {
      return await p;
    } catch (e) {
      this.cache.delete(id);
      throw e;
    }
  }

  // Warm the clips a sentence needs while the photo is still being read.
  preload(ids) {
    for (const id of ids) this.load(id).catch(() => {});
  }

  async playOne(id, when) {
    const buf = await this.load(id);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.value = 1;
    src.connect(gain).connect(this.ctx.destination);
    src.start(when);
    return buf.duration;
  }

  // Speak a sequence of clip ids back to back.
  async say(seq) {
    if (!this.enabled) return;
    const token = ++this.token;
    try {
      await this.unlock();
    } catch (e) { /* keep going: TTS fallback may still work */ }
    if (!this.ctx) {
      this.speakText(seq.map((id) => TEXT[id] || '').join(' '));
      return;
    }
    try {
      // load everything first so the sentence runs without gaps
      const bufs = await Promise.all(seq.map((id) => this.load(id)));
      if (token !== this.token) return;
      let t = this.ctx.currentTime + 0.06;
      bufs.forEach((buf) => {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(t);
        t += buf.duration + 0.07;
      });
      this.until = t;
    } catch (e) {
      this.speakText(seq.map((id) => TEXT[id] || '').join(' '));
    }
  }

  speakText(text) {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ar-SA';
    u.rate = 0.92;
    const voices = window.speechSynthesis.getVoices();
    const ar = voices.find((v) => /^ar/i.test(v.lang));
    if (ar) u.voice = ar;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }

  stop() {
    this.token++;
    if (this.ctx) {
      // restarting the context is the reliable way to cut a scheduled queue
      try { this.ctx.suspend(); this.ctx.resume(); } catch (e) {}
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }
}
