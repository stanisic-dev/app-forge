export const html = `<!doctype html>
<html><head><link rel="stylesheet" href="style.css"></head>
<body><button id="b">0</button><script src="app.js"></script></body></html>`;
export const css = 'button { padding: 8px; }';
export const js =
  'const b = document.getElementById("b");\nb.onclick = () => { b.textContent = String(Number(b.textContent) + 1); };';

export const writeAll = (extra = '') => `<plan>
1. Markup
2. Styles and logic
</plan>
<write path="index.html">${html}</write>
<write path="style.css">${css}</write>
<write path="app.js">${js}</write>
${extra}`;
