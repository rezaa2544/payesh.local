'use strict';
/* ───────────────────────────────────────────────────────────────────
   لایهٔ ذخیره‌سازی — SQLite (node:sqlite، بدون وابستگی بومی)
   مدل: یک جدول عمومی «records» با JSON + ستون‌های ایندکس‌دار.
   چرا؟ چون کلاینت با همین مجموعه‌ها کار می‌کند و لازم نیست ۸۷ جدول بسازیم.
   ─────────────────────────────────────────────────────────────────── */
const fs = require('fs');
const path = require('path');
let DatabaseSync;
try {
  ({ DatabaseSync } = require('node:sqlite'));
} catch (e) {
  console.error('\n  ✗ دیتابیس داخلی (node:sqlite) در این نسخهٔ Node نیست: ' + process.versions.node);
  console.error('    Node 22.5 یا بالاتر لازم است. یا از «npm start» استفاده کنید (خودش پرچم لازم را می‌زند)،');
  console.error('    یا دستور را با پرچم اجرا کنید: node --experimental-sqlite server/index.js\n');
  process.exit(1);
}
const { nowISO } = require('./util');
const fc = require('./field-crypto'); /* ردیف ۸۷: رمزنگاری فیلدی (AEAD، کلید از محیط) */

/* ستون‌های ایندکس برای کوئری‌های داغ (scope و تاریخ) */
const INDEXERS = {
  attendance: d => ({ ref1: d.class_id, ref2: d.student_id, day: d.date }),
  grades: d => ({ ref1: d.class_id, ref2: d.student_id, day: d.term || null }),
  users: d => ({ ref1: d.class_id, ref2: null, day: null }),
  parent_links: d => ({ ref1: d.parent_id, ref2: d.student_id, day: null }),
  schedule: d => ({ ref1: d.class_id, ref2: d.teacher_id, day: d.weekday }),
  leaves: d => ({ ref1: null, ref2: d.student_id, day: d.date }),
  internships: d => ({ ref1: null, ref2: d.student_id, day: d.date }),
  staff_attendance: d => ({ ref1: null, ref2: d.user_id, day: d.date }),
  /* ردیف ۲۲۲: اسکوپ ولی روی تخصیص/پرداخت از راه student_id */
  fee_assignments: d => ({ ref1: d.item_id || null, ref2: d.student_id, day: d.due_date || null }),
  fee_payments: d => ({ ref1: d.assignment_id || null, ref2: d.student_id, day: d.date || null }),
  announcements: d => ({ ref1: null, ref2: null, day: d.date }),
  devices: d => ({ ref1: d.user_id, ref2: null, day: null }),
};

/* ستون‌هایی که در نسخه‌های قدیمی نبودند و باید اضافه شوند */
const ADDED_COLUMNS = [
  ['pair_codes', 'code_plain', 'TEXT'],
  ['pair_codes', 'revoked_at', 'TEXT'],
  /* row 65: device public key (proof of possession), replay guard, revoke reason */
  ['devices', 'pubkey', 'TEXT'],
  ['devices', 'pubkey_alg', 'TEXT'],
  ['devices', 'proof_ts', 'INTEGER'],
  ['devices', 'revoke_reason', 'TEXT'],
  /* ردیف ۱۹۷ (F16): دستگاه از چه راهی ساخته شد (login/otp/pair/transfer) — اجبار تغییر رمزِ
     اولیه هنگام تازه‌سازی فقط برای دستگاهی که با رمز عبور وارد شده */
  ['devices', 'via', 'TEXT'],
];

class Store {
  constructor(file) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.closed = false;
    /* ردیف ۱۷۷: شنوندگانِ «نوشتن» (هاب رویداد server/events.js) */
    this._writeHooks = new Set();
    /* ردیف ۲۲۷: تراکنش نوشتن کران‌دار — خبرهای نوشتنِ درون تراکنش به‌تعویق
       می‌افتند و فقط پس از COMMIT موفق منتشر می‌شوند (تغییرِ rollback‌شده
       هرگز اعلان نمی‌شود). */
    this._txDeferWrites = false;
    this._txPendingWrites = null;
    /* ردیف ۲۲۸ (بازبینی عملکرد §۷): کشِ گزاره‌های آماده — هر prepare یک
       شیء StatementSync تازه می‌سازد؛ مسیرهای داغ همین چند دستور را
       میلیون‌ها بار می‌سازند. کلید = متن SQL؛ سقف کران‌دار؛ close تخلیه می‌کند. */
    this._stmtCache = new Map();
    this._stmtCacheMiss = 0;
    this._stmtCacheHit = 0;
    /* ردیف ۲۳۹-ب (بازبینی مستقل): رهگیری تراکنشِ خام در سطح Store —
       `DatabaseSync.isTransaction` در برخی Nodeهای ۲۲.x (اثبات: ۲۲.۵.۰)
       وجود ندارد و گارد «کش را درون تراکنش نخوان» در آن‌ها هرگز فعال
       نمی‌شد. exec برای BEGIN/COMMIT/ROLLBACK/END شمارندهٔ عمق نگه می‌دارد؛
       باWriteTx (که خودش از db.exec می‌گذرد) و exec خام هر دو پوشش دارند.
       سیاست نقطهٔ واحد: buildScope از `_rawTxDepth>0` استفاده می‌کند. */
    this._rawTxDepth = 0;
    const rawExec = this.db.exec.bind(this.db);
    this.db.exec = (sql, ...a) => {
      const s = String(sql == null ? '' : sql).trim().toUpperCase();
      if (s === 'BEGIN' || s.startsWith('BEGIN ') || s === 'SAVEPOINT' || s.startsWith('SAVEPOINT ')) rawExec(sql, ...a);
      else {
        const out = rawExec(sql, ...a);
        if (s === 'COMMIT' || s.startsWith('COMMIT ') || s === 'END' || s.startsWith('END ') || s.startsWith('RELEASE ')) this._rawTxDepth = Math.max(0, this._rawTxDepth - 1);
        else if (s === 'ROLLBACK' || s.startsWith('ROLLBACK ')) this._rawTxDepth = Math.max(0, this._rawTxDepth - 1);
        return out;
      }
      this._rawTxDepth++;
      return undefined;
    };
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

      CREATE TABLE IF NOT EXISTS records (
        collection TEXT NOT NULL,
        id         INTEGER NOT NULL,
        data       TEXT NOT NULL,
        version    INTEGER NOT NULL DEFAULT 1,
        ref1       INTEGER,
        ref2       INTEGER,
        day        TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        PRIMARY KEY (collection, id)
      );
      CREATE INDEX IF NOT EXISTS ix_records_sync ON records(collection, updated_at);
      /* قرارداد Sync v1: مکان‌نمای مرکب (updated_at, id) */
      CREATE INDEX IF NOT EXISTS ix_records_sync_id ON records(collection, updated_at, id);
      /* ردیف ۲۲۸ (بازبینی عملکرد §۷): MAX(updated_at) سراسری هر ثانیه در حلقهٔ
         زنده خوانده می‌شود؛ بدون ایندکسی که با updated_at آغاز شود، اسکن کامل
         جدول است — ایندکس یک‌ستونی آن را به جست‌وجوی لبهٔ B-tree تبدیل می‌کند. */
      CREATE INDEX IF NOT EXISTS ix_records_updated ON records(updated_at);
      CREATE INDEX IF NOT EXISTS ix_records_ref1 ON records(collection, ref1, updated_at);
      CREATE INDEX IF NOT EXISTS ix_records_ref2 ON records(collection, ref2, updated_at);
      CREATE INDEX IF NOT EXISTS ix_records_day  ON records(collection, day);

      CREATE TABLE IF NOT EXISTS seq (collection TEXT PRIMARY KEY, n INTEGER NOT NULL);

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        name TEXT,
        platform TEXT,
        pin_hash TEXT,
        created_at TEXT NOT NULL,
        last_seen_at TEXT,
        revoked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_devices_user ON devices(user_id);

      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        device_id TEXT,
        user_id INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );

      /* row 65: rotating refresh tokens — hash only; one row per generation */
      CREATE TABLE IF NOT EXISTS device_tokens (
        token_hash TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        generation INTEGER NOT NULL,
        issued_at TEXT NOT NULL,
        rotated_at TEXT,
        successor_enc TEXT,
        reused_at TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_device_tokens_device ON device_tokens(device_id);

      CREATE TABLE IF NOT EXISTS pair_codes (
        code_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        created_by INTEGER,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        used_at TEXT,
        code_plain TEXT,
        revoked_at TEXT
      );

      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        user_id INTEGER,
        role TEXT,
        device_id TEXT,
        collection TEXT,
        record_id INTEGER,
        action TEXT,
        before TEXT,
        after TEXT,
        ip TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);

      CREATE TABLE IF NOT EXISTS permission_revision (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL);
      INSERT OR IGNORE INTO permission_revision VALUES(1,0);
      CREATE TRIGGER IF NOT EXISTS permission_insert AFTER INSERT ON records
        WHEN NEW.collection IN ('users','classes','schedule','parent_links','counselor_refs')
        BEGIN UPDATE permission_revision SET version=version+1 WHERE id=1; END;
      CREATE TRIGGER IF NOT EXISTS permission_update AFTER UPDATE ON records
        WHEN OLD.collection IN ('users','classes','schedule','parent_links','counselor_refs')
          OR NEW.collection IN ('users','classes','schedule','parent_links','counselor_refs')
        BEGIN UPDATE permission_revision SET version=version+1 WHERE id=1; END;
      CREATE TRIGGER IF NOT EXISTS permission_delete AFTER DELETE ON records
        WHEN OLD.collection IN ('users','classes','schedule','parent_links','counselor_refs')
        BEGIN UPDATE permission_revision SET version=version+1 WHERE id=1; END;

      CREATE TABLE IF NOT EXISTS mirror_delivery (
        name TEXT PRIMARY KEY,
        destination TEXT NOT NULL,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sync_log (
        uid TEXT PRIMARY KEY,
        at TEXT NOT NULL,
        user_id INTEGER,
        result TEXT
      );
    `);
    /* ستون‌های تازه در پایگاه‌های قدیمی (بدون از دست رفتن هیچ داده‌ای) */
    for (const [table, col, type] of ADDED_COLUMNS) {
      try {
        const cols = this.db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
        if (cols.length && cols.indexOf(col) < 0) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
      } catch (e) { /* جدول هنوز ساخته نشده یا ستون هست */ }
    }
    /* ردیف ۸۷: بدون کلید در حالت required بالا نمی‌آید؛ با کلید، متن سادهٔ
       قدیمی و مقادیرِ kid قدیمی همین‌جا دوباره مهر می‌شوند (مهاجرت خودکار). */
    fc.assertConfigured();
    if (fc.enabled()) this.rekeyFields();
  }

  /* ── ردیف ۸۷: باز/مهر کردن فیلدهای حساس ── */
  _open(collection, r) {
    const d = JSON.parse(r.data);
    return r.data.indexOf(fc.PREFIX) < 0 ? d : fc.openRecord(collection, r.id, d);
  }
  /* مهرِ دوبارهٔ همه چیز با کلید فعال (چرخش کلید / مهاجرت متن ساده).
     نسخه و updated_at عوض نمی‌شوند: داده از دید کلاینت همان است. */
  rekeyFields() {
    const out = { records: 0, audit: 0 };
    if (!fc.enabled()) return out;
    const cols = fc.sealedCollections();
    const up = this.db.prepare('UPDATE records SET data=? WHERE collection=? AND id=?');
    const upA = this.db.prepare('UPDATE audit SET before=?, after=? WHERE id=?');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const c of cols) {
        for (const r of this.db.prepare('SELECT id, data FROM records WHERE collection=?').all(c)) {
          let d; try { d = JSON.parse(r.data); } catch (e) { continue; }
          if (!fc.needsReseal(c, d)) continue;
          up.run(JSON.stringify(fc.sealRecord(c, r.id, fc.openRecord(c, r.id, d))), c, r.id);
          out.records++;
        }
      }
      const ph = cols.map(() => '?').join(',');
      for (const a of this.db.prepare(`SELECT id, collection, record_id, before, after FROM audit WHERE collection IN (${ph})`).all(...cols)) {
        let changed = false;
        const fix = (txt) => {
          if (txt == null) return txt;
          let v; try { v = JSON.parse(txt); } catch (e) { return txt; }
          if (!fc.needsReseal(a.collection, v)) return txt;
          changed = true;
          return JSON.stringify(fc.sealRecord(a.collection, a.record_id || 0, fc.openRecord(a.collection, a.record_id || 0, v))).slice(0, 4000);
        };
        const b = fix(a.before); const f = fix(a.after);
        if (changed) { upA.run(b, f, a.id); out.audit++; }
      }
      this.db.exec('COMMIT');
    } catch (e) {
      try { this.db.exec('ROLLBACK'); } catch (e2) { /* */ }
      throw e;
    }
    return out;
  }

  /* ردیف ۲۲۷: تراکنش نوشتن کران‌دار برای بسته‌های عملیات (push).
     چرا: بیرون از تراکنش، هر نوشتن (seq، records، audit، sync_log) commit
     جدا و با WAL/synchronous=FULL یک fsync جدا است — بستهٔ ۳۰ عملیاتی یعنی
     ~۱۲۰ fsync. با یک تراکنش، پایدارسازی یک‌بار در بسته می‌شود و رکورد،
     audit و نشان UID اتمی ثبت می‌شوند: پنجرهٔ crash میان «ثبت رکورد» و
     «ثبت نشانِ همان عملیات» بسته می‌شود و retry پس از crash هرگز اثر
     دوباره نمی‌سازد.
     قاعده‌ها:
       · سقف بسته همان MAX_OPS سرور است ⇒ تراکنش کران‌دار است.
       · خطای فرار داخل fn ⇒ ROLLBACK کامل بسته و پرتاب خطا (پاسخ ۵۰۰؛
         هیچ نوشتن جزئی روی دیسک نمی‌ماند؛ کلاینت با همان uid دوباره می‌فرستد).
       · خبرِ نوشتن فقط پس از COMMIT منتشر می‌شود؛ با ROLLBACK دور می‌ریزد.
       · BEGIN IMMEDIATE: قفل نوشتن از همان ابتدا گرفته می‌شود؛ طول نهایی
         تراکنش کوتاه است (فقط کار CPU بسته + یک fsync) و با
         busy_timeout=۵۰۰۰ منتظر مانده‌ها منصفانه جا می‌دهیم.
       · تو در تو: فراخوانی درونِ تراکنش فعال، فقط fn را اجرا می‌کند. */
  withWriteTx(fn) {
    if (typeof fn !== 'function') throw new Error('bad_fn');
    if (this._txDeferWrites) return fn(); /* همان تراکنش بیرونی */
    if (this.closed) return fn(); /* fail-soft همان رفتار قبل: گزاره‌ها خطا می‌دهند */
    let out, err = null;
    this._txDeferWrites = true;
    this._txPendingWrites = new Set();
    try {
      /* BEGIN هم داخل try است: اگر پرتاب کند (busy بعد از timeout، دیسک پر،
         قفل گذرای سینک فایل)، پرچم‌ها در پایان همین catch ریست می‌شوند و
         نه push بی‌تراکنش می‌ماند و نه هاب رویداد خاموش می‌شود. */
      this.db.exec('BEGIN IMMEDIATE');
      out = fn();
      /* ردیف ۲۲۷ (بازبینی مستقل): fn باید همگام باشد؛ اگر Promise برگرداند،
         COMMIT بلافاصله اجرا می‌شود و اتمی‌بودن بی‌صدا می‌شکند. اینجا بلند
         می‌شویم — ROLLBACK اثرهای همگامِ fn را هم پس می‌گیرد. */
      if (out && typeof out.then === 'function') throw new Error('withWriteTx: async fn is not supported');
      this.db.exec('COMMIT');
    } catch (e) {
      err = e;
      try { this.db.exec('ROLLBACK'); } catch (e2) { /* بدون تراکنش فعال */ }
    }
    this._txDeferWrites = false;
    const pending = this._txPendingWrites;
    this._txPendingWrites = null;
    if (err) throw err; /* هیچ خبری برای تغییر برنگشته */
    for (const c of pending) this._wrote(c);
    return out;
  }

  /* ردیف ۲۲۸: prepare با کش — کلید همان متن SQL است. گزاره‌ها وابسته به
     اتصال‌اند و در این معماری یک اتصال مالک Store است؛ پس کش معتبر می‌ماند
     تا close. با سقف کراندار (بیشتر از نیاز واقعیِ همهٔ مسیرها نیست). */
  _p(sql) {
    if (this.closed) return this.db.prepare(sql); /* fail-soft: مثل قبل خطا می‌دهد */
    let st = this._stmtCache.get(sql);
    if (st) { this._stmtCacheHit++; return st; }
    if (this._stmtCache.size >= 512) this._stmtCache.clear();
    st = this.db.prepare(sql);
    this._stmtCache.set(sql, st);
    this._stmtCacheMiss++;
    return st;
  }
  /* آمار کش — برای آزمون و پایش */
  stmtCacheStats() { return { size: this._stmtCache.size, hit: this._stmtCacheHit, miss: this._stmtCacheMiss }; }

  /* آخرین زمان تغییر در همهٔ داده‌ها — برای «همگام‌سازی زندهٔ» هر ثانیه.
     ردیف ۲۲۸: با ix_records_updated یک جست‌وجوی لبهٔ B-tree است نه اسکن کامل. */
  maxUpdatedAt() {
    try {
      const r = this._p('SELECT MAX(updated_at) AS m FROM records').get();
      return (r && r.m) || '';
    } catch (e) { return ''; }
  }

  /* ردیف ۲۲۸ (بازبینی عملکرد §۶): «آیا در هیچ‌یک از این مجموعه‌ها ردیفی —
     زنده یا tombstone — پس از مکان‌نما هست؟» — یک کوئری EXISTS به‌جای N
     خواندن changedSince؛ برای مسیر ۳۰۴ِ بی‌تغییرِ pull. */
  hasChangesBeyond(collections, since, sinceId) {
    if (!Array.isArray(collections) || !collections.length) return false;
    const ph = collections.map(() => '?').join(',');
    const row = this._oneOrNull(this._p(
      `SELECT 1 AS x FROM records WHERE collection IN (${ph})
       AND (updated_at > ? OR (updated_at = ? AND id > ?)) LIMIT 1`
    ).get(...collections, since, since, sinceId == null ? 0 : Number(sinceId)));
    return !!row;
  }

  permissionRevision() {
    return Number(this._p('SELECT version FROM permission_revision WHERE id=1').get().version);
  }

  /* ── meta ── */
  /* پس از close() این متدها نرم برمی‌گردند (fail-soft) تا تایمرهای زنده —
     مثلاً حلقهٔ به‌روزرسانیِ server/update.js — با «database is not open»
     فرآیند را نیندازند. نوشتن نادیده گرفته می‌شود؛ خواندن fallback می‌دهد. */
  getMeta(key, fallback = null) {
    if (this.closed) return fallback;
    try {
      const r = this._oneOrNull(this._p('SELECT value FROM meta WHERE key=?').get(key)); /* ردیف ۲۲۹: داغ — عکس اسکوپ در هر pull */
      if (!r) return fallback;
      try { return JSON.parse(r.value); } catch (e) { return fallback; }
    } catch (e) { return fallback; }
  }
  setMeta(key, value) {
    if (this.closed) return;
    try {
      this._p('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
        .run(key, JSON.stringify(value));
    } catch (e) { /* دیتابیس بسته: نادیده می‌گیریم */ }
  }

  /* ── شناسه‌های یکتا به ازای هر مجموعه ── */
  nextId(collection) {
    const row = this._oneOrNull(this._p('SELECT n FROM seq WHERE collection=?').get(collection));
    let n = row ? row.n : 0;
    /* اگر داده‌ای از قبل با شناسهٔ بزرگ‌تر آمده باشد (import)، از آن جلوتر برو */
    const maxRow = this._oneOrNull(this._p('SELECT MAX(id) AS m FROM records WHERE collection=?').get(collection));
    if (maxRow && maxRow.m != null && maxRow.m >= n) n = maxRow.m;
    n += 1;
    this._p('INSERT INTO seq(collection,n) VALUES(?,?) ON CONFLICT(collection) DO UPDATE SET n=excluded.n')
      .run(collection, n);
    return n;
  }

  /* ── خواندن ── */
  getRow(collection, id) {
    return this._oneOrNull(this._p('SELECT * FROM records WHERE collection=? AND id=?').get(collection, Number(id)));
  }
  get(collection, id) {
    const r = this.getRow(collection, id);
    if (!r || r.deleted_at) return null;
    return Object.assign(this._open(collection, r), { _version: r.version, _updated_at: r.updated_at });
  }
  /* همهٔ ردیف‌ها (شامل حذف‌شده‌ها برای sync) */
  /* پیمایش افزایشی. اگر since_id داده شود، مکان‌نما «مرکب» است:
     (updated_at, id) — تا ردیف‌هایی که همان میلی‌ثانیهٔ مرز صفحه را دارند
     گم نشوند (قرارداد Sync v1، §۴). بدون since_id رفتار قدیمی حفظ می‌شود. */
  changedSince(collection, sinceISO, limit = 5000, sinceId = null) {
    /* ردیف ۸۷: ستون data برای فراخوان (sync) باز‌شده برمی‌گردد */
    return this._changedSinceRaw(collection, sinceISO, limit, sinceId).map(r =>
      (r.data && r.data.indexOf(fc.PREFIX) >= 0) ? Object.assign({}, r, { data: JSON.stringify(this._open(collection, r)) }) : r);
  }
  _changedSinceRaw(collection, sinceISO, limit, sinceId) {
    if (sinceId != null && Number.isFinite(Number(sinceId))) {
      return this._p(
        `SELECT * FROM records WHERE collection=? AND (updated_at > ? OR (updated_at = ? AND id > ?))
         ORDER BY updated_at ASC, id ASC LIMIT ?`
      ).all(collection, sinceISO, sinceISO, Number(sinceId), limit);
    }
    return this._p(
      `SELECT * FROM records WHERE collection=? AND updated_at > ? ORDER BY updated_at ASC, id ASC LIMIT ?`
    ).all(collection, sinceISO, limit);
  }
  all(collection) {
    return this._p('SELECT * FROM records WHERE collection=? AND deleted_at IS NULL ORDER BY id').all(collection)
      .map(r => Object.assign(this._open(collection, r), { _version: r.version }));
  }
  byRef(collection, column, value, opts = {}) {
    if (column !== 'ref1' && column !== 'ref2') throw new Error('bad column');
    /* ردیف ۲۲۷: با ordered=false بدون ORDER BY — بهینه‌ساز ایندکس دوقیدی
       (collection, ref) را برمی‌گزیند؛ با ORDER BY، به‌خاطر پرهیز از sort،
       اسکنِ کل مجموعه روی ایندکس PK می‌شود. برای مصرف‌های «مجموعه/شمارش»
       که ترتیب بی‌معناست همین کافی است. پیش‌فرض همان رفتار قبل. */
    const sql = opts.ordered === false
      ? `SELECT * FROM records WHERE collection=? AND ${column}=? AND deleted_at IS NULL`
      : `SELECT * FROM records WHERE collection=? AND ${column}=? AND deleted_at IS NULL ORDER BY id`;
    return this._p(sql).all(collection, Number(value))
      .map(r => Object.assign(this._open(collection, r), { _version: r.version }));
  }
  count(collection, where = '', params = []) {
    const r = this.db.prepare(
      `SELECT COUNT(*) AS n FROM records WHERE collection=? AND deleted_at IS NULL ${where}`
    ).get(collection, ...params);
    return r ? r.n : 0;
  }

  /* ── ردیف ۱۷۷: خبر نوشتن ── هر insert / update / remove یک بار fn(collection) را صدا
     می‌زند. خطای شنونده هرگز جلوی نوشتن را نمی‌گیرد. خروجی: تابع لغو. */
  onWrite(fn) {
    this._writeHooks.add(fn);
    return () => this._writeHooks.delete(fn);
  }
  _wrote(collection) {
    /* ردیف ۲۲۷: درون تراکنش، خبر جمع می‌شود و پس از COMMIT منتشر می‌شود */
    if (this._txDeferWrites) {
      if (this._txPendingWrites) this._txPendingWrites.add(String(collection));
      return;
    }
    for (const fn of this._writeHooks) {
      try { fn(String(collection)); } catch (e) { /* شنونده نباید نوشتن را بشکند */ }
    }
  }

  /* ── نوشتن ── */
  insert(collection, data, opts = {}) {
    const id = opts.id != null ? Number(opts.id) : this.nextId(collection);
    const ts = opts.at || nowISO();
    const idx = (INDEXERS[collection] || (() => ({})))(Object.assign({ id }, data));
    this._p(
      `INSERT INTO records(collection,id,data,version,ref1,ref2,day,created_at,updated_at)
       VALUES(?,?,?,1,?,?,?,?,?)`
    ).run(collection, id, JSON.stringify(fc.sealRecord(collection, id, Object.assign({}, data, { id }))),
      idx.ref1 == null ? null : Number(idx.ref1),
      idx.ref2 == null ? null : Number(idx.ref2),
      idx.day == null ? null : String(idx.day), ts, ts);
    this._wrote(collection);
    return this.get(collection, id);
  }

  update(collection, id, patch) {
    const row = this.getRow(collection, id);
    if (!row) return null;
    const merged = Object.assign(this._open(collection, row), patch, { id: Number(id) });
    const idx = (INDEXERS[collection] || (() => ({})))(merged);
    const ts = nowISO();
    this._p(
      `UPDATE records SET data=?, version=version+1, ref1=?, ref2=?, day=?, updated_at=?, deleted_at=NULL
       WHERE collection=? AND id=?`
    ).run(JSON.stringify(fc.sealRecord(collection, Number(id), merged)),
      idx.ref1 == null ? null : Number(idx.ref1),
      idx.ref2 == null ? null : Number(idx.ref2),
      idx.day == null ? null : String(idx.day),
      ts, collection, Number(id));
    this._wrote(collection);
    return this.get(collection, id);
  }

  /* به‌روزرسانیِ درجا و بی‌صدا: فقط ستون data عوض می‌شود — نه version، نه
     updated_at، نه ایندکس‌ها و نه خبرِ نوشتن. برای مهرکردنِ اطلاعاتی که از
     دیدِ همگام‌سازی «تغییر کاربر» نیستند (مثل password_enc که یک‌بار از روی
     رمز پیش‌فرض ساخته می‌شود) تا نه دلتای اضافی به دستگاه‌ها برود و نه
     نسخهٔ ردیف بی‌دلیل بالا برود. همان الگوی rekeyFields. */
  updateDataInPlace(collection, id, mutator) {
    const row = this.getRow(collection, id);
    if (!row || row.deleted_at || typeof mutator !== 'function') return false;
    let data;
    try { data = mutator(this._open(collection, row)); } catch (e) { return false; }
    if (!data || typeof data !== 'object') return false;
    try {
      this.db.prepare('UPDATE records SET data=? WHERE collection=? AND id=?')
        .run(JSON.stringify(fc.sealRecord(collection, Number(id), data)), collection, Number(id));
      return true;
    } catch (e) { return false; }
  }

  remove(collection, id) {
    const ts = nowISO();
    this._p('UPDATE records SET deleted_at=?, updated_at=?, version=version+1 WHERE collection=? AND id=?')
      .run(ts, ts, collection, Number(id));
    this._wrote(collection);
    return true;
  }

  /* row 88: tombstone view (metadata only, never the body) and retention purge */
  tombstones(limit = 200, collection = null) {
    const lim = Math.max(1, Math.min(1000, Number(limit) || 200));
    const rows = collection
      ? this.db.prepare('SELECT collection, id, version, deleted_at FROM records WHERE deleted_at IS NOT NULL AND collection=? ORDER BY deleted_at DESC, id LIMIT ?').all(String(collection), lim)
      : this.db.prepare('SELECT collection, id, version, deleted_at FROM records WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, collection, id LIMIT ?').all(lim);
    return rows.map(r => ({ collection: r.collection, id: Number(r.id), version: Number(r.version), deleted_at: r.deleted_at }));
  }

  purgeTombstones(retainDays) {
    const cutoff = new Date(Date.now() - Number(retainDays) * 86400000).toISOString();
    const byCollection = {};
    for (const r of this.db.prepare('SELECT collection, COUNT(*) AS n FROM records WHERE deleted_at IS NOT NULL AND deleted_at < ? GROUP BY collection').all(cutoff)) {
      byCollection[r.collection] = Number(r.n);
    }
    const info = this.db.prepare('DELETE FROM records WHERE deleted_at IS NOT NULL AND deleted_at < ?').run(cutoff);
    const left = this.db.prepare('SELECT COUNT(*) AS n FROM records WHERE deleted_at IS NOT NULL').get();
    return { purged: Number(info.changes), by_collection: byCollection, tombstones_left: Number(left.n), retain_days: Number(retainDays), cutoff };
  }

  versionOf(collection, id) {
    const r = this.getRow(collection, id);
    return r ? r.version : 0;
  }

  /* ── audit ── */
  audit(entry) {
    /* F‑01: هیچ رمز/هش/وریفایری در لاگ حسابرسی نمی‌نشیند */
    const clean = (v) => {
      if (v == null || typeof v !== 'object') return v;
      const out = Object.assign({}, v);
      for (const k of ['password_hash', 'phone_hash', 'password_plain', 'password_enc', '__password_verifier', 'secret', 'accessKey']) delete out[k];
      return out;
    };
    /* ردیف ۸۷: فیلدهای حساس در لاگ حسابرسی هم مهر می‌شوند (نه متن ساده) */
    const seal = (v) => (v && typeof v === 'object' && entry.collection) ? fc.sealRecord(entry.collection, entry.record_id || 0, v) : v;
    entry = Object.assign({}, entry, { before: seal(clean(entry.before)), after: seal(clean(entry.after)) });
    this._p(
      `INSERT INTO audit(at,user_id,role,device_id,collection,record_id,action,before,after,ip)
       VALUES(?,?,?,?,?,?,?,?,?,?)`
    ).run(nowISO(), entry.user_id || null, entry.role || null, entry.device_id || null,
      entry.collection || null, entry.record_id == null ? null : Number(entry.record_id),
      entry.action || null,
      entry.before == null ? null : JSON.stringify(entry.before).slice(0, 4000),
      entry.after == null ? null : JSON.stringify(entry.after).slice(0, 4000),
      entry.ip || null);
  }
  recentAudit(limit = 100) {
    return this._p('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(Math.min(limit, 500));
  }

  /* ── idempotency ── */
  /* ردیف ۲۳۹-ب: «بدون ردیف» در node:sqlite بین نسخه‌های Node دو رفتار دارد —
     ‎≥۲۲.۲۳.۵/۲۴: undefined؛ برخی ۲۲.x قدیمی (اثبات‌شده روی ۲۲.۵.۰): آبجکتِ
     همه‌ستون-nullِ «راست» — که `if (!row)` را می‌شکند (رسید جعلی ⇒
     uid_owner_mismatch برای همه). نقطهٔ واحدِ نرمال‌سازی: ردیفِ همه-null
     «بدون ردیف» شمرده می‌شود. */
  _oneOrNull(row) {
    if (row == null) return null;
    const vals = Object.values(row);
    return vals.length && vals.every(v => v === null) ? null : row;
  }
  syncSeen(uid) { return !!this._oneOrNull(this._p('SELECT uid FROM sync_log WHERE uid=?').get(uid)); }
  syncReceipt(uid) {
    const row = this._oneOrNull(this._p('SELECT user_id,result FROM sync_log WHERE uid=?').get(uid));
    if (!row) return null;
    /* رسیدِ قدیمی ممکن است result غیر-JSON باشد (مثل «ok» خام) — بازپخشِ
       بدون شناسهٔ ساخت: duplicate=true بی‌id؛ رکورد دوباره اعمال نمی‌شود. */
    let result = null;
    try { result = JSON.parse(row.result || 'null'); } catch (e) { result = { legacy: true }; }
    return { user_id: row.user_id, result: result && typeof result === 'object' ? result : { legacy: true } };
  }
  syncMark(uid, userId, result) {
    this._p('INSERT OR IGNORE INTO sync_log(uid,at,user_id,result) VALUES(?,?,?,?)')
      .run(uid, nowISO(), userId || null, JSON.stringify(result).slice(0, 500));
  }
  /* ارتقای رسید موجود (مهاجرت قالب قدیمی → نسخه‌دار) — فقط همین ستون به‌روز
     می‌شود؛ هیچ ردیفی ساخته/حذف نمی‌شود (P0-3: خودشفاشدنی پس از نخستین
     تطبیق موفق). */
  syncUpgrade(uid, userId, result) {
    this._p('UPDATE sync_log SET user_id=?, result=? WHERE uid=?')
      .run(userId || null, JSON.stringify(result).slice(0, 500), uid);
  }

  /* ── پشتیبان‌گیری ── */
  backupTo(dir, keep = 48) {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = nowISO().replace(/[:.]/g, '-');
    const file = path.join(dir, `payesh-${stamp}.sqlite`);
    this.db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const files = fs.readdirSync(dir).filter(f => /^payesh-.*\.sqlite$/.test(f)).sort();
    while (files.length > keep) {
      const old = files.shift();
      try { fs.unlinkSync(path.join(dir, old)); } catch (e) { /* noop */ }
    }
    return file;
  }

  stats() {
    return {
      file: this.file,
      size_bytes: fs.existsSync(this.file) ? fs.statSync(this.file).size : 0,
      collections: this.db.prepare('SELECT collection, COUNT(*) AS n FROM records WHERE deleted_at IS NULL GROUP BY collection ORDER BY n DESC').all(),
    };
  }

  close() { require('./mirror-delivery').stop(this); this.closed = true; try { this._stmtCache && this._stmtCache.clear(); } catch (e) { /* noop */ } try { this.db.close(); } catch (e) { /* noop */ } }
}

function openStore(file) { return new Store(file); }

module.exports = { openStore, INDEXERS };
