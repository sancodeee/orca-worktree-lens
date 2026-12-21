import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { readCommitTimes } from './commitTimes.ts'
import { readCreatedAt } from './runtime.ts'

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
    return `100 ${first}\n200 ${second}\n300 ${next}\n`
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
