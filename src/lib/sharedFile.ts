import { nativePlatform } from './platform'

/**
 * A file another app handed to Decanti ("Open in" or "Copy to Decanti", #940).
 *
 * iOS puts a copy in the app's Inbox folder and gives its `file://` address. The
 * copy is read into memory and deleted at once; the file then waits here until the
 * import can show it, and only while the app is open. Nothing about it is logged
 * or sent: no name, address or error, which would hold the name.
 */
export type SharedFile = { id: number; file: File } | { id: number; problem: 'too_big' | 'unopened' }

/** The import's limit, for a picked file too. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024

export const SHARED_FILE_WORDS = {
  signedOut: "Your file is ready. Sign in or tap Try it first, and we'll open it.",
  busy: 'Your file will open when you finish here.',
  unopened: "We couldn't open that file. Share it again, or pick it with Choose file.",
} as const

/** Never a sign-in, reset or invite link, whatever its name holds. */
export const isFileAddress = (url: string) => /^file:/i.test(url)

let waiting: SharedFile | null = null
let lastId = 0
const listeners = new Set<() => void>()

export const waitingSharedFile = () => waiting

export function onSharedFile(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

function setWaiting(next: SharedFile | null) {
  waiting = next
  for (const listener of [...listeners]) listener()
}

/** Gives the waiting file to whoever shows it, once. */
export function takeSharedFile(): SharedFile | null {
  const taken = waiting
  if (taken) setWaiting(null)
  return taken
}

/**
 * Forgets the file, one still being read too: whoever comes next must not see it.
 * `receiveSharedFile` deletes its copy all the same.
 */
export function dropSharedFile(): void {
  lastId++
  if (waiting) setWaiting(null)
}

function pathParts(address: string): string[] {
  const path = address.replace(/^file:\/\//i, '').replace(/[?#].*$/, '')
  return path.split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part).normalize('NFC')
    } catch {
      return part
    }
  })
}

/** Counted from the end. No `.at()`: iOS 15.0 doesn't have it. */
const lastPart = (address: string, back = 1): string => {
  const parts = pathParts(address)
  return parts[parts.length - back] ?? ''
}

/** One copy, whichever way iOS writes its address (/var and /private/var are the same folder). */
const copyKey = (address: string) => pathParts(address).slice(-2).join('/')
/** Only a copy made for us is ever deleted: in Documents/Inbox or tmp/<app id>-Inbox. */
const isOurCopy = (address: string) => /(^|-)Inbox$/.test(lastPart(address, 2))

/** The copies handed over since the app opened. */
const received = new Set<string>()

const loadFilesystem = () => import('@capacitor/filesystem')

async function deleteCopy(address: string): Promise<void> {
  if (!isOurCopy(address)) return
  try {
    const { Filesystem } = await loadFilesystem()
    await Filesystem.deleteFile({ path: address })
  } catch {
    // Gone already, or cleared at the next launch.
  }
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function readCopy(id: number, address: string): Promise<SharedFile> {
  try {
    const { Filesystem } = await loadFilesystem()
    const { size } = await Filesystem.stat({ path: address })
    if (size > MAX_IMPORT_BYTES) return { id, problem: 'too_big' }
    const { data } = await Filesystem.readFile({ path: address })
    const bytes = typeof data === 'string' ? bytesOf(data) : data
    return { id, file: new File([bytes], lastPart(address)) }
  } catch {
    return { id, problem: 'unopened' }
  }
}

/** Takes in the file at this address. A newer one replaces it. */
export async function receiveSharedFile(address: string): Promise<void> {
  if (nativePlatform() !== 'ios') return
  const id = ++lastId
  received.add(copyKey(address))
  const read = await readCopy(id, address)
  if (id === lastId) setWaiting(read)
  await deleteCopy(address)
}

/** The copies already there. At launch these are leftovers, or the file that opened the app. */
export async function findCopies(appId: string): Promise<string[]> {
  if (nativePlatform() !== 'ios') return []
  try {
    const { Filesystem, Directory } = await loadFilesystem()
    const folders = [
      { path: 'Inbox', directory: Directory.Documents },
      { path: `${appId}-Inbox`, directory: Directory.Temporary },
    ]
    const found = await Promise.all(folders.map((folder) => Filesystem.readdir(folder).then(({ files }) => files, () => [])))
    return found.flat().filter((file) => file.type === 'file').map((file) => file.uri)
  } catch {
    return []
  }
}

/** Deletes copies found at launch that no file has come for since: an earlier launch left them. */
export async function clearLeftoverCopies(found: readonly string[]): Promise<void> {
  await Promise.all(found.filter((address) => !received.has(copyKey(address))).map(deleteCopy))
}

export interface AppMoment {
  /** The launch screen has gone. */
  launched: boolean
  /** 'password': signed in, but choosing one comes before the app. */
  account: 'loading' | 'out' | 'password' | 'in'
  /** "Time to update" is up, or the session has just ended: nothing to say, the next screen decides. */
  held: boolean
  importOpen: boolean
  screen: 'covered' | 'settling' | 'clear'
  /** The cellar has loaded, or given up. */
  cellarSettled: boolean
}

/** What the app does about a waiting file now. 'say': tell the person it waits, once. */
export function sharedFileInApp(now: AppMoment): 'wait' | 'say' | 'open' {
  if (!now.launched || now.held || now.account === 'loading') return 'wait'
  if (now.account !== 'in') return 'say'
  // The open import takes it from here (`sharedFileInImport`).
  if (now.importOpen) return 'wait'
  if (now.screen === 'covered') return 'say'
  return now.screen === 'clear' && now.cellarSettled ? 'open' : 'wait'
}

export interface ImportMoment {
  step: 'pick' | 'columns' | 'preview' | 'saving' | 'done'
  /** A file is being read, the question is up, or the sheet is sliding away. */
  between: boolean
  /** The wines of "Go Pro" are on their way in. */
  arriving: boolean
  /** Another sheet is over the import. */
  covered: boolean
}

/** What the open import does with it. 'ask': which of the two files to keep. */
export function sharedFileInImport(now: ImportMoment): 'wait' | 'say' | 'load' | 'ask' {
  if (now.between) return 'wait'
  if (now.covered || now.arriving || now.step === 'saving' || now.step === 'done') return 'say'
  return now.step === 'pick' ? 'load' : 'ask'
}
