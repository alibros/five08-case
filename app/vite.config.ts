import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The app is served at /case/ on the Five08 site, and builds into dist/case so the same output
// works when this project is deployed on its own (see vercel.json).
const BASE = '/case/'

// ModularGrid doesn't allow cross-site requests, so the rack import asks our own server for the
// rack page instead: Vite's proxy here, a rewrite in vercel.json once deployed. A static copy of
// the app with neither takes a saved rack page.
const modulargrid = {
  [`${BASE}modulargrid`]: {
    target: 'https://modulargrid.net',
    changeOrigin: true,
    rewrite: (path: string) => path.slice(`${BASE}modulargrid`.length),
  },
}

// https://vite.dev/config/
export default defineConfig({
  base: BASE,
  plugins: [react()],
  build: {
    outDir: `dist${BASE}`,
    emptyOutDir: true,
    // The app, and a view-only 3D page the Five08 front page embeds.
    rollupOptions: { input: { main: 'index.html', embed: 'embed/index.html' } },
  },
  server: { proxy: modulargrid },
  preview: { proxy: modulargrid },
})
