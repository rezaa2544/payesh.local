'use strict';
/* ═══════════════════════════════════════════════════════════════════
   برنامهٔ هفتگی — همان بخشِ «برنامه» در نسخهٔ p2، مو‌به‌مو:

     • جدولِ شش‌روزه (شنبه تا پنج‌شنبه) با خانه‌های قابلِ کلیک
     • کنترلِ تداخلِ دبیر و کلاس + پیشنهادِ جایِ آزاد و جابه‌جایی
     • جابه‌جای موقت (دبیر جایگزین برای یک تاریخِ مشخص)
     • تولید خودکارِ برنامه با پیش‌نمایش و ثبتِ تأییدشده
     • تنظیمِ زنگ‌ها (زمانِ شروع/پایان، درس یا تفریح)
     • نمای دبیر («تدریس من»)، دبیر پایه («سرپرستی») و دانش‌آموز

   داده در همان کالکشن‌های سامانه می‌نشیند تا با بقیهٔ صفحه‌ها یکی باشد:
     schedule       → { class_id, subject_id, teacher_id, weekday, bell_order }
     bell_schedules → { order, start, end, type, label }
     substitutions  → { schedule_id, sub_teacher_id, date }
   ═══════════════════════════════════════════════════════════════════ */

const SCHED_DAY_FA = ['شنبه', 'یک‌شنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه'];

/* ── ردیف ۱۶۶: شیفت چرخشی (همان payesh_sync Timetable.weekShift / bells) ──
   کل مدرسه یک هفته صبح و هفتهٔ بعد بعدازظهر؛ زنگ‌های هر شیفت با bell_schedules.shift جداست و
   schools/1.rotation = { first, start } شیفت هفتهٔ اول و شنبهٔ آن هفته است. */
const SCHED_ROT = 'چرخشی', SCHED_AM = 'صبح', SCHED_PM = 'بعدازظهر';
function schedSchoolRow() { return byId('schools', 1) || list('schools')[0] || {}; }
function schedSatOf(d) {
  const x = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return x - ((new Date(x).getUTCDay() + 1) % 7) * 864e5;
}
function schedWeekShift(day) {
  const s = schedSchoolRow();
  if (String(s.shift || '') !== SCHED_ROT) return null;
  const r = s.rotation && typeof s.rotation === 'object' ? s.rotation : {};
  const first = r.first === SCHED_PM ? SCHED_PM : SCHED_AM;
  const d = day || new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(r.start || ''));
  const a = m ? schedSatOf(new Date(+m[1], +m[2] - 1, +m[3])) : schedSatOf(d);
  const i = Math.round((schedSatOf(d) - a) / (7 * 864e5));
  return ((i % 2) + 2) % 2 === 0 ? first : (first === SCHED_PM ? SCHED_AM : SCHED_PM);
}
/* زنگ‌های شیفت [shift] (پیش‌فرض: شیفت این هفته)؛ شیفتی که هنوز زنگ ندارد ⇒ زنگ‌های بدون برچسب */
function schedBellRows(shift) {
  const rows = list('bell_schedules');
  const want = shift === undefined ? schedWeekShift() : shift;
  const tag = b => String(b.shift || '');
  const pick = rows.filter(b => tag(b) === (want || ''));
  return pick.length ? pick : rows.filter(b => tag(b) === (want == null ? SCHED_AM : ''));
}

/* ── زنگ‌ها ──────────────────────────────────────────────────────── */
function schedLessons() {
  const sorted = schedBellRows()
    .filter(b => String(b.type || 'lesson') === 'lesson')
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  const seen = new Set();
  const bells = sorted.filter(b => {
    const order = Number(b.order || 0);
    if (seen.has(order)) return false;
    seen.add(order); return true;
  });
  if (bells.length) return bells;
  /* چهار زنگِ درس پیش‌فرض‌اند؛ تفریح‌ها در تنظیم زنگ‌ها میان آن‌ها قرار می‌گیرند. */
  return [1, 2, 3, 4].map(n => ({ order: n, start: '', end: '', type: 'lesson', label: 'زنگ ' + fa(n) + ' (درس)' }));
}
function schedPeriods() { return schedLessons().map(b => Number(b.order)); }
function schedBellOf(period) {
  return schedLessons().find(b => Number(b.order) === Number(period)) || null;
}
function schedBellLabel(period) {
  const b = schedBellOf(period);
  const label = b && String(b.label || '').trim();
  return label || ('زنگ ' + fa(period));
}

/* ── فرمتِ زنگ خانه (زنگ کامل / تک‌زنگ / چرخش هفته‌ای / بیکار) ──
   هر خانهٔ «روز × زنگ × گروه» می‌تواند چند ردیف داشته باشد؛ جزء آن (part) تعیین می‌کند:
     ''=زنگ کامل · h1/h2=نیمهٔ تک‌زنگ · w0/w1=چرخش هفته‌ای (هفتهٔ زوج/فرد) · idle=بیکار.
   اتم‌های زمان: 0=(زوج،نیمهٔ۱) 1=(زوج،نیمهٔ۲) 2=(فرد،نیمهٔ۱) 3=(فرد،نیمهٔ۲).
   ردیف بدون part (دادهٔ قدیمی) = هر ۴ اتم. idle = هیچ اتمی اشغال نمی‌کند. */
const SCHED_PARITY_ANCHOR = Date.UTC(1970, 0, 3); /* شنبهٔ ۱۹۷۰-۰۱-۰۳ */
function schedWeekParity(d) {
  const t = d || new Date();
  const day = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
  const w = Math.floor((day - SCHED_PARITY_ANCHOR) / 6048e5);
  return ((w % 2) + 2) % 2;
}
function schedPartOf(row) { return row && row.part != null ? String(row.part).trim() : ''; }
function schedAtomsForPart(part) {
  switch (String(part == null ? '' : part).trim()) {
    case 'h1': return [0, 2];
    case 'h2': return [1, 3];
    case 'w0': return [0, 1];
    case 'w1': return [2, 3];
    case 'idle': return [];
    default: return [0, 1, 2, 3];
  }
}
function schedRowAtoms(row) { return schedAtomsForPart(schedPartOf(row)); }
function schedAtomsIntersect(a, b) { return a.some(x => b.indexOf(x) !== -1); }
function schedCurrentRotationPart() { return schedWeekParity() === 0 ? 'w0' : 'w1'; }
function schedOtherRotationPart() { return schedWeekParity() === 0 ? 'w1' : 'w0'; }
/* ردیف‌های یک خانه (همان گروه در همان روز و زنگ) — همهٔ فرمت‌ها */
function schedCellRowsOf(day, period, grade, branch, classId) {
  return list('schedule').filter(x =>
    Number(x.weekday) === Number(day) && Number(x.bell_order) === Number(period) &&
    ((schedSameCohort(x, { grade: grade, branch: branch })) ||
      (!x.grade && classId && Number(x.class_id) === Number(classId))));
}

/* ── تداخل‌ها ────────────────────────────────────────────────────── */
/* تداخلِ دبیر سراسری است (یک دبیر می‌تواند در چند مدرسه باشد)؛
   تداخلِ کلاس طبیعتاً درونِ همان کلاس است. */
function schedTeacherBusyAt(teacherId, day, period, exceptId, atoms, exceptIds) {
  if (!Number(teacherId)) return null;
  const want = atoms || [0, 1, 2, 3];
  const ex = new Set([Number(exceptId || 0)]);
  if (exceptIds) for (const id of exceptIds) ex.add(Number(id));
  return list('schedule').find(x => Number(x.teacher_id) === Number(teacherId)
    && Number(x.weekday) === Number(day)
    && Number(x.bell_order) === Number(period)
    && !ex.has(Number(x.id))
    && schedAtomsIntersect(schedRowAtoms(x), want)) || null;
}
function schedClassBusyAt(classId, day, period, exceptId, atoms, exceptIds) {
  const want = atoms || [0, 1, 2, 3];
  const ex = new Set([Number(exceptId || 0)]);
  if (exceptIds) for (const id of exceptIds) ex.add(Number(id));
  return list('schedule').find(x => Number(x.class_id) === Number(classId)
    && Number(x.weekday) === Number(day)
    && Number(x.bell_order) === Number(period)
    && !ex.has(Number(x.id))
    && schedAtomsIntersect(schedRowAtoms(x), want)) || null;
}
function schedRoomBusyAt(roomId, day, period, exceptId, atoms, exceptIds) {
  if (!Number(roomId)) return null;
  const want = atoms || [0, 1, 2, 3];
  const ex = new Set([Number(exceptId || 0)]);
  if (exceptIds) for (const id of exceptIds) ex.add(Number(id));
  return list('schedule').find(x => Number(x.room_id) === Number(roomId)
    && Number(x.weekday) === Number(day)
    && Number(x.bell_order) === Number(period)
    && !ex.has(Number(x.id))
    && schedAtomsIntersect(schedRowAtoms(x), want)) || null;
}
/* تداخل یعنی: اتم‌های دو ردیف هم‌پوشی داشته باشند (مثلاً هر دو «زنگ کامل»، یا نیمهٔ اول هر دو).
   ردیف‌های یک خانه (تک‌زنگ/چرخشی) با هم تداخل ندارند چون اتم‌هایشان جداست. */
function schedConflicts() {
  const rows = list('schedule');
  const out = [];
  /* خوشه‌بندی ردیف‌های هم‌روز‑زنگِ هم‌دبیر یا هم‌کلاس بر اساس هم‌پوشی اتم‌ها (با نیز) */
  const clusters = (items) => {
    const used = new Array(items.length).fill(false);
    const res = [];
    for (let i = 0; i < items.length; i++) {
      if (used[i]) continue;
      used[i] = true;
      const cur = [items[i]];
      const atomSets = [schedRowAtoms(items[i])];
      for (let k = 0; k < cur.length; k++) {
        const a = atomSets[k];
        for (let j = 0; j < items.length; j++) {
          if (used[j]) continue;
          if (schedAtomsIntersect(a, schedRowAtoms(items[j]))) {
            used[j] = true;
            cur.push(items[j]);
            atomSets.push(schedRowAtoms(items[j]));
          }
        }
      }
      res.push(cur);
    }
    return res;
  };
  const byTeacher = {}, byClass = {};
  rows.forEach(r => {
    if (r.teacher_id) {
      const k = 't|' + r.teacher_id + '|' + r.weekday + '|' + r.bell_order;
      (byTeacher[k] = byTeacher[k] || []).push(r);
    }
    const kc = 'c|' + r.class_id + '|' + r.weekday + '|' + r.bell_order;
    (byClass[kc] = byClass[kc] || []).push(r);
  });
  Object.keys(byTeacher).forEach(k => {
    const parts = k.split('|');
    const tid = Number(parts[1]), day = Number(parts[2]), period = Number(parts[3]);
    clusters(byTeacher[k]).forEach((g, ci) => {
      if (g.length > 1) out.push({ kind: 'teacher', key: k + '|' + ci, teacher_id: tid, day, period, rows: g.slice().sort((a, b) => a.id - b.id) });
    });
  });
  Object.keys(byClass).forEach(k => {
    const parts = k.split('|');
    const cid = Number(parts[1]), day = Number(parts[2]), period = Number(parts[3]);
    clusters(byClass[k]).forEach((g, ci) => {
      if (g.length > 1) out.push({ kind: 'class', key: k + '|' + ci, class_id: cid, day, period, rows: g.slice().sort((a, b) => a.id - b.id) });
    });
  });
  out.sort((a, b) => (a.day - b.day) || (a.period - b.period) || (a.kind === b.kind ? 0 : (a.kind === 'class' ? -1 : 1)));
  return out;
}
/* جای‌های آزادِ پیشنهادی برای یک زنگ (کلاس و دبیر هر دو آزاد) — حداکثر ۳ */
function schedSuggestSlots(rowId) {
  const row = byId('schedule', Number(rowId));
  if (!row) return [];
  const out = [];
  const activeDays = schedWorkDays();
  const days = activeDays.length ? activeDays : SCHED_DAY_FA.map((_, i) => i);
  for (const di of days) {
    if (out.length >= 3) break;
    for (const p of schedPeriods()) {
      if (out.length >= 3) break;
      if (Number(row.weekday) === di && Number(row.bell_order) === Number(p)) continue;
      const atoms = schedRowAtoms(row);
      const cellIds = list('schedule').filter(x => Number(x.weekday) === Number(row.weekday)
        && Number(x.bell_order) === Number(row.bell_order) && Number(x.class_id) === Number(row.class_id)).map(x => Number(x.id));
      if (schedClassBusyAt(row.class_id, di, p, row.id, atoms, cellIds)) continue;
      if (row.teacher_id && schedTeacherBusyAt(row.teacher_id, di, p, row.id, atoms, cellIds)) continue;
      out.push({ day: di, period: Number(p) });
    }
  }
  return out;
}

/* ── کمکی‌های کارت و نام ────────────────────────────────────────── */
function schedName(kind, id) {
  const r = byId(kind, Number(id));
  return r ? (r.name || r.full_name || '') : '';
}
function schedTeacherName(id) { return schedName('users', id) || 'بدون دبیر'; }
function schedSubjectName(id) { return schedName('subjects', id) || '—'; }
function schedSubs(scheduleId) {
  return list('substitutions').filter(x => Number(x.schedule_id) === Number(scheduleId));
}
function schedSubsToday() {
  const map = Object.create(null);
  const today = todayISO();
  list('substitutions').forEach(x => { if (String(x.date) === today) map[Number(x.schedule_id)] = x; });
  return map;
}

/* ══════════════ نمای صفحه ══════════════ */
function schedWorkDays() {
  const school = byId('schools', 1) || {};
  const raw = Array.isArray(school.workdays) ? school.workdays : [0, 1, 2, 3, 4, 5];
  return [...new Set(raw.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d < SCHED_DAY_FA.length))].sort((a, b) => a - b);
}
function schedRooms() {
  return sortBy(list('classes').filter(c => c.kind === 'room' || (!c.kind && !c.grade && !c.branch)), 'name');
}
function schedGroupFor(grade, branch, create) {
  const g = String(grade || '').trim(), b = String(branch || '').trim();
  if (!g) return null;
  let found = list('classes').find(c => c.kind !== 'room' && String(c.grade || '').trim() === g && String(c.branch || '').trim() === b);
  if (found || !create) return found || null;
  const level = typeof impGradeLevel === 'function' ? impGradeLevel(g) : 0;
  const name = (g + (b ? ' ' + b : '')).trim();
  found = list('classes').find(c => c.kind !== 'room' && String(c.name || '').trim() === name);
  if (found) return found;
  return putLocal('classes', { name, grade: g, branch: b, mode: b ? 'field' : 'class', grade_level: level, kind: 'class', capacity: 30, school_id: 1 });
}
function schedCohortOf(user) {
  const u = user || {};
  const cls = byId('classes', u.class_id) || {};
  return { grade: String(u.grade || cls.grade || '').trim(), branch: String(u.branch || cls.branch || '').trim() };
}
function schedSameCohort(row, cohort) {
  return String(row.grade || '').trim() === String(cohort.grade || '').trim()
    && String(row.branch || '').trim() === String(cohort.branch || '').trim();
}
function schedPage() {
  const role = S.role || (S.user && S.user.role) || '';
  const isMgr = role === 'manager';
  const isTeacher = role === 'teacher';
  const myId = Number((S.user && S.user.id) || 0);
  const classes = sortBy(list('classes').filter(c => c.kind !== 'room'), 'name');
  const grades = typeof lookupList === 'function' ? lookupList('grade') : [];
  const branches = typeof lookupList === 'function' ? lookupList('branch') : [];
  const gradeNames = alphaSort([...new Set(grades.map(x => String(x.name)).concat(classes.map(c => String(c.grade || ''))).filter(Boolean))]);
  const branchNames = alphaSort([...new Set(branches.map(x => String(x.name)).concat(classes.map(c => String(c.branch || '')).filter(Boolean)))]);
  const selectedGrade = isMgr ? String(S.schedGrade || gradeNames[0] || '') : '';
  let matchingGroups = classes.filter(c => String(c.grade || '') === selectedGrade);
  const availableBranches = alphaSort([...new Set(matchingGroups.map(c => String(c.branch || '')).concat(branchNames))]);
  const selectedBranch = isMgr ? String(S.schedBranch != null ? S.schedBranch : ((matchingGroups[0] && matchingGroups[0].branch) || '')) : '';
  const cohort = { grade: selectedGrade, branch: selectedBranch };
  const group = isMgr ? schedGroupFor(selectedGrade, selectedBranch, false) : null;
  const cid = group ? Number(group.id) : 0;

  /* دبیر پایه: این انتخاب برای «سرپرستی» باقی می‌ماند، نه برای ساخت برنامه. */
  const homeCls = isTeacher ? sortBy(classes.filter(c => Number(c.teacher_id) === myId), 'name') : [];
  const homePick = Number(S.homepick || 0);
  const inHome = !!(homePick && homeCls.some(c => Number(c.id) === homePick));
  let readOnly = false;
  let viewerCohort = null;
  let viewerClass = 0;
  if (role === 'student') {
    const user = byId('users', myId) || S.user || {};
    viewerClass = Number(user.class_id || 0); viewerCohort = schedCohortOf(user); readOnly = true;
  } else if (role === 'parent') {
    const linked = list('parent_links').filter(l => Number(l.parent_id) === myId).map(l => Number(l.student_id));
    const kids = linked.map(sid => byId('users', sid)).filter(Boolean);
    const kid = kids.find(k => Number(k.class_id) === Number(S.schedClass)) || kids[0];
    viewerClass = Number((kid || {}).class_id || 0); viewerCohort = schedCohortOf(kid); readOnly = true;
  } else if (!isMgr && !isTeacher) {
    viewerClass = Number(S.schedClass || (classes[0] && classes[0].id) || 0); readOnly = true;
  }
  const rows = isMgr
    ? list('schedule').filter(s => schedSameCohort(s, cohort) || (!s.grade && cid && Number(s.class_id) === cid))
    : (isTeacher && !inHome)
      ? list('schedule').filter(s => Number(s.teacher_id) === myId)
      : isTeacher
        ? list('schedule').filter(s => Number(s.class_id) === homePick)
        : list('schedule').filter(s => (viewerClass && Number(s.class_id) === viewerClass) || (viewerCohort && viewerCohort.grade && schedSameCohort(s, viewerCohort)));
  const canEdit = isMgr && !!selectedGrade && !readOnly;
  const cObj = inHome ? byId('classes', homePick) : (isMgr ? { grade: cohort.grade, branch: cohort.branch } : byId('classes', viewerClass));
  const showTeacher = !isTeacher || inHome;
  const title = inHome
    ? 'برنامهٔ کلاسی ' + (cObj ? cObj.name : '')
    : (isTeacher ? 'برنامهٔ هفتگی تدریس من' : 'برنامهٔ هفتگی');
  const subsToday = schedSubsToday();
  const activeDays = schedWorkDays();
  const displayedDays = activeDays.length ? activeDays : [0, 1, 2, 3, 4, 5];

  const confs = schedConflicts();
  let confBlock = '';
  if (isMgr) {
    if (confs.length) {
      confBlock = card(`<b style="color:var(--red)">⚠️ ${fa(confs.length)} تداخل در برنامهٔ هفتگی</b>
        <div style="line-height:2;margin-top:6px">${confs.map(c => {
          const who = c.kind === 'teacher' ? schedTeacherName(c.teacher_id) : schedName('classes', c.class_id);
          const other = c.rows.map(r => esc(c.kind === 'teacher' ? (r.grade ? r.grade + (r.branch ? ' ' + r.branch : '') : schedName('classes', r.class_id)) : schedSubjectName(r.subject_id))).join(' و ');
          return `<div class="small" style="margin-top:8px;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card)">
            <div><b>${c.kind === 'teacher' ? 'دبیر' : 'پایه و رشته'}: ${esc(who)}</b> — ${SCHED_DAY_FA[c.day]} زنگ ${fa(c.period)}: ${other}</div>
            <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:6px">${c.rows.map(r => {
              const sugs = schedSuggestSlots(r.id);
              const label = c.kind === 'teacher' ? 'زنگ «' + (r.grade ? r.grade + (r.branch ? ' ' + r.branch : '') : schedName('classes', r.class_id)) + '»' : 'درس «' + schedSubjectName(r.subject_id) + '»';
              const boxId = 'sug-' + String(c.key).replace(/[^a-z0-9]/gi, '') + '-' + fa(r.id);
              return `<div class="row" style="gap:6px;flex-wrap:wrap"><span class="muted">${esc(label)}:</span>
                <button class="btn ghost sm" data-act="sched-conf-sug" data-box="${esc(boxId)}">🔎 پیشنهاد جایِ آزاد</button>
                <div id="${esc(boxId)}" style="display:none;gap:6px;flex-wrap:wrap">${sugs.length ? sugs.map(g => `<button class="btn sm" data-act="sched-conf-move" data-id="${r.id}" data-day="${g.day}" data-period="${g.period}">جابه‌جایی به ${SCHED_DAY_FA[g.day]} زنگ ${fa(g.period)}</button>`).join('') : '<span class="small" style="color:var(--red)">جایِ آزاد پیدا نشد — یک زنگ را دستی خالی کنید.</span>'}</div></div>`;
            }).join('')}</div></div>`;
        }).join('')}</div>`);
    } else confBlock = card('<span class="badge green">✅ بدون تداخل — همهٔ زنگ‌ها آزاد است</span>');
  } else if (isTeacher) {
    const mine = confs.filter(c => c.kind === 'teacher' && Number(c.teacher_id) === myId);
    if (mine.length) confBlock = card(`<b style="color:var(--amber)">⚠️ ${fa(mine.length)} تداخل ساعتی شما در برنامه</b>
      <div class="small muted" style="margin-top:4px">${mine.map(c => SCHED_DAY_FA[c.day] + ' زنگ ' + fa(c.period)).join(' · ')}</div>
      <div class="small muted" style="margin-top:4px">جابه‌جایی را مدیر انجام می‌دهد.</div>`);
  }

  const cellRowsOf = (d, p) => rows.filter(r => Number(r.weekday) === Number(d) && Number(r.bell_order) === Number(p));
  const cellActs = (d, p, id, grade, branch, classId) => canEdit
    ? ` role="button" tabindex="0" data-act="sched-slot" data-day="${d}" data-period="${p}"${id ? ` data-id="${id}"` : ''}${grade !== undefined ? ` data-grade="${esc(grade)}" data-branch="${esc(branch)}" data-class-id="${classId}"` : ''}`
    : '';
  const subjectLine = (r, prefix) => {
    const room = r.room || schedName('classes', r.room_id);
    return `<div style="line-height:1.9"><b>${prefix ? esc(prefix) + ' ' : ''}${esc(schedSubjectName(r.subject_id))}</b><br><span class="small muted">${esc(showTeacher ? schedTeacherName(r.teacher_id) : (r.grade ? r.grade + (r.branch ? ' ' + r.branch : '') : ''))}</span>${room ? `<br><span class="small" style="color:#6b7280">🏫 ${esc(room)}</span>` : ''}</div>`;
  };
  /* یک خانهٔ روز×زنگ — ۴ فرمت: زنگ کامل / تک‌زنگ / چرخش هفته‌ای / بیکار */
  const cellOf = (d, p) => {
    const cr = cellRowsOf(d, p);
    if (!cr.length) return '';
    const editAttrs = (id) => cellActs(d, p, id);
    const idle = cr.find(r => schedPartOf(r) === 'idle');
    if (idle) return `<div class="tt-cell tt-idle"${editAttrs(idle.id)}><span class="small muted">بیکار</span></div>`;
    const parts = cr.map(schedPartOf);
    if (parts.indexOf('h1') !== -1 || parts.indexOf('h2') !== -1) {
      const h1 = cr.find(r => schedPartOf(r) === 'h1');
      const h2 = cr.find(r => schedPartOf(r) === 'h2');
      const first = h1 || h2;
      return `<div class="tt-cell tt-split"${editAttrs(first.id)}><span class="badge purple" style="font-size:10px">تک‌زنگ</span>${h1 ? subjectLine(h1, 'نیمهٔ ۱:') : '<div class="small muted">نیمهٔ ۱: —</div>'}<div style="border-top:1px dashed var(--line);margin:2px 0"></div>${h2 ? subjectLine(h2, 'نیمهٔ ۲:') : '<div class="small muted">نیمهٔ ۲: —</div>'}</div>`;
    }
    if (parts.indexOf('w0') !== -1 || parts.indexOf('w1') !== -1) {
      const curPart = schedCurrentRotationPart(), otherPart = schedOtherRotationPart();
      const cur = cr.find(r => schedPartOf(r) === curPart);
      const oth = cr.find(r => schedPartOf(r) === otherPart);
      const first = cur || oth;
      const sub = subsToday[Number(first.id)];
      return `<div class="tt-cell tt-rotation"${editAttrs(first.id)}><span class="badge amber" style="font-size:10px">🔁 چرخش هفته‌ای</span>${cur ? subjectLine(cur) : '<div class="small muted">هفتهٔ جاری: —</div>'}${oth ? `<div class="small muted">هفتهٔ بعد: ${esc(schedSubjectName(oth.subject_id))}</div>` : ''}${sub ? `<span class="badge amber" style="margin-top:3px">🔁 ${esc(schedTeacherName(sub.sub_teacher_id))}</span>` : ''}</div>`;
    }
    const r = cr.find(x => schedPartOf(x) === '') || cr[0];
    const sub = subsToday[Number(r.id)]; const room = r.room || schedName('classes', r.room_id);
    return `<div class="tt-cell"${editAttrs(r.id)}>
          <b>${esc(schedSubjectName(r.subject_id))}</b><span class="small muted">${esc(showTeacher ? schedTeacherName(r.teacher_id) : (r.grade ? r.grade + (r.branch ? ' ' + r.branch : '') : ''))}</span>
          ${room ? `<span class="small" style="color:#6b7280">🏫 ${esc(room)}</span>` : ''}${sub ? `<span class="badge amber" style="margin-top:3px">🔁 ${esc(schedTeacherName(sub.sub_teacher_id))}</span>` : ''}</div>`;
  };
  const periods = schedPeriods();
  const head = pageHead(title, cObj ? [cObj.grade, cObj.branch].filter(Boolean).join(' · ') : (isTeacher ? 'همهٔ برنامه‌های شما' : ''),
    `${isMgr ? `<button class="btn sm sched-top-action" data-act="workdays-edit">📅 روزهای فعال</button><button class="btn sm sched-top-action" data-act="bell-edit">⏱️ تنظیم زنگ‌ها</button>` : ''}
     ${canEdit ? `<button class="btn sm" data-act="schedgen-open">⚙️ تولید خودکار</button>` : ''}`);

  const cohortPicker = isMgr ? `<div class="card tight"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:end">
    <label class="field grow" style="min-width:150px;margin:0"><span>پایه</span><select class="input" data-set="schedGrade">${gradeNames.map(g => `<option value="${esc(g)}" ${g === selectedGrade ? 'selected' : ''}>${esc(g)}</option>`).join('')}${!gradeNames.length ? '<option value="">پایه تعریف نشده</option>' : ''}</select></label>
    <label class="field grow" style="min-width:150px;margin:0"><span>رشته</span><select class="input" data-set="schedBranch"><option value="" ${selectedBranch ? '' : 'selected'}>— بدون رشته —</option>${[...new Set(availableBranches)].filter(Boolean).map(b => `<option value="${esc(b)}" ${b === selectedBranch ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></label>
  </div><div class="small muted" style="margin-top:7px">برنامه برای این پایه و رشته چیده می‌شود؛ محل برگزاری را برای هر زنگ جداگانه انتخاب کنید.</div></div>` : '';
  const homePicker = isTeacher && homeCls.length ? `<div class="card tight"><div class="row between"><b class="small">نمای من</b>
      <select class="input" style="max-width:260px" data-set="homepick"><option value="">تدریس من</option>${homeCls.map(c => `<option value="${esc(c.id)}" ${Number(c.id) === homePick ? 'selected' : ''}>سرپرستی: ${esc(c.name)}</option>`).join('')}</select></div></div>` : '';
  if (isMgr && !selectedGrade) return head + cohortPicker + card(`<div class="muted small">برای چیدن برنامه، ابتدا پایه و رشته را در بخش «کلاس‌ها» تعریف کنید.</div><a class="btn primary" href="#/classes" style="margin-top:8px">تعریف پایه و رشته</a>`);

  const grid = `<div class="card">${displayedDays.length > 2 ? `<div class="small muted tt-swipe" style="margin-bottom:6px">↔️ ${fa(displayedDays.length)} روز — برای دیدن روزهای دیگر جدول را افقی بکشید؛ ستون زنگ ثابت می‌ماند.</div>` : ''}<div class="table-wrap"><div class="timetable" style="grid-template-columns:74px repeat(${displayedDays.length},minmax(112px,1fr))">
    <div class="tt-head tt-corner"></div>${displayedDays.map(d => `<div class="tt-head"><b>${SCHED_DAY_FA[d]}</b></div>`).join('')}
    ${periods.map(p => `<div class="tt-head tt-period"><span class="badge purple">زنگ ${fa(p)}</span>${(schedBellOf(p) && schedBellOf(p).start) ? `<span class="small muted ltr">${esc(schedTime(schedBellOf(p).start) || schedBellOf(p).start)}${schedBellOf(p).end ? ' – ' + esc(schedTime(schedBellOf(p).end) || schedBellOf(p).end) : ''}</span>` : ''}</div>
      ${displayedDays.map(d => { const r = cellOf(d, p); if (r) return r;
      return `<div class="tt-cell tt-empty" ${canEdit ? `role="button" tabindex="0" data-act="sched-slot" data-grade="${esc(cohort.grade)}" data-branch="${esc(cohort.branch)}" data-class-id="${cid}" data-day="${d}" data-period="${p}"` : ''}><span class="small muted">${canEdit ? '+ افزودن' : '—'}</span></div>`;
      }).join('')}`).join('')}
  </div></div>${canEdit ? '<div class="small muted" style="margin-top:10px;line-height:2">💡 روی خانه بزنید تا درس، دبیر و محل برگزاری را مشخص کنید. روزهای غیرفعال از جدول حذف شده‌اند.</div>' : ''}${canEdit ? schedSubsList(rows) : ''}</div>`;
  return head + cohortPicker + homePicker + confBlock + grid + (rows.length || canEdit ? '' : card('<div class="muted small">برنامهٔ هفتگی برای این پایه یا کاربر هنوز ثبت نشده است.</div>'));
}

/* فهرستِ جابه‌جای‌های موقتِ همین کلاس */
function schedSubsList(rows) {
  const ids = new Set(rows.map(r => Number(r.id)));
  const subs = list('substitutions').filter(x => ids.has(Number(x.schedule_id)))
    .sort((a, b) => String(a.date) < String(b.date) ? -1 : 1);
  if (!subs.length) return '';
  return `<div style="margin-top:10px;padding-top:8px;border-top:1px dashed var(--line)">
    <b class="small">🔁 جابه‌جای‌های موقت این کلاس</b>
    <div class="small" style="line-height:2.3;margin-top:4px">${subs.map(x => {
      const r = rows.find(rr => Number(rr.id) === Number(x.schedule_id)) || {};
      return `<div style="margin-bottom:4px">${esc(jdate(x.date))} — ${SCHED_DAY_FA[Number(r.weekday) || 0] || ''} زنگ ${fa(r.bell_order || 0)}، ${esc(schedSubjectName(r.subject_id))} — <b>${esc(schedTeacherName(x.sub_teacher_id))}</b>
        <a data-act="sub-del-route" data-id="${esc(x.id)}" style="color:var(--red);cursor:pointer;font-weight:600">حذف</a></div>`;
    }).join('')}</div></div>`;
}

/* ══════════════ پنجرهٔ زنگ (تعریف/ویرایش) ══════════════ */
function schedTeachers() {
  return sortBy(list('users').filter(u => u.role === 'teacher' && u.active !== false), 'name');
}
function schedSubjects() {
  return sortBy(list('subjects'), 'name');
}
function schedSlotModal(s) {
  s = s || {};
  const day = Number(s.weekday != null ? s.weekday : (s.day || 0));
  const period = Number(s.bell_order != null ? s.bell_order : (s.period || schedPeriods()[0] || 1));
  const grade = String(s.grade || S.schedGrade || '');
  const branch = String(s.branch != null ? s.branch : (S.schedBranch || ''));
  const group = schedGroupFor(grade, branch, false);
  const classId = Number(s.class_id || (group && group.id) || 0);
  const subs = schedSubjects();
  const rooms = schedRooms();
  /* ردیف‌های همین خانه (همهٔ فرمت‌ها) — مبنای فرمت و مقادیر اولیه */
  const cellRows = schedCellRowsOf(day, period, grade, branch, classId);
  const rowOf = (part) => cellRows.find(x => schedPartOf(x) === part) || null;
  const fullRow = rowOf(''), h1Row = rowOf('h1'), h2Row = rowOf('h2'), w0Row = rowOf('w0'), w1Row = rowOf('w1'), idleRow = rowOf('idle');
  const derivedFormat = idleRow ? 'idle' : (h1Row || h2Row) ? 'split' : (w0Row || w1Row) ? 'rotation' : 'full';
  const format = s.format ? String(s.format) : derivedFormat;
  const editing = cellRows.length > 0;
  const cellIds = cellRows.map(x => Number(x.id));
  /* مقدار اولیهٔ یک فیلد: اگر فرم قبلاً مقداری داشته (مثلاً بعد از افزودن دبیرِ تازه) همان، وگرنه DB */
  const initVal = (nm, row, field) => {
    const direct = s[nm];
    if (direct !== undefined && direct !== '') return direct;
    const m = /^(h1_|h2_|w0_|w1_)?(subject|teacher|room_id)$/.exec(nm);
    if (m) {
      const legacy = (m[1] || '') + (m[2] === 'subject' ? 'subject_id' : m[2] === 'teacher' ? 'teacher_id' : 'room_id');
      const legacyVal = s[legacy];
      if (legacyVal !== undefined && legacyVal !== '') return legacyVal;
    }
    if (!row) return '';
    const v = row[field];
    return v == null ? '' : v;
  };
  const atomOf = { h1: [0, 2], h2: [1, 3], w0: [0, 1], w1: [2, 3], '': [0, 1, 2, 3] };
  const teacherOpts = (atoms) => [
    ['', '— بدون دبیر —'],
  ].concat(schedTeachers().map(t => {
    const busy = schedTeacherBusyAt(t.id, day, period, 0, atoms, cellIds);
    return [t.id, (busy ? '🔴 ' : '🟢 ') + (t.name || '') + (busy ? ' — در این ساعت مشغول' : '')];
  }), [['__add_teacher__', '＋ ثبت دبیر تازه…']]);
  const sel = (name, opts, val, required) => `<select class="input" name="${name}"${required ? ' required aria-required="true"' : ''}>${opts.map(o => `<option value="${esc(o[0])}" ${String(o[0]) === String(val == null ? '' : val) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
  /* بلوکِ درس/دبیر/محل برای یک جزء (''=زنگ کامل یا نیمه/هفتهٔ چرخشی) */
  const blockHtml = (part, row, label) => {
    const nm = (x) => (part ? part + '_' : '') + x;
    const atoms = atomOf[part] || [0, 1, 2, 3];
    const legacyRoomOption = row && row.room && !Number(row.room_id) ? 'مکان قبلی: ' + String(row.room) : null;
    return `<div class="small" style="font-weight:700;margin-${part ? '14px 0 0' : '0'} 0 6px">${esc(label)}</div>
    <label class="field"><span>درس</span><div class="row" style="gap:6px">${sel(nm('subject'), [['', '— انتخاب درس —']].concat(subs.map(x => [x.id, x.name]), [['__add_subject__', '＋ تعریف درس تازه…']]), initVal(nm('subject'), row, 'subject_id'), part === '' && format === 'full')}</div></label>
    <label class="field"><span>دبیر</span><div class="row" style="gap:6px">${sel(nm('teacher'), teacherOpts(atoms), initVal(nm('teacher'), row, 'teacher_id'))}</div></label>
    <label class="field"><span>محل برگزاری</span><div class="row" style="gap:6px">${sel(nm('room_id'), [['', legacyRoomOption || '— انتخاب محل —']].concat(rooms.map(r => [r.id, r.name]), [['__add_room__', '＋ افزودن محل تازه…']]), initVal(nm('room_id'), row, 'room_id'))}</div>
      <span class="small muted">از فهرست محل‌های تعریف‌شده انتخاب کنید یا گزینهٔ پایانی را برای افزودن محل تازه بزنید.</span></label>`;
  };
  const subjectLineHint = format === 'split'
    ? '<div class="small" style="margin-top:8px;line-height:2;color:var(--muted)">هر نیمه نصفِ زنگ است؛ هر نیمه درس و دبیرِ خودش را دارد و تداخلِ هر نیمه جدا چک می‌شود (مثلاً دو دبیر می‌توانند دو نیمهٔ یک زنگ را هم‌زمان بردارند).</div>'
    : format === 'rotation'
      ? '<div class="small" style="margin-top:8px;line-height:2;color:var(--muted)">هفتهٔ زوج یکی از درس‌ها و هفتهٔ فرد درسِ دیگر را می‌بینید؛ برنامهٔ همهٔ دستگاه‌ها هر شنبهٔ تقویمی خودکار عوض می‌شود.</div>'
      : format === 'idle'
        ? '<div class="small" style="margin-top:8px;line-height:2;color:var(--muted)">این خانه «بیکار» علامت می‌خورد؛ در آن درسی ثبت نمی‌شود و همهٔ نقش‌ها آن را «بیکار» می‌بینند (تا فرمت دوباره عوض شود).</div>'
        : '<div class="small muted" style="margin-top:8px;line-height:2">🟢 دبیر آزاد · 🔴 دبیر مشغول در همان ساعت — ثبت زنگِ دارای تداخل ممکن نیست.</div>';
  let blocksHtml = '';
  if (format === 'full') blocksHtml = blockHtml('', fullRow, 'زنگ');
  else if (format === 'split') blocksHtml = blockHtml('h1', h1Row, 'نیمهٔ ۱ زنگ') + blockHtml('h2', h2Row, 'نیمهٔ ۲ زنگ');
  else if (format === 'rotation') blocksHtml = blockHtml('w0', w0Row, 'هفتهٔ زوج') + blockHtml('w1', w1Row, 'هفتهٔ فرد');
  /* جابه‌جای موقت فقط برای زنگ کامل */
  let subBlock = '';
  if (editing && format === 'full' && fullRow) {
    const exSub = schedSubs(fullRow.id)[0];
    const teachersSub = schedTeachers().map(t => [t.id, t.name]);
    subBlock = `<div style="margin-top:14px;padding-top:10px;border-top:1px dashed var(--line)"><b class="small">🔁 جابه‌جای موقت</b>
      <div class="small muted" style="margin:4px 0 8px">اگر دبیر در روز خاصی غایب است، برای همان تاریخ دبیر جایگزین تعیین کنید.</div>
      ${exSub ? `<div class="small" style="margin-bottom:8px">جابه‌جای فعلی: <b>${esc(schedTeacherName(exSub.sub_teacher_id))}</b> در ${esc(jdate(exSub.date))}</div>` : ''}
      <div class="row"><label class="field grow"><span>تاریخ شمسی</span>${jalaliDateControl('sub_date', exSub ? String(exSub.date || '').slice(0, 10) : '', { className: 'grow' })}</label>
        <label class="field grow"><span>دبیر جایگزین</span>${sel('sub_teacher', [['', '— انتخاب دبیر —']].concat(teachersSub), exSub ? exSub.sub_teacher_id : '')}</label></div>
      <div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn sm" data-act="sub-save" data-id="${esc(fullRow.id)}">ثبت جابه‌جای</button>
        ${exSub ? `<button type="button" class="btn ghost sm" data-act="sub-del" data-id="${esc(fullRow.id)}">حذف جابه‌جای</button>` : ''}</div></div>`;
  }
  const days = schedWorkDays();
  const shownDays = days.length ? days : [0, 1, 2, 3, 4, 5];
  S.modalTitle = editing ? 'ویرایش زنگ' : ('افزودن درس — ' + SCHED_DAY_FA[day] + ' زنگ ' + fa(period));
  modal(`<form data-form="slot">
    <input type="hidden" name="id" value="${esc(fullRow ? fullRow.id : '')}"><input type="hidden" name="class_id" value="${esc(classId)}">
    <input type="hidden" name="grade" value="${esc(grade)}"><input type="hidden" name="branch" value="${esc(branch)}"><input type="hidden" name="legacy_room" value="${esc(fullRow && fullRow.room || '')}">
    <div class="small muted" style="margin-bottom:7px">پایه و رشته: <b>${esc(grade + (branch ? ' · ' + branch : ''))}</b></div>
    <div class="row"><label class="field grow"><span>روز فعال مدرسه</span>${sel('day', shownDays.map(d => [d, SCHED_DAY_FA[d]]), day)}</label>
      <label class="field grow"><span>زنگ</span>${sel('period', schedPeriods().map(p => [p, schedBellLabel(p)]), period)}</label></div>
    <label class="field"><span>فرمت این زنگ</span>${sel('format', [['full', 'زنگ کامل'], ['split', 'تک‌زنگ (زنگ نصف می‌شود و دو درس در آن است)'], ['rotation', 'چرخش هفته‌ای (هفته در میان بین دو درس)'], ['idle', 'بیکار (هیچ درسی در این زنگ نیست)']], format)}</label>
    ${blocksHtml}
    ${subjectLineHint}
    <button class="btn primary block" style="margin-top:10px">ذخیرهٔ زنگ</button>
    ${editing ? '<button type="button" class="btn danger block" style="margin-top:8px" data-act="slot-del" data-id="' + esc((fullRow || (cellRows[0])).id) + '">حذف این زنگ</button>' : ''}${subBlock}
  </form>`, { preserveScroll: true });
}

/* وضعیتِ فعلیِ فرم (برای اینکه با تغییر روز/زنگ/فرمت، مقادیر حفظ و فهرست دبیران تازه شود) */
function schedSlotState(form) {
  const f = form.elements;
  const st = {
    id: Number(f.id.value) || 0,
    class_id: Number(f.class_id.value) || 0,
    grade: String(f.grade.value || ''), branch: String(f.branch.value || ''),
    legacy_room: String(f.legacy_room.value || ''),
    weekday: Number(f.day.value),
    bell_order: Number(f.period.value),
    format: String(f.format ? f.format.value : 'full'),
  };
  /* همهٔ فیلدهای بلوک‌ها (subject/teacher/room_id و h1_/h2_/w0_/w1_) همان‌طور که در فرم‌اند */
  const skip = { id: 1, class_id: 1, grade: 1, branch: 1, legacy_room: 1, day: 1, period: 1, format: 1, sub_date: 1, sub_teacher: 1 };
  for (let i = 0; i < f.length; i++) {
    const el = f[i];
    const n = el.name;
    if (!n || skip[n]) continue;
    st[n] = el.value;
  }
  /* برای سازگاری برنامهٔ «افزودن درس تازه» (app.js pending.subject_id) */
  if (st.subject !== undefined) st.subject_id = st.subject;
  if (st.teacher !== undefined) st.teacher_id = st.teacher;
  return st;
}

/* ══════════════ تولید خودکار (همان الگوریتم p2) ══════════════ */
function schedGenerate(plan) {
  plan = plan || {};
  const classes = plan.classes || [];
  const subjects = plan.subjects || [];
  const teachers = plan.teachers || [];
  const existing = plan.existing || [];
  const days = (plan.days && plan.days.length) ? plan.days.slice() : [0, 1, 2, 3, 4, 5];
  const PPD = plan.periodsPerDay || 6;

  const subjMatch = (sub, cls) => {
    if (sub.grade && cls.grade && sub.grade !== cls.grade) return false;
    if (sub.branch && cls.branch && sub.branch !== cls.branch) return false;
    return true;
  };
  const specOf = {};
  subjects.forEach(s => {
    specOf[s.id] = teachers.filter(t => Number(t.subject_id) === Number(s.id))
      .map(t => t.id).sort((a, b) => a - b);
  });
  const load = {};
  teachers.forEach(t => { load[t.id] = 0; });
  existing.forEach(r => { if (r.teacher_id != null) load[r.teacher_id] = (load[r.teacher_id] || 0) + 1; });

  const classBusy = {};
  const teacherBusy = {};
  existing.forEach(r => {
    classBusy[r.class_id + '|' + r.day + '|' + r.period] = 1;
    if (r.teacher_id != null) teacherBusy[r.teacher_id + '|' + r.day + '|' + r.period] = 1;
  });

  const covered = {};
  existing.forEach(r => {
    if (r.subject_id == null) return;
    const k = r.class_id + '|' + r.subject_id;
    covered[k] = (covered[k] || 0) + 1;
  });

  const demands = [];
  classes.forEach(cls => {
    subjects.forEach(sub => {
      if (!subjMatch(sub, cls)) return;
      let h = Math.max(0, Math.floor(Number(sub.weekly_hours) || 0));
      h = Math.max(0, h - (covered[cls.id + '|' + sub.id] || 0));
      for (let i = 0; i < h; i++) demands.push({ class_id: cls.id, subject_id: sub.id });
    });
  });
  demands.sort((a, b) => {
    const sa = (specOf[a.subject_id] || []).length ? 0 : 1;
    const sb = (specOf[b.subject_id] || []).length ? 0 : 1;
    if (sa !== sb) return sa - sb;
    const hoursOf = id => { const s = subjects.find(x => Number(x.id) === Number(id)); return Number(s && s.weekly_hours) || 0; };
    const ha = hoursOf(a.subject_id), hb = hoursOf(b.subject_id);
    if (ha !== hb) return hb - ha;
    if (a.class_id !== b.class_id) return a.class_id - b.class_id;
    return a.subject_id - b.subject_id;
  });

  const pickTeacher = subId => {
    const cands = (specOf[subId] || []).slice().sort((a, b) => ((load[a] || 0) - (load[b] || 0)) || (a - b));
    return cands.length ? cands[0] : null;
  };
  const classSubjDays = {};
  existing.forEach(r => {
    if (r.subject_id == null) return;
    const k = r.class_id + '|' + r.subject_id;
    (classSubjDays[k] = classSubjDays[k] || {})[r.day] = 1;
  });
  const slotFree = (classId, teacherId, d, p) => {
    if (classBusy[classId + '|' + d + '|' + p]) return false;
    if (teacherId != null && teacherBusy[teacherId + '|' + d + '|' + p]) return false;
    return true;
  };
  const findSlot = (classId, teacherId, subId) => {
    const used = classSubjDays[classId + '|' + subId] || {};
    for (let pass = 0; pass < 2; pass++) {
      for (let di = 0; di < days.length; di++) {
        const d = days[di];
        if (pass === 0 && used[d]) continue;
        for (let p = 1; p <= PPD; p++) if (slotFree(classId, teacherId, d, p)) return { day: d, period: p };
      }
    }
    return null;
  };

  const placements = [];
  const unplaced = [];
  let noSpecialist = 0;

  const commit = pl => {
    placements.push(pl);
    classBusy[pl.class_id + '|' + pl.day + '|' + pl.period] = 1;
    if (pl.teacher_id != null) {
      teacherBusy[pl.teacher_id + '|' + pl.day + '|' + pl.period] = 1;
      load[pl.teacher_id] = (load[pl.teacher_id] || 0) + 1;
    }
    const k = pl.class_id + '|' + pl.subject_id;
    (classSubjDays[k] = classSubjDays[k] || {})[pl.day] = 1;
  };
  const uncommit = pl => {
    const i = placements.indexOf(pl);
    if (i >= 0) placements.splice(i, 1);
    delete classBusy[pl.class_id + '|' + pl.day + '|' + pl.period];
    if (pl.teacher_id != null) {
      delete teacherBusy[pl.teacher_id + '|' + pl.day + '|' + pl.period];
      load[pl.teacher_id] = Math.max(0, (load[pl.teacher_id] || 1) - 1);
    }
  };
  const displace = (classId, teacherId, subId) => {
    for (const victim of placements.slice()) {
      if (victim.class_id !== classId) continue;
      uncommit(victim);
      const alt = findSlot(victim.class_id, victim.teacher_id, victim.subject_id);
      if (alt && (alt.day !== victim.day || alt.period !== victim.period)) {
        const mine = findSlot(classId, teacherId, subId);
        if (mine) {
          victim.day = alt.day; victim.period = alt.period;
          commit(victim);
          return mine;
        }
      }
      commit(victim);
    }
    return null;
  };

  demands.forEach(dm => {
    const tid = pickTeacher(dm.subject_id);
    if (tid == null) noSpecialist++;
    let slot = findSlot(dm.class_id, tid, dm.subject_id);
    if (!slot) slot = displace(dm.class_id, tid, dm.subject_id);
    if (slot) commit({ class_id: dm.class_id, subject_id: dm.subject_id, teacher_id: tid, day: slot.day, period: slot.period });
    else unplaced.push({ class_id: dm.class_id, subject_id: dm.subject_id, teacher_id: tid, reason: tid == null ? 'جایِ خالی در برنامه نیست' : 'جایِ خالیِ مشترک با برنامهٔ دبیر نیست' });
  });

  return { placements, unplaced, stats: { demands: demands.length, placed: placements.length, unplaced: unplaced.length, noSpecialist } };
}

/* پوششِ داده‌های همین مدرسه + پیش‌نمایش */
function schedgenPlan() {
  const periods = schedPeriods();
  const subjectName = id => (byId('subjects', id) || {}).name || '';
  const cohortMap = new Map();
  list('classes').filter(c => c.kind !== 'room' && c.grade).forEach(c => {
    const key = String(c.grade).trim() + '|' + String(c.branch || '').trim();
    if (!cohortMap.has(key)) cohortMap.set(key, { id: c.id, grade: String(c.grade).trim(), branch: String(c.branch || '').trim() });
  });
  const cohortId = (grade, branch, fallback) => {
    const match = [...cohortMap.values()].find(c => String(c.grade) === String(grade || '').trim() && String(c.branch) === String(branch || '').trim());
    return match ? Number(match.id) : Number(fallback);
  };
  return {
    classes: [...cohortMap.values()],
    subjects: list('subjects').map(s => ({ id: s.id, grade: s.grade || '', branch: s.branch || '', weekly_hours: s.weekly_hours })),
    teachers: list('users')
      .filter(u => u.role === 'teacher' && u.active !== false)
      .map(t => {
        /* تخصص دبیر با نام درسش شناخته می‌شود */
        const subj = list('subjects').find(s => String(s.name || '') === String(t.subject || ''));
        return { id: t.id, subject_id: subj ? subj.id : null, subject_name: subjectName(subj ? subj.id : null) };
      }),
    existing: list('schedule').map(r => ({ class_id: cohortId(r.grade, r.branch, r.class_id), teacher_id: r.teacher_id, subject_id: r.subject_id, day: Number(r.weekday), period: Number(r.bell_order) })),
    days: schedWorkDays().length ? schedWorkDays() : SCHED_DAY_FA.map((_, i) => i),
    periodsPerDay: periods.length || 6,
  };
}
function schedgenPreview() {
  const plan = schedgenPlan();
  const res = schedGenerate(plan);
  S.schedgen = { res };
  const byClass = {};
  res.placements.forEach(p => { (byClass[p.class_id] = byClass[p.class_id] || { n: 0, un: [] }).n++; });
  res.unplaced.forEach(p => { (byClass[p.class_id] = byClass[p.class_id] || { n: 0, un: [] }).un.push(p); });
  const ids = Object.keys(byClass).map(Number).sort((a, b) => a - b);
  const body = `<div class="small muted" style="margin-bottom:10px">
      تقاضا: ${fa(res.stats.demands)} زنگ · قابلِ ثبت: ${fa(res.stats.placed)} · تعیین‌نشده: ${fa(res.stats.unplaced)}
      ${res.stats.noSpecialist ? ' · بدونِ دبیرِ متخصص: ' + fa(res.stats.noSpecialist) + ' (با «بدون دبیر» ثبت می‌شود)' : ''}
      <br>ثبت فقط در خانه‌های خالی انجام می‌شود؛ برنامهٔ فعلی دست‌نخورده می‌ماند.</div>
    ${ids.length ? `<div style="display:grid;gap:8px;max-height:50vh;overflow:auto">${ids.map(cid => {
      const b = byClass[cid];
      const c = byId('classes', cid) || {};
      return `<div style="border:1px solid var(--line);border-radius:8px;padding:8px 10px">
        <div class="row" style="gap:8px"><b>${esc(c.name || ('کلاس ' + cid))}</b>
          <span class="badge green">${fa(b.n)} زنگ</span>
          ${b.un.length ? `<span class="badge red">${fa(b.un.length)} تعیین‌نشده</span>` : ''}</div>
        ${b.un.length ? `<div class="small" style="margin-top:6px;line-height:2">${b.un.map(u => '<div>⚠️ ' + esc(schedSubjectName(u.subject_id)) + ' — ' + esc(u.reason) + '</div>').join('')}</div>` : ''}
      </div>`;
    }).join('')}</div>` : '<div class="small muted">تقاضایی نیست (درسِ هم‌خوانی با کلاس‌ها پیدا نشد — برای هر درس «ساعت در هفته» را در بخش درس‌ها تعیین کنید).</div>'}
    <button class="btn primary block" style="margin-top:12px" data-act="schedgen-apply">همین برنامه ثبت شود</button>`;
  S.modalTitle = '⚙️ پیش‌نمایش تولید خودکار';
  modal(body);
}
function schedgenApply() {
  const g = S.schedgen;
  if (!g || !g.res) return toast('پیش‌نمایشی نیست', 'err');
  let n = 0, skip = 0;
  for (const p of g.res.placements) {
    if (schedClassBusyAt(p.class_id, p.day, p.period, 0)) { skip++; continue; }
    if (p.teacher_id != null && schedTeacherBusyAt(p.teacher_id, p.day, p.period, 0)) { skip++; continue; }
    const cohort = byId('classes', p.class_id) || {};
    putLocal('schedule', {
      class_id: p.class_id, grade: String(cohort.grade || ''), branch: String(cohort.branch || ''),
      subject_id: p.subject_id, teacher_id: p.teacher_id, room_id: null, room: '',
      weekday: p.day, bell_order: p.period, school_id: 1,
    });
    n++;
  }
  S.schedgen = null;
  closeModal(); saveCache(); render();
  flushQueue().catch(() => {});
  toast(fa(n) + ' زنگ ثبت شد' + (skip ? ' (' + fa(skip) + ' خانه پرشده بود و رد شد)' : '')
    + (g.res.unplaced.length ? '؛ ' + fa(g.res.unplaced.length) + ' زنگ تعیین‌نشده ماند' : ''), 'ok');
}

/* نام‌های کوتاهِ ردیف‌های تفریح، مستقل از شمارهٔ زنگ‌ها. */
function schedOrdinal(n) {
  const ordinals = ['اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم', 'هفتم', 'هشتم', 'نهم', 'دهم'];
  return ordinals[n - 1] || fa(n);
}

/* ══════════════ تنظیم زنگ‌ها ══════════════ */
function schedBellModal() {
  /* ردیف ۱۶۶: مدرسهٔ چرخشی ⇒ زنگ‌های شیفت این هفته؛ زنگ‌های قرضی (بدون برچسب) ردیف تازه می‌شوند */
  S.bellShift = schedWeekShift();
  const own = b => String(b.shift || '') === (S.bellShift || '');
  const bells = schedBellRows().sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  const draft = bells.length ? bells.map(b => ({ id: own(b) ? b.id : 0, order: Number(b.order || 0), start: b.start || '', end: b.end || '', type: b.type || 'lesson', label: b.label || '' }))
    : [
      { id: 0, order: 1, start: '', end: '', type: 'lesson', label: 'زنگ ۱ (درس)' },
      { id: 0, order: 1.5, start: '', end: '', type: 'break', label: 'تفریح اول' },
      { id: 0, order: 2, start: '', end: '', type: 'lesson', label: 'زنگ ۲ (درس)' },
      { id: 0, order: 2.5, start: '', end: '', type: 'break', label: 'تفریح دوم' },
      { id: 0, order: 3, start: '', end: '', type: 'lesson', label: 'زنگ ۳ (درس)' },
      { id: 0, order: 3.5, start: '', end: '', type: 'break', label: 'تفریح سوم' },
      { id: 0, order: 4, start: '', end: '', type: 'lesson', label: 'زنگ ۴ (درس)' },
    ];
  S.bellDraft = draft;
  schedBellModalHtml();
}
function schedBellCaptureDraft(form) {
  const d = S.bellDraft || [];
  if (!form || !form.elements) return d;
  d.forEach((b, i) => {
    const start = form.elements['s_' + i];
    const end = form.elements['e_' + i];
    const type = form.elements['t_' + i];
    if (start) b.start = String(start.value || '').trim();
    if (end) b.end = String(end.value || '').trim();
    if (type) b.type = type.value === 'break' ? 'break' : 'lesson';
  });
  return d;
}
function schedBellModalHtml() {
  const d = S.bellDraft || [];
  S.modalTitle = '⏱️ تنظیم زنگ‌ها' + (S.bellShift ? ' — شیفت ' + S.bellShift + ' (این هفته)' : '');
  let lessonNumber = 0, breakNumber = 0;
  modal(`<form data-form="bells">
    ${S.bellShift ? `<div class="small" style="margin-bottom:8px;line-height:1.9">شیفت مدرسه چرخشی است؛ این فرم زنگ‌های شیفت «${esc(S.bellShift)}» را ذخیره می‌کند. زنگ‌های شیفت دیگر و شیفت هفتهٔ اول در برنامهٔ مدرسه (برنامهٔ هفتگی ← زنگ‌ها) تنظیم می‌شوند.</div>` : ''}
    <div class="small muted" style="margin-bottom:10px;line-height:1.9">برای هر ردیف زمان شروع و پایان را وارد کنید. نوع «درس» به‌صورت زنگ در جدول می‌آید؛ «تفریح» فاصلهٔ بین زنگ‌هاست و خانهٔ درسی ایجاد نمی‌کند. ترتیب ردیف‌ها از بالا به پایین است.</div>
    ${d.map((b, i) => {
      if (b.type === 'break') breakNumber++; else lessonNumber++;
      const rowLabel = b.type === 'break' ? 'تفریح ' + schedOrdinal(breakNumber) : 'زنگ ' + fa(lessonNumber) + ' (درس)';
      return `<div class="card tight" style="margin-bottom:8px;padding:8px 10px">
      <div class="row between" style="margin-bottom:6px"><b class="small">${rowLabel}</b>
        <button type="button" class="btn ghost sm" data-act="bell-del" data-i="${i}" title="حذف این ردیف" style="color:var(--red)">حذف</button></div>
      <div class="row" style="gap:8px;align-items:end;flex-wrap:wrap">
        <label class="field grow" style="min-width:110px"><span>شروع</span><input class="input ltr clock-24h" type="text" data-clock-24h name="s_${i}" inputmode="numeric" maxlength="5" placeholder="۰۷:۴۵" autocomplete="off" value="${esc(schedTime(b.start))}" required></label>
        <label class="field grow" style="min-width:110px"><span>پایان</span><input class="input ltr clock-24h" type="text" data-clock-24h name="e_${i}" inputmode="numeric" maxlength="5" placeholder="۰۸:۳۰" autocomplete="off" value="${esc(schedTime(b.end))}" required></label>
        <label class="field grow" style="min-width:110px"><span>این ردیف</span><select class="input" name="t_${i}">
          <option value="lesson" ${b.type !== 'break' ? 'selected' : ''}>زنگ درس</option>
          <option value="break" ${b.type === 'break' ? 'selected' : ''}>زنگ تفریح</option></select></label>
      </div></div>`;
    }).join('')}
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
      <button type="button" class="btn sm ghost" data-act="bell-add">+ افزودن زنگ</button>
      <button class="btn sm primary" style="flex:1;min-width:150px">ذخیرهٔ ساعت‌ها</button>
    </div>
  </form>`, { preserveScroll: true });
}
/* ساعت‌ها ممکن است با ارقام فارسی ذخیره شده باشند؛ input time فقط لاتین می‌پذیرد */
function schedTime(v) {
  const s = norm(String(v || '')).replace(/\s/g, '');
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return '';
  return String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}
function schedSaveBells(f) {
  const d = S.bellDraft || [];
  if (!d.length) return toast('دست‌کم یک زنگ تعریف کنید', 'err');
  let previousEnd = -1;
  for (let i = 0; i < d.length; i++) {
    const start = schedTime(f['s_' + i] && f['s_' + i].value);
    const end = schedTime(f['e_' + i] && f['e_' + i].value);
    if (!start || !end) return toast('زمان شروع و پایان ردیف ' + fa(i + 1) + ' را وارد کنید', 'err');
    const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    if (mins(start) >= mins(end)) return toast('پایان هر زنگ باید بعد از شروع آن باشد', 'err');
    if (mins(start) < previousEnd) return toast('ساعت ردیف‌ها باید به‌ترتیب باشند و با هم هم‌پوشانی نداشته باشند', 'err');
    previousEnd = mins(end);
  }
  if (!d.some((_, i) => f['t_' + i].value !== 'break')) return toast('دست‌کم یک زنگ درسی لازم است', 'err');
  let lessonOrder = 0, breakOrder = 0;
  d.forEach((b, i) => {
    const start = schedTime(f['s_' + i].value);
    const end = schedTime(f['e_' + i].value);
    const type = f['t_' + i].value === 'break' ? 'break' : 'lesson';
    if (type === 'lesson') { lessonOrder += 1; breakOrder = 0; }
    else breakOrder += 1;
    const row = {
      order: type === 'lesson' ? lessonOrder : (lessonOrder + breakOrder / (breakOrder + 1)),
      start, end, type,
      label: type === 'break' ? 'تفریح ' + schedOrdinal(breakOrder) : ('زنگ ' + fa(lessonOrder) + ' (درس)'),
      school_id: 1,
      shift: S.bellShift || '',
    };
    const id = Number(b.id) || 0;
    if (id) putLocal('bell_schedules', Object.assign({}, byId('bell_schedules', id) || {}, row, { id }));
    else b.id = putLocal('bell_schedules', row).id;
  });
  /* زنگ‌هایی که در فرم حذف شده‌اند؛ شناسه‌های آفلاینِ منفی هم حفظ/حذف شوند. */
  const keep = new Set(d.map(x => Number(x.id)).filter(Boolean));
  list('bell_schedules').filter(b => !keep.has(Number(b.id)) && (!S.bellShift || String(b.shift || '') === S.bellShift))
    .forEach(b => removeLocal('bell_schedules', b.id));
  S.bellDraft = null; S.bellShift = null;
  closeModal(); saveCache(); render();
  flushQueue().catch(() => {});
  toast('زنگ‌ها ذخیره شد', 'ok');
}

/* ══════════════ کنش‌ها ══════════════ */
function schedSlotSave(f) {
  const format = String(f.format ? f.format.value : 'full');
  if (['full', 'split', 'rotation', 'idle'].indexOf(format) === -1) return toast('فرمت زنگ نامعتبر است', 'err');
  const grade = String(f.grade.value || '').trim(), branch = String(f.branch.value || '').trim();
  const classId = Number((schedGroupFor(grade, branch, true) || {}).id) || Number(f.class_id.value) || 0;
  const day = Number(f.day.value), period = Number(f.period.value);
  if (!grade) return toast('پایه را انتخاب کنید', 'err');
  if (!schedWorkDays().includes(day)) return toast('این روز در روزهای فعال مدرسه نیست', 'err');
  const cellRows = schedCellRowsOf(day, period, grade, branch, classId);
  const cellIds = cellRows.map(x => Number(x.id));
  const atomsOf = { '': [0, 1, 2, 3], h1: [0, 2], h2: [1, 3], w0: [0, 1], w1: [2, 3], idle: [] };
  const num = (el) => (el && el.value !== '' && el.value != null) ? (Number(el.value) || null) : null;
  const blocks = {};
  const legacyRoom = String((f.legacy_room && f.legacy_room.value) || '');
  if (format === 'full') {
    blocks[''] = { subjectId: num(f.subject), teacherId: num(f.teacher), roomId: num(f.room_id), legacyRoom };
  } else if (format === 'split') {
    blocks.h1 = { subjectId: num(f.h1_subject), teacherId: num(f.h1_teacher), roomId: num(f.h1_room_id), legacyRoom: '' };
    blocks.h2 = { subjectId: num(f.h2_subject), teacherId: num(f.h2_teacher), roomId: num(f.h2_room_id), legacyRoom: '' };
  } else if (format === 'rotation') {
    blocks.w0 = { subjectId: num(f.w0_subject), teacherId: num(f.w0_teacher), roomId: num(f.w0_room_id), legacyRoom: '' };
    blocks.w1 = { subjectId: num(f.w1_subject), teacherId: num(f.w1_teacher), roomId: num(f.w1_room_id), legacyRoom: '' };
  } else if (format === 'idle') {
    blocks.idle = { subjectId: null, teacherId: null, roomId: null, legacyRoom: '' };
  }
  /* درس هر بلوک اجباری است (به‌جز بیکار) */
  const msgFor = { '': 'درس را انتخاب کنید', h1: 'درسِ نیمهٔ اول را انتخاب کنید', h2: 'درسِ نیمهٔ دوم را انتخاب کنید', w0: 'درسِ هفتهٔ زوج را انتخاب کنید', w1: 'درسِ هفتهٔ فرد را انتخاب کنید' };
  for (const part of Object.keys(blocks)) {
    if (part === 'idle') continue;
    if (!blocks[part].subjectId) return toast(msgFor[part], 'err');
  }
  /* تداخل ساعت — اتم‌های خودِ بلوک؛ ردیف‌های همین خانه تداخل نیستند */
  for (const part of Object.keys(blocks)) {
    const b = blocks[part];
    const atoms = atomsOf[part] || [0, 1, 2, 3];
    if (b.teacherId) {
      const busy = schedTeacherBusyAt(b.teacherId, day, period, 0, atoms, cellIds);
      if (busy) return toast('تداخل ساعت: این دبیر ' + SCHED_DAY_FA[day] + ' زنگ ' + fa(period) + ' برنامهٔ دیگری دارد', 'err');
    }
    if (b.roomId) {
      const roomBusy = schedRoomBusyAt(b.roomId, day, period, 0, atoms, cellIds);
      if (roomBusy) return toast('این محل در آن روز و زنگ رزرو شده است', 'err');
    }
  }
  /* ردیف‌های خانه که با فرمت جدید ناسازگارند حذف می‌شوند؛ جابه‌جای‌های متصل هم حذف می‌شوند */
  const keepParts = Object.keys(blocks);
  cellRows.forEach(x => {
    if (keepParts.indexOf(schedPartOf(x)) === -1) {
      schedSubs(x.id).forEach(su => removeLocal('substitutions', su.id));
      removeLocal('schedule', x.id);
    }
  });
  for (const part of keepParts) {
    const b = blocks[part];
    const prev = cellRows.find(x => schedPartOf(x) === part);
    if (part === 'idle') {
      const row = { class_id: classId, grade, branch, subject_id: null, teacher_id: null, room_id: null, room: '', weekday: day, bell_order: period, part: 'idle', school_id: 1 };
      if (prev) putLocal('schedule', Object.assign({}, prev, row, { id: prev.id })); else putLocal('schedule', row);
      continue;
    }
    const roomName = (byId('classes', b.roomId) || {}).name || String(b.legacyRoom || '');
    const row = { class_id: classId, grade, branch, subject_id: b.subjectId, teacher_id: b.teacherId,
      room_id: b.roomId, room: roomName, weekday: day, bell_order: period, part, school_id: 1 };
    if (prev) putLocal('schedule', Object.assign({}, prev, row, { id: prev.id }));
    else putLocal('schedule', row);
  }
  closeModal(); saveCache(); render(); flushQueue().catch(() => {}); toast('برنامه ذخیره شد', 'ok');
}
function schedPendingState(el) {
  const form = el && el.closest('form[data-form="slot"]');
  if (!form) return null;
  const state = schedSlotState(form);
  if (el && el.name) state.__field = el.name; /* فیلدی که دکمهٔ «＋ تازه…» روی آن بود */
  return state;
}
function schedResumePending(field, value) {
  const state = S.schedPendingSlot;
  if (!state) return;
  S.schedPendingSlot = null;
  state[state.__field || field] = value;
  delete state.__field;
  schedSlotModal(state);
}
function schedInlineTeacherForm() {
  S.modalTitle = 'دبیر جدید';
  modal(`<form data-form="sched-teacher"><div class="small muted" style="margin-bottom:8px">حساب دبیر با نقش «دبیر» ساخته می‌شود؛ شمارهٔ همراه، کد ملی و اطلاعات دیگر را بعداً در بخش کاربران تکمیل کنید.</div>
    <label class="field"><span>نام و نام خانوادگی</span><input class="input" name="name" required placeholder="نام دبیر"></label><button class="btn primary block">ثبت دبیر</button></form>`);
}
function schedInlineRoomForm() {
  S.modalTitle = 'محل برگزاری جدید';
  modal(`<form data-form="sched-room"><div class="small muted" style="margin-bottom:8px">این محل در فهرست کلاس‌ها/محل‌ها نیز ذخیره می‌شود.</div>
    <label class="field"><span>نام محل</span><input class="input" name="name" required placeholder="مثلاً کلاس ۱۰۱ یا کارگاه الکترونیک"></label><button class="btn primary block">ثبت محل</button></form>`);
}
function schedWorkdaysModal() {
  const active = new Set(schedWorkDays());
  S.modalTitle = '📅 روزهای فعال مدرسه';
  modal(`<form data-form="workdays"><div class="small muted" style="margin-bottom:10px;line-height:1.8">روزهایی را که مدرسه در آن‌ها برنامه دارد علامت بزنید. فقط همین روزها در جدول و پیشنهادهای چیدمان نمایش داده می‌شوند.</div>
    <div class="row" style="gap:8px;flex-wrap:wrap">${SCHED_DAY_FA.map((d, i) => `<label class="btn" style="display:flex;gap:7px;align-items:center;cursor:pointer"><input type="checkbox" name="day_${i}" value="${i}" ${active.has(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
    <button class="btn primary block" style="margin-top:12px">ذخیرهٔ روزهای فعال</button></form>`);
}
function schedSaveWorkdays(f) {
  const days = SCHED_DAY_FA.map((_, i) => i).filter(i => !!(f['day_' + i] && f['day_' + i].checked));
  if (!days.length) return toast('دست‌کم یک روز فعال انتخاب کنید', 'err');
  const old = byId('schools', 1) || { id: 1, school_id: 1 };
  putLocal('schools', Object.assign({}, old, { id: 1, workdays: days }));
  closeModal(); saveCache(); render(); flushQueue().catch(() => {}); toast('روزهای فعال مدرسه ذخیره شد', 'ok');
}

const SCHED_ACTIONS = {
  /* باز کردن پنجرهٔ یک خانه */
  'sched-slot': (el) => {
    const id = Number(el.getAttribute('data-id')) || 0;
    const row = id ? byId('schedule', id) : null;
    schedSlotModal(row || {
      class_id: Number(el.getAttribute('data-class-id')) || 0,
      grade: String(el.getAttribute('data-grade') || S.schedGrade || ''),
      branch: el.getAttribute('data-branch') == null ? String(S.schedBranch || '') : String(el.getAttribute('data-branch')),
      weekday: Number(el.getAttribute('data-day')),
      bell_order: Number(el.getAttribute('data-period')),
    });
  },
  'slot-del': (el) => {
    const id = Number(el.getAttribute('data-id'));
    const r = byId('schedule', id);
    if (!r) return toast('این زنگ پیدا نشد', 'err');
    const cell = schedCellRowsOf(r.weekday, r.bell_order, r.grade || '', r.branch || '', r.class_id);
    const label = cell.length ? schedSubjectName((cell.find(x => schedPartOf(x) === '') || cell[0]).subject_id) : schedSubjectName(r.subject_id);
    if (!confirm('همهٔ ردیف‌های این خانه در ' + SCHED_DAY_FA[Number(r.weekday)] + ' زنگ ' + fa(r.bell_order) + (label ? ' («' + label + '»)' : '') + ' حذف شود؟')) return;
    cell.forEach(x => { schedSubs(x.id).forEach(su => removeLocal('substitutions', su.id)); removeLocal('schedule', x.id); });
    closeModal(); saveCache(); render();
    flushQueue().catch(() => {});
    toast('زنگ حذف شد', 'ok');
  },
  'sched-conf-sug': (el) => {
    const id = el.getAttribute('data-box');
    const box = document.getElementById(id);
    if (!box) return;
    box.style.display = box.style.display === 'none' ? 'flex' : 'none';
  },
  'sched-conf-move': (el) => {
    const id = Number(el.getAttribute('data-id'));
    const day = Number(el.getAttribute('data-day'));
    const period = Number(el.getAttribute('data-period'));
    const r = byId('schedule', id);
    if (!r) { render(); return; }
    if (!schedWorkDays().includes(day)) return toast('روز انتخاب‌شده در روزهای فعال مدرسه نیست', 'err');
    const moveAtoms = schedRowAtoms(r);
    const cellIds = list('schedule').filter(x => Number(x.weekday) === Number(r.weekday) && Number(x.bell_order) === Number(r.bell_order) && Number(x.class_id) === Number(r.class_id)).map(x => Number(x.id));
    if (schedClassBusyAt(r.class_id, day, period, id, moveAtoms, cellIds)) return toast('این گروه در آن روز و زنگ برنامهٔ دیگری دارد', 'err');
    if (r.teacher_id && schedTeacherBusyAt(r.teacher_id, day, period, id, moveAtoms, cellIds)) return toast('این دبیر در آن ساعت مشغول است', 'err');
    putLocal('schedule', Object.assign({}, r, { weekday: day, bell_order: period }));
    saveCache(); render();
    flushQueue().catch(() => {});
    toast('زنگ جابه‌جا شد: ' + SCHED_DAY_FA[day] + ' زنگ ' + fa(period), 'ok');
  },
  'sub-save': (el) => {
    const id = Number(el.getAttribute('data-id'));
    const slot = byId('schedule', id);
    if (!slot) return toast('اول زنگ را ذخیره کنید', 'err');
    const form = el.closest('form');
    const dateInput = form.querySelector('[data-jalali-date="sub_date"]');
    const date = String((form.elements.sub_date.value || '')).slice(0, 10);
    const tid = Number(form.elements.sub_teacher.value) || 0;
    if (!date || !dateInput || !parseJalaliIso(dateInput.value)) {
      if (dateInput && typeof markControlInvalid === 'function') markControlInvalid(dateInput);
      return toast('تاریخ شمسی معتبر را وارد کنید', 'err');
    }
    if (!tid) {
      if (typeof markControlInvalid === 'function') markControlInvalid(form.elements.sub_teacher);
      return toast('دبیر جایگزین را انتخاب کنید', 'err');
    }
    if (Number(tid) === Number(slot.teacher_id)) return toast('دبیر جایگزین نمی‌تواند همان دبیرِ این زنگ باشد', 'err');
    const dow = (new Date(date + 'T12:00:00').getDay() + 1) % 7;
    if (dow !== Number(slot.weekday)) return toast('تاریخ باید روز «' + SCHED_DAY_FA[Number(slot.weekday)] + '» باشد', 'err');
    if (schedTeacherBusyAt(tid, slot.weekday, slot.bell_order, slot.id, schedRowAtoms(slot))) return toast('این دبیر در آن ساعت زنگ دیگری دارد', 'err');
    const ex = schedSubs(id)[0];
    const row = { schedule_id: Number(id), class_id: Number(slot.class_id) || null, sub_teacher_id: tid, date, school_id: 1 };
    if (ex) putLocal('substitutions', Object.assign({}, ex, row, { id: ex.id }));
    else putLocal('substitutions', row);
    closeModal(); saveCache(); render();
    flushQueue().catch(() => {});
    toast('جابه‌جای ثبت شد', 'ok');
  },
  'sub-del': (el) => {
    const id = Number(el.getAttribute('data-id'));
    schedSubs(id).forEach(x => removeLocal('substitutions', x.id));
    closeModal(); saveCache(); render();
    flushQueue().catch(() => {});
    toast('جابه‌جای حذف شد', 'ok');
  },
  'sub-del-route': (el) => {
    const id = Number(el.getAttribute('data-id'));
    const r = byId('substitutions', id);
    if (!r) return;
    const slot = byId('schedule', r.schedule_id) || {};
    if (!confirm('جابه‌جای ' + SCHED_DAY_FA[Number(slot.weekday) || 0] + ' زنگ ' + fa(slot.bell_order || 0) + ' (تاریخ ' + jdate(r.date) + ') حذف شود؟')) return;
    removeLocal('substitutions', id);
    saveCache(); render();
    flushQueue().catch(() => {});
    toast('جابه‌جای حذف شد', 'ok');
  },
  'schedgen-open': () => schedgenPreview(),
  'schedgen-apply': () => schedgenApply(),
  'bell-edit': () => schedBellModal(),
  'workdays-edit': () => schedWorkdaysModal(),
  'sched-subject-add': (el) => {
    S.schedPendingSlot = schedPendingState(el);
    S.modalTitle = 'درس جدید';
    modal(subjectFormHtml(null));
  },
  'sched-teacher-add': (el) => { S.schedPendingSlot = schedPendingState(el); schedInlineTeacherForm(); },
  'sched-room-add': (el) => { S.schedPendingSlot = schedPendingState(el); schedInlineRoomForm(); },
  'bell-add': (el) => {
    if (!Array.isArray(S.bellDraft)) return;
    schedBellCaptureDraft(el && el.closest('form[data-form="bells"]'));
    const last = S.bellDraft[S.bellDraft.length - 1] || {};
    S.bellDraft.push({ id: 0, order: S.bellDraft.length + 1, start: last.end || '', end: '', type: 'lesson', label: '' });
    schedBellModalHtml();
  },
  'bell-del': (el) => {
    if (!Array.isArray(S.bellDraft)) return;
    schedBellCaptureDraft(el && el.closest('form[data-form="bells"]'));
    const i = Number(el.getAttribute('data-i'));
    if (!Number.isFinite(i) || i < 0 || i >= S.bellDraft.length) return;
    if (S.bellDraft.length <= 1) return toast('دست‌کم یک زنگ لازم است', 'err');
    S.bellDraft.splice(i, 1);
    schedBellModalHtml();
  },
};

const SCHED_FORMS = {
  slot: (f) => schedSlotSave(f),
  bells: (f) => schedSaveBells(f),
  workdays: (f) => schedSaveWorkdays(f),
  'sched-teacher': (f) => {
    const name = String(f.name.value || '').trim();
    if (!name) return toast('نام دبیر را وارد کنید', 'err');
    const user = putLocal('users', { name, role: 'teacher', active: true, profile_incomplete: true, school_id: 1 });
    closeModal(); saveCache(); render(); flushQueue().catch(() => {});
    toast('دبیر با نقش دبیر ساخته شد؛ اطلاعات تکمیلی را در بخش کاربران وارد کنید', 'ok');
    schedResumePending('teacher_id', user.id);
  },
  'sched-room': (f) => {
    const name = String(f.name.value || '').trim();
    if (!name) return toast('نام محل را وارد کنید', 'err');
    if (list('classes').some(c => String(c.name || '').trim().toLocaleLowerCase() === name.toLocaleLowerCase() && c.kind === 'room')) return toast('این محل قبلاً ثبت شده است', 'err');
    const room = putLocal('classes', { name, kind: 'room', school_id: 1 });
    closeModal(); saveCache(); render(); flushQueue().catch(() => {}); toast('محل به فهرست کلاس‌ها/محل‌ها اضافه شد', 'ok');
    schedResumePending('room_id', room.id);
  },
};

/* با تغییر روز یا زنگ در پنجره، فهرست دبیران (🟢/🔴) تازه می‌شود */
document.addEventListener('change', (e) => {
  const form = e.target.closest && e.target.closest('form[data-form="slot"]');
  if (!form) return;
  const addMatch = /^(?:h1_|h2_|w0_|w1_)?(subject|teacher|room_id)$/.exec(e.target.name || '');
  if (addMatch) {
    const suffix = addMatch[1];
    const addVal = '__add_' + (suffix === 'room_id' ? 'room' : suffix) + '__';
    if (e.target.value === addVal) {
      e.target.value = '';
      const action = SCHED_ACTIONS[suffix === 'room_id' ? 'sched-room-add' : 'sched-' + suffix + '-add'];
      if (action) action(e.target);
      return;
    }
  }
  if (!e.target.matches('[name="day"],[name="period"],[name="format"]')) return;
  schedSlotModal(schedSlotState(form));
});

window.SCHED_ACTIONS = SCHED_ACTIONS;
window.SCHED_FORMS = SCHED_FORMS;
window.schedPage = schedPage;
window.schedSlotModal = schedSlotModal;
window.schedGenerate = schedGenerate;
window.schedConflicts = schedConflicts;
window.schedTeacherBusyAt = schedTeacherBusyAt;
window.schedSuggestSlots = schedSuggestSlots;
window.schedWeekParity = schedWeekParity;
window.schedAtomsForPart = schedAtomsForPart;
window.schedConflictsAtom = schedConflicts;
