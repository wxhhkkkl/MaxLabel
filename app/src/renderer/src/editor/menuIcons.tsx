import { Icon, ICON_COLORS as colors } from './icons'

/** Menu commands without a corresponding toolbar button. */
function glyph(path: string, color: string) {
  return function MenuGlyph() {
    return <Icon size={20} color={color}><path d={path} /></Icon>
  }
}

export const Document = glyph('M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8 M8 16h6', colors.file)
export const Close = glyph('M5 5l14 14M19 5 5 19', '#dc5252')
export const SaveAs = glyph('M9 20H3V3h14l3 3v3 M7 3v6h9V3 M12 21l1-4 7-7 3 3-7 7z', colors.file)
export const Export = glyph('M13 3H4v18h16v-7 M11 13 21 3 M14 3h7v7', colors.history)
export const History = glyph('M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v6l4 2', colors.history)
export const Exit = glyph('M11 3H4v18h7 M9 12h13m-5-5 5 5-5 5', '#cd5148')
export const SelectAll = glyph('M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5 M7 7h10v10H7z', colors.file)
export const Keyboard = glyph('M2 5h20v14H2z M5 9h1m3 0h1m3 0h1m3 0h1 M5 12h1m3 0h1m3 0h1m3 0h1 M8 15h8', colors.edit)
export const Tools = glyph('M2 5h20v14H2z M6 9h2v2H6z M11 9h2v2h-2z M16 9h2v2h-2z M6 15h12', colors.file)
export const Status = glyph('M3 4h18v16H3z M3 14h18 M15 14v6', colors.object)
export const Layers = glyph('M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5', colors.align)
export const Home = glyph('M2 11 12 2l10 9 M5 9v12h5v-7h4v7h5V9', colors.file)
export const Info = glyph('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 11v6 M12 7v.5', colors.file)
export const Unlock = glyph('M4 10h16v11H4z M8 10V7a5 5 0 0 1 10 0 M12 14v3', colors.view)
export const Person = glyph('M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0z', colors.file)
export const License = glyph('M12 2 4 5v6q0 7 8 11 8-4 8-11V5z M8 12l3 3 5-6', colors.data)
export const Trial = glyph('M5 3h14M5 21h14M7 3v3q0 3 5 6-5 3-5 6v3M17 3v3q0 3-5 6 5 3 5 6v3M8 18h8', colors.view)
export const Scale = glyph('M2 6h20l-2 15H4z M7 10a8 8 0 0 1 10 0l-5 5z M12 15l2-5', colors.history)
export const Window = glyph('M3 4h18v16H3z M3 9h18 M6 6.5h1m3 0h1', colors.file)
export const Website = glyph('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20M12 2q-9 10 0 20 9-10 0-20', colors.object)
export const Feedback = glyph('M3 4h18v13H10l-6 5v-5H3z M7 9h10M7 13h6', colors.history)
export const Update = glyph('M12 16V2M7 7l5-5 5 5M4 14v7h16v-7', colors.data)
export const Swatch = (color: string) => function ThemeSwatch() {
  return <Icon size={20} color={color}><rect x="3" y="4" width="18" height="16" rx="3" fill={color} /><path d="M4 9h16" stroke="#fff" /></Icon>
}
export const Blue = Swatch('#3279cf')
export const Black = Swatch('#303644')
export const Silver = Swatch('#a1aab8')
export const Aqua = Swatch('#179eac')
