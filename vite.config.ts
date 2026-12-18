import { createReadStream, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { APP_STORE_URL } from './src/brand.ts'
import { OCR_ASSETS, OCR_DIR } from './src/ocrAssets.ts'

const require = createRequire(import.meta.url)

/**
 * Ships the Tesseract worker, cores and English data with the app
 * (src/ocrAssets.ts), so on-device OCR works offline and never calls a CDN.
 * Copied into the mobile build only (the website build ships no app code);
 * served from node_modules by the dev server, which runs the app.
 */
function decantiOcrAssets(emit: boolean): Plugin {
  const resolve = (name: string) => require.resolve(OCR_ASSETS[name])
  const types: Record<string, string> = { '.js': 'text/javascript', '.gz': 'application/gzip' }
  return {
    name: 'decanti-ocr-assets',
    configureServer(server) {
      server.middlewares.use(`/${OCR_DIR}/`, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '')
        if (!Object.hasOwn(OCR_ASSETS, name)) return next()
        res.setHeader('Content-Type', types[name.slice(name.lastIndexOf('.'))])
        createReadStream(resolve(name)).pipe(res)
      })
    },
    generateBundle() {
      if (!emit) return
      for (const name of Object.keys(OCR_ASSETS)) {
        this.emitFile({ type: 'asset', fileName: `${OCR_DIR}/${name}`, source: readFileSync(resolve(name)) })
      }
    },
  }
}

/**
 * decantiwine.com is a landing page that sends people to the App Store and
 * Google Play. The website build swaps index.html for site/index.html, so no
 * app code ships to the web. `npm run dev` still runs the app in a browser for
 * development, and `--mode mobile` builds the app for Capacitor.
 */
function decantiSite(): Plugin {
  let outDir = 'dist'
  return {
    name: 'decanti-site',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    transformIndexHtml: {
      order: 'pre',
      handler() {
        return readFileSync(new URL('./site/index.html', import.meta.url), 'utf8')
      },
    },
    // iOS Smart App Banner on every page, once the App Store listing exists.
    closeBundle() {
      const appId = APP_STORE_URL.match(/\/id(\d+)/)?.[1]
      const banner = appId ? `<meta name="apple-itunes-app" content="app-id=${appId}" />` : ''
      for (const file of readdirSync(outDir)) {
        if (!file.endsWith('.html')) continue
        const path = join(outDir, file)
        const html = readFileSync(path, 'utf8')
        if (html.includes('<!-- decanti:app-banner -->')) {
          writeFileSync(path, html.replace('<!-- decanti:app-banner -->', banner))
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const isMobile = mode === 'mobile'

  return {
    // Capacitor loads bundled assets from the app filesystem (relative paths).
    base: isMobile ? './' : '/',
    plugins: [
      react(),
      {
        name: 'decanti-native-app-html-class',
        transformIndexHtml(html) {
          if (!isMobile) return html
          return html.replace('<html lang="en">', '<html lang="en" class="native-app">')
        },
      },
      decantiOcrAssets(isMobile),
      ...(isMobile ? [] : [decantiSite()]),
    ],
  }
})
