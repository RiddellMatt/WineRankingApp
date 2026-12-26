/**
 * Splits a slow test file into parts that run at the same time, each in its own process.
 *
 * The file itself is part 1. `startPart(2)` marks where part 2 begins, and
 * `<name>-2.test.ts` runs it by setting TEST_PART and loading the file.
 * Each part keeps the tests' order.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import nodeTest, { type TestContext } from 'node:test'

export function testParts(name: string) {
  const wanted = Number(process.env.TEST_PART ?? 1)
  let current = 1
  return {
    test: (title: string, run: (t: TestContext) => void | Promise<void>) => {
      if (current === wanted) void nodeTest(title, run)
    },
    startPart: (part: number) => {
      assert.ok(existsSync(new URL(`./${name}-${part}.test.ts`, import.meta.url)), `part ${part} of ${name} has no file to run it`)
      current = part
    },
  }
}
