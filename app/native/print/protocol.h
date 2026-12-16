#pragma once
#define WINVER 0x0601
#define _WIN32_WINNT 0x0601
#define NOMINMAX
#define UNICODE
#include <windows.h>
#include <objbase.h>
#include <gdiplus.h>
#include <math.h>
#include <shellapi.h>
#include <stdint.h>

// The Win7 helper must also run without the Universal CRT update.
static void* allocate(size_t size) {
    return HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, size);
}
static void release(void* ptr) {
    if (ptr) HeapFree(GetProcessHeap(), 0, ptr);
}
static HDC activeDocument = nullptr;
static HANDLE activeRaw = nullptr;
static void abortActive() {
    if (activeDocument) AbortDoc(activeDocument);
    if (activeRaw) AbortPrinter(activeRaw);
    activeDocument = nullptr;
    activeRaw = nullptr;
}
static void sendLine(const char* line) {
    DWORD sent;
    const DWORD length = lstrlenA(line);
    if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), line, length, &sent, nullptr) || sent != length) {
        abortActive();
        ExitProcess(1);
    }
}
static float smaller(float a, float b) { return a < b ? a : b; }
static float larger(float a, float b) { return a > b ? a : b; }

// One process per job. stdin/stdout are private pipes, never files or command
// lines containing label data. Every message to the parent is one ASCII line.
static void stage(const char* name) {
    char line[128];
    wsprintfA(line, "STEP %s\n", name);
    sendLine(line);
}
[[noreturn]] static void fail(const char* what, DWORD code = 0) {
    char line[128];
    wsprintfA(line, "ERROR %s %lu\n", what, (unsigned long)code);
    // The parent may terminate the helper as soon as it receives ERROR.
    abortActive();
    sendLine(line);
    ExitProcess(1);
}
static void receive(void* dst, DWORD size) {
    BYTE* out = static_cast<BYTE*>(dst);
    while (size) {
        DWORD n = 0;
        if (!ReadFile(GetStdHandle(STD_INPUT_HANDLE), out, size, &n, nullptr) || !n)
            fail("stdin", GetLastError());
        out += n;
        size -= n;
    }
}
// Parent marks the job uncertain BEFORE sending this byte. Broken pipes,
// timeouts and process death cannot cause an unsafe retry across this boundary.
static void authorize() {
    sendLine("READY\n");
    BYTE token;
    receive(&token, 1);
    if (token != 1) fail("authorization");
}
struct Reader {
    BYTE* cursor;
    DWORD left;
    BYTE* take(DWORD n) {
        if (n > left) fail("truncated");
        BYTE* p = cursor;
        cursor += n;
        left -= n;
        return p;
    }
    DWORD number() {
        DWORD value;
        memcpy(&value, take(4), 4);
        return value;
    }
    float real() {
        float value;
        memcpy(&value, take(4), 4);
        if (!(value >= -1000000 && value <= 1000000)) fail("coordinate");
        return value;
    }
    WCHAR* text() {
        DWORD n = number();
        if (n < 2 || (n & 1)) fail("string");
        auto str = reinterpret_cast<WCHAR*>(take(n));
        if (str[n / 2 - 1] || DWORD(lstrlenW(str)) != n / 2 - 1) fail("string");
        return str;
    }
    void done() { if (left) fail("trailing"); }
};
