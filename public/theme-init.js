// Aplica el tema persistido antes del primer pintado (script externo: compatible con CSP default-src 'self').
try {
  var theme = localStorage.getItem("console.theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch (e) { /* almacenamiento no disponible: se usa el tema del sistema */ }
