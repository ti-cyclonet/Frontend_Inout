/**
 * El package-lock.json se genera en Windows y solo trae los binarios nativos
 * de win32 (esbuild, rollup, lmdb, msgpackr-extract). Para compilar en la
 * imagen Docker (Linux x64) se instala, en la misma ruta y con la misma versión
 * exacta, el equivalente linux-x64 de cada uno. Se corre después de
 * `npm ci --ignore-scripts` y antes de `npm rebuild`.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const lock = require(path.join(root, 'package-lock.json')).packages;
const tmp = fs.mkdtempSync('/tmp/binarios-');

for (const [ruta, info] of Object.entries(lock)) {
  if (!/win32-x64/.test(ruta)) continue;
  const linuxRuta = ruta.replace('win32-x64-msvc', 'linux-x64-gnu').replace('win32-x64', 'linux-x64');
  if (lock[linuxRuta]) continue; // ya está en el lockfile
  const nombre = linuxRuta.slice(linuxRuta.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const destino = path.join(root, linuxRuta);
  if (fs.existsSync(destino)) continue;

  const tgz = execFileSync('npm', ['pack', `${nombre}@${info.version}`, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim().split('\n').pop();
  fs.mkdirSync(destino, { recursive: true });
  execFileSync('tar', ['-xzf', path.join(tmp, tgz), '-C', destino, '--strip-components=1']);
  console.log(`+ ${nombre}@${info.version} -> ${linuxRuta}`);
}
