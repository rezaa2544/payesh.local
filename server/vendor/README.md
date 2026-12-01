# فروشنده (vendor) — بدون نصب npm

- `blake3.umd.min.js` — پیاده‌سازی BLAKE3 از بستهٔ hash-wasm (نسخهٔ UMD مستقل، WASM تعبیه‌شده).
  منبع: https://github.com/Daninet/hash-wasm — پروانهٔ MIT (کپی پروانه در سرآیند فایل).
  استفاده: فقط در `server/report-edge.js` برای محاسبهٔ هش دارایی‌های Cloudflare Pages
  (قرارداد جدید Pages: BLAKE3(base64(محتوا)+پسوند).hex بریده به ۳۲ نویسه).
