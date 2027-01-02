import { cpSync, createReadStream, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath, sep } from 'node:path'
import { defineConfig, type Plugin, type ResolvedConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { FETCH_APPLE_LOGO, missingAppleLogo } from './scripts/apple-sign-in-logo.ts'
import { HARNESS_ENV } from './scripts/harness/env.ts'
import { liveBadges, withBadges, type LiveBadge } from './scripts/store-badges.ts'
import { APP_STORE_LIVE, APP_STORE_URL, PLAY_STORE_LIVE } from './src/brand.ts'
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
  let badges: LiveBadge[] = []
  return {
    name: 'decanti-site',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
      // Before anything is written, so a live store without its badge stops the build.
      badges = liveBadges({ 'app-store': APP_STORE_LIVE, 'play-store': PLAY_STORE_LIVE })
    },
    transformIndexHtml: {
      order: 'pre',
      handler() {
        return readFileSync(new URL('./site/index.html', import.meta.url), 'utf8')
      },
    },
    // The home page's pictures, which the app never ships. Once a listing is live: its
    // store badge, and the iOS Smart App Banner.
    closeBundle() {
      cpSync(new URL('./site/home', import.meta.url), join(outDir, 'home'), { recursive: true })
      if (badges.length > 0) mkdirSync(join(outDir, 'badges'), { recursive: true })
      for (const { file, source } of badges) writeFileSync(join(outDir, 'badges', file), source)
      const appId = APP_STORE_URL.match(/\/id(\d+)/)?.[1]
      const banner = appId ? `<meta name="apple-itunes-app" content="app-id=${appId}" />` : ''
      for (const file of readdirSync(outDir)) {
        if (!file.endsWith('.html')) continue
        const path = join(outDir, file)
        const html = readFileSync(path, 'utf8')
        const built = withBadges(html, badges).replace('<!-- decanti:app-banner -->', banner)
        if (built !== html) writeFileSync(path, built)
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

/** Whether a build writes to dist/, which `cap sync` ships, or any folder in it. */
function writesToDist({ root, build }: ResolvedConfig): boolean {
  const inDist = relative(realPath(resolvePath(root, 'dist')), realPath(resolvePath(root, build.outDir)))
  return !(inDist === '..' || inDist.startsWith(`..${sep}`) || isAbsolute(inDist))
}

/** Keeps a harness build out of dist/ (docs/RENDER_HARNESS.md). */
function decantiHarness(): Plugin {
  return {
    name: 'decanti-harness',
    configResolved(config) {
      if (writesToDist(config)) throw new Error('A harness build must not write to dist/ or any folder in it.')
    },
  }
}

/**
 * Apple's logo is fetched, never committed (scripts/fetch-apple-sign-in-logo.mjs).
 * The app can't be built into dist/ without it, so no build ships an Apple button
 * with no logo. Anywhere else (the dev server, the harness, a test) it only warns.
 */
function decantiAppleLogo(): Plugin {
  return {
    name: 'decanti-apple-logo',
    configResolved(config) {
      if (config.server.middlewareMode) return // A test loading one module.
      const missing = missingAppleLogo()
      if (missing.length === 0) return
      const message = `Apple's sign-in logo is missing or altered (${missing.join(', ')}). Run: ${FETCH_APPLE_LOGO}`
      if (config.command === 'build' && writesToDist(config)) throw new Error(`${message}\nThe app must not ship without it: App Review checks this button.`)
      console.warn(`\n*** ${message} ***\n`)
    },
  }
}

/** Drops every real VITE_ value, so the harness build only knows the fake backend. */
function useHarnessEnv(): void {
  for (const name of Object.keys(process.env)) if (name.startsWith('VITE_')) delete process.env[name]
  Object.assign(process.env, HARNESS_ENV)
  // Analytics is off without a key; the stand-in that takes its events needs one.
  if (process.env.HARNESS_EVENTS === '1') process.env.VITE_POSTHOG_KEY = 'harness'
}

/** What a check can ask for and a browser can't do: a store that sells, the phone's own tab bar, a phone with a sign-in browser, and analytics events it can read. */
function harnessStandIns() {
  const standIn = (find: RegExp, file: string) => ({ find, replacement: fileURLToPath(new URL(`./scripts/harness/${file}`, import.meta.url)) })
  return [
    ...(process.env.HARNESS_STORE === '1' ? [standIn(/^\.\.?\/(lib\/)?revenueCat$/, 'store.ts')] : []),
    ...(process.env.HARNESS_TAB_BAR === '1' ? [standIn(/^\.\.?\/(lib\/)?nativeTabBar$/, 'tabBar.ts')] : []),
    ...(process.env.HARNESS_PHONE === '1' ? [standIn(/^(\.\.?\/(lib\/)?platform|@capacitor\/(app|browser|filesystem)|@capacitor-community\/admob)$/, 'phone.ts')] : []),
    ...(process.env.HARNESS_EVENTS === '1' ? [standIn(/^posthog-js$/, 'posthog.ts')] : []),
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
    ...(isHarness ? { envDir: false as const } : {}),
    // Vite's default targets, with Safari and iOS 16.0 for 16.4: at 16.4 the build
    // writes `max-width: 719px` as `width<=719px`, which older ones drop with every
    // rule inside it (#704). The app needs iOS 16.4, so that is a second guard.
    // Without the others, the build drops the -webkit- styles an Android WebView
    // before 120 needs.
    build: { cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.0', 'ios16.0'], ...(isHarness ? { outDir: 'dist-harness' } : {}) },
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
      // The website ships no app code, so its build never needs the logo.
      ...(isMobile || command === 'serve' ? [decantiAppleLogo()] : []),
    ],
  }
})
