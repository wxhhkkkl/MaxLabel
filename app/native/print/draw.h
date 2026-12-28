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

// Font linking: Latin/ASCII runs use the first family of the stack (e.g. Arial)
// while CJK glyphs use the stack's Chinese carrier face (e.g. SimSun). A single
// GDI+ font would draw spaces and digits with the Chinese face's wider metrics.
static bool isCjkChar(WCHAR ch) {
    return (ch >= 0x2E80 && ch <= 0x9FFF) || (ch >= 0xAC00 && ch <= 0xD7AF) ||
           (ch >= 0xF900 && ch <= 0xFAFF) || (ch >= 0xFE30 && ch <= 0xFE4F) ||
           (ch >= 0xFF00 && ch <= 0xFFEF);
}

static WCHAR asciiLower(WCHAR ch) {
    return (ch >= L'A' && ch <= L'Z') ? WCHAR(ch + (L'a' - L'A')) : ch;
}

static bool containsIgnoreCase(const WCHAR* text, const WCHAR* needle) {
    if (!needle || !*needle) return true;
    for (const WCHAR* p = text; p && *p; ++p) {
        const WCHAR* a = p;
        const WCHAR* b = needle;
        while (*a && *b && asciiLower(*a) == asciiLower(*b)) { ++a; ++b; }
        if (!*b) return true;
    }
    return false;
}

static bool isCjkFamilyName(const WCHAR* name) {
    if (!name || !*name) return false;
    for (const WCHAR* p = name; *p; ++p) if (*p >= 0x2E80) return true;
    static const WCHAR* const ascii[] = {
        L"simsun", L"simhei", L"simkai", L"simfang", L"nsimsun", L"yahei", L"msyh",
        L"kaiti", L"fangsong", L"dengxian", L"noto sans cjk", L"source han", L"pingfang",
        L"hiragino", L"jhenghei", L"msjh"
    };
    for (const WCHAR* alias : ascii) if (containsIgnoreCase(name, alias)) return true;
    return false;
}

static void parseFontStack(const WCHAR* stack, WCHAR* primary, WCHAR* cjk) {
    primary[0] = 0;
    cjk[0] = 0;
    const WCHAR* p = stack ? stack : L"";
    for (;;) {
        const WCHAR* comma = p;
        while (*comma && *comma != L',') ++comma;
        const WCHAR* begin = p;
        const WCHAR* end = comma;
        while (begin < end && (*begin == L' ' || *begin == L'\t' || *begin == L'\'' || *begin == L'"')) ++begin;
        while (end > begin && (end[-1] == L' ' || end[-1] == L'\t' || end[-1] == L'\'' || end[-1] == L'"')) --end;
        int length = int(end - begin);
        if (length > 0) {
            WCHAR token[LF_FACESIZE] = {};
            int copy = length < LF_FACESIZE - 1 ? length : LF_FACESIZE - 1;
            for (int i = 0; i < copy; ++i) token[i] = begin[i];
            if (!primary[0]) lstrcpynW(primary, token, LF_FACESIZE);
            if (!cjk[0] && isCjkFamilyName(token)) lstrcpynW(cjk, token, LF_FACESIZE);
        }
        if (!*comma) break;
        p = comma + 1;
    }
    if (!primary[0]) lstrcpynW(primary, L"Arial", LF_FACESIZE);
    if (!cjk[0]) lstrcpynW(cjk, isCjkFamilyName(primary) ? primary : L"宋体", LF_FACESIZE);
}

static void labelText(Graphics& g, Reader& in, const RectF& box, SolidBrush& ink, const Color& color) {
    const auto familyStack = in.text();
    const auto text = in.text();
    const float points = in.real(), rotation = in.real(), spacing = in.real(), widthScaleRaw = in.real();
    const int style = in.number();
    const auto align = static_cast<StringAlignment>(in.number());
    const bool wrap = in.number() != 0;
    const float gap = in.real(), lineFactor = in.real();
    const float widthScale = (widthScaleRaw >= 0.1f && widthScaleRaw <= 10.f) ? widthScaleRaw : 1.f;
    WCHAR primaryName[LF_FACESIZE] = {}, cjkName[LF_FACESIZE] = {};
    parseFontStack(familyStack, primaryName, cjkName);
    FontFamily requestedPrimary(primaryName), requestedCjk(cjkName);
    const FontFamily* facePrimary = requestedPrimary.GetLastStatus() == Ok ? &requestedPrimary : FontFamily::GenericSansSerif();
    const FontFamily* faceCjk = requestedCjk.GetLastStatus() == Ok ? &requestedCjk : facePrimary;
    auto faceStyle = [&](const FontFamily* face, bool& synthetic, int& drawStyle) {
        WCHAR faceName[LF_FACESIZE] = {};
        face->GetFamilyName(faceName);
        synthetic = (style & FontStyleBold) != 0 && !familyHasBoldFace(faceName);
        drawStyle = synthetic ? (style & ~FontStyleBold) : style;
    };
    bool syntheticPrimary = false, syntheticCjk = false;
    int drawStylePrimary = 0, drawStyleCjk = 0;
    faceStyle(facePrimary, syntheticPrimary, drawStylePrimary);
    faceStyle(faceCjk, syntheticCjk, drawStyleCjk);
    Font fontPrimary(facePrimary, points, drawStylePrimary, UnitPoint);
    check(fontPrimary.GetLastStatus());
    Font fontCjk(faceCjk, points, drawStyleCjk, UnitPoint);
    check(fontCjk.GetLastStatus());
    const float emSizeMm = points * 25.4f / 72.f;
    const float localWidth = larger(0.01f, box.Width / widthScale);
    const float localSpacing = spacing / widthScale;
    const bool splitFonts = lstrcmpiW(primaryName, cjkName) != 0;
    auto fontIndexAt = [&](const WCHAR* p) -> int {
        if (!splitFonts) return 0;
        const WCHAR ch = *p;
        if (ch >= 0xD800 && ch <= 0xDBFF) return 1;
        return isCjkChar(ch) ? 1 : 0;
    };
    bool hasWide = false, hasNarrow = false;
    for (const WCHAR* p = text; *p;) {
        const WCHAR* next = CharNextW(p);
        const int idx = fontIndexAt(p);
        if (idx == 1) hasWide = true;
        else hasNarrow = true;
        p = next;
    }
    const bool mixed = splitFonts && hasWide && hasNarrow;
    StringFormat fmt(StringFormatFlagsNoClip);
    check(fmt.SetTrimming(StringTrimmingNone));
    StringFormat* tightObject = StringFormat::GenericTypographic()->Clone();
    check(tightObject->SetFormatFlags(tightObject->GetFormatFlags() | StringFormatFlagsMeasureTrailingSpaces));
    const StringFormat* tight = tightObject;
    const auto state = g.Save();
    check(g.TranslateTransform(box.X, box.Y));
    check(g.RotateTransform(rotation));
    if (widthScale != 1.f) check(g.ScaleTransform(widthScale, 1));
    auto faceOf = [&](int idx) -> const FontFamily* { return idx ? faceCjk : facePrimary; };
    auto fontOf = [&](int idx) -> Font& { return idx ? fontCjk : fontPrimary; };
    auto syntheticOf = [&](int idx) -> bool { return idx ? syntheticCjk : syntheticPrimary; };
    auto drawStyleOf = [&](int idx) -> int { return idx ? drawStyleCjk : drawStylePrimary; };
    auto ascentOf = [&](int idx) -> REAL {
        const UINT16 em = faceOf(idx)->GetEmHeight(drawStyleOf(idx));
        const UINT16 ascent = faceOf(idx)->GetCellAscent(drawStyleOf(idx));
        return (em && ascent && ascent < em * 3) ? emSizeMm * REAL(ascent) / REAL(em) : emSizeMm * 0.88f;
    };
    auto countChars = [&](const WCHAR* run, int length) -> int {
        int chars = 0;
        const WCHAR* end = run + length;
        for (const WCHAR* p = run; p < end; p = CharNextW(p)) ++chars;
        return chars;
    };
    auto drawWith = [&](int idx, const WCHAR* run, int length, const PointF& origin, const RectF* layout, const StringFormat* format) {
        const bool syntheticBold = syntheticOf(idx);
        Font& font = fontOf(idx);
        if (!syntheticBold) {
            if (layout) check(g.DrawString(run, length, &font, *layout, format, &ink));
            else check(g.DrawString(run, length, &font, origin, format, &ink));
            return;
        }
        GraphicsPath path;
        const Status added = layout
            ? path.AddString(run, length, faceOf(idx), drawStyleOf(idx), emSizeMm, *layout, format)
            : path.AddString(run, length, faceOf(idx), drawStyleOf(idx), emSizeMm, origin, format);
        check(added);
        check(g.FillPath(&ink, &path));
        Pen outline(color, larger(0.01f, emSizeMm / 96.f));
        check(outline.SetLineJoin(LineJoinRound));
        check(g.DrawPath(&outline, &path));
    };
    auto measureWith = [&](int idx, const WCHAR* run, int length, const StringFormat* format, bool syntheticAllowance) -> REAL {
        if (length <= 0) return 0.f;
        float width = measure(g, run, length, fontOf(idx), format);
        if (syntheticAllowance && syntheticOf(idx)) width += emSizeMm * 0.02f * countChars(run, length);
        return width;
    };
    auto runWidth = [&](const WCHAR* run, int length) -> REAL {
        const WCHAR* end = run + length;
        REAL width = 0.f;
        for (const WCHAR* p = run; p < end;) {
            const int idx = fontIndexAt(p);
            const WCHAR* q = p;
            while (q < end) {
                const WCHAR* next = CharNextW(q);
                if (next > end || fontIndexAt(q) != idx) break;
                q = next;
            }
            width += measureWith(idx, p, int(q - p), tight, true);
            p = q;
        }
        return width;
    };
    const REAL baselineAscent = ascentOf(mixed ? 0 : (hasWide ? 1 : 0));
    auto drawMixedLine = [&](const WCHAR* run, int length, REAL x, REAL y, const StringFormat* format, bool syntheticAllowance) {
        const WCHAR* end = run + length;
        for (const WCHAR* p = run; p < end;) {
            const int idx = fontIndexAt(p);
            const WCHAR* q = p;
            while (q < end) {
                const WCHAR* next = CharNextW(q);
                if (next > end || fontIndexAt(q) != idx) break;
                q = next;
            }
            const int segLength = int(q - p);
            const REAL segWidth = measureWith(idx, p, segLength, format, syntheticAllowance);
            const REAL yOffset = baselineAscent - ascentOf(idx);
            drawWith(idx, p, segLength, PointF(x, y + yOffset), nullptr, format);
            x += segWidth;
            p = q;
        }
    };
    if (wrap) {
        const int primaryIdx = mixed ? 0 : (hasWide ? 1 : 0);
        // GDI+ layout rectangles round each glyph advance separately and wrap
        // text that fits Chromium's box width (e.g. bold SimSun 净含量 in a
        // 40 mm box). Break lines with typographic measurements instead.
        const REAL naturalLineHeight = fontOf(primaryIdx).GetHeight(&g);
        const REAL lineHeight = larger(0.01f, gap >= 0 ? naturalLineHeight + gap : naturalLineHeight * (lineFactor > 0 ? lineFactor : 1));
        auto spacedLineWidth = [&](const WCHAR* run, int length) -> REAL {
            REAL width = 0.f;
            int chars = 0;
            const WCHAR* limit = run + length;
            for (const WCHAR* p = run; p < limit;) {
                const WCHAR* next = CharNextW(p);
                width += measureWith(fontIndexAt(p), p, int(next - p), tight, true);
                ++chars;
                p = next;
            }
            return chars > 0 ? width + localSpacing * (chars - 1) : 0.f;
        };
        auto drawSpacedLine = [&](const WCHAR* run, int length, REAL x, REAL y) {
            const WCHAR* limit = run + length;
            for (const WCHAR* p = run; p < limit;) {
                const WCHAR* next = CharNextW(p);
                const int n = int(next - p);
                const int idx = fontIndexAt(p);
                const REAL glyphWidth = measureWith(idx, p, n, tight, true);
                const REAL offsetY = mixed ? baselineAscent - ascentOf(idx) : 0.f;
                drawWith(idx, p, n, PointF(x, y + offsetY), nullptr, tight);
                x += glyphWidth + localSpacing;
                p = next;
            }
        };
        int lineIndex = 0;
        auto drawLine = [&](const WCHAR* run, int length) {
            const int drawLength = trimmedLength(run, length);
            if (drawLength > 0) {
                const bool withSpacing = localSpacing > 0 && drawLength > 0;
                const REAL width = withSpacing ? spacedLineWidth(run, drawLength) : runWidth(run, drawLength);
                const REAL x = align == StringAlignmentCenter ? (localWidth - width) * 0.5f
                             : align == StringAlignmentFar ? localWidth - width : 0.f;
                if (withSpacing) drawSpacedLine(run, drawLength, x, lineIndex * lineHeight);
                else if (mixed) drawMixedLine(run, drawLength, x, lineIndex * lineHeight, tight, true);
                else drawWith(primaryIdx, run, drawLength, PointF(x, lineIndex * lineHeight), nullptr, tight);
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
            REAL lineWidth = 0.f;
            while (p < paragraphEnd) {
                const WCHAR* tokenStart = p;
                int tokenLength = 0;
                REAL tokenWidth = 0.f;
                bool space = false;
                int tokenIdx = 0;
                if (*p == L' ' || *p == L'\t') {
                    space = true;
                    tokenLength = 1;
                    tokenIdx = 0;
                    tokenWidth = measureWith(0, p, 1, tight, true);
                    ++p;
                } else if (localSpacing > 0 || isWideChar(*p) || (*p >= 0xD800 && *p <= 0xDBFF)) {
                    const WCHAR* next = CharNextW(p);
                    tokenLength = int(next - p);
                    tokenIdx = fontIndexAt(p);
                    tokenWidth = measureWith(tokenIdx, p, tokenLength, tight, true);
                    p = next;
                } else {
                    while (p < paragraphEnd && *p != L' ' && *p != L'\t' && !isWideChar(*p) &&
                           !(*p >= 0xD800 && *p <= 0xDBFF)) ++p;
                    tokenLength = int(p - tokenStart);
                    tokenIdx = fontIndexAt(tokenStart);
                    tokenWidth = measureWith(tokenIdx, tokenStart, tokenLength, tight, true);
                }
                const REAL extra = localSpacing > 0 && lineLength > 0 ? localSpacing : 0;
                if (!space && lineLength > 0 && lineWidth + extra + tokenWidth > localWidth + 0.01f &&
                    !isClosingPunctuation(*tokenStart)) {
                    drawLine(lineStart, lineLength);
                    lineStart = tokenStart;
                    lineLength = 0;
                    lineWidth = 0.f;
                }
                if (space && lineLength == 0) continue;
                if (tokenWidth > localWidth + 0.01f && lineLength == 0 && tokenLength > 1 && !space) {
                    const WCHAR* q = tokenStart;
                    while (q < tokenStart + tokenLength) {
                        const WCHAR* next = CharNextW(q);
                        const int charLength = int(next - q);
                        const int charIdx = fontIndexAt(q);
                        const REAL charWidth = measureWith(charIdx, q, charLength, tight, true);
                        if (lineLength > 0 && lineWidth + charWidth > localWidth + 0.01f) {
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
        const int primaryIdx = mixed ? 0 : (hasWide ? 1 : 0);
        if (localSpacing > 0 && text[0] && text[1]) {
            int count = countChars(text, int(lstrlenW(text)));
            REAL total = 0.f;
            for (const WCHAR* p = text; *p;) {
                const WCHAR* next = CharNextW(p);
                const int idx = fontIndexAt(p);
                total += measureWith(idx, p, int(next - p), tight, false);
                p = next;
            }
            total += localSpacing * (count - 1);
            const float factor = align == StringAlignmentCenter ? 0.5f : align == StringAlignmentFar ? 1.f : 0.f;
            REAL x = (localWidth - total) * factor;
            for (const WCHAR* p = text; *p;) {
                const WCHAR* next = CharNextW(p);
                const int idx = fontIndexAt(p);
                const REAL width = measureWith(idx, p, int(next - p), tight, false);
                drawWith(idx, p, int(next - p), PointF(x, baselineAscent - ascentOf(idx)), nullptr, tight);
                x += width + localSpacing;
                p = next;
            }
        } else if (mixed) {
            const float factor = align == StringAlignmentCenter ? 0.5f : align == StringAlignmentFar ? 1.f : 0.f;
            const REAL width = runWidth(text, int(lstrlenW(text)));
            drawMixedLine(text, int(lstrlenW(text)), (localWidth - width) * factor, 0.f, tight, false);
        } else {
            Font& font = fontOf(primaryIdx);
            const float width = measure(g, text, -1, font, tight);
            const float factor = align == StringAlignmentCenter ? 0.5f : align == StringAlignmentFar ? 1.f : 0.f;
            drawWith(primaryIdx, text, -1, PointF((localWidth - width) * factor, 0), nullptr, tight);
        }
    }
    delete tightObject;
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
    const bool opaque = in.number() != 0;
    if (colorDevice && color) {
        colorBitmap(g, color, colorLength, w, h, box);
        return;
    }
    if (!opaque) {
        // Transparent object bitmap: only black pixels are ink; white pixels must
        // leave earlier text/shapes visible (fabric preview compositing semantics).
        Bitmap mask(w, h, PixelFormat32bppARGB);
        check(mask.GetLastStatus());
        BitmapData bits = {};
        Rect lock(0, 0, int(w), int(h));
        check(mask.LockBits(&lock, ImageLockModeWrite, PixelFormat32bppARGB, &bits));
        for (DWORD y = 0; y < h; ++y) {
            auto row = static_cast<BYTE*>(bits.Scan0) + y * bits.Stride;
            const BYTE* source = mono + y * stride;
            for (DWORD x = 0; x < w; ++x) {
                const bool ink = (source[x >> 3] & (0x80 >> (x & 7))) != 0;
                row[x * 4 + 0] = 0;
                row[x * 4 + 1] = 0;
                row[x * 4 + 2] = 0;
                row[x * 4 + 3] = ink ? 255 : 0;
            }
        }
        mask.UnlockBits(&bits);
        check(g.DrawImage(&mask, box, 0, 0, REAL(w), REAL(h), UnitPixel));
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
