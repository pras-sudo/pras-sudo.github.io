/* ============================================================
   KASKU — Logika aplikasi (app.js)
   Bagian:
    1. Utilitas & format Rupiah/tanggal
    2. Penyimpanan lokal & state
    3. Koneksi API (Google Apps Script) + mode demo
    4. Sinkronisasi & antrean offline
    5. Tampilan: Beranda, Riwayat, Laporan, Profil
    6. Form catat transaksi (bottom sheet)
    7. Laporan PDF & CSV
    8. Login, kunci PIN, foto
   ============================================================ */
(function () {
  'use strict';

  /* ==========================================================
     1. UTILITAS
     ========================================================== */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const METHODS = ['Tunai', 'Transfer', 'E-wallet', 'Debit', 'Kartu Kredit'];

  const DEFAULT_CATS = [
    ['out', 'Makan & Minum', 1500000], ['out', 'Transportasi', 600000], ['out', 'Belanja Bulanan', 1000000],
    ['out', 'Tagihan & Utilitas', 800000], ['out', 'Cicilan', 0], ['out', 'Kesehatan', 300000],
    ['out', 'Hiburan', 400000], ['out', 'Pendidikan', 0], ['out', 'Sedekah & Hadiah', 300000], ['out', 'Lainnya', 0],
    ['in', 'Gaji', 0], ['in', 'Bonus', 0], ['in', 'Usaha Sampingan', 0], ['in', 'Investasi', 0], ['in', 'Lainnya', 0]
  ].map(([type, name, budget]) => ({ type, name, budget }));

  const fmtNum = n => String(Math.round(Math.abs(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const rp = n => (n < 0 ? '-' : '') + 'Rp ' + fmtNum(n);
  const rpSigned = n => (n > 0 ? '+' : n < 0 ? '-' : '') + 'Rp ' + fmtNum(n);
  function compact(n) {
    const a = Math.abs(n);
    const f1 = v => (Math.round(v * 10) / 10).toString().replace('.', ',');
    if (a >= 1e9) return f1(n / 1e9) + ' M';
    if (a >= 1e6) return f1(n / 1e6) + ' jt';
    if (a >= 1e3) return Math.round(n / 1e3) + ' rb';
    return String(Math.round(n));
  }
  const pctTxt = (v, d = 0) => (isFinite(v) ? (v * 100).toFixed(d).replace('.', ',') : '0') + '%';

  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const todayISO = () => iso(new Date());
  const curMonth = () => todayISO().slice(0, 7);
  function addMonth(m, k) {
    let [y, mo] = m.split('-').map(Number);
    mo += k;
    while (mo > 12) { mo -= 12; y++; }
    while (mo < 1) { mo += 12; y--; }
    return y + '-' + pad(mo);
  }
  const monthLabel = m => MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  const monthShort = m => MON3[+m.slice(5, 7) - 1];
  const daysInMonth = m => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
  function dayLabel(s) {
    if (s === todayISO()) return 'Hari ini';
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (s === iso(y)) return 'Kemarin';
    const [yy, mm, dd] = s.split('-').map(Number);
    return DAYS[new Date(yy, mm - 1, dd).getDay()] + ', ' + dd + ' ' + MON3[mm - 1] + ' ' + yy;
  }
  const shortDate = s => s.slice(8, 10) + '/' + s.slice(5, 7);

  function greeting() {
    const h = new Date().getHours();
    if (h >= 4 && h < 10) return 'Selamat pagi';
    if (h >= 10 && h < 15) return 'Selamat siang';
    if (h >= 15 && h < 18) return 'Selamat sore';
    return 'Selamat malam';
  }

  function catEmoji(name) {
    const n = String(name).toLowerCase();
    const map = [
      [/makan|minum|kuliner|kopi|jajan/, '🍜'], [/transport|bensin|ojek|parkir|tol/, '🛵'], [/belanja|groceries|sembako/, '🛒'],
      [/tagihan|listrik|air|internet|pulsa|utilitas/, '💡'], [/cicilan|kredit|utang|pinjam/, '🏦'], [/sehat|obat|dokter|rumah sakit/, '💊'],
      [/hiburan|nonton|game|liburan|wisata/, '🎬'], [/didik|sekolah|kursus|buku/, '📚'], [/sedekah|zakat|hadiah|donasi|infaq/, '🎁'],
      [/gaji|upah|honor/, '💼'], [/bonus|thr/, '🎉'], [/usaha|bisnis|jualan|sampingan|freelance/, '🏪'], [/investasi|dividen|bunga|saham/, '📈'],
      [/rumah|kos|sewa|kontrak/, '🏠'], [/anak|keluarga/, '👨‍👩‍👧'], [/tabung/, '🐷']
    ];
    for (const [re, e] of map) if (re.test(n)) return e;
    return '';
  }
  function catBadge(name) {
    const e = catEmoji(name);
    if (e) return e;
    return esc(String(name).split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase());
  }

  function makeId(type) {
    const d = new Date();
    const stamp = String(d.getFullYear()).slice(2) + pad(d.getMonth() + 1) + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    return (type === 'in' ? 'IN' : 'OUT') + '-' + stamp + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  }

  function deviceName() {
    const u = navigator.userAgent;
    const os = /Android/.test(u) ? 'Android' : /iPhone|iPad/.test(u) ? 'iPhone/iPad' : /Windows/.test(u) ? 'Windows' : /Mac/.test(u) ? 'Mac' : 'Perangkat';
    return os + ' · ' + todayISO();
  }

  /* Ikon SVG (garis, mengikuti warna teks) */
  const svg = (p, s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I = {
    home: svg('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>'),
    list: svg('<path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01" stroke-width="3"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>', 28),
    chart: svg('<path d="M3 20h18"/><path d="M6 16v-5M11 16V6M16 16v-8M21 16v-3"/>'),
    user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>'),
    chevL: svg('<path d="m15 18-6-6 6-6"/>', 20),
    chevR: svg('<path d="m9 18 6-6-6-6"/>', 20),
    eye: svg('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', 18),
    eyeOff: svg('<path d="M3 3l18 18"/><path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.4"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', 18),
    refresh: svg('<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>', 20),
    down: svg('<path d="M12 5v14M6 13l6 6 6-6"/>', 12),
    up: svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 12),
    search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 20),
    x: svg('<path d="M18 6 6 18M6 6l12 12"/>', 20),
    check: svg('<path d="m5 12 5 5L20 7"/>', 18),
    warn: svg('<path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18h.01"/>', 16),
    alert: svg('<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>', 16),
    ok: svg('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', 16),
    camera: svg('<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>', 16),
    image: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>', 20),
    tag: svg('<path d="M3 12V3h9l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.5"/>', 20),
    lock: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 20),
    lockBig: svg('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>', 30),
    key: svg('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>', 20),
    logout: svg('<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 17l-5-5 5-5M5 12h11"/>', 20),
    sheet: svg('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 9h16M4 15h16M10 3v18"/>', 20),
    download: svg('<path d="M12 4v12M6 11l6 6 6-6M4 20h16"/>', 20),
    file: svg('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>', 20),
    trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 20),
    wallet: svg('<path d="M5 7V6a2 2 0 0 1 2-2h10v3"/><rect x="3" y="7" width="18" height="13" rx="3"/><circle cx="16.5" cy="13.5" r="1.5"/>', 30),
    edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 20),
    back: svg('<path d="M21 5H8l-6 7 6 7h13z"/><path d="m11 9 6 6M17 9l-6 6"/>', 24),
    cloudOff: svg('<path d="M3 3l18 18"/><path d="M8 7.5A5.5 5.5 0 0 1 17.5 10H18a4 4 0 0 1 2.3 7.3M17 19H7a4.5 4.5 0 0 1-1.3-8.8"/>', 16),
    info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', 20),
    shield: svg('<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>', 20),
    emptyList: svg('<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>', 36),
    emptyChart: svg('<path d="M3 20h18"/><path d="M6 16v-5M11 16V6M16 16v-8"/>', 36)
  };

  /* ==========================================================
     2. PENYIMPANAN LOKAL & STATE
     ========================================================== */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('kasku.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('kasku.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem('kasku.' + k); } catch (e) { /* abaikan */ } }
  };

  const S = {
    mode: LS.get('mode', ''),          // 'live' | 'demo' | ''
    apiUrl: LS.get('apiUrl', ''),
    token: LS.get('token', ''),
    pinHash: LS.get('pinHash', ''),
    tx: LS.get('cache.tx', []),
    cats: LS.get('cache.cats', []),
    sheetUrl: LS.get('cache.sheetUrl', ''),
    outbox: LS.get('outbox', []),
    lastSync: LS.get('lastSync', 0),
    profile: LS.get('profile', { name: '' }),
    settings: Object.assign({ lock: true, hide: false }, LS.get('settings', {})),
    view: 'home',
    month: curMonth(),
    filter: 'all',
    search: '',
    syncing: false,
    loading: false,
    hiddenAt: 0
  };

  function persist() {
    LS.set('cache.tx', S.tx);
    LS.set('cache.cats', S.cats);
    LS.set('cache.sheetUrl', S.sheetUrl);
    LS.set('outbox', S.outbox);
  }
  const saveSettings = () => LS.set('settings', S.settings);
  const cats = () => (S.cats && S.cats.length ? S.cats : DEFAULT_CATS);

  /* ==========================================================
     3. API (Google Apps Script) + MODE DEMO
     ========================================================== */
  function apiError(message, code) { const e = new Error(message); e.code = code; return e; }

  async function api(action, payload) {
    payload = payload || {};
    if (S.mode === 'demo') return Demo.handle(action, payload);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try {
      res = await fetch(S.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // text/plain agar tidak kena CORS preflight
        body: JSON.stringify(Object.assign({}, payload, { action, token: S.token })),
        redirect: 'follow',
        signal: ctrl.signal
      });
    } catch (e) {
      throw apiError(navigator.onLine === false ? 'Kamu sedang offline.' : 'Tidak bisa terhubung ke server. Cek koneksi atau URL Web App.', 'NET');
    } finally { clearTimeout(timer); }
    let j;
    try { j = await res.json(); } catch (e) {
      throw apiError('Server tidak membalas dengan benar. Pastikan Web App di-deploy dengan akses "Anyone".', 'SERVER');
    }
    if (!j.ok) throw apiError(j.error || 'Terjadi kesalahan.', j.code || 'ERROR');
    return j;
  }

  /* Mode demo: data contoh yang tersimpan di HP saja, tanpa spreadsheet */
  const Demo = {
    load() {
      let d = LS.get('demo', null);
      if (!d) { d = genDemo(); LS.set('demo', d); }
      return d;
    },
    save(d) { LS.set('demo', d); },
    async handle(action, p) {
      await sleep(250);
      const d = this.load();
      const find = id => d.tx.findIndex(t => t.id === id);
      switch (action) {
        case 'login':
        case 'bootstrap':
          return { ok: true, token: 'demo', data: { transactions: d.tx, categories: d.cats, sheetUrl: '', version: 'demo' } };
        case 'add': {
          if (find(p.data.id) >= 0) return { ok: true, item: d.tx[find(p.data.id)] };
          const item = Object.assign({}, p.data, { type: p.type, createdAt: new Date().toISOString() });
          d.tx.push(item); this.save(d);
          return { ok: true, item };
        }
        case 'update': {
          const i = find(p.id);
          if (i < 0) throw apiError('Transaksi tidak ditemukan.', 'NOTFOUND');
          let item;
          if (p.oldType && p.oldType !== p.type) {
            d.tx.splice(i, 1);
            item = Object.assign({}, p.data, { id: makeId(p.type), type: p.type, createdAt: new Date().toISOString() });
            d.tx.push(item);
          } else {
            item = Object.assign(d.tx[i], p.data, { id: p.id, type: p.type });
          }
          this.save(d);
          return { ok: true, item };
        }
        case 'delete': {
          const i = find(p.id);
          if (i >= 0) d.tx.splice(i, 1);
          this.save(d);
          return { ok: true };
        }
        case 'saveCategories': d.cats = p.list; this.save(d); return { ok: true, categories: p.list };
        case 'changePin': return { ok: true, token: 'demo' };
        default: return { ok: true };
      }
    }
  };

  function genDemo() {
    let seed = 20261202;
    const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const pick = a => a[Math.floor(rnd() * a.length)];
    const amt = (a, b, step) => Math.round((a + rnd() * (b - a)) / (step || 1000)) * (step || 1000);
    const now = new Date();
    const tx = [];
    let n = 0;
    for (let k = 5; k >= 0; k--) {
      const first = new Date(now.getFullYear(), now.getMonth() - k, 1);
      const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const last = k === 0 ? now.getDate() : dim;
      const D = d => iso(new Date(first.getFullYear(), first.getMonth(), d));
      const add = (type, day, category, amount, note, method, account) => {
        if (day > last) return;
        tx.push({ id: (type === 'in' ? 'IN' : 'OUT') + '-DEMO-' + (++n), type, date: D(day), category, note, amount, method, account, createdAt: new Date(first.getFullYear(), first.getMonth(), day, 9 + (n % 10)).toISOString() });
      };
      add('in', 1, 'Gaji', 9500000, 'Gaji bulanan', 'Transfer', 'BCA');
      if (rnd() < 0.6) add('in', 1 + Math.floor(rnd() * last), 'Usaha Sampingan', amt(600000, 1800000, 50000), pick(['Jualan online', 'Proyek desain', 'Les privat']), 'Transfer', 'BCA');
      if (k === 3) add('in', 20, 'Bonus', 2500000, 'Bonus kinerja', 'Transfer', 'BCA');
      add('out', 5, 'Tagihan & Utilitas', amt(420000, 540000), 'Token listrik', 'E-wallet', 'GoPay');
      add('out', 5, 'Tagihan & Utilitas', 385000, 'Internet rumah', 'Transfer', 'BCA');
      add('out', 6, 'Tagihan & Utilitas', 100000, 'Pulsa & data', 'E-wallet', 'GoPay');
      add('out', 10, 'Cicilan', 1250000, 'Cicilan motor', 'Transfer', 'BCA');
      add('out', 3, 'Belanja Bulanan', amt(350000, 650000), 'Belanja supermarket', 'Debit', 'BCA');
      add('out', 17, 'Belanja Bulanan', amt(250000, 520000), 'Belanja mingguan', 'Debit', 'BCA');
      for (let d = 1; d <= last; d++) {
        const meals = 1 + (rnd() < 0.55 ? 1 : 0);
        for (let i = 0; i < meals; i++) add('out', d, 'Makan & Minum', amt(18000, 72000, 500), pick(['Makan siang', 'Sarapan', 'Kopi', 'Makan malam', 'GoFood', 'Jajan sore']), pick(['Tunai', 'E-wallet', 'E-wallet']), pick(['Dompet', 'GoPay', 'OVO']));
        if (rnd() < 0.5) add('out', d, 'Transportasi', amt(10000, 60000, 500), pick(['Bensin', 'Ojek online', 'Parkir', 'Tol', 'KRL']), pick(['Tunai', 'E-wallet']), pick(['Dompet', 'GoPay']));
        if (d % 7 === 5) add('out', d, 'Sedekah & Hadiah', amt(50000, 100000, 5000), 'Sedekah Jumat', 'Tunai', 'Dompet');
      }
      for (let i = 0; i < 2; i++) add('out', 1 + Math.floor(rnd() * last), 'Hiburan', amt(60000, 220000), pick(['Nonton bioskop', 'Langganan streaming', 'Main futsal', 'Ngopi bareng']), 'E-wallet', 'GoPay');
      if (rnd() < 0.35) add('out', 1 + Math.floor(rnd() * last), 'Kesehatan', amt(80000, 260000), 'Obat & vitamin', 'Debit', 'BCA');
      if (k === 0) {
        add('out', 1, 'Belanja Bulanan', 865000, 'Belanja bulanan awal bulan', 'Debit', 'BCA');
        add('out', 1, 'Hiburan', 450000, 'Tiket konser', 'E-wallet', 'GoPay');
      }
    }
    return { tx, cats: DEFAULT_CATS.map(c => Object.assign({}, c)) };
  }

  /* ==========================================================
     4. SINKRONISASI & ANTREAN OFFLINE
     ========================================================== */
  function applyData(data) {
    const serverIds = new Set(data.transactions.map(t => t.id));
    const pending = S.tx.filter(t => t.pending && !serverIds.has(t.id) && S.outbox.some(j => j.data.id === t.id));
    S.tx = data.transactions.concat(pending);
    S.cats = data.categories && data.categories.length ? data.categories : DEFAULT_CATS;
    S.sheetUrl = data.sheetUrl || '';
    S.lastSync = Date.now();
    LS.set('lastSync', S.lastSync);
    persist();
  }

  async function sync(opts) {
    opts = opts || {};
    if (S.syncing || !S.mode) return;
    S.syncing = true;
    if (!S.tx.length) S.loading = true;
    paintSync();
    if (S.loading) render();
    try {
      await flushOutbox();
      const r = await api('bootstrap');
      applyData(r.data);
      if (opts.toast) toast('Data sudah terbaru');
    } catch (e) {
      handleErr(e, !opts.toast);
    } finally {
      S.syncing = false;
      S.loading = false;
      paintSync();
      render();
    }
  }

  let flushing = null;
  function flushOutbox() {
    if (flushing) return flushing;
    flushing = (async () => {
      while (S.outbox.length) {
        const job = S.outbox[0];
        try {
          const r = await api('add', { type: job.type, data: job.data });
          S.outbox.shift();
          const t = S.tx.find(x => x.id === job.data.id);
          if (t) { Object.assign(t, r.item); delete t.pending; }
        } catch (e) {
          if (e.code === 'VALID') {
            S.outbox.shift();
            S.tx = S.tx.filter(x => x.id !== job.data.id);
            toast('Gagal disimpan: ' + e.message, 'error');
            continue;
          }
          throw e;
        } finally { persist(); }
      }
    })();
    return flushing.finally(() => { flushing = null; paintSync(); });
  }

  function handleErr(e, silent) {
    if (e && e.code === 'AUTH') { logoutLocal('Sesi berakhir. Silakan login ulang dengan PIN.'); return; }
    if (e && e.code === 'NET') { if (!silent) toast(e.message, 'error'); return; }
    toast((e && e.message) || 'Terjadi kesalahan.', 'error');
  }

  function addTx(type, data) {
    const id = makeId(type);
    const item = Object.assign({}, data, { id, type, pending: true, createdAt: new Date().toISOString() });
    S.tx.push(item);
    S.outbox.push({ type, data: Object.assign({}, data, { id }) });
    persist();
    render();
    paintSync();
    toast(type === 'in' ? 'Pemasukan tercatat' : 'Pengeluaran tercatat');
    flushOutbox().then(render).catch(e => {
      if (e.code === 'NET') toast('Sedang offline. Data aman di HP & dikirim otomatis saat online.', 'warn');
      else handleErr(e);
    });
  }

  async function editTx(old, type, data) {
    if (old.pending) { // belum terkirim: ubah di antrean saja
      S.outbox = S.outbox.filter(j => j.data.id !== old.id);
      S.tx = S.tx.filter(t => t.id !== old.id);
      addTx(type, data);
      return;
    }
    const r = await api('update', { type, oldType: old.type, id: old.id, data });
    S.tx = S.tx.filter(t => t.id !== old.id);
    S.tx.push(Object.assign({ createdAt: old.createdAt }, r.item));
    persist();
    render();
  }

  async function deleteTx(t) {
    if (t.pending) {
      S.outbox = S.outbox.filter(j => j.data.id !== t.id);
    } else {
      try { await api('delete', { type: t.type, id: t.id }); }
      catch (e) { if (e.code !== 'NOTFOUND') throw e; }
    }
    S.tx = S.tx.filter(x => x.id !== t.id);
    persist();
    render();
    paintSync();
  }

  /* ==========================================================
     5. PERHITUNGAN
     ========================================================== */
  const monthTx = m => S.tx.filter(t => t.date && t.date.slice(0, 7) === m);
  const sumType = (list, type) => list.reduce((s, t) => s + (t.type === type ? Number(t.amount) || 0 : 0), 0);
  function byCategory(list, type) {
    const map = new Map();
    list.filter(t => t.type === type).forEach(t => {
      const c = map.get(t.category) || { name: t.category, total: 0, count: 0 };
      c.total += Number(t.amount) || 0; c.count++;
      map.set(t.category, c);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }
  function budgetStatus(pct) {
    if (pct > 1) return { cls: 'critical', label: 'Lewat anggaran', icon: I.alert };
    if (pct >= 0.8) return { cls: 'warn', label: 'Hampir habis', icon: I.warn };
    return { cls: 'good', label: 'Aman', icon: I.ok };
  }
  function budgets(m) {
    const spent = byCategory(monthTx(m), 'out');
    return cats().filter(c => c.type === 'out' && c.budget > 0).map(c => {
      const s = spent.find(x => x.name === c.name);
      const used = s ? s.total : 0;
      const pct = used / c.budget;
      return { name: c.name, budget: c.budget, used, pct, left: c.budget - used, st: budgetStatus(pct) };
    }).sort((a, b) => b.pct - a.pct);
  }
  const sortTx = list => list.slice().sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));

  /* ==========================================================
     6. RENDER TAMPILAN
     ========================================================== */
  function render() {
    if (!$('#nav') || $('#auth')) return;
    const v = $('#view');
    const html = { home: viewHome, history: viewHistory, report: viewReport, profile: viewProfile }[S.view]();
    v.innerHTML = html;
    $$('.nav-btn').forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
    afterRender();
  }

  function afterRender() {
    paintPhotos();
    paintSync();
    const chart = $('#cfChart');
    if (chart) bindChart(chart);
    const search = $('#searchInput');
    if (search) {
      search.addEventListener('input', () => {
        S.search = search.value;
        const list = $('#historyList');
        if (list) list.innerHTML = historyListHtml();
      });
    }
  }

  function monthSwitch(light) {
    const atMax = S.month >= curMonth();
    return `<div class="month-switch ${light ? 'light' : ''}">
      <button data-act="month" data-v="-1" aria-label="Bulan sebelumnya">${I.chevL}</button>
      <span>${monthLabel(S.month)}</span>
      <button data-act="month" data-v="1" aria-label="Bulan berikutnya" ${atMax ? 'disabled style="opacity:.3"' : ''}>${I.chevR}</button>
    </div>`;
  }

  function demoBanner() {
    if (S.mode !== 'demo') return '';
    return `<div class="demo-banner">${I.info}<span>Mode demo: data contoh, tidak tersimpan ke spreadsheet.</span><button data-act="demo-exit">Hubungkan</button></div>`;
  }

  function skeleton() {
    return `<div class="section"><div class="skel" style="height:88px"></div></div>
      <div class="section"><div class="skel" style="height:200px;border-radius:20px"></div></div>
      <div class="section"><div class="skel" style="height:160px;border-radius:20px"></div></div>`;
  }

  /* ---------- BERANDA ---------- */
  function viewHome() {
    const m = S.month;
    const list = monthTx(m);
    const tin = sumType(list, 'in');
    const tout = sumType(list, 'out');
    const net = tin - tout;
    const hide = S.settings.hide;
    const money = v => hide ? 'Rp ••••••' : rp(v);
    const name = S.profile.name || 'Kamu';

    const hero = `<header class="hero" id="hero">
      <div class="hero-top">
        <button class="avatar" data-act="nav" data-v="profile" aria-label="Profil" data-avatar>${esc((S.profile.name || 'K')[0].toUpperCase())}</button>
        <div class="hello"><small>${greeting()},</small><strong>${esc(name)}</strong></div>
        <button class="icon-btn" data-act="sync" id="syncBtn" aria-label="Sinkronkan">${I.refresh}<span class="badge hidden" id="syncBadge"></span></button>
      </div>
      ${monthSwitch(false)}
      <div class="glass balance-card">
        <div class="balance-label"><span>Saldo bulan ini</span><button data-act="toggle-hide" aria-label="${hide ? 'Tampilkan' : 'Sembunyikan'} nominal">${hide ? I.eyeOff : I.eye}</button></div>
        <div class="balance num">${hide ? 'Rp ••••••' : rpSigned(net).replace('+', '')}</div>
        <div class="inout">
          <div><small><span class="dot-in">${I.down}</span>Pemasukan</small><strong class="num">${money(tin)}</strong></div>
          <div><small><span class="dot-out">${I.up}</span>Pengeluaran</small><strong class="num">${money(tout)}</strong></div>
        </div>
      </div>
    </header>`;

    if (S.loading) return hero + skeleton();

    if (!S.tx.length) {
      return hero + demoBanner() + `<div class="section"><div class="card empty">
        <div class="art">${I.wallet}</div><b>Belum ada catatan</b>
        <p>Mulai catat pemasukan atau pengeluaran pertamamu. Semua langsung tersimpan ke Google Sheets.</p>
        <button class="btn btn-primary" data-act="add">${I.plus} Catat sekarang</button></div></div>`;
    }

    // Peringatan anggaran
    const bs = budgets(m);
    const alerts = bs.filter(b => b.pct >= 0.8).slice(0, 3).map(b => `<div class="alert ${b.st.cls === 'critical' ? 'critical' : ''}">
        <div class="ic">${b.st.cls === 'critical' ? I.alert : I.warn}</div>
        <div><b>${esc(b.name)}: ${b.st.label} (${pctTxt(b.pct)})</b>
        <span>${b.left >= 0 ? 'Sisa ' + rp(b.left) + ' dari ' + rp(b.budget) : 'Lebih ' + rp(-b.left) + ' dari anggaran ' + rp(b.budget)}</span></div></div>`).join('');

    // Insight harian
    let insight;
    if (m === curMonth()) {
      const day = new Date().getDate();
      const dim = daysInMonth(m);
      const leftDays = dim - day + 1;
      const safe = Math.max(0, net) / leftDays;
      const avg = tout / day;
      insight = `<div class="insight">
        <div class="tile"><small>Jatah aman per hari</small><strong class="num">${hide ? 'Rp •••' : rp(safe)}</strong><span class="note">${net > 0 ? leftDays + ' hari lagi sampai akhir bulan' : 'Pengeluaran ≥ pemasukan bulan ini'}</span></div>
        <div class="tile"><small>Rata-rata keluar/hari</small><strong class="num">${hide ? 'Rp •••' : rp(avg)}</strong><span class="note">Proyeksi sebulan ${hide ? '•••' : compact(avg * dim)}</span></div>
      </div>`;
    } else {
      const dim = daysInMonth(m);
      insight = `<div class="insight">
        <div class="tile"><small>Rata-rata keluar/hari</small><strong class="num">${hide ? 'Rp •••' : rp(tout / dim)}</strong><span class="note">${dim} hari</span></div>
        <div class="tile"><small>Jumlah transaksi</small><strong class="num">${list.length}</strong><span class="note">${list.filter(t => t.type === 'out').length} pengeluaran</span></div>
      </div>`;
    }

    // Anggaran
    let budgetCard;
    if (!bs.length) {
      budgetCard = `<div class="card"><div class="card-head"><h3>Anggaran bulanan</h3></div>
        <p class="muted small" style="margin:0 0 12px">Atur batas belanja per kategori agar kamu diingatkan sebelum kebablasan.</p>
        <button class="btn btn-ghost btn-sm" data-act="cats">${I.tag} Atur anggaran</button></div>`;
    } else {
      const totB = bs.reduce((s, b) => s + b.budget, 0);
      const totU = bs.reduce((s, b) => s + b.used, 0);
      const stT = budgetStatus(totU / totB);
      budgetCard = `<div class="card"><div class="card-head"><h3>Anggaran bulan ini</h3><button class="more" data-act="nav" data-v="report">Lihat semua</button></div>
        <div class="budget-row">
          <div class="budget-top"><b>Total terpakai</b><b class="num">${rp(totU)}</b></div>
          <div class="bar"><i class="${stT.cls}" style="width:${Math.min(100, totU / totB * 100)}%"></i></div>
          <div class="budget-sub"><span class="status ${stT.cls}">${stT.icon}${stT.label} · ${pctTxt(totU / totB)}</span><span class="num">dari ${rp(totB)}</span></div>
        </div>
        ${bs.slice(0, 4).map(b => `<div class="budget-row">
          <div class="budget-top"><span>${esc(b.name)}</span><b class="num">${rp(b.used)}</b></div>
          <div class="bar"><i class="${b.st.cls}" style="width:${Math.min(100, b.pct * 100)}%"></i></div>
          <div class="budget-sub"><span class="status ${b.st.cls}">${b.st.icon}${b.st.label} · ${pctTxt(b.pct)}</span><span class="num">${b.left >= 0 ? 'sisa ' + rp(b.left) : 'lebih ' + rp(-b.left)}</span></div>
        </div>`).join('')}
      </div>`;
    }

    // Kategori teratas
    const top = byCategory(list, 'out');
    const catCard = top.length ? `<div class="card"><div class="card-head"><h3>Pengeluaran per kategori</h3><button class="more" data-act="nav" data-v="report">Laporan</button></div>
      ${top.slice(0, 5).map(c => `<div class="hbar">
        <span class="name">${catBadge(c.name)} ${esc(c.name)}</span>
        <span class="val num">${rp(c.total)}<span class="pct">${pctTxt(c.total / tout)}</span></span>
        <div class="track"><i style="width:${(c.total / top[0].total) * 100}%"></i></div></div>`).join('')}
    </div>` : '';

    const recent = sortTx(list).slice(0, 5);
    const recentCard = `<div class="card" style="padding:16px 0 4px"><div class="card-head" style="padding:0 16px"><h3>Transaksi terakhir</h3><button class="more" data-act="nav" data-v="history">Lihat semua</button></div>
      ${recent.length ? `<div class="tx-list" style="box-shadow:none;border-radius:0">${recent.map(txItem).join('')}</div>` : `<p class="muted small" style="padding:0 16px 12px">Belum ada transaksi di ${monthLabel(m)}.</p>`}
    </div>`;

    return hero + demoBanner()
      + (alerts ? `<div class="section">${alerts}</div>` : '')
      + `<div class="section">${insight}</div>`
      + `<div class="section">${budgetCard}</div>`
      + `<div class="section">${cashflowCard()}</div>`
      + (catCard ? `<div class="section">${catCard}</div>` : '')
      + `<div class="section">${recentCard}</div>`;
  }

  /* Grafik arus kas 6 bulan (batang berkelompok) */
  function cashflowCard() {
    const months = [];
    for (let i = 5; i >= 0; i--) months.push(addMonth(S.month, -i));
    const data = months.map(m => { const l = monthTx(m); return { m, in: sumType(l, 'in'), out: sumType(l, 'out') }; });
    const rawMax = Math.max(1, ...data.map(d => Math.max(d.in, d.out)));
    const mag = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const max = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(s => s * mag).find(v => v >= rawMax) || rawMax;
    const W = 340, H = 190, L = 40, R = 4, T = 10, B = 26;
    const iw = W - L - R, ih = H - T - B, gw = iw / 6;
    const bw = Math.min(16, gw / 2 - 5);
    const y = v => T + ih - (v / max) * ih;
    const bar = (x, v, color) => {
      if (v <= 0) return '';
      const top = y(v), h = T + ih - top, r = Math.min(4, h);
      return `<path d="M${x},${T + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${T + ih} Z" fill="${color}"/>`;
    };
    let g = '';
    [0, 0.5, 1].forEach(f => {
      const yy = y(max * f);
      g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#e5ebf4" stroke-width="1"/>`;
      g += `<text x="${L - 6}" y="${yy + 4}" text-anchor="end" font-size="10" fill="#8b98ab">${f ? compact(max * f) : '0'}</text>`;
    });
    data.forEach((d, i) => {
      const cx = L + gw * i + gw / 2;
      g += bar(cx - bw - 1, d.in, 'var(--income)');
      g += bar(cx + 1, d.out, 'var(--expense)');
      const sel = d.m === S.month;
      g += `<text x="${cx}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="${sel ? 800 : 500}" fill="${sel ? '#0d1b2e' : '#8b98ab'}">${monthShort(d.m)}</text>`;
    });
    data.forEach((d, i) => {
      g += `<rect class="hit" data-i="${i}" x="${L + gw * i}" y="${T}" width="${gw}" height="${ih + B - 4}" fill="transparent" tabindex="0" role="img" aria-label="${monthLabel(d.m)}: pemasukan ${rp(d.in)}, pengeluaran ${rp(d.out)}"/>`;
    });
    const rows = data.map(d => `<tr><td>${monthLabel(d.m)}</td><td class="r num">${rp(d.in)}</td><td class="r num">${rp(d.out)}</td></tr>`).join('');
    return `<div class="card"><div class="card-head"><h3>Arus kas 6 bulan</h3>
        <div class="legend"><span><i style="background:var(--income)"></i>Masuk</span><span><i style="background:var(--expense)"></i>Keluar</span></div></div>
      <div class="chart-wrap" id="cfChart" data-json='${esc(JSON.stringify(data))}'>
        <svg viewBox="0 0 ${W} ${H}" role="group" aria-label="Grafik pemasukan dan pengeluaran 6 bulan">${g}</svg>
        <div class="tooltip" id="cfTip"></div>
      </div>
      <details class="small muted" style="margin-top:8px"><summary>Lihat sebagai tabel</summary>
        <table class="table" style="margin-top:8px"><thead><tr><th>Bulan</th><th class="r">Masuk</th><th class="r">Keluar</th></tr></thead><tbody>${rows}</tbody></table>
      </details></div>`;
  }

  function bindChart(wrap) {
    const data = JSON.parse(wrap.dataset.json);
    const tip = $('#cfTip', wrap);
    const show = el => {
      const d = data[+el.dataset.i];
      $$('.hit', wrap).forEach(h => h.setAttribute('fill', 'transparent'));
      el.setAttribute('fill', 'rgba(3,70,148,.05)');
      tip.innerHTML = `<div class="t-title">${monthLabel(d.m)}</div>
        <div class="t-row"><span><i style="background:var(--income)"></i>Masuk</span><b>${rp(d.in)}</b></div>
        <div class="t-row"><span><i style="background:#8fb3ff"></i>Keluar</span><b>${rp(d.out)}</b></div>
        <div class="t-row"><span>Selisih</span><b>${rpSigned(d.in - d.out)}</b></div>`;
      const wr = wrap.getBoundingClientRect(), er = el.getBoundingClientRect();
      tip.classList.add('show');
      const tw = tip.offsetWidth;
      let left = er.left - wr.left + er.width / 2 - tw / 2;
      left = Math.max(0, Math.min(wr.width - tw, left));
      tip.style.left = left + 'px';
      tip.style.top = '-6px';
    };
    const hide = () => { tip.classList.remove('show'); $$('.hit', wrap).forEach(h => h.setAttribute('fill', 'transparent')); };
    $$('.hit', wrap).forEach(h => {
      h.addEventListener('pointerenter', () => show(h));
      h.addEventListener('pointerdown', () => show(h));
      h.addEventListener('focus', () => show(h));
      h.addEventListener('blur', hide);
    });
    wrap.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    document.addEventListener('pointerdown', e => { if (!wrap.contains(e.target)) hide(); }, { once: true });
  }

  function txItem(t) {
    const sign = t.type === 'in' ? '+' : '-';
    const sub = [t.note, t.method, t.account].filter(Boolean).map(esc).join(' · ');
    return `<button class="tx" data-act="edit" data-id="${esc(t.id)}">
      <span class="tx-ic ${t.type}">${catBadge(t.category)}</span>
      <span class="tx-main"><b>${esc(t.category)}${t.pending ? '<span class="pending-tag">Menunggu sinkron</span>' : ''}</b><small>${sub || dayLabel(t.date)}</small></span>
      <span class="tx-amt num ${t.type}">${sign}${rp(t.amount)}</span>
    </button>`;
  }

  /* ---------- RIWAYAT ---------- */
  function viewHistory() {
    return `<div class="sticky">
        <div class="page-head"><h2>Riwayat</h2>${monthSwitch(true)}</div>
        <div class="section" style="margin-top:6px">
          <label class="search">${I.search}<input id="searchInput" type="search" placeholder="Cari kategori, keterangan, akun…" value="${esc(S.search)}" aria-label="Cari transaksi"></label>
          <div class="chips" style="margin-top:10px">
            ${[['all', 'Semua'], ['out', 'Pengeluaran'], ['in', 'Pemasukan']].map(([v, l]) => `<button class="chip ${S.filter === v ? 'on' : ''}" data-act="filter" data-v="${v}">${l}</button>`).join('')}
          </div>
        </div>
      </div>
      ${demoBanner()}
      <div class="section" id="historyList">${S.loading ? skeleton() : historyListHtml()}</div>`;
  }

  function historyListHtml() {
    const all = monthTx(S.month);
    if (!all.length) {
      return `<div class="card empty"><div class="art">${I.emptyList}</div><b>Belum ada transaksi</b>
        <p>Tidak ada catatan di ${monthLabel(S.month)}.</p><button class="btn btn-primary" data-act="add">${I.plus} Catat transaksi</button></div>`;
    }
    const q = S.search.trim().toLowerCase();
    const list = sortTx(all).filter(t => (S.filter === 'all' || t.type === S.filter) &&
      (!q || [t.category, t.note, t.account, t.method, String(t.amount), fmtNum(t.amount)].join(' ').toLowerCase().includes(q)));
    if (!list.length) {
      return `<div class="card empty"><div class="art">${I.search}</div><b>Tidak ditemukan</b><p>Coba kata kunci atau filter lain.</p></div>`;
    }
    const groups = [];
    list.forEach(t => {
      let g = groups[groups.length - 1];
      if (!g || g.date !== t.date) { g = { date: t.date, items: [], net: 0 }; groups.push(g); }
      g.items.push(t);
      g.net += t.type === 'in' ? t.amount : -t.amount;
    });
    const tin = sumType(list, 'in'), tout = sumType(list, 'out');
    return `<p class="small muted" style="margin:8px 4px 0">${list.length} transaksi · masuk <b class="num">${rp(tin)}</b> · keluar <b class="num">${rp(tout)}</b></p>` +
      groups.map(g => `<div class="tx-group"><div class="tx-group-head"><span>${dayLabel(g.date)}</span><span class="num">${rpSigned(g.net)}</span></div>
        <div class="tx-list">${g.items.map(txItem).join('')}</div></div>`).join('');
  }

  /* ---------- LAPORAN ---------- */
  function reportData(m) {
    const list = monthTx(m);
    const prev = monthTx(addMonth(m, -1));
    const tin = sumType(list, 'in'), tout = sumType(list, 'out');
    const pin = sumType(prev, 'in'), pout = sumType(prev, 'out');
    const budgetMap = {};
    cats().filter(c => c.type === 'out' && c.budget > 0).forEach(c => { budgetMap[c.name] = c.budget; });
    return { m, list, tin, tout, net: tin - tout, rate: tin ? (tin - tout) / tin : 0, pin, pout, outCats: byCategory(list, 'out'), inCats: byCategory(list, 'in'), budgetMap };
  }

  function deltaTxt(cur, prev) {
    if (!prev) return '';
    const d = (cur - prev) / prev;
    const arrow = d > 0 ? '▲' : d < 0 ? '▼' : '•';
    return `${arrow} ${pctTxt(Math.abs(d))} vs ${monthShort(addMonth(S.month, -1))}`;
  }

  function viewReport() {
    const R = reportData(S.month);
    const head = `<div class="page-head"><h2>Laporan</h2>${monthSwitch(true)}</div>${demoBanner()}`;
    if (S.loading) return head + skeleton();
    if (!R.list.length) {
      return head + `<div class="section"><div class="card empty"><div class="art">${I.emptyChart}</div><b>Belum ada data</b>
        <p>Laporan ${monthLabel(S.month)} akan muncul setelah ada transaksi.</p><button class="btn btn-primary" data-act="add">${I.plus} Catat transaksi</button></div></div>`;
    }
    const outRows = R.outCats.map(c => {
      const b = R.budgetMap[c.name];
      const st = b ? budgetStatus(c.total / b) : null;
      return `<tr><td>${catBadge(c.name)} ${esc(c.name)}<small>${c.count} transaksi${b ? ' · anggaran ' + rp(b) : ''}</small>
          ${b ? `<div class="bar" style="margin-top:6px"><i class="${st.cls}" style="width:${Math.min(100, c.total / b * 100)}%"></i></div><span class="status ${st.cls}" style="margin-top:4px">${st.icon}${st.label} · ${pctTxt(c.total / b)}</span>` : ''}</td>
        <td class="r num"><b>${rp(c.total)}</b><small>${pctTxt(c.total / R.tout)}</small></td></tr>`;
    }).join('');
    const inRows = R.inCats.map(c => `<tr><td>${catBadge(c.name)} ${esc(c.name)}<small>${c.count} transaksi</small></td><td class="r num"><b>${rp(c.total)}</b><small>${pctTxt(c.total / R.tin)}</small></td></tr>`).join('');

    return head + `
      <div class="section"><div class="stat-grid">
        <div class="stat"><small>Pemasukan</small><strong class="num">${rp(R.tin)}</strong><span class="delta">${deltaTxt(R.tin, R.pin)}</span></div>
        <div class="stat"><small>Pengeluaran</small><strong class="num">${rp(R.tout)}</strong><span class="delta">${deltaTxt(R.tout, R.pout)}</span></div>
        <div class="stat"><small>Selisih</small><strong class="num">${rpSigned(R.net)}</strong><span class="delta">${R.net >= 0 ? 'Surplus' : 'Defisit'}</span></div>
        <div class="stat"><small>Rasio tabungan</small><strong class="num">${R.tin ? pctTxt(R.rate) : '–'}</strong><span class="delta">dari pemasukan</span></div>
      </div></div>
      <div class="section"><div class="btn-row">
        <button class="btn btn-primary" data-act="pdf">${I.download} Unduh PDF</button>
        <button class="btn btn-ghost" data-act="csv">${I.file} Unduh CSV</button>
      </div></div>
      ${R.outCats.length ? `<div class="section"><div class="card"><div class="card-head"><h3>Pengeluaran per kategori</h3></div>
        <table class="table"><thead><tr><th>Kategori</th><th class="r">Nominal</th></tr></thead><tbody>${outRows}</tbody>
        <tfoot><tr><td>Total</td><td class="r num">${rp(R.tout)}</td></tr></tfoot></table></div></div>` : ''}
      ${R.inCats.length ? `<div class="section"><div class="card"><div class="card-head"><h3>Pemasukan per kategori</h3></div>
        <table class="table"><thead><tr><th>Kategori</th><th class="r">Nominal</th></tr></thead><tbody>${inRows}</tbody>
        <tfoot><tr><td>Total</td><td class="r num">${rp(R.tin)}</td></tr></tfoot></table></div></div>` : ''}`;
  }

  /* ---------- PROFIL ---------- */
  function viewProfile() {
    const lockAvail = S.mode === 'live' && !!S.pinHash;
    const last = S.lastSync ? new Date(S.lastSync) : null;
    const lastTxt = last ? `${pad(last.getHours())}:${pad(last.getMinutes())}, ${last.getDate()} ${MON3[last.getMonth()]}` : 'belum pernah';
    const item = (act, icon, title, sub, extra, cls) => `<button class="menu-item ${cls || ''}" data-act="${act}"><span class="mi-ic">${icon}</span><span class="mi-text"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span>${extra || ''}</button>`;
    return `<div class="page-head"><h2>Profil</h2></div>${demoBanner()}
      <div class="section">
        <div class="profile-wrap">
          <div class="profile-cover" id="profileCover"><button class="cover-btn" data-act="pick-cover">${I.camera} Ganti latar</button></div>
          <div class="profile-id">
            <button class="avatar avatar-btn" data-act="pick-avatar" aria-label="Ganti foto profil" data-avatar>${esc((S.profile.name || 'K')[0].toUpperCase())}<span class="avatar-edit">${I.camera}</span></button>
            <div class="p-name"><b style="font-size:19px">${esc(S.profile.name || 'Atur nama')}</b><div class="small muted">${S.mode === 'demo' ? 'Mode demo' : 'Terhubung ke Google Sheets'}</div></div>
          </div>
        </div>
        <div class="menu-title">Tampilan</div>
        <div class="menu">
          ${item('edit-name', I.edit, 'Nama panggilan', esc(S.profile.name || 'Belum diatur'))}
          ${item('pick-avatar', I.camera, 'Ganti foto profil', 'Pilih dari galeri HP')}
          ${item('pick-cover', I.image, 'Ganti foto latar beranda', 'Tampil di bagian atas Beranda')}
          ${item('remove-photos', I.trash, 'Hapus foto', 'Kembali ke tampilan bawaan')}
          ${item('toggle-hide', I.eyeOff, 'Sembunyikan nominal di Beranda', 'Aman saat HP dilihat orang lain', `<span class="switch ${S.settings.hide ? 'on' : ''}"></span>`)}
        </div>
        <div class="menu-title">Keuangan</div>
        <div class="menu">
          ${item('cats', I.tag, 'Kategori & anggaran', 'Atur batas pengeluaran per kategori')}
          ${S.sheetUrl ? `<a class="menu-item" href="${esc(S.sheetUrl)}" target="_blank" rel="noopener" style="color:inherit;text-decoration:none"><span class="mi-ic">${I.sheet}</span><span class="mi-text"><b>Buka Google Sheets</b><small>Lihat & edit data mentah</small></span></a>` : ''}
          ${item('sync-now', I.refresh, 'Sinkronkan sekarang', 'Terakhir: ' + lastTxt + (S.outbox.length ? ` · ${S.outbox.length} menunggu` : ''))}
        </div>
        <div class="menu-title">Keamanan</div>
        <div class="menu">
          ${item('toggle-lock', I.lock, 'Kunci dengan PIN', lockAvail ? 'Minta PIN saat aplikasi dibuka' : 'Aktif setelah login ke spreadsheet', `<span class="switch ${S.settings.lock && lockAvail ? 'on' : ''}"></span>`)}
          ${S.mode === 'live' ? item('change-pin', I.key, 'Ganti PIN', 'Semua perangkat lain akan keluar') : ''}
          ${S.mode === 'live' ? item('logout-all', I.shield, 'Keluarkan semua perangkat', 'Jika HP hilang / dipinjam orang') : ''}
          ${item('logout', I.logout, S.mode === 'demo' ? 'Keluar dari mode demo' : 'Keluar dari perangkat ini', '', '', 'danger')}
        </div>
        <p class="center small muted mt24">Kasku v1.0 · data milikmu, tersimpan di Google Sheets-mu sendiri</p>
      </div>`;
  }

  /* Tombol sinkron & badge antrean */
  function paintSync() {
    const b = $('#syncBtn');
    if (!b) return;
    b.classList.toggle('spinning', S.syncing);
    const badge = $('#syncBadge');
    if (badge) {
      badge.textContent = S.outbox.length;
      badge.classList.toggle('hidden', !S.outbox.length);
    }
  }

  /* ==========================================================
     OVERLAY: bottom sheet, dialog, toast
     ========================================================== */
  let overlays = [];
  let ignorePop = false;

  function openSheet(html, onClose) {
    const bd = document.createElement('div'); bd.className = 'backdrop';
    const el = document.createElement('div'); el.className = 'sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="sheet-handle"></div>' + html;
    document.body.append(bd, el);
    requestAnimationFrame(() => requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); }));
    const ov = { bd, el, onClose };
    bd.addEventListener('click', () => closeOverlay(ov));
    overlays.push(ov);
    history.pushState({ kaskuOverlay: overlays.length }, '');
    document.body.style.overflow = 'hidden';
    return ov;
  }

  function closeOverlay(ov, fromPop) {
    if (!ov || ov.closed) return;
    ov.closed = true;
    overlays = overlays.filter(o => o !== ov);
    ov.bd.classList.remove('show');
    ov.el.classList.remove('show');
    setTimeout(() => { ov.bd.remove(); ov.el.remove(); }, 330);
    if (!overlays.length) document.body.style.overflow = '';
    if (ov.onClose) ov.onClose();
    if (!fromPop) { ignorePop = true; history.back(); }
  }

  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    const top = overlays[overlays.length - 1];
    if (top) closeOverlay(top, true);
  });

  function dialog(opts) {
    return new Promise(resolve => {
      const bd = document.createElement('div'); bd.className = 'backdrop top';
      const el = document.createElement('div'); el.className = 'dialog'; el.setAttribute('role', 'alertdialog');
      el.innerHTML = `<h3>${esc(opts.title)}</h3>${opts.text ? `<p>${esc(opts.text)}</p>` : ''}
        ${opts.input ? `<input class="input" id="dlgInput" maxlength="${opts.maxlength || 40}" value="${esc(opts.value || '')}" placeholder="${esc(opts.placeholder || '')}" style="margin-bottom:16px">` : ''}
        <div class="btn-row"><button class="btn btn-ghost" data-r="0">${esc(opts.cancel || 'Batal')}</button>
        <button class="btn ${opts.danger ? 'btn-danger-ghost' : 'btn-primary'}" data-r="1">${esc(opts.ok || 'OK')}</button></div>`;
      document.body.append(bd, el);
      requestAnimationFrame(() => requestAnimationFrame(() => { bd.classList.add('show'); el.classList.add('show'); }));
      const inp = $('#dlgInput', el);
      if (inp) setTimeout(() => inp.focus(), 250);
      const done = v => {
        bd.classList.remove('show'); el.classList.remove('show');
        setTimeout(() => { bd.remove(); el.remove(); }, 250);
        resolve(v);
      };
      bd.addEventListener('click', () => done(opts.input ? null : false));
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        if (opts.input) done(b.dataset.r === '1' ? inp.value.trim() : null);
        else done(b.dataset.r === '1');
      });
    });
  }

  let toastTimer;
  function toast(msg, type) {
    const t = $('#toast');
    t.className = 'toast ' + (type || 'ok');
    t.innerHTML = (type === 'error' ? I.alert : type === 'warn' ? I.cloudOff : I.check) + '<span>' + esc(msg) + '</span>';
    requestAnimationFrame(() => t.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), type === 'error' || type === 'warn' ? 4200 : 2400);
  }

  function btnLoading(btn, on, label) {
    if (!btn) return;
    if (on) { btn.dataset.html = btn.innerHTML; btn.innerHTML = '<span class="spinner"></span>' + (label ? ' ' + esc(label) : ''); btn.disabled = true; }
    else { btn.innerHTML = btn.dataset.html || btn.innerHTML; btn.disabled = false; }
  }

  /* ==========================================================
     6b. FORM CATAT / UBAH TRANSAKSI
     ========================================================== */
  function openTxSheet(tx) {
    const editing = !!tx;
    const F = editing
      ? { type: tx.type, amount: tx.amount, category: tx.category, date: tx.date, note: tx.note || '', method: tx.method || '', account: tx.account || '' }
      : { type: LS.get('lastType', 'out'), amount: 0, category: '', date: S.month === curMonth() ? todayISO() : S.month + '-01', note: '', method: LS.get('lastMethod', 'Tunai'), account: LS.get('lastAccount', '') };
    const ov = openSheet('<div id="txForm"></div>');
    const root = $('#txForm', ov.el);
    const accounts = Array.from(new Set(S.tx.map(t => t.account).filter(Boolean))).slice(0, 20);

    function catList() {
      const names = cats().filter(c => c.type === F.type).map(c => c.name);
      if (F.category && !names.includes(F.category)) names.push(F.category);
      return names;
    }

    function draw() {
      root.className = F.type === 'in' ? 'is-in' : '';
      root.innerHTML = `
        <div class="sheet-title"><h3>${editing ? 'Ubah transaksi' : 'Catat transaksi'}</h3><button class="close-btn" data-x="close" aria-label="Tutup">${I.x}</button></div>
        <div class="seg ${F.type === 'in' ? 'in' : ''}"><div class="thumb"></div>
          <button data-x="type" data-v="out" class="${F.type === 'out' ? 'on' : ''}">Pengeluaran</button>
          <button data-x="type" data-v="in" class="${F.type === 'in' ? 'on' : ''}">Pemasukan</button></div>
        <div class="amount-box"><label for="fAmt">Nominal</label>
          <div class="amount-input"><span>Rp</span><input id="fAmt" inputmode="numeric" autocomplete="off" placeholder="0" value="${F.amount ? fmtNum(F.amount) : ''}" aria-label="Nominal dalam Rupiah"></div>
          <div class="quick">${[10000, 20000, 50000, 100000].map(v => `<button data-x="quick" data-v="${v}">+${compact(v).replace(' ', '')}</button>`).join('')}<button data-x="quick" data-v="0" aria-label="Kosongkan nominal">C</button></div>
        </div>
        <div id="fHint"></div>
        <span class="f-label">Kategori</span>
        <div class="cat-grid">${catList().map(c => `<button class="chip ${c === F.category ? 'on' : ''}" data-x="cat" data-v="${esc(c)}">${catEmoji(c)} ${esc(c)}</button>`).join('')}</div>
        <label class="f-label" for="fDate">Tanggal</label>
        <div class="date-row"><input id="fDate" type="date" class="input" value="${F.date}">
          <button class="chip" data-x="date" data-v="0">Hari ini</button><button class="chip" data-x="date" data-v="-1">Kemarin</button></div>
        <label class="f-label" for="fNote">Keterangan <span style="font-weight:500">(opsional)</span></label>
        <input id="fNote" class="input" maxlength="200" placeholder="${F.type === 'in' ? 'Contoh: Gaji Desember' : 'Contoh: Makan siang'}" value="${esc(F.note)}">
        <span class="f-label">Metode</span>
        <div class="chips method">${METHODS.map(mt => `<button class="chip ${mt === F.method ? 'on' : ''}" data-x="method" data-v="${mt}">${mt}</button>`).join('')}</div>
        <label class="f-label" for="fAcc">Akun / dompet <span style="font-weight:500">(opsional)</span></label>
        <input id="fAcc" class="input" list="accList" maxlength="40" placeholder="Contoh: BCA, GoPay, Dompet" value="${esc(F.account)}">
        <datalist id="accList">${accounts.map(a => `<option value="${esc(a)}">`).join('')}</datalist>
        <div class="sheet-actions ${editing ? 'two' : ''}">
          ${editing ? `<button class="btn btn-danger-ghost" data-x="del" aria-label="Hapus transaksi">${I.trash}</button>` : ''}
          <button class="btn btn-primary btn-block" data-x="save">${I.check} ${editing ? 'Simpan perubahan' : 'Simpan'}</button>
        </div>`;
      const amt = $('#fAmt', root);
      amt.addEventListener('input', () => {
        const digits = amt.value.replace(/\D/g, '').slice(0, 12);
        F.amount = Number(digits) || 0;
        amt.value = digits ? fmtNum(F.amount) : '';
        hint();
      });
      $('#fDate', root).addEventListener('change', e => { F.date = e.target.value; hint(); });
      $('#fNote', root).addEventListener('input', e => { F.note = e.target.value; });
      $('#fAcc', root).addEventListener('input', e => { F.account = e.target.value; });
      hint();
      if (!editing) setTimeout(() => { if (!F.amount) amt.focus(); }, 380);
    }

    function hint() {
      const box = $('#fHint', root);
      if (!box) return;
      const c = cats().find(x => x.type === 'out' && x.name === F.category);
      if (F.type !== 'out' || !c || !c.budget || !F.date) { box.innerHTML = ''; return; }
      const m = F.date.slice(0, 7);
      const used = monthTx(m).filter(t => t.type === 'out' && t.category === c.name && (!tx || t.id !== tx.id)).reduce((s, t) => s + t.amount, 0);
      const left = c.budget - used;
      const after = left - (F.amount || 0);
      const st = budgetStatus((used + (F.amount || 0)) / c.budget);
      box.innerHTML = `<div class="budget-hint ${st.cls === 'good' ? '' : st.cls}">${st.icon}<span>Sisa anggaran <b>${esc(c.name)}</b> ${monthLabel(m)}: <b class="num">${rp(Math.max(0, left))}</b>${F.amount ? ` → setelah ini <b class="num">${after >= 0 ? rp(after) : 'lebih ' + rp(-after)}</b>` : ''}</span></div>`;
    }

    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const x = b.dataset.x, v = b.dataset.v;
      if (x === 'close') return closeOverlay(ov);
      if (x === 'type') {
        if (F.type === v) return;
        F.type = v;
        if (!catList().includes(F.category) || !cats().some(c => c.type === v && c.name === F.category)) F.category = '';
        return draw();
      }
      if (x === 'quick') {
        F.amount = +v === 0 ? 0 : (F.amount || 0) + Number(v);
        $('#fAmt', root).value = F.amount ? fmtNum(F.amount) : '';
        return hint();
      }
      if (x === 'cat') {
        F.category = v;
        $$('[data-x="cat"]', root).forEach(c => c.classList.toggle('on', c === b));
        return hint();
      }
      if (x === 'method') {
        F.method = F.method === v ? '' : v;
        $$('[data-x="method"]', root).forEach(c => c.classList.toggle('on', c.dataset.v === F.method));
        return;
      }
      if (x === 'date') {
        const d = new Date(); d.setDate(d.getDate() + Number(v));
        F.date = iso(d);
        $('#fDate', root).value = F.date;
        return hint();
      }
      if (x === 'del') {
        const ok = await dialog({ title: 'Hapus transaksi ini?', text: `${tx.category} ${rp(tx.amount)} akan dihapus juga dari Google Sheets.`, ok: 'Hapus', danger: true });
        if (!ok) return;
        btnLoading(b, true);
        try { await deleteTx(tx); closeOverlay(ov); toast('Transaksi dihapus'); }
        catch (err) { btnLoading(b, false); handleErr(err); }
        return;
      }
      if (x === 'save') {
        F.date = $('#fDate', root).value;
        F.note = $('#fNote', root).value.trim();
        F.account = $('#fAcc', root).value.trim();
        if (!(F.amount > 0)) { toast('Isi nominal dulu ya', 'error'); $('#fAmt', root).focus(); return; }
        if (!F.category) { toast('Pilih kategori dulu', 'error'); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(F.date)) { toast('Tanggal belum benar', 'error'); return; }
        const data = { date: F.date, category: F.category, note: F.note, amount: F.amount, method: F.method, account: F.account };
        LS.set('lastMethod', F.method); LS.set('lastAccount', F.account); LS.set('lastType', F.type);
        if (!editing) {
          closeOverlay(ov);
          if (F.date.slice(0, 7) !== S.month) S.month = F.date.slice(0, 7);
          addTx(F.type, data);
          return;
        }
        btnLoading(b, true, 'Menyimpan…');
        try { await editTx(tx, F.type, data); closeOverlay(ov); toast('Perubahan tersimpan'); }
        catch (err) { btnLoading(b, false); handleErr(err); }
      }
    });

    draw();
  }

  /* ---------- Kelola kategori & anggaran ---------- */
  function openCatsSheet() {
    let tab = 'out';
    let list = cats().map(c => Object.assign({}, c));
    const ov = openSheet('<div id="catForm"></div>');
    const root = $('#catForm', ov.el);
    function draw() {
      const rows = list.map((c, i) => ({ c, i })).filter(r => r.c.type === tab);
      const isOut = tab === 'out';
      root.innerHTML = `<div class="sheet-title"><h3>Kategori & anggaran</h3><button class="close-btn" data-x="close" aria-label="Tutup">${I.x}</button></div>
        <div class="seg ${tab === 'in' ? 'in' : ''}"><div class="thumb"></div>
          <button data-x="tab" data-v="out" class="${isOut ? 'on' : ''}">Pengeluaran</button><button data-x="tab" data-v="in" class="${!isOut ? 'on' : ''}">Pemasukan</button></div>
        ${isOut ? '<p class="small muted" style="margin:0 0 12px">Isi anggaran bulanan untuk mendapat peringatan saat hampir habis. Kosongkan jika tidak perlu batas.</p>' : ''}
        <div class="cat-edit-head" style="${isOut ? '' : 'grid-template-columns:1fr 40px'}"><span>Nama kategori</span>${isOut ? '<span>Anggaran (Rp)</span>' : ''}<span></span></div>
        ${rows.map(({ c, i }) => `<div class="cat-edit-row" style="${isOut ? '' : 'grid-template-columns:1fr 40px'}">
          <input class="input" data-i="${i}" data-f="name" value="${esc(c.name)}" maxlength="40" aria-label="Nama kategori">
          ${isOut ? `<input class="input num" data-i="${i}" data-f="budget" inputmode="numeric" placeholder="–" value="${c.budget ? fmtNum(c.budget) : ''}" aria-label="Anggaran">` : ''}
          <button class="del" data-x="del" data-i="${i}" aria-label="Hapus kategori">${I.trash}</button></div>`).join('')}
        <button class="btn btn-ghost btn-sm" data-x="add" style="margin-top:4px">${I.plus.replace(/28/g, '18')} Tambah kategori</button>
        <div class="sheet-actions"><button class="btn btn-primary btn-block" data-x="save">${I.check} Simpan</button></div>`;
      $$('input[data-i]', root).forEach(inp => inp.addEventListener('input', () => {
        const c = list[+inp.dataset.i];
        if (inp.dataset.f === 'name') c.name = inp.value;
        else { const d = inp.value.replace(/\D/g, '').slice(0, 12); c.budget = Number(d) || 0; inp.value = d ? fmtNum(c.budget) : ''; }
      }));
    }
    root.addEventListener('click', async e => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      const x = b.dataset.x;
      if (x === 'close') return closeOverlay(ov);
      if (x === 'tab') { tab = b.dataset.v; return draw(); }
      if (x === 'del') { list.splice(+b.dataset.i, 1); return draw(); }
      if (x === 'add') {
        list.push({ type: tab, name: '', budget: 0 });
        draw();
        const inputs = $$('input[data-f="name"]', root);
        inputs[inputs.length - 1].focus();
        return;
      }
      if (x === 'save') {
        const clean = list.map(c => ({ type: c.type, name: String(c.name).trim(), budget: c.type === 'out' ? c.budget || 0 : 0 })).filter(c => c.name);
        if (!clean.some(c => c.type === 'out') || !clean.some(c => c.type === 'in')) { toast('Minimal 1 kategori pengeluaran & 1 pemasukan', 'error'); return; }
        btnLoading(b, true, 'Menyimpan…');
        try {
          const r = await api('saveCategories', { list: clean });
          S.cats = r.categories; persist(); render();
          closeOverlay(ov); toast('Kategori tersimpan');
        } catch (err) { btnLoading(b, false); handleErr(err); }
      }
    });
    draw();
  }

  /* ---------- Ganti PIN ---------- */
  function openPinSheet() {
    const ov = openSheet(`<div class="sheet-title"><h3>Ganti PIN</h3><button class="close-btn" data-x="close" aria-label="Tutup">${I.x}</button></div>
      <label class="f-label" for="p0">PIN lama</label><input id="p0" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password">
      <label class="f-label" for="p1">PIN baru (6 digit)</label><input id="p1" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">
      <label class="f-label" for="p2">Ulangi PIN baru</label><input id="p2" class="input" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">
      <div class="sheet-actions"><button class="btn btn-primary btn-block" data-x="save">${I.check} Simpan PIN baru</button></div>`);
    ov.el.addEventListener('click', async e => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      if (b.dataset.x === 'close') return closeOverlay(ov);
      const p0 = $('#p0').value, p1 = $('#p1').value, p2 = $('#p2').value;
      if (!/^\d{6}$/.test(p1)) return toast('PIN baru harus 6 digit angka', 'error');
      if (p1 !== p2) return toast('PIN baru tidak sama', 'error');
      btnLoading(b, true, 'Menyimpan…');
      try {
        const r = await api('changePin', { oldPin: p0, newPin: p1, device: deviceName() });
        S.token = r.token; LS.set('token', S.token);
        S.pinHash = await localHash(p1); LS.set('pinHash', S.pinHash);
        closeOverlay(ov); toast('PIN berhasil diganti');
      } catch (err) { btnLoading(b, false); handleErr(err); }
    });
  }

  /* ==========================================================
     7. LAPORAN PDF & CSV
     ========================================================== */
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.rel = 'noopener';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function exportCsv(m) {
    if (window.KASKU_PREVIEW) { toast('Pratinjau ini memblokir unduhan. Di aplikasimu, CSV langsung terunduh.', 'warn'); return; }
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['ID', 'Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal', 'Metode', 'Akun']];
    sortTx(monthTx(m)).reverse().forEach(t => rows.push([t.id, t.date, t.type === 'in' ? 'Pemasukan' : 'Pengeluaran', t.category, t.note, t.amount, t.method, t.account]));
    const csv = '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `Kasku-${m}.csv`);
    toast('CSV diunduh');
  }

  function buildPdf(m) {
    const R = reportData(m);
    const P = new window.MiniPDF();
    const W = P.width, H = P.height, M = 40;
    const C = { brand: '#034694', text: '#0d1b2e', muted: '#5b6b82', line: '#e5ebf4', chip: '#f3f6fb', zebra: '#f8fafd', teal: '#0b7d70', white: '#ffffff', sub: '#cfe0f7', good: '#0a8a1f', warn: '#a86f00', critical: '#c62f30' };
    const now = new Date();
    const nowTxt = `${now.getDate()} ${MON3[now.getMonth()]} ${now.getFullYear()}, ${pad(now.getHours())}:${pad(now.getMinutes())}`;

    // Kop
    P.rect(0, 0, W, 92, C.brand);
    P.rect(0, 92, W, 3, '#5ee3d0');
    P.text('Laporan Keuangan', M, 44, { size: 21, bold: true, color: C.white });
    P.text('Periode ' + monthLabel(m), M, 66, { size: 11, color: C.sub });
    P.text(S.profile.name || 'Kasku', W - M, 44, { size: 11, bold: true, color: C.white, align: 'right' });
    P.text('Dibuat ' + nowTxt, W - M, 66, { size: 9, color: C.sub, align: 'right' });

    // Ringkasan
    let y = 116;
    const boxes = [
      ['Pemasukan', rp(R.tin), R.pin ? deltaTxt(R.tin, R.pin).replace('▲', 'naik').replace('▼', 'turun').replace('•', 'sama') : ''],
      ['Pengeluaran', rp(R.tout), R.pout ? deltaTxt(R.tout, R.pout).replace('▲', 'naik').replace('▼', 'turun').replace('•', 'sama') : ''],
      ['Selisih', rpSigned(R.net), R.net >= 0 ? 'Surplus' : 'Defisit'],
      ['Rasio tabungan', R.tin ? pctTxt(R.rate, 1) : '-', 'dari pemasukan']
    ];
    const bw = (W - 2 * M - 30) / 4;
    boxes.forEach((b, i) => {
      const x = M + i * (bw + 10);
      P.rect(x, y, bw, 64, C.chip);
      P.text(b[0], x + 10, y + 18, { size: 8.5, color: C.muted });
      P.text(b[1], x + 10, y + 38, { size: 12, bold: true, color: C.text, maxWidth: bw - 16 });
      P.text(b[2], x + 10, y + 54, { size: 7.5, color: C.muted, maxWidth: bw - 16 });
    });
    y += 64 + 26;

    const ensure = (need, redrawHead) => {
      if (y + need > H - 56) { P.addPage(); y = 50; if (redrawHead) redrawHead(); }
    };
    const section = title => {
      ensure(60);
      P.text(title, M, y, { size: 12.5, bold: true, color: C.brand });
      y += 10;
    };
    function table(cols, rows, opts) {
      opts = opts || {};
      const rowH = 19;
      const head = () => {
        P.rect(M, y, W - 2 * M, rowH, C.brand);
        cols.forEach(c => P.text(c.t, c.align === 'right' ? c.x + c.w - 6 : c.x + 6, y + 13, { size: 8.5, bold: true, color: C.white, align: c.align }));
        y += rowH;
      };
      ensure(rowH * 2);
      head();
      rows.forEach((r, ri) => {
        ensure(rowH, head);
        if (ri % 2) P.rect(M, y, W - 2 * M, rowH, C.zebra);
        cols.forEach((c, ci) => {
          const cell = r[ci];
          const v = typeof cell === 'object' && cell !== null ? cell : { v: cell };
          P.text(v.v, c.align === 'right' ? c.x + c.w - 6 : c.x + 6, y + 13, { size: 8.5, bold: !!v.b, color: v.c || C.text, align: c.align, maxWidth: c.w - 10 });
        });
        y += rowH;
      });
      if (opts.total) {
        ensure(rowH + 2);
        P.line(M, y, W - M, y, C.text, 1);
        cols.forEach((c, ci) => {
          const v = opts.total[ci];
          if (v) P.text(v, c.align === 'right' ? c.x + c.w - 6 : c.x + 6, y + 13, { size: 9, bold: true, color: C.text, align: c.align });
        });
        y += rowH;
      }
      y += 22;
    }

    if (!R.list.length) {
      P.text('Belum ada transaksi pada periode ini.', M, y, { size: 11, color: C.muted });
    } else {
      if (R.outCats.length) {
        section('Pengeluaran per Kategori');
        table(
          [{ t: 'Kategori', x: 40, w: 160 }, { t: 'Transaksi', x: 200, w: 55, align: 'right' }, { t: 'Nominal', x: 255, w: 95, align: 'right' },
            { t: 'Porsi', x: 350, w: 50, align: 'right' }, { t: 'Anggaran', x: 400, w: 85, align: 'right' }, { t: 'Terpakai', x: 485, w: 70.28, align: 'right' }],
          R.outCats.map(c => {
            const b = R.budgetMap[c.name];
            const st = b ? budgetStatus(c.total / b) : null;
            return [c.name, String(c.count), rp(c.total), pctTxt(c.total / R.tout), b ? rp(b) : '-',
              b ? { v: pctTxt(c.total / b) + (st.cls === 'good' ? '' : st.cls === 'warn' ? ' !' : ' !!'), b: st.cls !== 'good', c: C[st.cls] } : '-'];
          }),
          { total: ['Total', String(R.outCats.reduce((s, c) => s + c.count, 0)), rp(R.tout), '100%', '', ''] }
        );
        if (Object.keys(R.budgetMap).length) {
          P.text('Tanda ! = anggaran terpakai 80% atau lebih, !! = melewati anggaran.', M, y - 12, { size: 7.5, color: C.muted });
          y += 6;
        }
      }
      if (R.inCats.length) {
        section('Pemasukan per Kategori');
        table(
          [{ t: 'Kategori', x: 40, w: 250 }, { t: 'Transaksi', x: 290, w: 70, align: 'right' }, { t: 'Nominal', x: 360, w: 110, align: 'right' }, { t: 'Porsi', x: 470, w: 85.28, align: 'right' }],
          R.inCats.map(c => [c.name, String(c.count), rp(c.total), pctTxt(c.total / R.tin)]),
          { total: ['Total', String(R.inCats.reduce((s, c) => s + c.count, 0)), rp(R.tin), '100%'] }
        );
      }
      section('Daftar Transaksi');
      table(
        [{ t: 'Tanggal', x: 40, w: 52 }, { t: 'Jenis', x: 92, w: 52 }, { t: 'Kategori', x: 144, w: 106 }, { t: 'Keterangan', x: 250, w: 140 },
          { t: 'Metode', x: 390, w: 70 }, { t: 'Nominal', x: 460, w: 95.28, align: 'right' }],
        sortTx(R.list).reverse().map(t => [shortDate(t.date), t.type === 'in' ? 'Masuk' : 'Keluar', t.category, t.note || '-', t.method || '-',
          { v: (t.type === 'in' ? '+' : '-') + rp(t.amount), c: t.type === 'in' ? C.teal : C.text, b: true }])
      );
    }

    // Kaki halaman
    const n = P.pageCount;
    for (let i = 0; i < n; i++) {
      P.setPage(i);
      P.line(M, H - 40, W - M, H - 40, C.line, 0.8);
      P.text('Kasku - laporan dibuat otomatis dari catatan Google Sheets', M, H - 26, { size: 7.5, color: C.muted });
      P.text(`Halaman ${i + 1} dari ${n}`, W - M, H - 26, { size: 7.5, color: C.muted, align: 'right' });
    }
    return P.blob();
  }

  async function exportPdf(m) {
    if (window.KASKU_PREVIEW) { toast('Pratinjau ini memblokir unduhan. Di aplikasimu, PDF langsung terunduh.', 'warn'); return; }
    try {
      const blob = buildPdf(m);
      const name = `Laporan-Kasku-${m}.pdf`;
      const file = typeof File === 'function' ? new File([blob], name, { type: 'application/pdf' }) : null;
      // Di HP: buka menu bagikan (Simpan ke File / WhatsApp / Drive). Di komputer: unduh langsung.
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/.test(navigator.userAgent)) {
        try { await navigator.share({ files: [file], title: name }); return; }
        catch (e) { if (e && e.name === 'AbortError') return; }
      }
      downloadBlob(blob, name);
      toast('PDF diunduh');
    } catch (e) {
      toast('Gagal membuat PDF: ' + e.message, 'error');
    }
  }
  window.__kaskuBuildPdf = buildPdf; // dipakai untuk pengujian

  /* ==========================================================
     8. LOGIN, KUNCI PIN, FOTO
     ========================================================== */
  async function localHash(pin) {
    try {
      if (!window.crypto || !crypto.subtle) return '';
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('kasku-local:' + pin));
      return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { return ''; }
  }
  const lockActive = () => S.mode === 'live' && S.settings.lock && !!S.pinHash;

  function showAuth(msg) {
    $('#nav') && $('#nav').remove();
    $('#view').innerHTML = '';
    const old = $('#auth'); if (old) old.remove();
    const d = document.createElement('div');
    d.id = 'auth'; d.className = 'fullscreen';
    d.innerHTML = `<div class="inner">
      <div class="logo">${I.wallet}</div>
      <h1>Kasku</h1>
      <p class="sub">Catat pemasukan & pengeluaran, langsung tersimpan ke Google Sheets-mu.</p>
      <form class="glass form-glass" id="loginForm" autocomplete="off">
        <div class="field"><label for="aUrl">URL Web App</label>
          <input id="aUrl" class="input-dark" type="url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(S.apiUrl)}">
          <div class="help">Didapat dari Apps Script → Deploy → Web app.</div></div>
        <div class="field"><label for="aPin">PIN (6 digit)</label>
          <input id="aPin" class="input-dark" type="password" inputmode="numeric" maxlength="6" placeholder="••••••" autocomplete="current-password"></div>
        <div class="pin-msg" id="aMsg">${esc(msg || '')}</div>
        <button class="btn btn-accent btn-block" type="submit" id="aBtn">Masuk</button>
      </form>
      <p class="center mt24"><button class="link-light" id="demoBtn" type="button">Coba dulu dengan data contoh</button></p>
    </div>`;
    document.body.append(d);
    $('#loginForm').addEventListener('submit', async e => {
      e.preventDefault();
      const url = $('#aUrl').value.trim();
      const pin = $('#aPin').value.trim();
      const msgEl = $('#aMsg');
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\/?$/.test(url)) {
        msgEl.textContent = /\/dev$/.test(url) ? 'Gunakan URL yang berakhiran /exec, bukan /dev.' : 'URL belum benar. Harus diawali https://script.google.com/macros/s/ dan diakhiri /exec';
        return;
      }
      if (!/^\d{6}$/.test(pin)) { msgEl.textContent = 'PIN harus 6 digit angka.'; return; }
      msgEl.textContent = '';
      const btn = $('#aBtn');
      btnLoading(btn, true, 'Menghubungkan…');
      S.apiUrl = url; S.mode = 'live'; S.token = '';
      try {
        const r = await api('login', { pin, device: deviceName() });
        S.token = r.token;
        S.pinHash = await localHash(pin);
        LS.set('apiUrl', S.apiUrl); LS.set('token', S.token); LS.set('mode', 'live'); LS.set('pinHash', S.pinHash);
        S.tx = []; S.outbox = [];
        applyData(r.data);
        d.remove();
        showMain();
        toast('Berhasil terhubung ke Google Sheets');
      } catch (err) {
        S.mode = '';
        btnLoading(btn, false);
        msgEl.textContent = err.message;
        if (err.code === 'BADPIN' || err.code === 'LOCKED') { $('#aPin').value = ''; }
      }
    });
    $('#demoBtn').addEventListener('click', async () => {
      S.mode = 'demo'; LS.set('mode', 'demo');
      if (!S.profile.name) { S.profile.name = 'Pengguna Demo'; LS.set('profile', S.profile); }
      const r = await Demo.handle('bootstrap', {});
      S.tx = []; S.outbox = [];
      applyData(r.data);
      d.remove();
      showMain();
    });
  }

  function logoutLocal(msg) {
    overlays.slice().forEach(o => closeOverlay(o, true));
    const wasDemo = S.mode === 'demo';
    S.mode = ''; S.token = ''; S.pinHash = ''; S.tx = []; S.outbox = []; S.cats = []; S.sheetUrl = '';
    ['mode', 'token', 'pinHash', 'cache.tx', 'cache.cats', 'cache.sheetUrl', 'outbox', 'lastSync'].forEach(k => LS.del(k));
    if (wasDemo) { LS.del('demo'); if (S.profile.name === 'Pengguna Demo') { S.profile.name = ''; LS.set('profile', S.profile); } }
    $('#lock') && $('#lock').remove();
    showAuth(msg);
  }

  function showLock() {
    if ($('#lock')) return;
    const d = document.createElement('div');
    d.id = 'lock'; d.className = 'fullscreen';
    const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button class="key" data-k="${k}">${k}</button>`).join('');
    d.innerHTML = `<div class="inner center">
      <div class="logo">${I.lockBig}</div><h1>Masukkan PIN</h1><p class="sub">Kasku terkunci untuk menjaga datamu.</p>
      <div class="pin-dots" id="dots">${'<span></span>'.repeat(6)}</div><div class="pin-msg" id="lockMsg"></div>
      <div class="keypad">${keys}<button class="key ghost" data-k="forgot">Lupa PIN?</button><button class="key" data-k="0">0</button><button class="key ghost" data-k="back" aria-label="Hapus angka">${I.back}</button></div>
    </div>`;
    document.body.append(d);
    let pin = '';
    let fails = LS.get('lockFails', 0);
    const paint = () => $$('#dots span').forEach((s, i) => s.classList.toggle('on', i < pin.length));
    async function press(k) {
      if (k === 'back') { pin = pin.slice(0, -1); return paint(); }
      if (k === 'forgot') {
        const ok = await dialog({ title: 'Lupa PIN?', text: 'Kamu akan keluar dari perangkat ini. Login ulang dengan PIN baru yang bisa diatur dari menu Kasku di spreadsheet.', ok: 'Keluar' });
        if (ok) logoutLocal();
        return;
      }
      if (pin.length >= 6) return;
      pin += k; paint();
      if (pin.length === 6) {
        const h = await localHash(pin);
        if (h && h === S.pinHash) {
          LS.set('lockFails', 0);
          d.style.transition = 'opacity .25s'; d.style.opacity = '0';
          setTimeout(() => d.remove(), 250);
          return;
        }
        fails++; LS.set('lockFails', fails);
        const dots = $('#dots');
        dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake');
        if (navigator.vibrate) navigator.vibrate(120);
        pin = ''; setTimeout(paint, 300);
        if (fails >= 5) { LS.set('lockFails', 0); logoutLocal('PIN salah 5 kali. Demi keamanan, silakan login ulang.'); return; }
        $('#lockMsg').textContent = `PIN salah. Sisa percobaan: ${5 - fails}`;
      }
    }
    d.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
    d.addEventListener('keydown', e => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('back'); });
    d.tabIndex = -1; d.focus();
  }

  /* Foto profil & latar: dikompres lalu disimpan di HP ini saja */
  const Photos = {
    get avatar() { return LS.get('photo.avatar', ''); },
    get cover() { return LS.get('photo.cover', ''); }
  };

  function paintPhotos() {
    const av = Photos.avatar, cv = Photos.cover;
    $$('[data-avatar]').forEach(el => {
      const edit = el.querySelector('.avatar-edit');
      if (av) {
        el.innerHTML = `<img alt="Foto profil" src="${av}">`;
      }
      if (edit && av) el.append(edit);
    });
    const hero = $('#hero');
    if (hero) {
      hero.classList.toggle('has-cover', !!cv);
      if (cv) hero.style.setProperty('--cover', `url("${cv}")`);
    }
    const pc = $('#profileCover');
    if (pc && cv) pc.style.backgroundImage = `url("${cv}")`;
  }

  function pickImage(kind) {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const data = await resizeImage(file, kind === 'avatar' ? 320 : 1200, kind === 'avatar');
        if (!LS.set('photo.' + kind, data)) { toast('Foto terlalu besar untuk disimpan. Coba foto lain.', 'error'); return; }
        render();
        toast(kind === 'avatar' ? 'Foto profil diperbarui' : 'Foto latar diperbarui');
      } catch (e) { toast('Foto tidak bisa dibaca. Coba foto lain.', 'error'); }
    });
    input.click();
  }

  function resizeImage(file, max, square) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (square) { const s = Math.min(sw, sh); sx = (sw - s) / 2; sy = (sh - s) / 2; sw = sh = s; }
        const scale = Math.min(1, max / Math.max(sw, sh));
        const c = document.createElement('canvas');
        c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
        c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
      img.src = url;
    });
  }

  /* ==========================================================
     KERANGKA UTAMA & AKSI
     ========================================================== */
  function showMain() {
    if (!$('#nav')) {
      const nav = document.createElement('nav');
      nav.id = 'nav'; nav.className = 'nav'; nav.setAttribute('aria-label', 'Navigasi utama');
      nav.innerHTML = `
        <button class="nav-btn" data-act="nav" data-v="home">${I.home}<span>Beranda</span></button>
        <button class="nav-btn" data-act="nav" data-v="history">${I.list}<span>Riwayat</span></button>
        <div class="fab-slot"><button class="fab" data-act="add" aria-label="Catat transaksi">${I.plus}</button></div>
        <button class="nav-btn" data-act="nav" data-v="report">${I.chart}<span>Laporan</span></button>
        <button class="nav-btn" data-act="nav" data-v="profile">${I.user}<span>Profil</span></button>`;
      $('#app').append(nav);
    }
    render();
  }

  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act, v = b.dataset.v;
    switch (act) {
      case 'nav':
        if (S.view !== v) { S.view = v; render(); window.scrollTo(0, 0); }
        break;
      case 'month': {
        const next = addMonth(S.month, +v);
        if (next > curMonth()) return;
        S.month = next; render();
        break;
      }
      case 'add': openTxSheet(); break;
      case 'edit': { const t = S.tx.find(x => x.id === b.dataset.id); if (t) openTxSheet(t); break; }
      case 'sync': sync({ toast: true }); break;
      case 'sync-now': sync({ toast: true }); break;
      case 'filter': S.filter = v; render(); break;
      case 'toggle-hide': S.settings.hide = !S.settings.hide; saveSettings(); render(); break;
      case 'pdf': exportPdf(S.month); break;
      case 'csv': exportCsv(S.month); break;
      case 'cats': openCatsSheet(); break;
      case 'pick-avatar': pickImage('avatar'); break;
      case 'pick-cover': pickImage('cover'); break;
      case 'remove-photos':
        if (await dialog({ title: 'Hapus foto?', text: 'Foto profil dan foto latar akan kembali ke tampilan bawaan.', ok: 'Hapus', danger: true })) {
          LS.del('photo.avatar'); LS.del('photo.cover'); render(); toast('Foto dihapus');
        }
        break;
      case 'edit-name': {
        const name = await dialog({ title: 'Nama panggilan', input: true, value: S.profile.name, placeholder: 'Contoh: Pras', ok: 'Simpan' });
        if (name !== null) { S.profile.name = name.slice(0, 30); LS.set('profile', S.profile); render(); }
        break;
      }
      case 'toggle-lock':
        if (S.mode !== 'live' || !S.pinHash) { toast('Kunci PIN aktif setelah login ke spreadsheet', 'warn'); break; }
        S.settings.lock = !S.settings.lock; saveSettings(); render();
        toast(S.settings.lock ? 'Kunci PIN aktif' : 'Kunci PIN dimatikan');
        break;
      case 'change-pin': openPinSheet(); break;
      case 'logout-all':
        if (await dialog({ title: 'Keluarkan semua perangkat?', text: 'Semua HP/komputer yang login ke Kasku harus memasukkan PIN lagi, termasuk perangkat ini.', ok: 'Keluarkan', danger: true })) {
          try { await api('logoutAll'); logoutLocal('Semua perangkat sudah dikeluarkan. Login lagi dengan PIN.'); }
          catch (err) { handleErr(err); }
        }
        break;
      case 'logout':
      case 'demo-exit': {
        const pending = S.outbox.length;
        const ok = S.mode === 'demo' && act === 'demo-exit' ? true : await dialog({
          title: S.mode === 'demo' ? 'Keluar dari mode demo?' : 'Keluar dari perangkat ini?',
          text: pending ? `Ada ${pending} transaksi yang belum terkirim dan akan hilang.` : (S.mode === 'demo' ? 'Data contoh akan dihapus.' : 'Data di spreadsheet tetap aman. Kamu perlu PIN untuk masuk lagi.'),
          ok: 'Keluar', danger: true
        });
        if (!ok) break;
        if (S.mode === 'live') api('logout').catch(() => {});
        logoutLocal();
        break;
      }
    }
  });

  /* Sinkron otomatis saat online / kembali membuka aplikasi */
  window.addEventListener('online', () => { if (S.mode) sync(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = Date.now(); return; }
    if (!S.mode) return;
    if (lockActive() && S.hiddenAt && Date.now() - S.hiddenAt > 60000) showLock();
    if (Date.now() - (S.lastSync || 0) > 120000 || S.outbox.length) sync();
  });

  /* Service worker (agar bisa di-install & dibuka offline) */
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !window.KASKU_PREVIEW) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  /* Mulai */
  function boot() {
    if (!S.mode || (S.mode === 'live' && (!S.token || !S.apiUrl))) { showAuth(); return; }
    showMain();
    if (lockActive()) showLock();
    sync();
  }
  boot();
})();
