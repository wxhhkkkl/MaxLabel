#include "printer.h"
#include "draw.h"

// MinGW normally supplies these GDI+ caches and the PE TLS index via its CRT.
extern "C" {
    void* _GdipFontFamilyCachedGenericSansSerif = nullptr;
    void* _GdipStringFormatCachedGenericTypographic = nullptr;
    DWORD _tls_index = 0;
}

// Exercise the production drawing code without opening a printer. A pixel
// digest lets tests detect blank pages and changes to position or rotation.
static void preview(Reader& in, float width, float height, bool rotate) {
    using namespace Gdiplus;
    const int w = int(width * 8 + .999f), h = int(height * 8 + .999f);
    if (w * h > 16000000) fail("preview-size");
    Bitmap bitmap(w, h, PixelFormat32bppARGB);
    drawing::check(bitmap.SetResolution(203.2f, 203.2f));
    {
        Graphics g(&bitmap);
        drawing::check(g.Clear(Color::White));
        drawing::page(g, in, width, height, rotate, true);
    }
    BitmapData pixels = {};
    Rect bounds(0, 0, w, h);
    drawing::check(bitmap.LockBits(&bounds, ImageLockModeRead, PixelFormat32bppARGB, &pixels));
    DWORD hash = 2166136261u, ink = 0;
    for (int y = 0; y < h; ++y) {
        auto row = static_cast<BYTE*>(pixels.Scan0) + y * pixels.Stride;
        for (int x = 0; x < w; ++x) {
            const BYTE b = row[x * 4], g = row[x * 4 + 1], r = row[x * 4 + 2];
            hash = (hash ^ b) * 16777619u;
            hash = (hash ^ g) * 16777619u;
            hash = (hash ^ r) * 16777619u;
            if (r * 299u + g * 587u + b * 114u < 128000u) ++ink;
        }
    }
    bitmap.UnlockBits(&pixels);
    char line[96];
    wsprintfA(line, "PIXELS %lu %lu\n", (unsigned long)ink, (unsigned long)hash);
    sendLine(line);
}

static void gdi(Reader& in, WCHAR* name, bool dryRun, bool probe) {
    const float width = in.real(), height = in.real();
    const bool rotate = in.number() != 0;
    const DWORD pages = in.number();
    if (width < .1f || height < .1f || width > 1000 || height > 1000 || !pages || pages > 500)
        fail("page-size");
    const bool colorDevice = dryRun || DeviceCapabilitiesW(name, nullptr, DC_COLORDEVICE, nullptr, nullptr) > 0;
    stage("GdiplusStartup");
    ULONG_PTR token;
    Gdiplus::GdiplusStartupInput startup;
    drawing::check(Gdiplus::GdiplusStartup(&token, &startup, nullptr));
    HDC dc = dryRun ? nullptr : printerDC(name, width, height);
    if (probe) {
        char area[160];
        wsprintfA(area, "AREA %d %d %d %d %d %d\n",
            GetDeviceCaps(dc, PHYSICALOFFSETX), GetDeviceCaps(dc, PHYSICALOFFSETY),
            GetDeviceCaps(dc, HORZRES), GetDeviceCaps(dc, VERTRES),
            GetDeviceCaps(dc, LOGPIXELSX), GetDeviceCaps(dc, LOGPIXELSY));
        sendLine(area);
        DeleteDC(dc);
        Gdiplus::GdiplusShutdown(token);
        sendLine("PROBE\n");
        return;
    }
    if (dc) {
        authorize();
        stage("StartDoc");
        DOCINFOW doc = {};
        doc.cbSize = sizeof(doc);
        doc.lpszDocName = L"MaxLabel";
        if (StartDocW(dc, &doc) <= 0) fail("StartDoc", GetLastError());
        activeDocument = dc;
    }
    for (DWORD i = 0; i < pages; ++i) {
        if (dryRun) {
            preview(in, width, height, rotate);
            continue;
        }
        stage("StartPage");
        if (StartPage(dc) <= 0) fail("StartPage", GetLastError());
        stage("Draw");
        {
            Gdiplus::Graphics g(dc);
            drawing::check(g.GetLastStatus());
            drawing::page(g, in, width, height, rotate,
                colorDevice,
                GetDeviceCaps(dc, PHYSICALOFFSETX) * 25.4f / GetDeviceCaps(dc, LOGPIXELSX),
                GetDeviceCaps(dc, PHYSICALOFFSETY) * 25.4f / GetDeviceCaps(dc, LOGPIXELSY));
        }
        stage("EndPage");
        if (EndPage(dc) <= 0) fail("EndPage", GetLastError());
    }
    in.done();
    if (dc) {
        stage("EndDoc");
        if (EndDoc(dc) <= 0) fail("EndDoc", GetLastError());
        activeDocument = nullptr;
        DeleteDC(dc);
    }
    Gdiplus::GdiplusShutdown(token);
    char line[64];
    wsprintfA(line, "OK %lu\n", (unsigned long)pages);
    sendLine(line);
}

extern "C" void mainCRTStartup() {
    int argc = 0;
    WCHAR** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
    if (!argv) fail("command-line");
    // Read the current user's default queue without enumerating devices or opening a job.
    if (argc == 2 && !lstrcmpW(argv[1], L"--default-printer")) {
        DWORD chars = 0;
        GetDefaultPrinterW(nullptr, &chars);
        if (!chars && GetLastError() == ERROR_FILE_NOT_FOUND) ExitProcess(0);
        if (!chars || chars > 32768) fail("default-size");
        auto name = static_cast<WCHAR*>(allocate(chars * sizeof(WCHAR)));
        if (!name || !GetDefaultPrinterW(name, &chars)) fail("default-printer");
        DWORD bytes = lstrlenW(name) * sizeof(WCHAR), sent = 0;
        if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), name, bytes, &sent, nullptr) || sent != bytes) ExitProcess(1);
        ExitProcess(0);
    }
    const bool dryRun = argc == 2 && !lstrcmpW(argv[1], L"--preview");
    const bool probe = argc == 2 && !lstrcmpW(argv[1], L"--probe");
    if (argc != 1 && !dryRun && !probe) fail("mode");
    DWORD size = 0;
    receive(&size, 4);
    if (size > 128 * 1024 * 1024 || !size) fail("job-size");
    auto buffer = static_cast<BYTE*>(allocate(size));
    if (!buffer) fail("memory");
    receive(buffer, size);
    Reader in{buffer, size};
    if (in.number() != 0x33504c4d) fail("version");
    const DWORD kind = in.number();
    auto name = in.text();
    if (!*name) fail("destination");
    if (kind == 1) gdi(in, name, dryRun, probe);
    else if (kind == 2 && !dryRun && !probe) raw(in, name);
    else fail("kind");
    release(buffer);
    ExitProcess(0);
}
