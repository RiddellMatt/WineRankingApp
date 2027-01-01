import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'
import { normalizePours } from './winePours'

/**
 * Undos of "Had it again" the account hasn't answered yet, kept on the phone
 * (#1015). Each takes one pour, by its id, from the dates the account has when it
 * is sent, so it waits until no other change to that wine does.
 */
export interface PourUndo {
  wineId: string
  pourId: string
  /** The days of the pours before the tap. */
  before: (string | null)[]
  name: string
}

export function pourUndoKey(userId: string): string {
  return `${STORAGE_PREFIX}.pour-undos.v1.${userId}`
}

export function loadPourUndos(userId: string): PourUndo[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(pourUndoKey(userId)) ?? '[]')
    return Array.isArray(raw) ? (raw as PourUndo[]) : []
  } catch {
    return []
  }
}

function save(userId: string, undos: PourUndo[]): void {
  try {
    if (undos.length === 0) localStorage.removeItem(pourUndoKey(userId))
    else localStorage.setItem(pourUndoKey(userId), JSON.stringify(undos))
  } catch {
    // No room: it is still sent while the app is open and the account answers.
  }
}

export function addPourUndo(userId: string, undo: PourUndo): void {
  save(userId, [...loadPourUndos(userId), undo])
}

export function removePourUndo(userId: string, pourId: string): void {
  save(userId, loadPourUndos(userId).filter((undo) => undo.pourId !== pourId))
}

/** The wine was saved from the form: that is the later word on its dates. */
export function forgetPourUndos(userId: string, wineId: string): void {
  save(userId, loadPourUndos(userId).filter((undo) => undo.wineId !== wineId))
}

/** These wines as the person left them: without the pours an undo is still taking off. */
export function withoutUndone(userId: string, wines: Wine[]): Wine[] {
  const undos = loadPourUndos(userId)
  if (undos.length === 0) return wines
  const ids = new Set(undos.map((undo) => undo.pourId))
  return wines.map((wine) =>
    wine.pours?.some((pour) => pour.id && ids.has(pour.id))
      ? { ...wine, pours: normalizePours(wine.pours).filter((pour) => !pour.id || !ids.has(pour.id)) }
      : wine,
  )
}
