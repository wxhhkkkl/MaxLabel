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

static void labelText(Graphics& g, Reader& in, const RectF& box, SolidBrush& ink) {
    const auto family = in.text();
    const auto text = in.text();
    const float points = in.real(), rotation = in.real(), spacing = in.real();
    const int style = in.number();
    const auto align = static_cast<StringAlignment>(in.number());
    const bool wrap = in.number() != 0;
    FontFamily requested(family);
    const FontFamily* face = requested.GetLastStatus() == Ok ? &requested : FontFamily::GenericSansSerif();
    Font font(face, points, style, UnitPoint);
    check(font.GetLastStatus());
    StringFormat fmt(StringFormatFlagsNoClip);
    check(fmt.SetTrimming(StringTrimmingNone));
    const auto state = g.Save();
    check(g.TranslateTransform(box.X, box.Y));
    check(g.RotateTransform(rotation));
    if (wrap) {
        check(fmt.SetAlignment(align));
        check(g.DrawString(text, -1, &font, RectF(0, 0, box.Width, box.Height), &fmt, &ink));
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
                check(g.DrawString(p, length, &font, PointF(x, 0), tight, &ink));
                x += measure(g, p, length, font, tight) + spacing;
                p = next;
            }
        } else {
            check(g.DrawString(text, -1, &font, PointF((box.Width - width) * factor, 0), &fmt, &ink));
        }
    }
    check(g.Restore(state));
}

static void bitmap(Graphics& g, Reader& in, const RectF& box) {
    const DWORD w = in.number(), h = in.number();
    if (!w || !h || w > 65535 || h > 65535) fail("bitmap-size");
    const DWORD stride = ((w + 31) / 32) * 4;
    Bitmap image(w, h, stride, PixelFormat1bppIndexed, in.take(stride * h));
    check(image.GetLastStatus());
    struct { UINT flags, count; ARGB colors[2]; } palette = {0, 2, {0xffffffff, 0xff000000}};
    check(image.SetPalette(reinterpret_cast<ColorPalette*>(&palette)));
    check(g.DrawImage(&image, box, 0, 0, REAL(w), REAL(h), UnitPixel));
}

static void page(Graphics& g, Reader& in, float width, float height, bool rotate,
                 float printableWidth, float printableHeight) {
    check(g.SetPageUnit(UnitMillimeter));
    check(g.SetTextRenderingHint(TextRenderingHintSingleBitPerPixelGridFit));
    check(g.SetSmoothingMode(SmoothingModeNone));
    check(g.SetInterpolationMode(InterpolationModeNearestNeighbor));
    check(g.SetPixelOffsetMode(PixelOffsetModeHalf));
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
        if (kind == 5) {
            bitmap(g, in, box);
            continue;
        }
        const Color color(in.number());
        SolidBrush ink(color);
        if (kind == 1) {
            labelText(g, in, box, ink);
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
            box = RectF(inset, inset, larger(.1f, printableWidth - 2 * inset),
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
