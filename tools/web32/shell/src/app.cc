// Payesh web32 shell — process setup (row 169, D-50).
#include "app.h"

#include <shellapi.h>

#include <string>

#include "host_ops.h"
#include "host_v8.h"
#include "include/cef_command_line.h"
#include "include/cef_origin_whitelist.h"
#include "include/cef_parser.h"
#include "include/cef_values.h"
#include "scheme.h"
#include "util.h"

namespace payesh {

void ShellApp::OnBeforeCommandLineProcessing(const CefString& process_type,
                                             CefRefPtr<CefCommandLine> cl) {
  if (!process_type.empty()) return;
  // Chrome's own root store (ISRG, current CAs) instead of the stale Windows 7 roots.
  cl->AppendSwitchWithValue("enable-features", "ChromeRootStoreUsed");
  // The school server is on the LAN (http://192.168.x.x): no Private Network Access
  // blocking/preflights for the app's own origin; no occlusion throttling.
  cl->AppendSwitchWithValue(
      "disable-features",
      "BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,"
      "PrivateNetworkAccessRespectPreflightResults,CalculateNativeWinOcclusion");
  // CORS off for this browser (like the 64-bit build's HttpClient: the school server sends no
  // CORS headers). Safe here: every frame can only ever show the app's own origin
  // (client.cc OnBeforeBrowse), popups are refused, there is no address bar.
  cl->AppendSwitch("disable-web-security");
  // School Windows 7 boxes ship ancient GPU drivers; a dying GPU process takes the whole
  // app down there (field crash, row 169). Chromium 109's software path is fast enough for
  // this UI, so on NT 6.1 and older we never touch the GPU at all.
  if (IsWindows7OrOlder()) {
    cl->AppendSwitch("disable-gpu");
    cl->AppendSwitch("disable-gpu-compositing");
    cl->AppendSwitch("disable-gpu-vsync");
  }
  // 32-bit renderer on a 32-bit Windows has a 2 GB address space: cap the V8 heap so a
  // heavy payload makes V8 collect / throw a catchable JS OOM instead of the OS killing
  // the renderer process (field crash loop, status TS_PROCESS_OOM).
  cl->AppendSwitchWithValue("js-flags", "--max-old-space-size=640");
  // Last-resort fallback: after repeated renderer deaths the shell relaunches itself
  // with --payesh-single; run everything in one process then (no renderer to die).
  if (CefCommandLine::GetGlobalCommandLine()->HasSwitch("payesh-single") ||
      PayeshForceSingleProcess()) {
    cl->AppendSwitch("single-process");
  }
  cl->AppendSwitch("disable-extensions");
  cl->AppendSwitch("disable-pdf-extension");
  cl->AppendSwitch("disable-spell-checking");
  cl->AppendSwitchWithValue("lang", "fa");
  cl->AppendSwitch("no-proxy-server");
}

void ShellApp::OnContextInitialized() {
  RegisterAppScheme();
  // CORS: the app (and only the app origin) may call any http/https endpoint, like the
  // 64-bit build's HttpClient does. Navigation never leaves the app (client.cc).
  CefAddCrossOriginWhitelistEntry(kAppOrigin, "https", "", true);
  CefAddCrossOriginWhitelistEntry(kAppOrigin, "http", "", true);
  CreateMainWindow();
}

void ShellApp::OnBeforeChildProcessLaunch(CefRefPtr<CefCommandLine> cl) {
  cl->AppendSwitchWithValue(kSwitchBrowserPid, std::to_string(GetCurrentProcessId()));
  int argc = 0;
  LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  CefRefPtr<CefListValue> list = CefListValue::Create();
  size_t n = 0;
  for (int i = 1; argv && i < argc; ++i) list->SetString(n++, argv[i]);
  if (argv) LocalFree(argv);
  CefRefPtr<CefValue> v = CefValue::Create();
  v->SetList(list);
  cl->AppendSwitchWithValue(kSwitchArgs,
                            HexOf(CefWriteJSON(v, JSON_WRITER_DEFAULT).ToString()));
}

void ShellApp::OnContextCreated(CefRefPtr<CefBrowser> browser, CefRefPtr<CefFrame> frame,
                                CefRefPtr<CefV8Context> context) {
  if (!frame->IsMain()) return;
  const std::string prefix = std::string(kAppOrigin) + "/";
  auto is_app = [&](const std::string& u) { return u.compare(0, prefix.size(), prefix) == 0; };
  std::string url = frame->GetURL().ToString();
  // row 171: on the first navigation of a fresh renderer CEF can still report the frame's
  // previous URL (about:blank) here, so the app page came up without window.payeshHost
  // (WEB32-E2E-FAIL "payeshHost missing", intermittent since row 169). Ask the new
  // document itself: location.href of THIS context is the committed URL.
  if (!is_app(url) && context->Enter()) {
    CefRefPtr<CefV8Value> loc = context->GetGlobal()->GetValue("location");
    if (loc && loc->IsObject()) {
      CefRefPtr<CefV8Value> href = loc->GetValue("href");
      if (href && href->IsString()) url = href->GetStringValue().ToString();
    }
    context->Exit();
  }
  // The host functions exist only for the app's own pages, never for any other origin.
  if (!is_app(url)) return;
  InstallHost(context);
}

}  // namespace payesh
