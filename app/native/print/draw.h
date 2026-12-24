#pragma once
#include "protocol.h"

namespace drawing {
using namespace Gdiplus;

static void check(Status status) {
    if (status != Ok) fail("GDI+", status);
}

static float measure(Graphics& g, const WCHAR* text, int count, const Font& font, const StringFormat* format) {
    RectF bounds;
    check(g.MeasureString(text, count, &font, PointF(0, 0), format, &bounds));
    return bounds.Width;
}

struct FaceQuery {
    bool found;
    bool bold;
};

static int CALLBACK boldFaceProc(const LOGFONTW* font, const TEXTMETRICW*, DWORD, LPARAM param) {
    auto query = reinterpret_cast<FaceQuery*>(param);
    if (!font || !query) return 1;
    query->found = true;
    if (font->lfWeight >= 700) query->bold = true;
    return 1;
}

// GDI+ bitmap rendering synthesizes bold for families without a bold face
// (e.g. SimSun), but printer DC output goes through GDI fonts and silently
// falls back to regular. Detect installed faces so we can widen those glyphs.
static bool familyHasBoldFace(const WCHAR* family) {
    struct Entry { WCHAR name[LF_FACESIZE]; bool bold; };
    static Entry cache[64];
    static int cached = 0;
    for (int i = 0; i < cached; ++i) {
        if (!lstrcmpiW(cache[i].name, family)) return cache[i].bold;
    }
    FaceQuery query = {false, false};
    HDC dc = GetDC(nullptr);
    if (dc) {
        LOGFONTW lf = {};
        lf.lfCharSet = DEFAULT_CHARSET;
        lstrcpynW(lf.lfFaceName, family, LF_FACESIZE);
        EnumFontFamiliesExW(dc, &lf, boldFaceProc, reinterpret_cast<LPARAM>(&query), 0);
        ReleaseDC(nullptr, dc);
    }
    const bool hasBold = !query.found || query.bold;
    if (cached < 64 && family && family[0]) {
        lstrcpynW(cache[cached].name, family, LF_FACESIZE);
        cache[cached].bold = hasBold;
        ++cached;
    }
    return hasBold;
}

static bool isWideChar(WCHAR ch) {
    return (ch >= 0x2E80 && ch <= 0xA4CF) || (ch >= 0xAC00 && ch <= 0xD7A3) ||
           (ch >= 0xF900 && ch <= 0xFAFF) || (ch >= 0xFE30 && ch <= 0xFE6F) ||
           (ch >= 0xFF00 && ch <= 0xFF60) || (ch >= 0xFFE0 && ch <= 0xFFE6);
}

static bool isClosingPunctuation(WCHAR ch) {
    switch (ch) {
    case 0x3001: case 0x3002: case 0xFF0C: case 0xFF1B: case 0xFF1A:
    case 0xFF01: case 0xFF1F: case 0xFF09: case 0x300D: case 0x300F:
    case 0x3011: case 0x201D: case 0x2019: case ',': case '.': case ';':
    case ':': case '!': case '?': case ')': case ']': case '}': case '%':
        return true;
    default:
        return false;
    }
}

static int trimmedLength(const WCHAR* text, int length) {
    while (length > 0 && (text[length - 1] == L' ' || text[length - 1] == L'\t')) --length;
    return length;
}

static void labelText(Graphics& g, Reader& in, const RectF& box, SolidBrush& ink, const Color& color) {
    const auto family = in.text();
    const auto text = in.text();
    const float points = in.real(), rotation = in.real(), spacing = in.real();
    const int style = in.number();
    const auto align = static_cast<StringAlignment>(in.number());
    const bool wrap = in.number() != 0;
    const float gap = in.real(), lineFactor = in.real();
    FontFamily requested(family);
    const FontFamily* face = requested.GetLastStatus() == Ok ? &requested : FontFamily::GenericSansSerif();
    WCHAR faceName[LF_FACESIZE] = {};
    face->GetFamilyName(faceName);
    const bool syntheticBold = (style & FontStyleBold) != 0 && !familyHasBoldFace(faceName);
    const int drawStyle = syntheticBold ? (style & ~FontStyleBold) : style;
    Font font(face, points, drawStyle, UnitPoint);
    check(font.GetLastStatus());
    const float emSizeMm = points * 25.4f / 72.f;
    StringFormat fmt(StringFormatFlagsNoClip);
    check(fmt.SetTrimming(StringTrimmingNone));
    const auto state = g.Save();
    check(g.TranslateTransform(box.X, box.Y));
    check(g.RotateTransform(rotation));
    auto drawRun = [&](const WCHAR* run, int length, const PointF& origin, const RectF* layout, const StringFormat* format) {
        if (!syntheticBold) {
            if (layout) check(g.DrawString(run, length, &font, *layout, format, &ink));
            else check(g.DrawString(run, length, &font, origin, format, &ink));
            return;
        }
        GraphicsPath path;
        const Status added = layout
            ? path.AddString(run, length, face, drawStyle, emSizeMm, *layout, format)
            : path.AddString(run, length, face, drawStyle, emSizeMm, origin, format);
        check(added);
        check(g.FillPath(&ink, &path));
        Pen outline(color, larger(0.01f, emSizeMm / 96.f));
        check(outline.SetLineJoin(LineJoinRound));
        check(g.DrawPath(&outline, &path));
    };
    if (wrap) {
        // GDI+ layout rectangles round each glyph advance separately and wrap
        // text that fits Chromium's box width (e.g. bold SimSun 净含量 in a
        // 40 mm box). Break lines with typographic measurements instead.
        const auto tight = StringFormat::GenericTypographic();
        const float natural = font.GetHeight(&g);
        const float lineHeight = larger(0.01f, gap >= 0 ? natural + gap : natural * (lineFactor > 0 ? lineFactor : 1));
        auto runWidth = [&](const WCHAR* run, int length) -> float {
            if (length <= 0) return 0.f;
            float width = measure(g, run, length, font, tight);
            if (syntheticBold) {
                int chars = 0;
                for (const WCHAR* q = run; q < run + length;) {
                    q = CharNextW(q);
                    ++chars;
                }
                width += emSizeMm * 0.02f * chars;
            }
            return width;
        };
        const float wideWidth = runWidth(L"中", 1);
        // MeasureString drops trailing spaces by default.
        const float spaceWidth = larger(0.f, runWidth(L"A A", 3) - 2 * runWidth(L"A", 1));
        int lineIndex = 0;
        auto drawLine = [&](const WCHAR* run, int length) {
            const int drawLength = trimmedLength(run, length);
            if (drawLength > 0) {
                float width = runWidth(run, drawLength);
                if (spacing > 0) {
                    width = -spacing;
                    for (auto q = run; q < run + drawLength; q = CharNextW(q))
                        width += (*q == L' ' ? spaceWidth : runWidth(q, int(CharNextW(q) - q))) + spacing;
                }
                const float x = align == StringAlignmentCenter ? (box.Width - width) * 0.5f
                              : align == StringAlignmentFar ? box.Width - width : 0.f;
                if (spacing > 0) {
                    float pen = x;
                    for (auto q = run; q < run + drawLength; q = CharNextW(q)) {
                        int n = int(CharNextW(q) - q);
                        drawRun(q, n, PointF(pen, lineIndex * lineHeight), nullptr, tight);
                        pen += (*q == L' ' ? spaceWidth : runWidth(q, n)) + spacing;
                    }
                } else drawRun(run, drawLength, PointF(x, lineIndex * lineHeight), nullptr, tight);
            }
            ++lineIndex;
        };
        const WCHAR* cursor = text;
        for (;;) {
            const WCHAR* paragraphEnd = cursor;
            while (*paragraphEnd && *paragraphEnd != L'\n' && *paragraphEnd != L'\r') ++paragraphEnd;
            const WCHAR* p = cursor;
            const WCHAR* lineStart = p;
            int lineLength = 0;
            float lineWidth = 0.f;
            while (p < paragraphEnd) {
                const WCHAR* tokenStart = p;
                int tokenLength = 0;
                float tokenWidth = 0.f;
                bool space = false;
                if (*p == L' ' || *p == L'\t') {
                    space = true;
                    tokenLength = 1;
                    tokenWidth = spaceWidth;
                    ++p;
                } else if (spacing > 0 || isWideChar(*p) || (*p >= 0xD800 && *p <= 0xDBFF)) {
                    const WCHAR* next = CharNextW(p);
                    tokenLength = int(next - p);
                    tokenWidth = isWideChar(*p) ? wideWidth : runWidth(p, tokenLength);
                    p = next;
                } else {
                    while (p < paragraphEnd && *p != L' ' && *p != L'\t' && !isWideChar(*p) &&
                           !(*p >= 0xD800 && *p <= 0xDBFF)) ++p;
                    tokenLength = int(p - tokenStart);
                    tokenWidth = runWidth(tokenStart, tokenLength);
                }
                const float extra = spacing > 0 && lineLength > 0 ? spacing : 0;
                if (!space && lineLength > 0 && lineWidth + extra + tokenWidth > box.Width + 0.01f &&
                    !isClosingPunctuation(*tokenStart)) {
                    drawLine(lineStart, lineLength);
                    lineStart = tokenStart;
                    lineLength = 0;
                    lineWidth = 0.f;
                }
                if (space && lineLength == 0) continue;
                if (tokenWidth > box.Width + 0.01f && lineLength == 0 && tokenLength > 1 && !space) {
                    const WCHAR* q = tokenStart;
                    while (q < tokenStart + tokenLength) {
                        const WCHAR* next = CharNextW(q);
                        const int charLength = int(next - q);
                        const float charWidth = runWidth(q, charLength);
                        if (lineLength > 0 && lineWidth + charWidth > box.Width + 0.01f) {
                            drawLine(lineStart, lineLength);
                            lineStart = q;
                            lineLength = 0;
                            lineWidth = 0.f;
                        }
                        if (lineLength == 0) lineStart = q;
                        lineLength += charLength;
                        lineWidth += charWidth;
                        q = next;
                    }
                    continue;
                }
                if (lineLength == 0) lineStart = tokenStart;
                if (lineLength > 0) lineWidth += extra;
                lineLength += tokenLength;
                lineWidth += tokenWidth;
            }
            drawLine(lineStart, lineLength);
            if (!*paragraphEnd) break;
            cursor = paragraphEnd + 1;
            if (*paragraphEnd == L'\r' && *cursor == L'\n') ++cursor;
        }
    } else {
        // Draw at a point so GDI+ cannot wrap or double-apply the alignment.
        const float width = measure(g, text, -1, font, &fmt);
        const float factor = align == StringAlignmentCenter ? 0.5f : align == StringAlignmentFar ? 1.f : 0.f;
        if (spacing > 0 && text[0] && text[1]) {
            const auto tight = StringFormat::GenericTypographic();
            int count = 0;
            for (auto p = text; *p; p = CharNextW(p)) ++count;
            float x = (box.Width - width - spacing * (count - 1)) * factor
                    + larger(0, width - measure(g, text, -1, font, tight)) / 2;
            for (auto p = text; *p;) {
                auto next = CharNextW(p);
                int length = int(next - p);
                drawRun(p, length, PointF(x, 0), nullptr, tight);
                x += measure(g, p, length, font, tight) + spacing;
                p = next;
            }
        } else {
            const auto tight = StringFormat::GenericTypographic();
            drawRun(text, -1, PointF((box.Width - measure(g, text, -1, font, tight)) * factor, 0), nullptr, tight);
        }
    }
    check(g.Restore(state));
}

static void colorBitmap(Graphics& g, const BYTE* data, DWORD length, UINT w, UINT h, const RectF& box) {
    HGLOBAL global = GlobalAlloc(GMEM_MOVEABLE, length);
    if (!global) fail("color-bitmap");
    void* memory = GlobalLock(global);
    if (!memory) { GlobalFree(global); fail("color-bitmap"); }
    memcpy(memory, data, length);
    GlobalUnlock(global);
    IStream* stream = nullptr;
    if (FAILED(CreateStreamOnHGlobal(global, TRUE, &stream))) { GlobalFree(global); fail("color-bitmap"); }
    Bitmap* image = Bitmap::FromStream(stream, FALSE);
    if (!image) { stream->Release(); fail("color-bitmap"); }
    const Status loaded = image->GetLastStatus();
    if (loaded != Ok) { delete image; stream->Release(); fail("color-bitmap", (DWORD)loaded); }
    if (image->GetWidth() != w || image->GetHeight() != h) { delete image; stream->Release(); fail("color-size"); }
    const Status status = g.DrawImage(image, box, 0, 0, REAL(w), REAL(h), UnitPixel);
    delete image;
    stream->Release();
    check(status);
}

static void bitmap(Graphics& g, Reader& in, const RectF& box, bool colorDevice) {
    const DWORD w = in.number(), h = in.number();
    if (!w || !h || w > 65535 || h > 65535) fail("bitmap-size");
    const DWORD stride = ((w + 31) / 32) * 4;
    const BYTE* mono = in.take(stride * h);
    const DWORD colorLength = in.number();
    if (colorLength > 64 * 1024 * 1024) fail("color-bitmap");
    const BYTE* color = colorLength ? in.take(colorLength) : nullptr;
    if (colorDevice && color) {
        colorBitmap(g, color, colorLength, w, h, box);
        return;
    }
    Bitmap image(w, h, stride, PixelFormat1bppIndexed, const_cast<BYTE*>(mono));
    check(image.GetLastStatus());
    struct { UINT flags, count; ARGB colors[2]; } palette = {0, 2, {0xffffffff, 0xff000000}};
    check(image.SetPalette(reinterpret_cast<ColorPalette*>(&palette)));
    check(g.DrawImage(&image, box, 0, 0, REAL(w), REAL(h), UnitPixel));
}

static void page(Graphics& g, Reader& in, float width, float height, bool rotate,
                 float printableWidth, float printableHeight, bool colorDevice, float hardX = 0, float hardY = 0) {
    check(g.SetPageUnit(UnitMillimeter));
    check(g.SetTextRenderingHint(TextRenderingHintSingleBitPerPixelGridFit));
    check(g.SetSmoothingMode(SmoothingModeNone));
    check(g.SetInterpolationMode(InterpolationModeNearestNeighbor));
    check(g.SetPixelOffsetMode(PixelOffsetModeHalf));
    // Template positions use the physical sheet origin. A printer DC starts at its printable corner.
    check(g.TranslateTransform(-hardX, -hardY));
    if (rotate) {
        check(g.TranslateTransform(width, height));
        check(g.RotateTransform(180));
    }
    DWORD count = in.number();
    if (count > 20000) fail("op-count");
    while (count--) {
        const DWORD kind = in.number();
        const float x = in.real(), y = in.real(), w = in.real(), h = in.real();
        RectF box(x, y, w, h);
        if (kind == 5 || kind == 6) {
            if (kind == 6) {
                // Preserve the integer module raster when the driver uses the requested DPI.
                const float dx = g.GetDpiX() / 25.4f, dy = g.GetDpiY() / 25.4f;
                if (dx <= 0 || dy <= 0) fail("printer-dpi");
                auto dot = [](float mm, float d) { return float(int(mm * d + (mm < 0 ? -.5f : .5f))) / d; };
                box.X = rotate ? width - dot(width - x, dx) : dot(x, dx);
                box.Y = rotate ? height - dot(height - y, dy) : dot(y, dy);
                box.Width = larger(1 / dx, dot(w, dx));
                box.Height = larger(1 / dy, dot(h, dy));
            }
            bitmap(g, in, box, colorDevice);
            continue;
        }
        const Color color(in.number());
        SolidBrush ink(color);
        if (kind == 1) {
            labelText(g, in, box, ink, color);
            continue;
        }
        const float stroke = in.real();
        Pen pen(color, stroke);
        if (kind == 2) {
            const DWORD n = in.number();
            if (n > 128) fail("dash-count");
            float dash[128];
            for (DWORD i = 0; i < n; ++i) dash[i] = smaller(1000, in.real() / larger(.01f, stroke));
            if (n > 1) check(pen.SetDashPattern(dash, n));
            check(g.DrawLine(&pen, x, y, w, h));
            continue;
        }
        const bool filled = in.number() != 0;
        if (kind == 3) {
            check(filled ? g.FillEllipse(&ink, box) : g.DrawEllipse(&pen, box));
            continue;
        }
        if (kind != 4) fail("op");
        const float radius = in.real(), inset = in.real();
        // The printer DC already starts at the printable origin.
        if (inset >= 0) {
            box = RectF((rotate ? width - printableWidth - hardX : hardX) + inset,
                        (rotate ? height - printableHeight - hardY : hardY) + inset, larger(.1f, printableWidth - 2 * inset),
                        larger(.1f, printableHeight - 2 * inset));
        }
        const float d = smaller(radius * 2, smaller(box.Width, box.Height));
        if (d <= 0) {
            check(filled ? g.FillRectangle(&ink, box) : g.DrawRectangle(&pen, box));
        } else {
            GraphicsPath path;
            check(path.AddArc(box.X, box.Y, d, d, 180, 90));
            check(path.AddArc(box.GetRight() - d, box.Y, d, d, 270, 90));
            check(path.AddArc(box.GetRight() - d, box.GetBottom() - d, d, d, 0, 90));
            check(path.AddArc(box.X, box.GetBottom() - d, d, d, 90, 90));
            check(path.CloseFigure());
            check(filled ? g.FillPath(&ink, &path) : g.DrawPath(&pen, &path));
        }
    }
    g.Flush(FlushIntentionSync);
}
}
