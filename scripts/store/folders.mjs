/** Git and folder helpers for `npm run store:screenshots` (#514). */
import { execFileSync } from 'node:child_process'
import { existsSync, renameSync, rmSync } from 'node:fs'
import { isAbsolute, relative } from 'node:path'

const git = (root, ...args) => execFileSync('git', args, { cwd: root }).toString().trimEnd()

export const commitOf = (root) => git(root, 'rev-parse', 'HEAD')

/** The changed and new files in this checkout that aren't committed, apart from those inside `ignored` folders. */
export function uncommitted(root, ignored) {
  const outside = ignored.map((folder) => relative(root, folder)).filter((path) => path && !path.startsWith('..') && !isAbsolute(path))
  const lines = git(root, 'status', '--porcelain', '--untracked-files=all', '--', '.', ...outside.map((path) => `:(exclude,literal)${path}`))
  return lines.split('\n').filter(Boolean).map((line) => line.slice(3))
}

/** Puts `next` where `folder` is. The old one goes only once the new one is in place. */
export function replaceFolder(next, folder) {
  const old = `${folder}.old-${process.pid}`
  if (existsSync(folder)) renameSync(folder, old)
  try {
    renameSync(next, folder)
  } catch (error) {
    if (existsSync(old)) renameSync(old, folder)
    throw error
  }
  rmSync(old, { recursive: true, force: true })
}
