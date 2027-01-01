import assert from 'node:assert/strict'
import test from 'node:test'
import { oneUsePhoto } from '../src/lib/oneUsePhoto.ts'

// A label's photo is taken before the form that reads it opens (#1016).

const file = {} as File

test('the photo is used once', () => {
  const photo = oneUsePhoto(file, 'me')
  assert.equal(photo.take('me'), file)
  assert.equal(photo.take('me'), null)
  const onDevice = oneUsePhoto(file, undefined)
  assert.equal(onDevice.take(undefined), file)
  assert.equal(onDevice.take(undefined), null)
})

test('asked for by a form it is not for, it is used up and not handed over', () => {
  for (const other of ['them', undefined]) {
    const photo = oneUsePhoto(file, 'me')
    assert.equal(photo.take(other), null)
    assert.equal(photo.take('me'), null)
  }
})
