import assert from 'node:assert/strict'
import { text, withApp } from '../check-helpers.mjs'

export const name = 'repeatable: the same flags give the same page text'

export const check = async () => {
  for (const account of ['guest', 'free', 'pro']) {
    const first = await withApp({ account }, text)
    assert.equal(await withApp({ account }, text), first)
  }
}
