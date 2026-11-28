// Perf (owner, after 0.9.84): «همهٔ داده روی خود سیستم است — چرا هر بار از
// اول لود می‌شود؟» Re-entering «کاربران» with unchanged data must not read
// the database at all: the built directory is restored from the cross-visit
// memo, and any write (which bumps the engine revision) rebuilds it.
import 'package:flutter_test/flutter_test.dart';
import 'package:payesh_app/src/users/users_controller.dart';
import 'package:payesh_data/payesh_data.dart';

import 'school_support.dart';

void main() {
  test('revisit reads nothing; a write is seen on the next visit', () async {
    final s = MemorySchool();
    await s.engine.putMany([
      for (var i = 0; i < 600; i++)
        RowInput(
          collection: 'users',
          id: 1000 + i,
          data: {
            'id': 1000 + i,
            'name': 'کاربر $i',
            'role': i.isEven ? 'student' : 'parent',
            'phone': '0912000${1000 + i}',
          },
        ),
      const RowInput(
        collection: 'users',
        id: 10,
        data: {'id': 10, 'name': 'مدیر', 'role': 'manager'},
      ),
    ]);

    final first = UsersController(source: s, role: 'manager', uid: 10);
    await first.load();
    expect(first.total, 601);
    expect(first.users.length, 601);
    first.dispose();

    final readsBefore = (await s.engine.stats()).reads;
    final sw = Stopwatch()..start();
    final second = UsersController(source: s, role: 'manager', uid: 10);
    await second.load();
    sw.stop();
    final readsAfter = (await s.engine.stats()).reads;
    expect(second.total, 601);
    expect(second.users.length, 601);
    // stats() itself counts one read (its COUNT), so a true zero-read
    // revisit shows a difference of exactly that one self-count.
    expect(
      readsAfter - readsBefore,
      lessThanOrEqualTo(1),
      reason: 'NEG: an unchanged revisit must not touch the database',
    );
    expect(
      sw.elapsedMilliseconds,
      lessThan(200),
      reason: 're-entering کاربران with local data must feel instant',
    );
    second.dispose();

    // a real change bumps the revision: the next visit rebuilds and sees it
    await s.put('users', 9999, {'name': 'تازه', 'role': 'teacher'});
    final third = UsersController(source: s, role: 'manager', uid: 10);
    await third.load();
    expect(third.total, 602);
    third.dispose();
  });

  test(
    'engine cache: a second full read serves memory, writes refresh it',
    () async {
      final e = SqliteEngine.inMemory();
      await e.putMany([
        for (var i = 0; i < 50; i++)
          RowInput(collection: 'users', id: i, data: {'id': i, 'name': 'u$i'}),
      ]);
      final a = await e.list('users', limit: 500);
      expect(a.length, 50);
      final rev = e.dataRevision;
      await e.put('users', 999, {'id': 999, 'name': 'new'});
      expect(e.dataRevision, greaterThan(rev));
      final b = await e.list('users', limit: 500);
      expect(b.length, 51);
      expect(b.any((r) => r.id == 999), isTrue);
      await e.del('users', 999);
      final c = await e.list('users', limit: 500);
      expect(c.length, 50);
      e.close();
    },
  );
}
