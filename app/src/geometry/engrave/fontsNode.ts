// Font loading for Node (tests and scripts): reads font files from node_modules.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { setFontLoader } from './fonts';

const require = createRequire(import.meta.url);

export function loadFontsFromDisk() {
  setFontLoader(async (file) => {
    const b = await readFile(require.resolve(file));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  });
}
