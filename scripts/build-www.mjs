// Copia los archivos de la web a www/, que es lo que Capacitor empaqueta
// dentro del APK. La web sigue publicándose desde la raíz del repositorio.
import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out  = join(root, 'www');

const FILES = [
  'index.html', 'styles.css', 'script.js', 'sounds.js', 'extras.js',
  'manifest.json', 'icon.svg',
  'bombo.wav', 'platillo.wav', 'redoblante.wav',
  'vendor',
];

// copyFileSync sobrescribe en sitio: fs.cpSync falla en carpetas de OneDrive.
function copy(src, dest) {
  if (statSync(src).isDirectory()) {
    mkdirSync(dest, { recursive: true });
    for (const name of readdirSync(src)) copy(join(src, name), join(dest, name));
  } else {
    copyFileSync(src, dest);
  }
}

mkdirSync(out, { recursive: true });
for (const f of FILES) copy(join(root, f), join(out, f));
console.log(`www/ lista con ${FILES.length} entradas`);
