// Runs in <head> before anything is drawn, so a saved Light or Dark choice never flashes the other
// theme first. src/store/theme.ts does the rest; keep the key and the values the same there.
try {
  var theme = localStorage.getItem('credit-book.theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch (error) { /* storage blocked: follow the device */ }
