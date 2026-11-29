/// D-53 — resolve a server-relative path against a base URI that may carry a path prefix
/// (the always-on Cloudflare relay serves a school at `https://payesh-relay…workers.dev/s/<id>/`).
/// `Uri.resolve('/api/health')` would drop that prefix, so use this everywhere a request path is
/// built from a discovered server base:
///
/// * base with no path (or only `/`) behaves exactly like `resolve`;
/// * base with a path prefix keeps the prefix: `resolvePath(Uri.parse('https://h/s/x/'), '/api/health')`
///   → `https://h/s/x/api/health`;
/// * query strings in [path] are preserved.
Uri resolvePath(Uri base, String path) {
  final q = path.indexOf('?');
  final pathOnly = q < 0 ? path : path.substring(0, q);
  final query = q < 0 ? null : path.substring(q + 1);
  final bp = base.path;
  final prefix = (bp.isEmpty || bp == '/')
      ? ''
      : (bp.endsWith('/') ? bp.substring(0, bp.length - 1) : bp);
  final p = pathOnly.startsWith('/') ? pathOnly : '/$pathOnly';
  return Uri(
    scheme: base.scheme,
    host: base.host,
    port: base.hasPort ? base.port : null,
    path: '$prefix$p',
    query: query,
  );
}
