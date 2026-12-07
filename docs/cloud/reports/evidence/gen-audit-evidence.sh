#!/usr/bin/env bash
# دروازهٔ شاهد ممیزی‌های ۰۵ تا ۱۱ — FAIL-CLOSED، مقاوم در برابر لاگ ساختگی
# اجرا: bash docs/cloud/reports/evidence/gen-audit-evidence.sh
# خروجی موفق: docs/cloud/reports/evidence/mission-05-11-structure.txt
# خروجی ناموفق: docs/cloud/reports/evidence/mission-05-11-structure.FAILED-<ts>.txt
#               (شاهد سالم قبلی بازنویسی نمی‌شود — C-04)
#
# قرارداد (سخت‌شده پس از پیدا شدن B-01):
#   1) لاگ خام باید وجود داشته باشد                                     (exit 3)
#   2) SUMMARY / EXIT باید موجود و سازگار باشند
#   3) تعداد ✓ و ✗ **از بدنهٔ خام** شمرده و با SUMMARY مقایسه می‌شود      (C-01)
#   4) بدنه نباید خالی باشد
#   5) هش SHA-256 بدنه بازمحاسبه و با سرصفحه مقایسه می‌شود               (C-02)
#   6) تعداد آزمون‌های ثبت‌شده در tests/run.js با تعداد ✓ مقایسه می‌شود  (C-01)
#   7) اثر انگشت درخت کامل منهای docs/ با HEAD مقایسه می‌شود            (C-03)
#   8) هیچ فایل کد محصولی نسبت به SHA پایهٔ ممیزی تغییر نکرده باشد
#   9) ادعای اسناد با عدد واقعی بخواند
# هیچ پیام «موفق» بدون بررسی واقعی چاپ نمی‌شود.
set -u
cd "$(dirname "$0")/../../../.." || { echo "FATAL: repo root not found" >&2; exit 2; }

EVID=docs/cloud/reports/evidence
LOG="$EVID/mission-05-tests-run.log"
OUT="$EVID/mission-05-11-structure.txt"
DATE_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)
TSFILE=$(echo "$DATE_UTC" | tr -d ':-')
BASE_SHA=$(git rev-parse HEAD)
DOCS="docs/cloud/05-audit-sha-freeze.md docs/cloud/06-audit-auth-session.md docs/cloud/07-audit-roles-tenant.md docs/cloud/08-audit-source-of-truth.md docs/cloud/09-audit-cache-queue-sync.md docs/cloud/10-audit-crypto-backup-restore.md docs/cloud/11-gap-report.md"
FA=docs/cloud/0[6-9]*.md
FB=docs/cloud/10*.md
BASE=f2fc472

RC=0
fail() { echo "EVIDENCE-FAIL: $*" >&2; RC=1; }

# ---------- ۱) وجود لاگ خام ----------
if [ ! -f "$LOG" ]; then
  echo "EVIDENCE-FAIL: log not found: $LOG" >&2
  echo "EVIDENCE-FAIL: run  bash docs/cloud/reports/evidence/run-tests-evidence.sh  first" >&2
  exit 3
fi

SUMMARY=$(grep -o 'SUMMARY pass=[0-9]* fail=[0-9]*' "$LOG" | tail -1)
EXITC=$(grep -o '^EXIT=[0-9]*' "$LOG" | tail -1 | cut -d= -f2)
LOGSHA=$(grep -m1 '^# commit_sha:' "$LOG" | awk '{print $3}')
LOGTIME=$(grep -m1 '^# started_utc:' "$LOG" | awk '{print $3}')
LOGFP=$(grep -m1 '^# product_tree_sha256:' "$LOG" | awk '{print $3}')
LOGBODY=$(grep -m1 '^# raw_output_sha256:' "$LOG" | awk '{print $3}')
LOGREG=$(grep -m1 '^# tests_registered:' "$LOG" | awk '{print $3}')

HEADFP=$(git ls-tree -r HEAD | grep -v $'\tdocs/' | awk '{print $3"\t"$4}' | sha256sum | cut -d" " -f1)
REGISTERED_NOW=$(grep -c 'await test(' tests/run.js)

[ -n "$SUMMARY" ] || fail "no SUMMARY line in raw log (evidence incomplete)"
[ -n "$EXITC" ]   || fail "no EXIT=<code> line in raw log"
PASS=$(echo "$SUMMARY" | sed -E 's/.*pass=([0-9]+).*/\1/')
FAILS=$(echo "$SUMMARY" | sed -E 's/.*fail=([0-9]+).*/\1/')
[ -n "${PASS:-}" ] || PASS=0
[ -n "${FAILS:-}" ] || FAILS=0

[ "${EXITC:-x}" = "0" ] || fail "npm test exit code is '${EXITC:-missing}', not 0"
[ "$FAILS" = "0" ] || fail "$FAILS failing test(s) in raw log"
[ "$PASS" -ge 1 ] || fail "raw log contains no passing test"
if ! echo "$LOGSHA" | grep -Eq '^[0-9a-f]{40}$'; then
  fail "raw log has no valid commit_sha (got '${LOGSHA:-none}')"
fi

# ---------- ۲) بدنهٔ خام: استخراج، هش، شمارش واقعی (C-01/C-02) ----------
BODY_TMP=$(mktemp)
trap 'rm -f "${BODY_TMP:-}"' EXIT
awk '/^# ===== RAW OUTPUT =====$/{f=1;next} /^# ===== FOOTER =====$/{f=0} f' "$LOG" > "$BODY_TMP"
BODY_BYTES=$(wc -c < "$BODY_TMP" | tr -d ' ')
if [ "${BODY_BYTES:-0}" -lt 100 ]; then
  fail "raw output body is empty or truncated (${BODY_BYTES:-0} bytes)"
fi
BODY_PASS=$(grep -c '✓' "$BODY_TMP" || true)
BODY_FAIL=$(grep -c '✗' "$BODY_TMP" || true)
[ -z "$BODY_PASS" ] && BODY_PASS=0
[ -z "$BODY_FAIL" ] && BODY_FAIL=0

if [ "${BODY_PASS:-0}" -ne "$PASS" ]; then
  fail "SUMMARY claims pass=$PASS but the raw body contains $BODY_PASS ✓ (forged or truncated log)"
fi
if [ "${BODY_FAIL:-0}" -ne "$FAILS" ]; then
  fail "SUMMARY claims fail=$FAILS but the raw body contains $BODY_FAIL ✗"
fi

BODY_SHA_CALC=$(sha256sum "$BODY_TMP" | cut -d" " -f1)
if [ -z "${LOGBODY:-}" ]; then
  fail "raw log has no raw_output_sha256 (body cannot be authenticated)"
else
  if [ "$LOGBODY" != "$BODY_SHA_CALC" ]; then
    fail "raw body hash mismatch: log=$LOGBODY computed=$BODY_SHA_CALC (body was edited)"
  fi
fi

if [ -z "${LOGREG:-}" ]; then
  fail "raw log has no tests_registered count"
else
  if [ "$LOGREG" != "$REGISTERED_NOW" ]; then
    fail "test registry changed: log=$LOGREG tests/run.js=$REGISTERED_NOW"
  fi
  if [ "$PASS" != "$LOGREG" ]; then
    fail "pass count ($PASS) does not match registered tests ($LOGREG)"
  fi
fi

# ---------- ۳) اثر انگشت کد محصول (C-03) ----------
if [ -z "${LOGFP:-}" ]; then
  fail "raw log has no product_tree_sha256 (cannot attribute evidence to product code)"
elif [ "$LOGFP" != "$HEADFP" ]; then
  fail "product code differs from the tested tree: log=$LOGFP head=$HEADFP — rerun run-tests-evidence.sh"
fi

# ---------- ۳.۵) درخت کاری کد محصول باید پاک باشد (C-03) ----------
DIRTY_PROD=$(git status --porcelain -- server client tests installer scripts desktop deploy install .github package.json package-lock.json | wc -l | tr -d ' ')
if [ "${DIRTY_PROD:-0}" != "0" ]; then
  fail "working tree has $DIRTY_PROD uncommitted change(s) in product/CI paths — evidence cannot be attributed to HEAD"
fi

# ---------- ۴) شمارش واقعی احکام در اسناد (ردیف‌محور) ----------
# اصلاح C-05 (این دور): شمارش پیشین با `grep -o '| **PASS**'` انجام می‌شد و دو نقص داشت:
#   (۱) «وقوع» می‌شمرد نه «ردیف» — ردیف E‑8 در ۱۰ دو بار **FAIL داشت و دو بار شمرده شد؛
#   (۲) به پررنگ‌بودن (bold) وابسته بود — «PASS (با ایراد)» در A‑7 اصلاً شمرده نمی‌شد.
#   نتیجه: PASS=25/FAIL=41 منتشر شد در حالی که احکام خود اسناد 26/40 است (جمع هر دو ۷۳ ⇒
#   خطا خودش را پنهان می‌کرد). حالا ستون «حکم» هر ردیف A/B/C/D/E‑n جدا خوانده می‌شود.
COUNTS_PY=$(python3 - "$FA $FB" <<'PYEOF'
import re, sys, glob
files = []
for pat in sys.argv[1].split():
    files += sorted(glob.glob(pat))
files = sorted(set(files))
KEYS = ('PASS', 'FAIL', 'UNKNOWN', 'BLOCKED')
tot = dict.fromkeys(KEYS, 0)
per = {}
other = []
decl_mismatch = []
fa = lambda s: int(''.join(str(ord(ch) - 0x06f0) for ch in s))
for f in files:
    c = dict.fromkeys(KEYS, 0)
    text = open(f, encoding='utf-8').read()
    for ln in text.split('\n'):
        if not ln.startswith('|'):
            continue
        cells = [x.strip() for x in ln.strip().strip('|').split('|')]
        if not cells or not re.match(r'^[A-Z]\u2011\d+$', cells[0]):
            continue
        v = cells[-1].replace('*', '').strip()
        tok = v.split()[0].rstrip('\u2014:\u060c').upper() if v else ''
        if tok in c:
            c[tok] += 1
        else:
            other.append(f + ':' + cells[0] + '=' + v[:40])
    per[f] = c
    for k in KEYS:
        tot[k] += c[k]
    m = re.search(r'([\u06f0-\u06f9]+)\s*PASS\s*\u00b7\s*([\u06f0-\u06f9]+)\s*FAIL\s*\u00b7\s*([\u06f0-\u06f9]+)\s*UNKNOWN', text)
    if m:
        d = (fa(m.group(1)), fa(m.group(2)), fa(m.group(3)))
        got = (c['PASS'], c['FAIL'], c['UNKNOWN'])
        if d != got:
            decl_mismatch.append('%s: متن=%s محاسبه=%s' % (f.split('/')[-1], d, got))
print(tot['PASS'], tot['FAIL'], tot['UNKNOWN'], tot['BLOCKED'], sum(tot.values()))
print('PERDOC-OK' if not decl_mismatch else 'PERDOC-MISMATCH ' + ' | '.join(decl_mismatch))
print('UNCLASSIFIED ' + ('none' if not other else ' | '.join(other)))
PYEOF
)
COUNTS_LINE=$(printf '%s\n' "$COUNTS_PY" | sed -n 1p)
PERDOC_LINE=$(printf '%s\n' "$COUNTS_PY" | sed -n 2p)
UNCL_LINE=$(printf '%s\n' "$COUNTS_PY" | sed -n 3p)
read -r P F U B TOTAL <<<"$COUNTS_LINE"
[ -n "${TOTAL:-}" ] || fail "verdict counter produced no output (doc tables unreadable)"
[ "$PERDOC_LINE" = "PERDOC-OK" ] || fail "verdict count disagrees with a document's own declared tally — ${PERDOC_LINE}"
[ "$UNCL_LINE" = "UNCLASSIFIED none" ] || fail "row verdicts not classifiable — ${UNCL_LINE}"
[ "$TOTAL" = "73" ] || fail "control-item denominator changed: TOTAL=$TOTAL (expected 73: 16+15+11+14+17)"

# ---------- ۵) ادعاهای اسناد ----------
read -r CLAIM_TESTS CLAIM_PASS CLAIM_FAIL CLAIM_UNK <<<"$(python3 - <<'PYEOF'
import re
fa = lambda s: int(''.join(str(ord(c)-0x06f0) for c in s)) if s else None
d05 = open('docs/cloud/05-audit-sha-freeze.md', encoding='utf-8').read()
d11 = open('docs/cloud/11-gap-report.md', encoding='utf-8').read()
m = re.search(r'([\u06f0-\u06f9]+) موفق', d05)
t = fa(m.group(1)) if m else None
def row(label):
    mm = re.search(r'\|\s*\*\*' + label + r'\*\*\s*\|\s*([\u06f0-\u06f9]+)', d11)
    return fa(mm.group(1)) if mm else None
print(t if t is not None else '', row('PASS') if row('PASS') is not None else '',
      row('FAIL') if row('FAIL') is not None else '', row('UNKNOWN') if row('UNKNOWN') is not None else '')
PYEOF
)"

[ -n "${CLAIM_TESTS:-}" ] || fail "docs 05/11 no longer state the test count — claims and evidence are not linked"
# بازتنظیم (D‑35 → F‑04): ردیف‌های بعدی آزمون اضافه می‌کنند، پس ادعای سند
# می‌تواند از لاگ «کمتر» باشد — ولی هرگز بیشتر. ادعای بیش از واقعیت = دروغ.
if [ -n "${CLAIM_TESTS:-}" ] && [ "$CLAIM_TESTS" -gt "$PASS" ]; then
  fail "docs claim ${CLAIM_TESTS} passing tests but raw log shows only ${PASS}"
fi
if [ -n "${CLAIM_TESTS:-}" ] && [ "$CLAIM_TESTS" -lt "$PASS" ]; then
  echo "note: docs claim ${CLAIM_TESTS} green tests; log shows ${PASS} (ادعای سند کمتر از واقعیت — مجاز)"
fi

# ۵.۱) ادعای توزیع احکام در سند ۱۱ باید با شمارش واقعی بخواند (ضدِرانش C-05)
if [ -z "${CLAIM_PASS:-}" ] || [ -z "${CLAIM_FAIL:-}" ] || [ -z "${CLAIM_UNK:-}" ]; then
  fail "docs 11 no longer state PASS/FAIL/UNKNOWN counts — claim and evidence are not linked"
else
  if [ "$CLAIM_PASS" != "$P" ]; then fail "doc 11 claims PASS=$CLAIM_PASS but documents contain $P"; fi
  if [ "$CLAIM_FAIL" != "$F" ]; then fail "doc 11 claims FAIL=$CLAIM_FAIL but documents contain $F"; fi
  if [ "$CLAIM_UNK"  != "$U" ]; then fail "doc 11 claims UNKNOWN=$CLAIM_UNK but documents contain $U"; fi
fi

# ---------- ۶) تغییر کد محصول ----------
# کد محصول = مسیرهایی که رفتار برنامه را تعیین می‌کنند؛ .github (CI) در اثر انگشت هست ولی
# تغییرش ممنوع نیست، چون خود شاهد را در CI بالا می‌آورد.
# D‑35: از باز شدن دروازهٔ فاز ۳، تغییر کد محصول در فایل‌های اعلام‌شده مجاز است؛
# هر فایل بیرون از این فهرست ⇒ شکست (بقیهٔ محصول باید نسبت به پایه دست‌نخورده بماند).
# بازدامنه‌سازی ردیف ۴۱ (همان الگوی ردیف‌های ۲۶/۲۷ و F‑01/F‑02): فایل‌های محصولی که
# در ردیف‌های پاس‌شدهٔ ۳۹ (engine-web)، ۴۰ (outbox-web/outbox-40)، ۴۱ (convergence)،
# ۴۴ (secure-web/revocation) و ۵۳ (archive/seed/s3-stub) اضافه شدند و همچنین فایل‌های
# پذیرفته‌شدهٔ چندمستأجری (directory/gateway/scope/healthcheck) به فهرست مجاز اضافه شدند.
# هیچ بررسی‌ای حذف نشد؛ فقط دامنهٔ فایل‌های مجاز با شاهد مشخص شد.
# موارد محصولی پذیرفته‌شده در ادغام‌های بعدی main به allow-list تاریخی D‑35 افزوده شده‌اند؛ هر مورد باید شاهد مستقل داشته باشد.
# فایل‌های به‌روزرسانی/آزمون و تمرین PITR که در PR ریسک‌های ۵۰/۵۱ پذیرفته شدند نیز در فهرست‌اند.
# فایل‌های نبض ۰.۹.۰ در ادغام 1679d8df پذیرفته شده‌اند؛ شاهد باید روی درخت ادغام بازمهر شود.
# MainActivity.java: اصلاح مصوب کاربر (2026-11-10) — fallback جست‌وجوی Wi-Fi پس از شکست همهٔ آدرس‌ها؛ آزمون در tests/run.js.
# client/app.js (ردیف ۷۳، 2026-11-10): رفع خطای یک‌سال‌عقب در toJalali برای روز نوروز (۶۸ روز بین ۱۹۰۰ تا ۲۱۵۰، مثلاً 2024-03-20 → ۱۴۰۳/۱/۱)؛ آزمون tests/conformance-jalali-73.js (رفت‌وبرگشت همهٔ روزها).
# rows 64 + 66 (2026-11-10): server/api-version.js (version policy, 426 upgrade_required), server/directory-api.js (public Directory resolve); tests: tests/contract-vectors-64.js, tests/native-contract-64.js, tests/directory-66.js.
# row 67 (2026-11-10): server/kill-switch.js (per-feature kill-switch, PAYESH_FEATURE_KILL); tests/gateway-67.js (drain, request-id, 429 Retry-After, kill-switch, load).
# row 95 (2026-11-11): tests/release-gate-95.js (release gate negative tests: any single gate failing => blocked; owner [M] signoff; SBOM; 5 mutation controls).
# row 86 (2026-11-11): server/migrator.js (versioned expand/migrate/contract migrations, lint, client-floor gate, checksum, advisory lock, lock_timeout), tests/migrations-86.js (16 checks on real PG incl. 3 mutants).
# row 85 (2026-11-11): server/logger.js (JSON logs, PII allowlist + redaction), server/slo.js (SLO as code), tests/observability-85.js (real-server PII negative, 3 logger mutants), tools/log-pii-scan-85.mjs, deploy/monitoring/slo-85.yml.
# row 102 (2026-11-11): server/gateway.js usePlatformDb() (in-process only, refused with PAYESH_PLATFORM_PGURL or after listen) for apps/owner-panel/scripts/local-up.js; tests/run.js registers apps/owner-panel/tests/local-up.test.js.
# row 84 (2026-11-11): tests/vuln-scan-84.js (SBOM + OSV gate, 15 checks, deliberately vulnerable npm/pub fixture), tests/fixtures/vuln-84/* (fixture lockfiles + recorded OSV answers, data only), tests/security-scan-48.js (SS-11/SS-11b inject a vulnerable dev dependency), package.json/package-lock.json (lodash + lodash-es overrides 4.18.1).
# row 82 (2026-11-11): tools/load-82.mjs (zero-dep load script, [S]/[M] label + claims gate), tests/load-82.js (2000 devices on gateway+PG, 3 injected negatives), tests/fixtures/load-82-inject.cjs (test-only leak/delay preload), tests/labels-gate-55.js (row-82 files added).
# row 82 direct path (2026-11-11): tools/load-82-direct.mjs (direct RPC + RLS load, PostgREST transaction semantics), tests/load-82-direct.js (2000 devices / 20 schools, 4 injected negatives, plan + defence-in-depth checks); migration db/migrations/direct/0006 (RLS InitPlan + tenant predicate); tests/rls-pentest-109.js (RLS109_TO, two-layer record mutant).
# rows 76/77 (2026-11-11): tests/android-release-76.js (release check of the native APK/AAB vs raw aapt2/apksigner/jarsigner output, 14 negatives; wiring of env-only signing, Inno Setup installer, MSVC app-local, silent install + gate 63 on the installed app).
# row 88 (2026-11-11): tests/privacy-88.js (export role allowlist, no foreign national_id, tombstone view/retention purge, cross-school refusal; real PG + SQLite) and server/privacy.js (shared policy module).
# row 83 (2026-11-11): tests/convergence-fuzz-83.js (seeded multi-device convergence property test on real sync code, spec oracle, 4 negative controls).
# row 89 (2026-11-11): tests/evidence-sha-89.js (evidence-without-SHA gate negative controls, T2 tool smoke, ci-negative-proof-57).
# row 87 (2026-11-11): server/field-crypto.js (AEAD field encryption, env keyring), tests/field-crypto-87.js (rotation, DB-dump negative, PG, 6 mutants), deploy/.env.example (PAYESH_FIELD_KEYS placeholder, no value).
# row 65 (2026-11-10): server/identity.js (rotating refresh + reuse detection, device key proof, device cap); tests/identity-65.js (20 checks + 10 mutation negative controls).
# row 111 (2026-11-11): tools/backup-111.mjs (encrypted pg_dump outside the provider, restore, retention, status) + tools/backup-drill-111.mjs (restore drill).
# row 110 (2026-11-11): client/transport.js (transport layer, PAYESH_TRANSPORT=direct, default off) + client/provider-postgrest.js (provider layer, no service key) + tests/transport-110.js; Dart: payesh_sync direct_transport.dart.
# row 109 (2026-11-11): tests/rls-pentest-109.js (RLS / privilege attack suite on real PG, 100 attacks, 25 reverted-fix mutants); migration db/migrations/direct/0005 (write tickets, F1..F5).
# row 117 (2026-11-11): tests/adr-117.js (staged ADR-117 A..D gates/labels, constitution D-48, clause 25 hash, ADR-105 Parked verbatim from a532393, transport default gateway, 9 mutants).
# row 108 (2026-11-11): tests/direct-sync-108.js (sync_push/sync_pull in SQL vs row-64 vectors + row-83 convergence, plan caps, 4 mutants on real PG) + tools/direct-sync.js (device side); migrations db/migrations/direct/0003-0004.
# row 107 (2026-11-11): tests/e2e1-107.js (e2e1 library vs shared JS/Dart vectors) + tests/e2e-keys-107.js (key grants, dump canary, rotation on real PG, 4 mutants); migration db/migrations/direct/0002.
# row 106 (2026-11-11): tests/direct-identity-106.js (direct path identity/capabilities/revocation/RLS on real PG, 5 mutants); migration in db/migrations/direct.
# row 124 (2026-11-12): tests/provider-research-124.js (provider research doc validator: 3 levels, sources, L3 forbidden, cost only with source, 9 mutants).
# row 74 wave 1 (2026-11-12): tests/native-wave1-74.js (native school login contract parity Dart/server/openapi, security, client flag, CI IT tally, 13 mutants).
# row 74 wave 2 (2026-11-12): tests/native-wave2-74.js (native attendance parity with web actAttendanceSave/server ATT_STATUS, Gateway-only data path, device owner, CI IT tally, 20 mutants).
# row 74 wave 3 (2026-11-12): tests/native-wave3-74.js (native grades parity with web actGradeSave, Gateway approval_denied + scope-v1 vectors, id range, CI IT tally, 21 mutants).
# row 74 wave 5 (2026-11-12): tests/native-wave5-74.js (native parents pages parity with web parentHome/PAGES.child/actLeaveAdd, Gateway approval_denied for parent leave status + scope-v1 vectors, id range, CI IT tally, 28 mutants).
# row 94 (2026-11-12): tests/onboarding-94.js (onboarding design doc vs code: client messages verbatim, Directory states/TTLs, gaps G1/G2/G4/G5 still in code, role from users row, 14 mutants).
# row 120 (2026-11-12): multi-tenant Gateway bundle — scripts/build-gateway-bundle.mjs (require closure + pg prod tree, env drift vs deploy/gateway/env-catalog.json, secret scan), deploy/gateway/{start.cjs (preflight, BYPASSRLS refusal), admin.cjs (migrate/logins SCRAM/create-owner/check), selfcheck.mjs (S01..S12), payesh-gateway.service}, tests/gateway-bundle-120.js (11 mutants, PG e2e in CI).
# row 125 (2026-11-12): tests/installables-125.js (installables registry + native-only mutations; reads only).
# row 127 (2026-11-12): native LAN mode — server/index.js PAYESH_HEADLESS (API only, setup loopback-only), install/linux/install.sh headless, install/windows/data-service/{payesh-data-service.iss,payesh-service.cmd} (optional API-only data service), tests/lan-mode-127.js (real headless server + 20 mutants).
# row 126 (2026-11-12): tests/migrate-atomic-126.js (CI finding: tenancy.migrate was not atomic → RLS refusals/503 under concurrent migrate; one transaction + advisory lock + 40P01 retry; negative control = legacy migrate) + server/tenancy.js migrate().
# row 128 (2026-11-13): tests/parity-128.js — parity matrix web client ↔ native app (tools/parity-128.mjs + 15 mutations).
# row 129 (2026-11-13): Release + download page native-only — client/install.html (download links → native-continuous, no WebView APK/setup), install/legacy-webview-fixtures/{payesh-local.apk,SHA256SUMS,FIXTURES.json,README.md} (last published school WebView APK, sha256-pinned negative control only; native gate must reject it in native-client.yml gate-controls).
# owner helper servers + delta update (2026-11-13, ADR 126 §۱۱–۱۲): server/helper-jobs.js (helper mailbox in the bucket, never-stop local fallback, public-URL external check), server/s3-https.js (arrayBuffer/maxBody), tests/helper-jobs-130.js (11 checks vs SigV4 S3 stub).
# row 150 CI (2026-11-13): install/legacy-webview-fixtures/payesh-local-windows-0.9.2.zip — the sha-pinned Windows WebView negative control, moved out of releases/ because every version bump prunes old release zips (tests/native-gate-63.js NG-40/41, native-client.yml gate-controls).
# row 153 (2026-11-13): three architecture modes + load routing by response time — server/load-route.js (shared with the owner panel, vectors docs/cloud/contracts/load-route-vectors.json) + tests/load-route-153.js (LR-01..07).
# row 154 (2026-11-13): smart owner engine, school-server side — server/school-registry.js (unreported payments re-sent every poll, duplicate receipt ref → dup_ref, duplicate gateway ref → owner review) + tests/guard-154.js (GD-01..04).
# row 152 (2026-11-13): support channel — server/support.js (user → school server → bucket → owner; tickets queued locally until the bucket accepts them, owner replies merged; routes before the subscription gate) + tests/support-152.js (SP-01..06, real HTTP server).
# row 160 (2026-11-15): two login methods — server/sms.js (generic URL SMS panel from the owner's sealed registry plain.auth, salted-hash OTP, limits, console dev mode), server/auth.js (manager user name: Latin or 4–9 digit code, issueLogin), tests/login-160.js (LG-01..06, shared vectors docs/cloud/contracts/auth-vectors.json).
# row 161 (2026-11-15): direct download links — server/tunnel.js (Tailscale link → the installer file pkgs.tailscale.com/stable/tailscale-setup-latest.exe, not the landing page) + tests/direct-links-161.js (every release link is releases/download/<tag>/<file> uploaded by its publisher; 9 mutants).
# row 164 (2026-11-15): one database for all, reachable from any internet — server/school-registry.js linkOnLogin (a server that already had its school links to the owner-panel school on the manager's owner-given login; no data touched), server/discovery.js (owner central server kept in the address-only list, https only), server/tunnel.js (one-time Funnel approval link), server/cloud-control.js (public_url + tunnel in the ack) + tests/link-164.js (L-01..09).
# row 165 (2026-11-16): reach from any internet with no manual approval — server/quick-tunnel.js (pinned cloudflared quick tunnel, sha256+size checked), server/tunnel.js (connect modes auto/cloudflare/tailscale/central/lan), server/config.js (public ingress port + tunnel env), server/index.js (separate public ingress, never local) + tests/connect-165.js (C-01..09).
# row 167 (2026-11-17): one Payesh server hosts every school of the owner panel — server/hosting.js (a separate server process + data folder per extra school on 127.0.0.1, front routing by session / credential fallback), server/school-registry.js (role with no paid plan = free; owner control prefix for hosted schools), server/support.js (same owner support box) + tests/hosted-167.js (H-01..06).
# row 170 (2026-11-22): automatic database connection — server/connect.js + tests/connect-170.js + docs/cloud/contracts/connect-vectors.json
# row 175 (2026-11-24): install warnings without a paid certificate — install/windows/get-payesh.ps1 (first install without the browser mark, SHA256SUMS fail-closed) + tests/install-175.js (A175-01..04, W175-01..02); Android self-update session lives in apps/ (outside this list).
# row 173 (2026-11-23): full Docker simulation (tools/sim) and its fixes — server/hosting.js + server/index.js (central hosts every school, school_inactive/device_limit reach the user, fresh registry), server/config.js (PAYESH_TRUST_PROXY + rightmost X-Forwarded-For), server/le-trust.js (NODE_EXTRA_CA_CERTS), server/cloud-defaults.js + server/s3mem.js (bucket metadata from env) + tests/sim-173.js (S173-01..06).
# row 171 (2026-11-22): any device, any network — server/rendezvous.js (school-server list on the domain path + signed announces + 409 with host addresses) + tests/rendezvous-171.js; central server kit for serv00 deploy/serv00/{app.js,setup.sh,README.md} + tests/serv00-171.js
# row 170 (D-51): install/windows/data-service/embed.isi — the data service inside the school-app setups
#   (sealed connect bundle: manager user name + password, no key in any code).
# row 170 (2026-11-22): the «نبض» web panel loads in a real browser again — tests/web-client-scripts-170.js (all page scripts in one realm, no global redeclaration).
# row 169 (2026-11-21): every download categorized from one source — tools/release/downloads.mjs (README block + the «downloads» release on top) + tests/downloads-169.js (DP-01..06).
# row 176 (2026-11-24): lab mission — D-04 logout retires the device, D-05 device list reads records.data + tests/device-logout-176.js (DL-01..08, 3 mutants); D-07 sim-173 polling below the refresh limiter
# row 179 (2026-11-24): «چه چیزهایی تازه است؟» after every update in every panel — one source RELEASE_NOTES.json → tools/gen-whats-new-179.mjs; tests/whats-new-179.js; scripts/build-release.mjs keeps only web/school lines in the server manifest.
# row 178 (2026-11-24): change notifications through the Gateway — server/gw-events.js (SSE + PostgreSQL LISTEN/NOTIFY) + tests/gw-events-178.js.
# row 177 (2026-11-24): event-driven sync + processing control — server/events.js (SSE change feed, 150 ms coalesce, topic filter) + server/processing.js (pause / CPU % cap) + tests/events-177.js (17 checks).
# row 179 part 2 (2026-11-24): the owner chose «مینیمال حرفه‌ای» with a روشن/تاریک/سیستم switch in every panel — tests/minimal-design-179.js (web tokens = Flutter tokens, AA contrast, flat, toggle).
# row 180 (2026-11-25): design 2 rebuilt layout-for-layout from the mockups (client pages.js/pulse.css, native d2 widgets) — gated by tests/minimal-design-179.js + native-wave5-74 + parity-128.
# row 198 (2026-11-27): Arvan bucket waste — server/outbox.js (state summary compared without at, persistent put hashes), server/school-registry.js (ack only on change or every 10 min) + tests/storage-198.js (ST198-01..05).
# row 197-Q04 (2026-11-27): student classes apart from rooms — server/structure-repair.js (a field school's classless students join their «پایه + رشته» class, duplicate definitions removed) + tests/structure-197.js (9 checks).
# row 197-Q05 (2026-11-27): app update relay through the school server — server/update-relay.js (GitHub release files byte-for-byte, hash-checked, listed names only) + tests/update-relay-197.js (11 checks).
# row 197-Q07 (2026-11-27): school type with a real effect — server/school-finance.js (tuition only in غیرانتفاعی, voluntary contributions, board of trustees, features) + tests/school-type-197.js (9 checks).
# rows 206-211 (2026-11-28, DP-1..6): distributed helper processing — server/helper-v2.js (v2 presence/cls/caps, school tokens, poll backoff), server/helper-executor.js (shared executor for Worker/Actions/school PCs) + tests/helper-dp-211.js.
# rows 212/213 (2026-11-28): batched signed outbox mirror (server/outbox.js publish/drain) + tests/outbox-batch-212.js; helper offload only when it answers sooner than local (poll_eta gate + wait estimator in server/helper-jobs.js, helper-v2.js, helper-executor.js) + tests/helper-idle-213.js; tests/live.js now submits through the signed /api/outbox/submit.
# row 197 Q12 F16 (2026-11-30): forced change of the first password (national id) — tests/first-login-197.js.
# row 197 Q08-Q12 (2026-11-29): module (پودمانی) and descriptive assessment — server/grade-scheme.js + tests/grades-scheme-197.js; a sudden day off (تعطیل/غیرحضوری) — server/school-calendar.js + tests/day-off-197.js; Excel numbers without float noise — client/lib/xlsx.js.
# row 197 Q12 F21 + Schemathesis (2026-11-28, 0.9.82): student record / exam calendar — tests/student-record-197.js; non-object JSON bodies → 400 bad_json — tests/auth-body-shape.js.
# users-perf (2026-11-28, 0.9.83): users-panel perf gate — tests/users-perf.js (passwordOf cache + one-time password_enc seal, lazy web credentials, coalesced cache; wired in build.yml so a release cycle cannot silently overwrite the fix again, as happened to PR #227 in 0.9.82).
# row 197 Q12 F27 + F29 (2026-11-28, 0.9.84): parents' messages / appointment requests and the counselor's desk — server/parent-msgs.js + tests/family-counsel-197.js.
# row 195 wave 3 (2026-11-29, 0.9.92): real exams — term, national for grades 9/11/12 only, makeup for listed absentees, time, venue, proctor without clashes — server/exam-rules.js + tests/exams-195.js.
# row 195 wave 2 (2026-11-29, 0.9.92): the school year — promotion, graduation, closing the year, pre-registration — server/year-rollover.js + tests/year-rollover-195.js.
# D‑53 (2026-11-29, 5a3c7e6b/298ca02): server/cf-relay.js (رلهٔ Cloudflare برای بدترین شرایط، فقط مسیر امن) و tests/directory-mirror-171.js (DM-01..05) — از ادغام‌های قبلی روی main بی‌آن‌که D‑35 پوشش‌شان بدهد؛ اینجا با همین شاهد ثبت می‌شوند.
# row 215 (2026-11-29, 180c6473 — نمونهٔ مالک): tests/single-instance-215.js (SI-01..05، نگهبان تک‌نمونهٔ ویندوز) + آزمون‌های runner در apps/payesh (خارج از pathspec دروازه). همین شاهد ثبت می‌کند.
# report-edge (2026-12-01, c2152ba7 مالک + آزمون‌ها ۶a8f3b4e): server/report-edge.js و server/vendor/blake3.umd.min.js و server/vendor/README.md —
# کارنامهٔ رمزنگاری‌شده روی Cloudflare Pages (ردیف S9/S10؛ docs/SIM-REPORT-30SCHOOLS.md). سه آزمون گزارش لبه در tests/run.js
# (رمزنگاری/HKDF/GCM، ترتیب مراحل Pages با fetch ساختگی، mine() مدیر/دانش‌آموز/ولی، سیم‌کشی HTTP و fail-closed بدون راز) سبز است؛
# blake3.umd.min.js فایل ثالث (MIT) (BLAKE3) فقط برای manifest v2 هش دارایی‌های Pages استفاده می‌شود. با همین شاهد ثبت می‌شود.
# PWA (2026-12-01, 632c6d41 — نسخهٔ 0.9.110): client/sw.js که از مرج ۰.۸.۲۲ به اشتباه خالی مانده بود،
# به سرویس‌ورکر واقعی PWA برگردانده شد (کش شل، ناوبری شبکه‌اول با بازگشت کش، قرارداد دلتا GET_VERSION/CHECK_UPDATE)؛
# client/manifest.webmanifest پیش‌تر در فهرست بود. با همین شاهد ثبت می‌شود.
# row 217 (2026-11-30): server/federation.js — هستهٔ تصمیم‌گیر توزیع خودتنظیم بار (مدرسه ← کمک‌کننده ← آروانِ آخرین مرحله؛ F-1..F-7)؛ tests/federation-217.js (FB-01..FB-12) + ردیف ۲۱۷ در tests/run.js؛ تصمیم مالک ۲۰۲۶-۱۱-۲۹؛ سند docs/cloud/217-federation-self-tuning.md.
# row 214 (2026-11-29): server/replica-push.js — بکاپ برون‌مرزی رمزشده: AES-256-GCM، کلید رپلیکا مستقل (0600، هرگز آپلود نمی‌شود)، manifest فقط فراداده، latest+daily، بدون PAYESH_REPLICA_* چیزی ارسال نمی‌شود؛ tests/replica-backup-214.js (RP-01..08 با fetch قلابی) + tests/run.js ثبت (server/index.js تایمر ۵ دقیقه و چهار مسیر فقط manager).
# fleet-report (2026-12-01, 72c8db6 — پایشِ پایش): server/fleet-report.js (ضربان قلب ۵ دقیقه‌ای مدرسه 
# به سرویس مانیتور؛ fail-soft) + tests/fleet-report.js (۶/۶) و tests/fleet-backend.js (۵/۵)؛ service Worker در مسیر خارج از pathspec دروازه است؛ با همین شاهد ثبت می‌شود.
# release-hardening (2026-12-02, 42ec7ba — شاخهٔ اصلی جدید): tests/data-service-upgrade-safety.cjs (بازگشت ارتقای داده‌سرویس)،
#   tests/headless-update-regression.cjs، tests/monitor-coverage.cjs (پوشش مانیتور، دادهٔ ساختگی)، tests/monitor-simulation.cjs،
#   tests/owner-fleet-dashboard.cjs + tests/owner-fleet-health-safety.cjs (پنل ناوگان مالک)، tests/release-build-stability.cjs (پایداری ساخت انتشار)،
#   tests/replica-key-safety.cjs (رمز رپلیکا). همه در tests/run.js ثبت‌اند و با همین شاهد ثبت می‌شوند.
# rows 222–225 + 228 (2026-12-01): دفتر هزینهٔ دانش‌آموزی (e39d999c — server/school-fees.js + tests/school-fees-222.js)، تحلیل خودکار تحصیلی
#   (ef80854b — client/insights.js + tests/insights-223.js)، انضباط و هشدارهای هوشمند (9cae08ad — client/discipline-rules.js + tests/discipline-224.js)،
#   پنل پیامک اعلامی (809bdbec — tests/sms-225.js) و ثبت‌نام آنلاین مدرسهٔ جدید از سایت (10961972 — tests/school-register-228.js).
#   هر ردیف با آزمونِ ثبت‌شدهٔ tests/run.js همراه است (۱۹۹ آزمون ثبت‌شده)؛ js خواهران Dart با parity test مشترک. با همین شاهد ثبت می‌شوند.
# ردیف FE-01 / نسخهٔ ۰٫۹٫۱۲۰ (۲۰۲۶-۱۲-۰۳، 5f8321c7 + 2a3dbe55 + 66c9c936): client/formkit.js
#   (FormKit: قفل ارسال پس از اولین کلیک · debounce جستجو · createStableCache · validateBody تایپ‌شده با کد خطای صریح) +
#   server/validate.js (همان اعتبارسنج روی سرور — هم‌معنا با کلاینت) + آزمون‌های همین ردیف:
#   tests/fe01-formkit.js (۱۵) · tests/fe01-typed-parity.js (۳۰) · tests/fe01-idempotency.js (۱۰) ·
#   tests/fe01-frontend.js (۶) · tests/fe01-offline.js (۲۴) · tests/fe01-metrics.js (boot=۱۵ · search×۱۰=۰ · health_avg=2.2ms · render۵=88.4ms).
#   این هشت فایل نسبت به پایهٔ ممیزی جدیدند و با همین شاهد ثبت می‌شوند؛ هیچ فایل دیگری از ردیف FE-01 بیرون از این فهرست نیست.
# «قالب کوییک» (۲۰۲۶-۱۲-۰۳، 12a6318c — نسخهٔ ۱.۲.۰ / UI-QUICK): client/quicklook.css — ظاهر «داشبورد مدرسه/ورزشی» برای وب مدرسه؛ فقط ظاهر، بدون هیچ تغییر منطق یا داده؛ با همین شاهد ثبت می‌شود.
ALLOW="${AUDIT_ALLOW:-tests/login-latency-198.js server/exam-rules.js tests/exams-195.js server/year-rollover.js tests/year-rollover-195.js server/parent-msgs.js tests/family-counsel-197.js tests/student-record-197.js tests/auth-body-shape.js tests/users-perf.js tests/teacher-tools-197.js tests/first-login-197.js server/grade-scheme.js server/school-calendar.js tests/grades-scheme-197.js tests/day-off-197.js client/lib/xlsx.js server/helper-v2.js server/helper-executor.js tests/helper-dp-211.js tests/outbox-batch-212.js tests/helper-idle-213.js tests/live.js server/school-finance.js tests/school-type-197.js tests/staff-roles-197.js server/update-relay.js tests/update-relay-197.js server/structure-repair.js tests/structure-197.js tests/storage-198.js tests/access-194.js tests/real-cpu-191.js tests/sub-192.js tests/roles-187.js client/authz.js client/import.js client/manifest.webmanifest tests/minimal-design-179.js tests/whats-new-179.js scripts/build-release.mjs server/gw-events.js tests/gw-events-178.js server/events.js server/processing.js tests/events-177.js tests/device-logout-176.js tests/install-175.js install/windows/get-payesh.ps1 tests/owner-rows-174.js tools/signing-revoked-check.sh tests/sim-173.js server/rendezvous.js tests/rendezvous-171.js tests/serv00-171.js deploy/serv00/app.js deploy/serv00/setup.sh deploy/serv00/README.md install/windows/data-service/embed.isi tests/connect-170.js server/connect.js docs/cloud/contracts/connect-vectors.json tests/web-client-scripts-170.js tests/downloads-169.js server/hosting.js tests/hosted-167.js server/config.js server/quick-tunnel.js tests/connect-165.js server/tunnel.js tests/link-164.js tests/discovery-163.js tests/direct-links-161.js server/sms.js tests/login-160.js docs/cloud/contracts/auth-vectors.json tests/guard-154.js server/load-route.js tests/load-route-153.js server/support.js tests/support-152.js package.json tests/adr-117.js package-lock.json server/index.js server/tenancy.js server/outbox.js server/cloud-defaults.js server/s3mem.js server/auth.js server/sync.js server/db.js server/mirror.js server/policy.js server/tenant-context.js server/live.js client/app.js client/pages.js client/lib/phone.js client/lib/s3mini.js client/lib/sigv4.js client/cloud-baked.js tests/run.js tests/restart.js desktop/PayeshApp.cs server/start.js install/windows/install.ps1 install/windows/start-hidden.vbs install/windows/start.bat install/windows/uninstall.ps1 installer/payesh.iss tests/tenancy-pg.js tests/phone-flow.js scripts/bake-cloud.mjs scripts/tenancy-migrate-product.js client/engine-web.js client/index.html client/outbox-web.js client/secure-web.js scripts/healthcheck.mjs scripts/pilot-tenant-report.mjs server/archive.js server/convergence.js server/directory.js server/gateway.js server/scope.js tests/archive-53.js tests/change-feed-pg.js tests/convergence-41.js tests/cost-model.js tests/directory-pg.js tests/engine-web.js tests/gateway-pg.js tests/lib/s3-stub.js tests/lib/seed-53.js tests/outbox-40.js tests/repo-boundary.js tests/revocation-44.js tests/scope-pg.js tests/secure-negative.js tests/secure-web.js tests/sync-client-contract.js tests/sync-contract.js tests/chaos-47.js tests/adr-ids-60.js server/metrics.js server/replica-policy.js server/transfer.js client/sync-schedule.js deploy/monitoring/alerts-49.yml deploy/pgbouncer/pgbouncer.ini tests/sync-cost-42.js tests/conn-budget-45.js tests/security-scan-48.js tests/observability-49.js tests/replica-52.js tests/cell-transfer-54.js server/alerts.js server/pitr.js tests/alerts.js tests/pitr-50.js tests/branch-policy-59.js client/diag.js client/schedule.js client/styles.css package.json tests/flow.js tests/labels-gate-55.js tests/pentest-57-sync-leak.js tests/pull-leak-57.js server/update.js tests/update.js tools/pitr-drill-50.mjs tests/evidence-base-check.js tests/pull-leak-57-negative.js tests/leak-matrix-57.js client/pulse.css client/pulse.js install/android/app/build.gradle install/android/SIGNING.txt install/android/payesh-signing.p12 install/android/app/src/main/java/ir/payesh/local/MainActivity.java tests/openapi-drift-81.js tests/native-gate-63.js tests/conformance-engine-70.js tests/conformance-outbox-71.js tests/conformance-jalali-73.js server/api-version.js server/directory-api.js tests/contract-vectors-64.js tests/native-contract-64.js tests/directory-66.js server/kill-switch.js tests/gateway-67.js server/identity.js tests/identity-65.js tests/release-gate-95.js server/field-crypto.js tests/field-crypto-87.js deploy/.env.example tests/evidence-sha-89.js server/logger.js server/slo.js tests/observability-85.js deploy/monitoring/slo-85.yml tests/convergence-fuzz-83.js server/migrator.js tests/migrations-86.js tests/direct-identity-106.js tests/e2e1-107.js tests/e2e-keys-107.js tests/direct-sync-108.js tools/direct-sync.js tests/rls-pentest-109.js client/transport.js client/provider-postgrest.js tests/transport-110.js tools/backup-111.mjs tools/backup-drill-111.mjs tools/load-82.mjs tests/load-82.js tests/fixtures/load-82-inject.cjs tools/load-82-direct.mjs tests/load-82-direct.js tests/vuln-scan-84.js tests/fixtures/vuln-84/package-lock.json tests/fixtures/vuln-84/clean-package-lock.json tests/fixtures/vuln-84/pubspec.lock tests/fixtures/vuln-84/osv-recorded.json tests/privacy-88.js server/privacy.js client/telemetry.js tests/telemetry-80.js tests/native-update-78.js tests/android-release-76.js tests/fixtures/apksigner-37/v2-only.txt tests/fixtures/apksigner-37/v2-v3.txt tests/landing-114.js tests/repo-map-93.js tests/host-probe-115.js tests/reconcile-118.js tests/offline-119.js server/school-access.js tests/tenant-121.js tests/provider-research-124.js tests/native-wave1-74.js tests/native-wave2-74.js tests/native-wave3-74.js tests/native-wave4-74.js tests/native-wave5-74.js tests/onboarding-94.js tests/gateway-bundle-120.js scripts/build-gateway-bundle.mjs deploy/gateway/start.cjs deploy/gateway/admin.cjs deploy/gateway/selfcheck.mjs deploy/gateway/env-catalog.json deploy/gateway/payesh-gateway.service deploy/README.md tests/migrate-atomic-126.js tests/installables-125.js tests/lan-mode-127.js install/linux/install.sh install/windows/data-service/payesh-data-service.iss install/windows/data-service/payesh-service.cmd tests/parity-128.js client/install.html install/legacy-webview-fixtures/payesh-local.apk install/legacy-webview-fixtures/SHA256SUMS install/legacy-webview-fixtures/FIXTURES.json install/legacy-webview-fixtures/README.md install/legacy-webview-fixtures/payesh-local-windows-0.9.2.zip server/cloud-control.js server/le-trust.js server/s3-https.js tests/lib/cloud-control-helpers.js server/helper-jobs.js tests/helper-jobs-130.js server/school-registry.js tests/schools-145.js server/academic-year.js server/school-profile.js server/discovery.js tests/discovery-163.js server/cf-relay.js tests/directory-mirror-171.js server/replica-push.js tests/replica-backup-214.js tests/single-instance-215.js tests/presence-216.js tests/cred-sync-218.js tests/pw-gate-220.js server/federation.js tests/federation-217.js server/relay-ws-mini.js tests/relay-ws-mini.js client/sw.js server/report-edge.js server/vendor/README.md server/vendor/blake3.umd.min.js server/fleet-report.js tests/fleet-report.js tests/fleet-backend.js server/school-fees.js client/insights.js client/discipline-rules.js tests/school-fees-222.js tests/insights-223.js tests/discipline-224.js tests/sms-225.js tests/school-register-228.js tests/data-service-upgrade-safety.cjs tests/headless-update-regression.cjs tests/monitor-coverage.cjs tests/monitor-simulation.cjs tests/owner-fleet-dashboard.cjs tests/owner-fleet-health-safety.cjs tests/release-build-stability.cjs tests/replica-key-safety.cjs client/formkit.js server/validate.js tests/fe01-formkit.js tests/fe01-frontend.js tests/fe01-idempotency.js tests/fe01-metrics.js tests/fe01-offline.js tests/fe01-typed-parity.js client/quicklook.css tests/ui.js}"
PROD_DIFF=$(git diff --name-only "$BASE" HEAD -- server client tests installer scripts desktop deploy install package.json package-lock.json 2>/dev/null | wc -l | tr -d ' ')
OUTSIDE=$(git diff --name-only "$BASE" HEAD -- server client tests installer scripts desktop deploy install package.json package-lock.json 2>/dev/null | grep -vxF -f <(printf '%s\n' $ALLOW) | grep -c . || true)
[ "$OUTSIDE" = "0" ] || fail "product/CI files outside the D-35 allowlist changed vs audit base $BASE: $OUTSIDE file(s)"

# ---------- ۷) تولید شاهد (فقط در صورت موفقیت) ----------
if [ "$RC" -ne 0 ]; then
  BAD="$EVID/mission-05-11-structure.FAILED-$TSFILE.txt"
  {
    echo "base_sha=$BASE_SHA"
    echo "date_utc=$DATE_UTC"
    echo "command=bash docs/cloud/reports/evidence/gen-audit-evidence.sh"
    echo "# شاهد ساختاری ممیزی ۰۵–۱۱ — ناموفق"
    echo "# تولید: bash docs/cloud/reports/evidence/gen-audit-evidence.sh"
      echo "# نتیجه: EVIDENCE-FAIL (کد خروج غیرصفر)"
    echo "# فایل شاهد سالم قبلی بازنویسی نشد (append-only)"
  } > "$BAD"
  echo "EVIDENCE-FAIL: دروازه رد شد؛ جزئیات بالا. شاهد ناموفق: $BAD" >&2
  echo "body_sha256=${BODY_SHA_CALC:-none}"
  exit 1
fi

{
  echo "base_sha=$BASE_SHA"
  echo "date_utc=$DATE_UTC"
  echo "command=bash docs/cloud/reports/evidence/gen-audit-evidence.sh"
  echo "# شاهد ساختاری ممیزی ۰۵–۱۱"
  echo "# تولید: bash docs/cloud/reports/evidence/gen-audit-evidence.sh"
  echo "# تاریخ اجرای آزمون (از لاگ خام): ${LOGTIME:-?}"
  echo "# SHA اجرای آزمون (از لاگ خام): ${LOGSHA:-?}"
  echo "# اثر انگشت کد محصول (log / HEAD): ${LOGFP:-?} / ${HEADFP}"
  echo "# هش بدنهٔ خام (بازمحاسبه‌شده): ${BODY_SHA_CALC}"
  echo "# شمارش بدنه: ${BODY_PASS} ✓ / ${BODY_FAIL} ✗ — SUMMARY: ${SUMMARY}"
  echo "# آزمون‌های ثبت‌شده: ${REGISTERED_NOW} · گزارش‌شده: ${PASS}"
  echo "# branch: $(git rev-parse --abbrev-ref HEAD)"
  echo
  echo "## آزمون واقعی مخزن (از لاگ خام، بدون دست‌کاری)"
  echo "SUMMARY: ${SUMMARY:-MISSING}"
  echo "EXIT: ${EXITC:-MISSING}"
  echo "ادعای اسناد: ${CLAIM_TESTS:-?} آزمون موفق"
  echo "احکام اسناد ۰۶–۱۱: PASS=${P} FAIL=${F} UNKNOWN=${U} BLOCKED=${B} TOTAL=${TOTAL}"
  echo
  echo "## پروب‌های اجرایی ۰۶–۱۰ (خروجی خام: mission-06-10-probes.txt)"
  echo "تعداد خط شاهد: $(grep -c '^\[' "$EVID/mission-06-10-probes.txt" 2>/dev/null || echo MISSING)"
  grep -o 'F-0[0-9]' "$EVID/mission-06-10-probes.txt" 2>/dev/null | sort | uniq -c | sed 's/^/  /'
  echo
  echo "## وضعیت هر سند"
  for d in $DOCS; do
    echo "--- $d"
    if [ -f "$d" ]; then echo "  خطوط: $(wc -l < "$d")"; else echo "  MISSING"; fi
  done
} > "$OUT"

echo "→ $OUT (pass=$PASS fail=$FAILS measured P/F/U=${P}/${F}/${U})"
echo "EVIDENCE-OK"
echo "sha=$LOGSHA"
echo "body_sha256=$BODY_SHA_CALC"
echo "product_tree_sha256=$HEADFP"
exit 0
