import assert from 'node:assert/strict'
import test from 'node:test'
import {
  changeBaseline,
  changeImports,
  createActionResolver,
  isExternalWorktree,
  pathKey,
  type VisibilitySettings
} from '../src/visibility.ts'

const external = {
  id: 'repo::/work/alpha',
  path: '/work/alpha',
  displayName: 'alpha',
  visible: true,
  ownership: 'external',
  selectedCheckout: false,
  isBare: false
}

test('Windows imports use comparison keys without rewriting stored paths', () => {
  const stored = ['C:\\项目\\Feature One\\', 'C:\\项目\\Feature One-more', 'D:\\项目\\Feature One']
  const path = 'c:/项目/feature one'
  const actionFor = createActionResolver({ importedExternalWorktreePaths: stored })
  assert.equal(actionFor({ ...external, path }), 'hide')
  assert.deepEqual(changeImports(stored, [path], true), stored)
  assert.deepEqual(changeImports(stored, [path], false), stored.slice(1))
  assert.deepEqual(changeBaseline(stored, [path, 'D:\\新分支'], true), [...stored, 'D:\\新分支'])
  assert.equal(pathKey('D:\\'), 'd:/')
})

test('UNC shares ignore case while WSL and POSIX preserve case-sensitive paths', () => {
  assert.equal(pathKey('\\\\Server\\Share\\A\\'), pathKey('//server/share/a'))
  assert.notEqual(pathKey('\\\\Server\\Share\\A'), pathKey('/server/share/a'))
  assert.equal(pathKey('\\\\wsl$\\Ubuntu\\src\\A'), pathKey('//WSL.localhost/ubuntu/src/A'))
  assert.notEqual(pathKey('\\\\wsl$\\Ubuntu\\src\\A'), pathKey('\\\\wsl$\\Ubuntu\\src\\a'))
  assert.notEqual(pathKey('/src/a\\b'), pathKey('/src/a/b'))
})

test('only manually shown external worktrees offer hide', () => {
  const actionFor = createActionResolver({ importedExternalWorktreePaths: [external.path] })
  const noImports = createActionResolver({})
  assert.equal(actionFor(external), 'hide')
  assert.equal(noImports(external), null)
  assert.equal(noImports({ ...external, visible: false }), 'show')
  assert.equal(actionFor({ ...external, selectedCheckout: true }), null)
  assert.equal(actionFor({ ...external, ownership: 'orca-managed' }), null)
})

test('specific source preferences and forgotten paths override the repository default', () => {
  const settings: VisibilitySettings = {
    importedExternalWorktreePaths: [external.path],
    externalWorktreeVisibility: 'show',
    agentWorktreeVisibility: 'hide',
    worktreeVisibilitySourcePreferences: { builtIn: { agent: 'show' }, custom: { dev: 'hide' } }
  }
  const agent = { ...external, ownership: 'agent-scratch' }
  const builtIn = { ...agent, visibilitySource: { kind: 'built-in', id: 'agent' } } as const
  const custom = { ...external, visibilitySource: { kind: 'custom', id: 'dev' } } as const
  const actionFor = createActionResolver(settings)
  assert.equal(actionFor(external), null)
  assert.equal(actionFor(agent), 'hide')
  assert.equal(actionFor(builtIn), null)
  assert.equal(actionFor(custom), 'hide')
  const forgotten = createActionResolver({ ...settings, forgottenWorktreePaths: [external.path] })
  assert.equal(forgotten(builtIn), 'hide')
})

test('the list only counts external linked worktrees and skips Orca-owned or selected checkouts', () => {
  const result = [
    external,
    { ...external, isBare: true },
    { ...external, selectedCheckout: true },
    { ...external, ownership: 'orca-managed' }
  ].filter(isExternalWorktree)
  assert.deepEqual(result, [external])
})

test('show and hide update only selected paths and preserve inbox acknowledgements', () => {
  const existing = ['/work/other', '/work/alpha']
  assert.deepEqual(changeImports(existing, ['/work/alpha'], false), ['/work/other'])
  assert.deepEqual(changeImports(existing, ['/work/alpha', '/work/beta'], true), [
    ...existing,
    '/work/beta'
  ])
  assert.deepEqual(changeBaseline(['/work/old'], ['/work/alpha'], true), [
    '/work/old',
    '/work/alpha'
  ])
  assert.equal(changeBaseline(['/work/old'], ['/work/alpha'], false), undefined)
})

test('macOS-normalized paths match without folding case or removing sibling records', () => {
  const actionFor = createActionResolver({ importedExternalWorktreePaths: ['/work/café/'] })
  assert.equal(actionFor({ ...external, path: '/work/café' }), 'hide')
  assert.deepEqual(changeImports(['/work/café/', '/work/Café'], ['/work/café'], false), [
    '/work/Café'
  ])
})
