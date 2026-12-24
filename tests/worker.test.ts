import assert from 'node:assert/strict'
import test from 'node:test'
import { setVisibility, snapshot } from '../src/worker.ts'
import type { Repo } from '../src/runtime.ts'

const paths = ['D:\\项目\\Missing', 'D:\\项目\\Orphan', 'D:\\项目\\Normal']

function fixture() {
  const repo: Repo = {
    id: 'test',
    path: 'D:\\项目',
    displayName: 'Test',
    externalWorktreeVisibility: 'hide',
    importedExternalWorktreePaths: []
  }
  const writes: string[][] = []
  const data = {
    readRepo: async () => repo,
    detectWorktrees: async () =>
      paths.map((path, i) => ({
        id: String(i),
        path,
        displayName: String(i),
        head: i === 1 ? undefined : 'a'.repeat(40),
        ownership: 'external',
        visible:
          repo.externalWorktreeVisibility === 'show' ||
          !!repo.importedExternalWorktreePaths?.includes(path),
        selectedCheckout: false,
        isBare: false
      })),
    readCreatedAt: async (path: string) => (path === paths[0] ? undefined : 123),
    readCommitTimes: async () => new Map([['a'.repeat(40), 0]]),
    updateImports: async (_id: string, imported: string[]) => {
      writes.push(imported)
      repo.importedExternalWorktreePaths = imported
    }
  }
  return { repo, data, writes }
}

function assertJson(value: unknown) {
  // JSON.stringify alone silently discards undefined properties rejected by the bridge.
  assert.deepEqual(value, JSON.parse(JSON.stringify(value)))
}

test('list and set omit missing times, preserve zero and allow valid rows to change', async () => {
  const { data } = fixture()
  const rows = await snapshot('test', data)
  assertJson(rows)
  assert.equal(Object.hasOwn(rows[0], 'createdAt'), false)
  assert.equal(rows[0].committedAt, 0)
  assert.equal(rows[1].createdAt, 123)
  assert.equal(Object.hasOwn(rows[1], 'committedAt'), false)
  const result = await setVisibility('test', [paths[2]], true, data)
  assertJson(result)
  assert.deepEqual(result.changed, [paths[2]])
  assert.equal(result.worktrees[2].action, 'hide')
})

test('no Git commit times still permits a batch update and its inverse', async () => {
  const { data } = fixture()
  data.readCommitTimes = async () => new Map()
  const rows = await snapshot('test', data)
  assertJson(rows)
  assert.ok(rows.every(row => !Object.hasOwn(row, 'committedAt')))
  for (const show of [true, false]) {
    const result = await setVisibility('test', paths, show, data)
    assertJson(result)
    assert.deepEqual(result.changed, paths)
    assert.ok(result.worktrees.every(row => row.visible === show))
  }
})

test('source-level show blocks hide without changing imports or writing to Orca', async () => {
  const { data, repo, writes } = fixture()
  repo.externalWorktreeVisibility = 'show'
  repo.importedExternalWorktreePaths = [paths[0]]
  const result = await setVisibility('test', [paths[0]], false, data)
  assertJson(result)
  assert.equal(result.worktrees[0].action, null)
  assert.deepEqual(result.blocked, [paths[0]])
  assert.deepEqual(writes, [])
})

test('a source change during hide restores imports without dropping concurrent additions', async () => {
  const { data, repo, writes } = fixture()
  repo.importedExternalWorktreePaths = [paths[0]]
  const update = data.updateImports
  data.updateImports = async (id, imported) => {
    await update(id, imported)
    if (writes.length === 1) {
      repo.externalWorktreeVisibility = 'show'
      repo.importedExternalWorktreePaths = [paths[1]]
    }
  }
  const result = await setVisibility('test', [paths[0]], false, data)
  assert.deepEqual(writes, [[], [paths[1], paths[0]]])
  assert.deepEqual(result.changed, [])
  assert.deepEqual(result.blocked, [paths[0]])
  assert.equal(result.worktrees[0].action, null)
})

test('blocked paths keep their original spelling alongside a successful Windows match', async () => {
  const { data } = fixture()
  const missing = 'C:\\Users\\Test\\NonExistent'
  const result = await setVisibility('test', [missing, 'd:/项目/normal'], true, data)
  assert.deepEqual(result.blocked, [missing])
  assert.deepEqual(result.changed, [paths[2]])
})
