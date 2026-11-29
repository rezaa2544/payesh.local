/// Network helpers shared by every Payesh package (row 197-Q05): DNS-over-HTTPS fallback when the
/// device's DNS cannot resolve a server name (always-on VPNs whose `direct` route has no DNS).
library;

export 'src/net/dns_fallback.dart';
export 'src/net/resolve.dart';
