// Font loading in the browser (the build worker): Vite gives each font file a URL.
import { setFontLoader } from './fonts';
import f0 from '@fontsource/inter/files/inter-latin-400-normal.woff?url';
import f1 from '@fontsource/inter/files/inter-latin-700-normal.woff?url';
import f2 from '@fontsource/roboto-slab/files/roboto-slab-latin-500-normal.woff?url';
import f3 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff?url';
import f4 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff?url';
import f5 from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff?url';
import f6 from '@fontsource/stardos-stencil/files/stardos-stencil-latin-700-normal.woff?url';
import f7 from '@fontsource/orbitron/files/orbitron-latin-700-normal.woff?url';
import f8 from '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff?url';
import f9 from 'hersheytext/svg_fonts/EMSReadability.svg?url';
import f10 from 'hersheytext/svg_fonts/EMSTech.svg?url';
import f11 from 'hersheytext/svg_fonts/HersheySerifMed.svg?url';
import f12 from 'hersheytext/svg_fonts/HersheyScript1.svg?url';

const URLS: Record<string, string> = {
  '@fontsource/inter/files/inter-latin-400-normal.woff': f0,
  '@fontsource/inter/files/inter-latin-700-normal.woff': f1,
  '@fontsource/roboto-slab/files/roboto-slab-latin-500-normal.woff': f2,
  '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff': f3,
  '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff': f4,
  '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff': f5,
  '@fontsource/stardos-stencil/files/stardos-stencil-latin-700-normal.woff': f6,
  '@fontsource/orbitron/files/orbitron-latin-700-normal.woff': f7,
  '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff': f8,
  'hersheytext/svg_fonts/EMSReadability.svg': f9,
  'hersheytext/svg_fonts/EMSTech.svg': f10,
  'hersheytext/svg_fonts/HersheySerifMed.svg': f11,
  'hersheytext/svg_fonts/HersheyScript1.svg': f12,
};

export function loadFontsInBrowser() {
  setFontLoader(async (file) => {
    const url = URLS[file];
    if (!url) throw new Error(`No URL for ${file}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} loading ${file}`);
    return res.arrayBuffer();
  });
}
