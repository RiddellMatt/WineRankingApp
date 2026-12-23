import { createReadStream, readdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { HARNESS_ENV } from './scripts/harness/env.ts'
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
  const type = (name: string) => (name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
  return {
    name: 'decanti-ocr-assets',
    configureServer(server) {
      server.middlewares.use(`/${OCR_DIR}/`, (req, res, next) => {
        const name = (req.url ?? '').split('?')[0].replace(/^\//, '')
        if (!Object.hasOwn(OCR_ASSETS, name)) return next()
        res.setHeader('Content-Type', type(name))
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

/** Where a path really points once symlinks are followed, whether or not it exists yet. */
function realPath(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    const parent = dirname(path)
    if (parent === path) return path
    try {
      // A symlink whose target isn't there yet.
      return realPath(resolvePath(parent, readlinkSync(path)))
    } catch {
      return join(realPath(parent), basename(path))
    }
  }
}

/** Keeps a harness build out of dist/, which `cap sync` ships (docs/RENDER_HARNESS.md). */
function decantiHarness(): Plugin {
  return {
    name: 'decanti-harness',
    configResolved(config) {
      const inDist = relative(realPath(resolvePath(config.root, 'dist')), realPath(resolvePath(config.root, config.build.outDir)))
      const outside = inDist === '..' || inDist.startsWith(`..${sep}`) || isAbsolute(inDist)
      if (!outside) throw new Error('A harness build must not write to dist/ or any folder in it.')
    },
  }
}

/** Drops every real VITE_ value, so the harness build only knows the fake backend. */
function useHarnessEnv(): void {
  for (const name of Object.keys(process.env)) if (name.startsWith('VITE_')) delete process.env[name]
  Object.assign(process.env, HARNESS_ENV)
}

/** What a check can ask for and a browser can't do: a store that sells, and a phone with a sign-in browser. */
function harnessStandIns() {
  const standIn = (find: RegExp, file: string) => ({ find, replacement: fileURLToPath(new URL(`./scripts/harness/${file}`, import.meta.url)) })
  return [
    ...(process.env.HARNESS_STORE === '1' ? [standIn(/^\.\.?\/(lib\/)?revenueCat$/, 'store.ts')] : []),
    ...(process.env.HARNESS_PHONE === '1' ? [standIn(/^(\.\.?\/(lib\/)?platform|@capacitor\/(app|browser))$/, 'phone.ts')] : []),
  ]
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  // `--mode harness` builds the app bundle for scripts/harness, never for release.
  const isHarness = command === 'build' && mode === 'harness'
  const isMobile = mode === 'mobile' || isHarness
  if (isHarness) useHarnessEnv()

  return {
    // Capacitor loads bundled assets from the app filesystem (relative paths).
    base: isMobile ? './' : '/',
    // Compile-time only: no env var, URL or stored setting can turn it on.
    define: { __HARNESS__: JSON.stringify(isHarness) },
    // `envDir: false` also skips .env files, so .env.local is never read.
    ...(isHarness ? { envDir: false as const, build: { outDir: 'dist-harness' } } : {}),
    ...(isHarness ? { resolve: { alias: harnessStandIns() } } : {}),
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
      ...(isHarness ? [decantiHarness()] : []),
    ],
  }
})
