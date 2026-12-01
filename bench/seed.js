/*种子：درهم‌فرآیندی با ماژول‌های خود محصول، یک سلول مدرسهٔ واقعی می‌سازد:
   ۳۷۵ دانش‌آموز + ۳۷۵ والد + ۴۰ کارکنان + ۳۰۰ ردیف حضور/غیاب — رمز هر کاربر = کد ملی (قاعدهٔ خود محصول). */
'use strict';
const path = require('path');
const ROOT = '/home/user/sim';
const db = require(path.join(ROOT, 'server', 'db.js'));
const auth = require(path.join(ROOT, 'server', 'auth.js'));
const DATA = process.env.PAYESH_DATA || path.join(ROOT, 'cellA');
const store = db.openStore(path.join(DATA, 'payesh.sqlite'));
const pad = (x, l) => String(x).padStart(l, '0');
const r = auth.setup(store, { manager_name: 'مدیر شبیه‌سازی', phone: '09120000001', password: 'sim-pass-1', school_name: 'مدرسهٔ شبیه‌سازی کاردانش', school_type: 'کاردانش' });
if (!r.ok) console.log('setup:', r.error);
for (let i = 1; i <= 375; i++) {
  store.insert('users', auth.applyDefaultCredentials({ name: 'دانش‌آموز ' + i, role: 'student', phone: '09121' + pad(i, 6), national_id: '1' + pad(i, 9), school_id: 1, active: true, grade: 'دهم', field: 'رایانه' }, store));
  store.insert('users', auth.applyDefaultCredentials({ name: 'والد ' + i, role: 'parent', phone: '09122' + pad(i, 6), national_id: '2' + pad(i, 9), school_id: 1, active: true }, store));
}
for (let i = 1; i <= 40; i++) store.insert('users', auth.applyDefaultCredentials({ name: 'کارکنان ' + i, role: 'teacher', phone: '09123' + pad(i, 6), national_id: '3' + pad(i, 9), school_id: 1, active: true }, store));
for (let i = 1; i <= 3000; i++) store.insert('attendance', { school_id: 1, user_id: 1 + (i % 375), kind: 'present', at: new Date(Date.now() - i * 60000).toISOString(), note: 'ردیف ' + i });
console.log('seeded users=' + store.count('users') + ' attendance=' + store.count('attendance'));
