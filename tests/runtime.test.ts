import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { readCommitTimes } from '../src/commitTimes.ts'
import { readCreatedAt, runtimeModulePath } from '../src/runtime.ts'

test('Windows finds the bundled client beside Orca or via the relocated worker resources', () => {
  const client = 'D:\\应用\\Orca Beta\\resources\\app.asar.unpacked\\out\\cli\\runtime\\client.js'
  assert.equal(runtimeModulePath('win32', 'D:\\应用\\Orca Beta\\Orca.exe'), client)
  assert.equal(
    runtimeModulePath('win32', 'C:\\User Data\\orca-runtime.exe', 'D:\\应用\\Orca Beta\\resources'),
    client
  )
  assert.equal(runtimeModulePath('win32', 'D:\\应用\\Orca Beta\\Orca.exe', 'relative'), client)
  assert.throws(() => runtimeModulePath('linux', '/usr/bin/orca'), /unsupported_platform/)
})

test('macOS still resolves the outer app bundle when launched from a helper', () => {
  const helper = '/Tools/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper'
  assert.equal(
    runtimeModulePath('darwin', helper),
    '/Tools/Orca.app/Contents/Resources/app.asar.unpacked/out/cli/runtime/client.js'
  )
})

test('creation time comes from the directory and is optional for unavailable checkouts', async () => {
  const directory = process.cwd()
  const entry = await stat(directory)
  assert.equal(await readCreatedAt(directory), entry.birthtimeMs)
  assert.equal(await readCreatedAt(join(directory, 'orca-plugin.json')), undefined)
  assert.equal(await readCreatedAt(join(directory, 'orca-plugin.json', 'missing')), undefined)
  assert.equal(await readCreatedAt('.'), undefined)
})

test('commit lookups batch unique heads and only query newly seen commits on refresh', async () => {
  const first = 'a'.repeat(40)
  const second = 'b'.repeat(40)
  const missing = 'c'.repeat(40)
  const next = 'd'.repeat(40)
  const requests: string[][] = []
  const query = async (_path: string, heads: Set<string>) => {
    requests.push([...heads])
    return `100 ${first}\r\n200 ${second}\r\n300 ${next}\r\n`
  }
  const heads = [first, second, first, missing, '0'.repeat(40), undefined, '--all']
  const expected = new Map([
    [first, 100_000],
    [second, 200_000]
  ])
  assert.deepEqual(await readCommitTimes('/app', heads, query), expected)
  assert.deepEqual(await readCommitTimes('/app', heads, query), expected)
  const changed = await readCommitTimes('/app', [next, second], query)
  assert.equal(changed.get(next), 300_000)
  assert.equal(changed.get(second), 200_000)
  assert.deepEqual(requests, [[first, second, missing], [next]])
})
