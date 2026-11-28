import 'dart:convert';

import '../sqlite.dart';

import 'engine.dart';
import 'migrations.dart';

/// SQLite implementation of [DataEngine].
///
/// Ordering note: SQLite BINARY collation compares UTF-8 bytes (= code point order); IndexedDB
/// compares UTF-16 code units. They agree for every key made of BMP characters below U+E000,
/// which covers all `collection/id` keys and ISO timestamps used by Payesh.
final class SqliteEngine implements DataEngine {
  SqliteEngine._(this._db, {String Function()? now})
    : _now = now ?? (() => DateTime.now().toUtc().toIso8601String());

  /// Opens (and migrates) a database file.
  factory SqliteEngine.open(String path, {String Function()? now}) =>
      SqliteEngine._(sqlite3.open(path), now: now).._init();

  /// Opens a private in-memory database (tests, previews).
  factory SqliteEngine.inMemory({String Function()? now}) =>
      SqliteEngine._(sqlite3.openInMemory(), now: now).._init();

  /// Wraps an already-open database (e.g. one opened with an encryption key, row 72).
  factory SqliteEngine.wrap(Database db, {String Function()? now}) =>
      SqliteEngine._(db, now: now).._init();

  final Database _db;
  final String Function() _now;
  int _writes = 0;
  int _reads = 0;
  int _revision = 0;

  @override
  int get dataRevision => _revision;

  /// Decoded rows per collection, in primary-key order — the «already read»
  /// copy of the local database. The school's data lives on this device, so
  /// re-reading a page must not pay SQLite + JSON decoding again for data
  /// that has not changed: [list] serves slices of this cache and every
  /// write drops only the collections it touched. Rows are never mutated
  /// in place anywhere in the app (writes build fresh maps), so sharing the
  /// decoded rows is safe; the returned list itself is always a copy.
  final Map<String, List<EngineRow>> _cache = {};

  void _bump(Set<String> collections) {
    _revision++;
    for (final c in collections) {
      _cache.remove(c);
    }
  }

  List<EngineRow> _collectionRows(String collection) {
    final hit = _cache[collection];
    if (hit != null) return hit;
    final rows = _rows(
      _db.select(
        'SELECT * FROM rows WHERE collection = ? ORDER BY k',
        [collection],
      ),
    );
    return _cache[collection] = rows;
  }

  Database get database => _db;

  int get schemaVersion => _db.userVersion;

  void _init() {
    _db.execute('PRAGMA foreign_keys = ON');
    migrate(_db);
  }

  /// Applies pending [migrations]; returns the versions applied.
  static List<int> migrate(Database db, {List<Migration>? steps}) {
    final all = steps ?? migrations;
    final latest = all.isEmpty ? 0 : all.last.version;
    final current = db.userVersion;
    if (current > latest) throw SchemaTooNewException(current, latest);
    final applied = <int>[];
    for (final m in all.where((m) => m.version > current)) {
      db.execute('BEGIN IMMEDIATE');
      try {
        for (final s in m.statements) {
          db.execute(s);
        }
        db.userVersion = m.version;
        db.execute('COMMIT');
        applied.add(m.version);
      } catch (_) {
        db.execute('ROLLBACK');
        rethrow;
      }
    }
    return applied;
  }

  EngineRow _row(Row r) => _rows([r]).first;

  /// Perf (owner's school, 1177 users): one [EngineRow] used to cost one extra
  /// `ref_keys` SELECT per row — a 2109-row page load paid 2109 tiny queries
  /// (~460 ms of the ~580 ms read on the real device database). The refs of a
  /// whole page now come from ONE query, grouped by row key.
  List<EngineRow> _rows(List<Row> rs) {
    if (rs.isEmpty) return const [];
    final keys = [for (final r in rs) r['k'] as String];
    final byKey = <String, List<String>>{};
    // chunked so a page never builds an unbounded placeholder list
    for (var i = 0; i < keys.length; i += 400) {
      final part = keys.sublist(
        i,
        i + 400 > keys.length ? keys.length : i + 400,
      );
      final marks = List.filled(part.length, '?').join(',');
      for (final r in _db.select(
        'SELECT k, ref FROM ref_keys WHERE k IN ($marks) ORDER BY ref',
        part,
      )) {
        (byKey[r['k'] as String] ??= []).add(r['ref'] as String);
      }
    }
    return [
      for (final r in rs)
        EngineRow(
          collection: r['collection'] as String,
          id: r['id'] as int,
          data: (jsonDecode(r['data'] as String) as Map)
              .cast<String, Object?>(),
          version: r['version'] as int,
          refKeys: byKey[r['k'] as String] ?? const [],
          updatedAt: r['updated_at'] as String,
        ),
    ];
  }

  void _write(
    String collection,
    int id,
    Map<String, Object?> data,
    int version,
    List<String>? refFields,
    String updatedAt,
  ) {
    final k = EngineRow.keyOf(collection, id);
    _db.execute(
      'INSERT INTO rows (k, collection, id, data, version, updated_at) VALUES (?, ?, ?, ?, ?, ?) '
      'ON CONFLICT (k) DO UPDATE SET collection = excluded.collection, id = excluded.id, '
      'data = excluded.data, version = excluded.version, updated_at = excluded.updated_at',
      [k, collection, id, jsonEncode(data), version, updatedAt],
    );
    _db.execute('DELETE FROM ref_keys WHERE k = ?', [k]);
    for (final ref in refKeysOf(data, refFields).toSet()) {
      _db.execute(
        'INSERT INTO ref_keys (ref, k, collection) VALUES (?, ?, ?)',
        [ref, k, collection],
      );
    }
  }

  T _tx<T>(T Function() fn) {
    _db.execute('BEGIN IMMEDIATE');
    try {
      final r = fn();
      _db.execute('COMMIT');
      return r;
    } catch (_) {
      _db.execute('ROLLBACK');
      rethrow;
    }
  }

  @override
  Future<EngineRow> put(
    String collection,
    int id,
    Map<String, Object?> data, {
    int version = 1,
    List<String>? refFields,
    String? updatedAt,
  }) async {
    final at = updatedAt ?? _now();
    _writes++;
    _tx(() => _write(collection, id, data, version, refFields, at));
    _bump({collection});
    return EngineRow(
      collection: collection,
      id: id,
      data: data,
      version: version,
      refKeys: refKeysOf(data, refFields),
      updatedAt: at,
    );
  }

  @override
  Future<int> putMany(List<RowInput> rows, {List<String>? refFields}) async {
    if (rows.isEmpty) return 0;
    _writes += rows.length;
    final now = _now();
    _bump({for (final r in rows) r.collection});
    _tx(() {
      for (final r in rows) {
        _write(
          r.collection,
          r.id,
          r.data,
          r.version,
          r.refFields ?? refFields,
          r.updatedAt ?? now,
        );
      }
    });
    return rows.length;
  }

  @override
  Future<int> loadChunked(
    List<RowInput> rows, {
    int chunk = 2000,
    List<String>? refFields,
    void Function(int done, int total)? onProgress,
  }) async {
    var done = 0;
    for (var i = 0; i < rows.length; i += chunk) {
      final end = i + chunk > rows.length ? rows.length : i + chunk;
      await putMany(rows.sublist(i, end), refFields: refFields);
      done = end;
      onProgress?.call(done, rows.length);
    }
    return done;
  }

  @override
  Future<void> del(String collection, int id) async {
    _writes++;
    _bump({collection});
    _db.execute('DELETE FROM rows WHERE k = ?', [
      EngineRow.keyOf(collection, id),
    ]);
  }

  @override
  Future<void> clear() async {
    _revision++;
    _cache.clear();
    _tx(() {
      _db.execute('DELETE FROM ref_keys');
      _db.execute('DELETE FROM rows');
    });
  }

  @override
  Future<EngineRow?> get(String collection, int id) async {
    _reads++;
    final cached = _cache[collection];
    if (cached != null) {
      for (final r in cached) {
        if (r.id == id) return r;
      }
      return null;
    }
    final rs = _db.select('SELECT * FROM rows WHERE k = ?', [
      EngineRow.keyOf(collection, id),
    ]);
    return rs.isEmpty ? null : _row(rs.first);
  }

  @override
  Future<int> count([String? collection]) async {
    _reads++;
    final rs = collection == null
        ? _db.select('SELECT COUNT(*) AS n FROM rows')
        : _db.select('SELECT COUNT(*) AS n FROM rows WHERE collection = ?', [
            collection,
          ]);
    return rs.first['n'] as int;
  }

  @override
  Future<List<EngineRow>> list(
    String collection, {
    int limit = 100,
    int offset = 0,
  }) async {
    _reads++;
    final all = _collectionRows(collection);
    if (offset >= all.length) return const [];
    final end = offset + limit > all.length ? all.length : offset + limit;
    return List<EngineRow>.of(all.sublist(offset, end));
  }

  @override
  Future<List<EngineRow>> byRef(
    String collection,
    String field,
    Object value,
  ) async {
    _reads++;
    return _rows(
      _db.select(
        'SELECT r.* FROM ref_keys x JOIN rows r ON r.k = x.k '
        'WHERE x.ref = ? AND x.collection = ? ORDER BY x.k',
        ['$field:${jsString(value)}', collection],
      ),
    );
  }

  @override
  Future<List<EngineRow>> since(
    String collection,
    String isoTime, {
    int limit = 1000,
  }) async {
    _reads++;
    return _rows(
      _db.select(
        'SELECT * FROM rows WHERE collection = ? AND updated_at >= ? '
        'ORDER BY updated_at, k LIMIT ?',
        [collection, isoTime, limit],
      ),
    );
  }

  @override
  Future<EngineStats> stats() async {
    final total = await count();
    final per = <String, int>{
      for (final r in _db.select(
        'SELECT collection, COUNT(*) AS n FROM rows GROUP BY collection ORDER BY collection',
      ))
        r['collection'] as String: r['n'] as int,
    };
    return EngineStats(
      total: total,
      collections: per,
      writes: _writes,
      reads: _reads,
    );
  }

  @override
  void close() => _db.close();
}
