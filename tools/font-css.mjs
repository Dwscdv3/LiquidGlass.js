// Full builds can fall through to all 30,890 encoded characters. Standalone
// previews must never try a second URL, including when a user imports files.
const small = '../assets/NotoSansSC-UI.woff2';
const full = '../assets/NotoSansSC.woff2';
export function fontCSS(css, inline) {
  if (!css.includes(small) || !css.includes(full)) throw Error('Missing packaged font reference');
  if (!inline) return css.replaceAll('../assets/NotoSansSC', './NotoSansSC');
  const result = css
    .replace(/@font-face\s*\{[^{}]*NotoSansSC\.woff2[^{}]*\}/, '')
    .replace(/'LiquidGlass SC Extended',\s*/, '')
    .replace(small, 'data:font/woff2;base64,' + inline);
  if (result.includes('../assets/') || result.includes('LiquidGlass SC Extended'))
    throw Error('Standalone build still has a font fallback URL');
  return result;
}
