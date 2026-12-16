#pragma once
#include "protocol.h"

// The helper owns a single job. Open the selected queue directly; unrelated
// network printers must never be enumerated on the GDI path.
static HANDLE openQueue(WCHAR* name) {
    HANDLE handle = nullptr;
    stage("OpenPrinter");
    if (!OpenPrinterW(name, &handle, nullptr)) fail("OpenPrinter", GetLastError());
    return handle;
}

static void raw(Reader& in, WCHAR* port) {
    stage("EnumPrinters");
    DWORD size = 0, count = 0;
    EnumPrintersW(PRINTER_ENUM_LOCAL, nullptr, 5, nullptr, 0, &size, &count);
    if (!size || size > 16 * 1024 * 1024) fail("NOQUEUE");
    auto buffer = static_cast<BYTE*>(allocate(size));
    if (!buffer || !EnumPrintersW(PRINTER_ENUM_LOCAL, nullptr, 5, buffer, size, &size, &count))
        fail("EnumPrinters", GetLastError());
    auto printers = reinterpret_cast<PRINTER_INFO_5W*>(buffer);
    WCHAR* name = nullptr;
    for (DWORD i = 0; i < count; ++i) {
        if (printers[i].pPortName && !lstrcmpiW(printers[i].pPortName, port)) {
            name = printers[i].pPrinterName;
            break;
        }
    }
    if (!name) fail("NOQUEUE");
    HANDLE printer = openQueue(name);
    release(buffer);
    if (!in.left || in.left > 64 * 1024 * 1024) fail("raw-size");
    WCHAR title[] = L"MaxLabel", type[] = L"RAW";
    DOC_INFO_1W doc = {title, nullptr, type};
    authorize();
    stage("StartDocPrinter");
    if (!StartDocPrinterW(printer, 1, reinterpret_cast<BYTE*>(&doc))) fail("StartDocPrinter", GetLastError());
    activeRaw = printer;
    if (!StartPagePrinter(printer)) fail("StartPagePrinter", GetLastError());
    stage("WritePrinter");
    DWORD written = 0;
    if (!WritePrinter(printer, in.cursor, in.left, &written) || written != in.left)
        fail("WritePrinter", GetLastError());
    if (!EndPagePrinter(printer)) fail("EndPagePrinter", GetLastError());
    stage("EndDocPrinter");
    if (!EndDocPrinter(printer)) fail("EndDocPrinter", GetLastError());
    activeRaw = nullptr;
    ClosePrinter(printer);
    char line[64];
    wsprintfA(line, "OK %lu\n", (unsigned long)written);
    sendLine(line);
}

static void selectPaper(DEVMODEW* mode, WCHAR* name, int width, int height) {
    // DEVMODE lengths and DC_PAPERSIZE are tenths of a millimetre.
    mode->dmFields |= DM_ORIENTATION;
    mode->dmOrientation = DMORIENT_PORTRAIT;
    if ((mode->dmFields & (DM_PAPERWIDTH | DM_PAPERLENGTH)) == (DM_PAPERWIDTH | DM_PAPERLENGTH)
        && mode->dmPaperWidth == width && mode->dmPaperLength == height) return;
    stage("DeviceCapabilities");
    int n = DeviceCapabilitiesW(name, nullptr, DC_PAPERSIZE, nullptr, nullptr);
    if (n > 0 && n <= 65536 && DeviceCapabilitiesW(name, nullptr, DC_PAPERS, nullptr, nullptr) == n) {
        // These APIs have no capacity parameter. Allow for a concurrent form change.
        auto sizes = static_cast<POINT*>(allocate(65536 * sizeof(POINT)));
        auto ids = static_cast<WORD*>(allocate(65536 * sizeof(WORD)));
        if (sizes && ids &&
            DeviceCapabilitiesW(name, nullptr, DC_PAPERSIZE, reinterpret_cast<WCHAR*>(sizes), nullptr) == n &&
            DeviceCapabilitiesW(name, nullptr, DC_PAPERS, reinterpret_cast<WCHAR*>(ids), nullptr) == n) {
            for (int i = 0; i < n; ++i) {
                if (sizes[i].x != width || sizes[i].y != height || !ids[i]) continue;
                mode->dmFields &= ~(DM_FORMNAME | DM_PAPERWIDTH | DM_PAPERLENGTH);
                mode->dmFields |= DM_PAPERSIZE;
                mode->dmPaperSize = ids[i];
                release(sizes);
                release(ids);
                return;
            }
        }
        release(sizes);
        release(ids);
    }
    mode->dmFields &= ~(DM_FORMNAME | DM_PAPERSIZE);
    mode->dmFields |= DM_PAPERWIDTH | DM_PAPERLENGTH;
    mode->dmPaperSize = 0;
    mode->dmPaperWidth = static_cast<short>(width);
    mode->dmPaperLength = static_cast<short>(height);
}

static HDC printerDC(WCHAR* name, float width, float height) {
    HANDLE printer = openQueue(name);
    stage("DocumentProperties");
    LONG size = DocumentPropertiesW(nullptr, printer, name, nullptr, nullptr, 0);
    if (size < LONG(sizeof(DEVMODEW)) || size > 16 * 1024 * 1024) fail("DEVMODE", GetLastError());
    auto mode = static_cast<DEVMODEW*>(allocate(size));
    if (!mode || DocumentPropertiesW(nullptr, printer, name, mode, nullptr, DM_OUT_BUFFER) != IDOK)
        fail("defaults", GetLastError());
    selectPaper(mode, name, int(width * 10 + .5f), int(height * 10 + .5f));
    mode->dmFields |= DM_COPIES;
    mode->dmCopies = 1; // already expanded by the renderer
    stage("ApplyPaper");
    if (DocumentPropertiesW(nullptr, printer, name, mode, mode, DM_IN_BUFFER | DM_OUT_BUFFER) != IDOK)
        fail("ApplyPaper", GetLastError());
    ClosePrinter(printer);
    stage("CreateDC");
    HDC dc = CreateDCW(L"WINSPOOL", name, nullptr, mode);
    release(mode);
    if (!dc) fail("CreateDC", GetLastError());
    const int dx = GetDeviceCaps(dc, LOGPIXELSX), dy = GetDeviceCaps(dc, LOGPIXELSY);
    if (dx <= 0 || dy <= 0 || GetDeviceCaps(dc, HORZRES) <= 0 || GetDeviceCaps(dc, VERTRES) <= 0)
        fail("DeviceCaps");
    // Some drivers silently substitute A4 or a previous label size.
    int pw = GetDeviceCaps(dc, PHYSICALWIDTH), ph = GetDeviceCaps(dc, PHYSICALHEIGHT);
    if ((pw && __builtin_fabsf(pw * 25.4f / dx - width) > 1.f) || (ph && __builtin_fabsf(ph * 25.4f / dy - height) > 1.f))
        fail("PaperSize");
    return dc;
}
