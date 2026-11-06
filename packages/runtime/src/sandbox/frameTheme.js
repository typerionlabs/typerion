// The page's theme from the first paint, before any script of the frame's own runs. A frame whose color
// scheme differs from the page's gets an opaque backdrop from the browser.
const theme = new URLSearchParams(location.search).get('theme');
if (theme === 'light' || theme === 'dark') {
  document.documentElement.style.colorScheme = theme;
}
