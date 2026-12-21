import assert from 'node:assert/strict'
import test from 'node:test'
import { copyWorktreeName } from './clipboard.ts'

test('copy writes the exact worktree name once, including slashes and Unicode', async () => {
  const copied: string[] = []
  const name = 'feature/还款-🎉-$item'
  await copyWorktreeName(name, async value => {
    copied.push(value)
  })
  assert.deepEqual(copied, [name])
})

test('invalid names never reach the clipboard and write errors reach the panel', async () => {
  for (const value of [undefined, null, 1, '', ' ', 'a\nb', 'a\rb', 'a\0b', 'x'.repeat(4097)]) {
    await assert.rejects(
      copyWorktreeName(value, async () => assert.fail()),
      TypeError
    )
  }
  await assert.rejects(
    copyWorktreeName('feature/test', async () => {
      throw new Error('write failed')
    }),
    /write failed/
  )
})
