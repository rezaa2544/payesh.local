'use strict';
/* ═══════════════════════════════════════════════════════════════════
   اعتبارسنجی تایپ‌شدهٔ سمت سرور — قرارداد هم‌معنای client/formkit.js

   مقصود: تمایز «نبودِ فیلد» (missing) · «null» (null_not_allowed) ·
   «نوع نادرست» (wrong_type) · «خارج از محدوده» (out_of_range) ·
   «Enum نادرست» (bad_enum) · «قالب بد» (bad_format) · «کلید ناشناخته»
   (unknown_field). هیچ تبدیل ضمنی انجام نمی‌شود و هیچ فیلدی سکوتأ
   ساخته نمی‌شود: بدنهٔ تمیز فقط شامل فیلدهای تعریف‌شده است.

   هم‌معنایی با نسخهٔ کلاینت با tests/fe01-typed-parity.js تضمین می‌شود؛
   تغییر در یک طرف بدون طرف دیگر، آزمون را قرمز می‌کند.
   ═══════════════════════════════════════════════════════════════════ */

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const FORMATS = {
  phone_ir: (v) => /^09\d{9}$/.test(v),
  iso_date: (v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(v + 'T00:00:00Z');
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  },
  username: (v) => /^[a-z0-9._@-]{3,32}$/.test(v),
};

function validateField(schema, value, path, errors) {
  if (value === null) {
    if (schema.nullable || schema.type === 'null' || schema.type === 'any') return { ok: true, value: null };
    errors.push({ path, code: 'null_not_allowed' });
    return { ok: false };
  }
  const type = schema.type || 'any';
  switch (type) {
    case 'any':
      return { ok: true, value };
    case 'null':
      errors.push({ path, code: 'wrong_type' });
      return { ok: false };
    case 'string': {
      if (typeof value !== 'string') { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      const s = value;
      if (schema.enum && !schema.enum.includes(s)) { errors.push({ path, code: 'bad_enum' }); return { ok: false }; }
      const min = schema.min == null ? 0 : schema.min;
      const max = schema.max == null ? Infinity : schema.max;
      if (s.length < min || s.length > max) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.format) {
        const f = FORMATS[schema.format];
        if (!f) throw new Error('unknown_format: ' + schema.format);
        if (!f(s)) { errors.push({ path, code: 'bad_format' }); return { ok: false }; }
      }
      return { ok: true, value: s };
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
        errors.push({ path, code: 'wrong_type' });
        return { ok: false };
      }
      if (type === 'integer' && !Number.isInteger(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      if (schema.min != null && value < schema.min) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.max != null && value > schema.max) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.enum && !schema.enum.includes(value)) { errors.push({ path, code: 'bad_enum' }); return { ok: false }; }
      return { ok: true, value };
    }
    case 'boolean': {
      if (typeof value !== 'boolean') { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      return { ok: true, value };
    }
    case 'array': {
      if (!Array.isArray(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      if (schema.minLength != null && value.length < schema.minLength) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (schema.maxLength != null && value.length > schema.maxLength) { errors.push({ path, code: 'out_of_range' }); return { ok: false }; }
      if (!schema.items) return { ok: true, value: value.slice() };
      const out = [];
      let ok = true;
      for (let i = 0; i < value.length; i++) {
        const r = validateField(schema.items, value[i], path + '[' + i + ']', errors);
        if (r.ok) out.push(r.value); else ok = false;
      }
      return ok ? { ok: true, value: out } : { ok: false };
    }
    case 'object': {
      if (!isPlainObject(value)) { errors.push({ path, code: 'wrong_type' }); return { ok: false }; }
      return validateObject(schema, value, path, errors);
    }
    default:
      throw new Error('unknown_type: ' + type);
  }
}

function validateObject(schema, body, path, errors) {
  const shape = (schema && schema.shape) || {};
  const allowUnknown = schema && schema.allowUnknown === true;
  const out = {};
  let ok = true;
  for (const key of Object.keys(shape)) {
    const field = shape[key];
    const present = Object.prototype.hasOwnProperty.call(body, key);
    const childPath = path ? path + '.' + key : key;
    if (!present) {
      if (field.optional) continue;
      errors.push({ path: childPath, code: 'missing' });
      ok = false;
      continue;
    }
    const r = validateField(field, body[key], childPath, errors);
    if (r.ok) out[key] = r.value; else ok = false;
  }
  if (!allowUnknown) {
    for (const key of Object.keys(body)) {
      if (!Object.prototype.hasOwnProperty.call(shape, key)) {
        errors.push({ path: path ? path + '.' + key : key, code: 'unknown_field' });
        ok = false;
      }
    }
  } else {
    for (const key of Object.keys(body)) {
      if (!Object.prototype.hasOwnProperty.call(shape, key)) out[key] = body[key];
    }
  }
  return ok ? { ok: true, value: out } : { ok: false };
}

/* validateBody(schema, body) — schema مانند کلاینت:
   { shape: {...}, allowUnknown? } یا مستقیماً نقشهٔ فیلدها */
function validateBody(schema, body) {
  const errors = [];
  if (body === null || !isPlainObject(body)) {
    return { ok: false, value: null, errors: [{ path: '', code: 'not_object' }] };
  }
  const spec = schema && schema.shape ? schema
    : { shape: schema || {}, allowUnknown: !!(schema && schema.allowUnknown === true) };
  const r = validateObject(spec, body, '', errors);
  return { ok: !!(r && r.ok), value: r && r.ok ? r.value : null, errors };
}

const typed = {
  string: (o) => Object.assign({ type: 'string' }, o || {}),
  integer: (o) => Object.assign({ type: 'integer' }, o || {}),
  number: (o) => Object.assign({ type: 'number' }, o || {}),
  boolean: (o) => Object.assign({ type: 'boolean' }, o || {}),
  object: (o) => Object.assign({ type: 'object' }, o || {}),
  array: (o) => Object.assign({ type: 'array' }, o || {}),
  nul: (o) => Object.assign({ type: 'null' }, o || {}),
  any: (o) => Object.assign({ type: 'any' }, o || {}),
};

module.exports = { validateBody, typed, FORMATS };
