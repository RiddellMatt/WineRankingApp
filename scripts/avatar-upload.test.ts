import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

/**
 * Issue #407: profile photos go to a public bucket, so the original file (with
 * EXIF such as GPS) must never be uploaded or left behind. Runs the real
 * uploadAvatar with a fake canvas and Supabase client. The real re-encode is a
 * browser feature: the pull request records a Chromium run with real photos.
 */

const UID = '3f6c2a1e-8b4d-4c1a-9e2f-7a5b6c8d9e01'
const URL_BASE = 'https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars'

const g = globalThis as Record<string, unknown>
const draws: string[] = []
let canvasSize = [0, 0]
let bitmapSize = [4032, 3024]
g.createImageBitmap = async (file: { name?: string }) => {
  if (!file.name || file.name.startsWith('broken')) throw new Error('decode failed')
  return { width: bitmapSize[0], height: bitmapSize[1], close: () => {} }
}
g.Image = class {
  onerror?: () => void
  set src(_v: string) {
    setTimeout(() => this.onerror?.(), 0)
  }
}
g.FileReader = class {
  result = ''
  onload?: () => void
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`
      this.onload?.()
    })
  }
}
g.document = {
  createElement: () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: '',
        fillRect() {
          draws.push(`fill ${this.fillStyle}`)
        },
        drawImage: () => draws.push('image'),
      }),
      toBlob: (done: (b: Blob) => void, type: string) => {
        canvasSize = [canvas.width, canvas.height]
        done(new Blob(['re-encoded'], { type }))
      },
    }
    return canvas
  },
}

let files: string[] = []
let calls: string[] = []
let uploaded: { path: string; body: File; contentType: string } | undefined
let failCleanup = false
let failSave = false
let hangList = false
g.__supabase = {
  auth: { getUser: async () => ({ data: { user: { id: UID } } }) },
  storage: {
    from: (bucket: string) => ({
      upload: async (path: string, body: File, opts: { contentType: string }) => {
        calls.push('upload')
        assert.equal(bucket, 'avatars')
        uploaded = { path, body, contentType: opts.contentType }
        if (!files.includes(path)) files.push(path)
        return { error: null }
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `${URL_BASE}/${path}` } }),
      list: async (folder: string) => {
        calls.push('list')
        if (hangList) return new Promise(() => {})
        return { data: files.map((p) => ({ name: p.slice(folder.length + 1) })), error: null }
      },
      remove: async (paths: string[]) => {
        calls.push('remove')
        if (failCleanup) return { data: null, error: { message: 'storage is down' } }
        files = files.filter((p) => !paths.includes(p))
        return { data: [], error: null }
      },
    }),
  },
  from: () => ({
    update: (row: { avatar_url: string }) => ({
      eq: () => ({
        select: () => ({
          single: async () => {
            calls.push('save')
            return failSave
              ? { data: null, error: { message: 'save failed' } }
              : { data: { id: UID, display_name: 'Ada', email: 'a@example.com', ...row }, error: null }
          },
        }),
      }),
    }),
  }),
}

const server = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  plugins: [
    {
      name: 'fake-supabase',
      enforce: 'pre',
      load: (id) =>
        id.endsWith('/src/lib/supabase.ts')
          ? 'export const isSupabaseConfigured = true\nexport const getSupabase = () => globalThis.__supabase'
          : undefined,
    },
  ],
})
const { uploadAvatar } = await server.ssrLoadModule('/src/lib/profileDb.ts')
const realWarn = console.warn
console.warn = () => {}
test.after(async () => {
  console.warn = realWarn
  await server.close()
})

test.beforeEach(() => {
  files = []
  calls = []
  draws.length = 0
  uploaded = undefined
  failCleanup = false
  failSave = false
  hangList = false
  bitmapSize = [4032, 3024]
})

/** The clean-up runs after uploadAvatar returns; let it finish. */
const settle = () => new Promise((done) => setImmediate(done))

const photo = (name: string, type: string, bytes = 10) => new File([new Uint8Array(bytes)], name, { type })

test('a photo over 2 MB uploads as a small re-encoded JPEG, not the original', async () => {
  const profile = await uploadAvatar(photo('big.png', 'image/png', 3 * 1024 * 1024))
  assert.ok(uploaded)
  assert.equal(uploaded.path, `${UID}/avatar.jpg`)
  assert.equal(uploaded.contentType, 'image/jpeg')
  assert.equal(await uploaded.body.text(), 're-encoded')
  assert.deepEqual(canvasSize, [512, 384])
  assert.match(profile.avatarUrl, new RegExp(`^${URL_BASE}/${UID}/avatar\\.jpg\\?v=[0-9]+$`))
})

test('a small photo is not scaled up', async () => {
  bitmapSize = [200, 100]
  await uploadAvatar(photo('small.jpg', 'image/jpeg'))
  assert.deepEqual(canvasSize, [200, 100])
})

test('white goes under the photo, so transparent parts are not black', async () => {
  await uploadAvatar(photo('logo.png', 'image/png'))
  assert.deepEqual(draws, ['fill #fff', 'image'])
})

test('older avatar files go once the new one is saved', async () => {
  files = [`${UID}/avatar.png`, `${UID}/avatar.jpg`, `${UID}/avatar.webp`]
  await uploadAvatar(photo('me.jpg', 'image/jpeg'))
  await settle()
  assert.deepEqual(files, [`${UID}/avatar.jpg`])
  assert.deepEqual(calls, ['upload', 'save', 'list', 'remove'])
})

test('a failed clean-up does not fail the upload', async () => {
  files = [`${UID}/avatar.png`]
  failCleanup = true
  const profile = await uploadAvatar(photo('me.jpg', 'image/jpeg'))
  await settle()
  assert.match(profile.avatarUrl, /avatar\.jpg/)
  assert.deepEqual(calls, ['upload', 'save', 'list', 'remove'])
})

test('a clean-up that never answers does not hold up the upload', { timeout: 5000 }, async () => {
  hangList = true
  const profile = await uploadAvatar(photo('me.jpg', 'image/jpeg'))
  assert.match(profile.avatarUrl, /avatar\.jpg/)
  assert.deepEqual(calls, ['upload', 'save', 'list'])
})

test('a failed save keeps the older file the profile still shows', async () => {
  files = [`${UID}/avatar.png`]
  failSave = true
  await assert.rejects(uploadAvatar(photo('me.jpg', 'image/jpeg')))
  assert.ok(files.includes(`${UID}/avatar.png`))
})

test('a file that is not a readable image gets a clear message and uploads nothing', async () => {
  await assert.rejects(uploadAvatar(photo('broken.jpg', 'image/jpeg')), {
    message: "Couldn't read that photo. Try a different one.",
  })
  await assert.rejects(uploadAvatar(photo('notes.pdf', 'application/pdf')), /choose an image file/)
  assert.equal(uploaded, undefined)
})
