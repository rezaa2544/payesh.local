import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/* ═══════════════════════════════════════════════════════════════════
   پایلوت (دستور جامع §۴) — سه‌گانهٔ سازگار کانال continuous در
   data-service-publish.yml: zip + manifest + SHA256SUMS که دقیقاً همان
   فایل‌های همان اجرا را توصیف می‌کنند و پس از انتشار «بازخوانی» و با
   sha256sum -c کنترل می‌شوند. شواهد ناسازگاری (SHA مبنا 2b6931f7):
   جمع‌های continuous با فایل‌های واقعی همان کانال نمی‌خواند.
   هر جهشِ مجاز باید دقیقاً کنترل خودش را سرخ کند.
   ═══════════════════════════════════════════════════════════════════ */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const yml = () => readFileSync(path.join(ROOT, '.github/workflows/data-service-publish.yml'), 'utf8');

function checkContinuous(w) {
  // نقطهٔ تعهد: هر دو فایل، سپس تولید و رونویسیِ جمع‌ها
  assert.match(w, /gh release upload continuous payesh-cloud\.zip --clobber/, 'zip به continuous رونویسی نمی‌شود');
  assert.match(w, /gh release upload continuous manifest\.json --clobber/, 'manifest به continuous رونویسی نمی‌شود');
  assert.match(w, /sha256sum payesh-cloud\.zip manifest\.json > SHA256SUMS/, 'جمع‌ها از همان فایل‌های همین اجرا ساخته نمی‌شود');
  assert.match(w, /gh release upload continuous SHA256SUMS --clobber/, 'SHA256SUMS به continuous رونویسی نمی‌شود');
  // بازخوانی هر سه + کنترل جمع‌ها روی فایل‌های بازخوانی‌شده
  assert.match(w, /gh release download continuous --pattern payesh-cloud\.zip --pattern manifest\.json --pattern SHA256SUMS/, 'بازخوانی هر سه فایل نیست');
  assert.match(w, /cmp payesh-cloud\.zip \.\.\/readback\/payesh-cloud\.zip/, 'zip بازخوانی نمی‌شود');
  assert.match(w, /cmp manifest\.json \.\.\/readback\/manifest\.json/, 'manifest بازخوانی نمی‌شود');
  assert.match(w, /cmp SHA256SUMS \.\.\/readback\/SHA256SUMS/, 'SHA256SUMS بازخوانی نمی‌شود');
  assert.match(w, /\(cd \.\.\/readback && sha256sum -c SHA256SUMS\)/, 'جمع‌های بازخوانی‌شده کنترل نمی‌شوند');
  // نسخهٔ پایدار (بایگانی نسخه) هم جمع‌هایش رونویسی و کنترل می‌شود
  assert.match(w, /cmp SHA256SUMS \.\.\/existing\/SHA256SUMS/, 'جمع‌های بایگانی نسخه کنترل نمی‌شود');
  return 'ok';
}

test('continuous سه‌گانهٔ سازگار می‌دهد و بازخوانی می‌کند', () => checkContinuous(yml()));

const mutants = [
  ['upload بدون SHA256SUMS', (w) => w.replace('gh release upload continuous SHA256SUMS --clobber', 'echo skip-sums')],
  ['تولید جمع‌ها از فایل دیگر', (w) => w.replace('sha256sum payesh-cloud.zip manifest.json > SHA256SUMS', 'echo stale > SHA256SUMS')],
  ['بازخوانی بدون SHA256SUMS', (w) => w.replace('--pattern SHA256SUMS --dir ../readback', '--dir ../readback')],
  ['حذف کنترل sha256sum -c', (w) => w.replace('(cd ../readback && sha256sum -c SHA256SUMS)', 'echo skip-verify')],
  ['حذف cmp بازخوانی جمع‌ها', (w) => w.replace('cmp SHA256SUMS ../readback/SHA256SUMS', 'echo skip-cmp')],
];
for (const [name, mutate] of mutants) {
  test(`جهش «${name}» کنترل را سرخ می‌کند`, () => {
    const w = yml();
    const mutated = mutate(w);
    assert.notEqual(mutated, w, 'جهش اعمال نشد: ' + name);
    assert.throws(() => checkContinuous(mutated), 'کنترل با جهش «' + name + '» سبز ماند');
  });
}
