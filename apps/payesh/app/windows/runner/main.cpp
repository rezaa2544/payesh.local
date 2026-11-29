#include <flutter/dart_project.h>
#include <flutter/flutter_view_controller.h>
#include <windows.h>

#include "flutter_window.h"
#include "utils.h"

namespace {

constexpr const wchar_t kWindowTitle[] = L"payesh_app";

// تک‌نمونهٔ ویندوز (همان الگوی پوستهٔ ۳۲بیتی tools/web32/shell/src/main.cc):
// برای هر کاربر فقط یک پنجره. اجرای دوم، پنجرهٔ باز را جلو می‌آورد و خارج
// می‌شود. موتکس تا پایان پردازه نگه داشته می‌شود (عمداً بسته نمی‌شود؛ سیستم
// با خروج پردازه آزادش می‌کند — اسکریپت به‌روزرسانی هم منتظر مرگ همین pid
// می‌ماند و بعد نسخهٔ تازه را اجرا می‌کند، پس آپدیت از این قفل آسیب نمی‌بیند).
HANDLE g_single_instance_mutex = nullptr;

bool FocusRunningWindow() {
  HWND other = ::FindWindowW(L"FLUTTER_RUNNER_WIN32_WINDOW", kWindowTitle);
  if (!other) return false;
  if (::IsIconic(other)) {
    ::ShowWindow(other, SW_RESTORE);
  } else {
    ::ShowWindow(other, SW_SHOW);
  }
  ::SetForegroundWindow(other);
  return true;
}

// درست برمی‌گرداند وقتی نمونهٔ دیگری همین حالا در حال اجراست.
bool AnotherInstanceRunning() {
  g_single_instance_mutex =
      ::CreateMutexW(nullptr, TRUE, L"Local\\PayeshApp.SingleInstance");
  if (!g_single_instance_mutex ||
      ::GetLastError() != ERROR_ALREADY_EXISTS) {
    return false;
  }
  // نمونهٔ اول شاید هنوز در حال ساختن پنجره باشد؛ کمی دنبال پنجره می‌گردیم.
  for (int i = 0; i < 50 && !FocusRunningWindow(); ++i) {
    ::Sleep(100);
  }
  return true;
}

}  // namespace

int APIENTRY wWinMain(_In_ HINSTANCE instance, _In_opt_ HINSTANCE prev,
                      _In_ wchar_t *command_line, _In_ int show_command) {
  // تک‌نمونه: اجرای دوم پنجرهٔ باز را جلو می‌آورد.
  if (AnotherInstanceRunning()) {
    return EXIT_SUCCESS;
  }
  // Attach to console when present (e.g., 'flutter run') or create a
  // new console when running with a debugger.
  if (!::AttachConsole(ATTACH_PARENT_PROCESS) && ::IsDebuggerPresent()) {
    CreateAndAttachConsole();
  }

  // Initialize COM, so that it is available for use in the library and/or
  // plugins.
  ::CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);

  flutter::DartProject project(L"data");

  std::vector<std::string> command_line_arguments =
      GetCommandLineArguments();

  project.set_dart_entrypoint_arguments(std::move(command_line_arguments));

  FlutterWindow window(project);
  Win32Window::Point origin(10, 10);
  Win32Window::Size size(1280, 720);
  if (!window.Create(kWindowTitle, origin, size)) {
    return EXIT_FAILURE;
  }
  window.SetQuitOnClose(true);

  ::MSG msg;
  while (::GetMessage(&msg, nullptr, 0, 0)) {
    ::TranslateMessage(&msg);
    ::DispatchMessage(&msg);
  }

  ::CoUninitialize();
  return EXIT_SUCCESS;
}
