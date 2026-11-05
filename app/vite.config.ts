import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// ModularGrid doesn't allow cross-site requests, so when the app runs locally (dev or preview) the
// rack import asks this server to fetch the rack page instead. A static copy of the app has no
// proxy; the import then takes a saved rack page.
const modulargrid = {
  '/modulargrid': { target: 'https://modulargrid.net', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/modulargrid/, '') },
}

export default defineConfig({
  plugins: [react()],
  server: { proxy: modulargrid },
  preview: { proxy: modulargrid },
})
