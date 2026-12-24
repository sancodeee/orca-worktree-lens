import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { clipboardCommand, copyWorktreeName } from '../src/clipboard.ts'

test('clipboard commands use absolute system executables and fixed arguments', () => {
  const windows = clipboardCommand('win32', 'D:\\Windows')
  assert.equal(windows.file, 'D:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
  assert.deepEqual(windows.args.slice(0, 4), ['-NoProfile', '-NonInteractive', '-STA', '-Command'])
  assert.match(windows.args[4], /Set-Clipboard/)
  assert.match(windows.args[4], /OpenStandardInput/)
  assert.equal(clipboardCommand('darwin').file, '/usr/bin/pbcopy')
  assert.throws(() => clipboardCommand('win32', 'relative'))
})

test(
  'Windows PowerShell receives the exact text on stdin without evaluating it',
  {
    skip: process.platform !== 'win32'
  },
  () => {
    const { file, args } = clipboardCommand('win32', process.env.SystemRoot)
    const input = 'feature/中文-🎉-$item-$(1+2)-&-100%'
    // Shadow the clipboard cmdlet to check its argument without changing the user's clipboard.
    const capture =
      'function Set-Clipboard { param([string]$Value) [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Value)) }'
    const encoded = execFileSync(file, [...args.slice(0, -1), capture + '\n' + args.at(-1)], {
      input,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000
    })
    assert.equal(Buffer.from(encoded.trim(), 'base64').toString('utf8'), input)
  }
)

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
