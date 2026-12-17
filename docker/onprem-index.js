/**
 * Genera src/index.onprem.html a partir de src/index.html para la compilación
 * on-premise (`npm run build:onprem`):
 *  - carga runtime-config/env.js antes de la app (URLs de la API sin recompilar);
 *  - quita el <script> de SweetAlert2 desde el CDN (la app ya lo empaqueta desde
 *    npm) para que la página no dependa de internet dentro de una red privada.
 * El archivo generado no se versiona (.gitignore).
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');

let out = src.replace(/\s*<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/sweetalert2@[^"]*"><\/script>/, '');
if (!out.includes('runtime-config/env.js')) {
  out = out.replace('</head>', '  <script src="runtime-config/env.js"></script>\n</head>');
}
if (!out.includes('runtime-config/env.js')) throw new Error('No se encontró </head> en src/index.html');

fs.writeFileSync(path.join(root, 'src', 'index.onprem.html'), out);
console.log('src/index.onprem.html generado');
