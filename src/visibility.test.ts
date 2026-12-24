import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyWorktree,
  changeImports,
  changeBaseline,
  isExternalWorktree,
  pathKey
} from './visibility.ts'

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
  assert.equal(classifyWorktree({ ...external, path }, stored).action, 'hide')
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
  assert.equal(classifyWorktree(external, ['/work/alpha']).action, 'hide')
  assert.equal(classifyWorktree(external, []).action, null)
  assert.equal(classifyWorktree({ ...external, visible: false }, []).action, 'show')
  assert.equal(
    classifyWorktree({ ...external, selectedCheckout: true }, ['/work/alpha']).action,
    null
  )
  assert.equal(
    classifyWorktree({ ...external, ownership: 'orca-managed' }, ['/work/alpha']).action,
    null
  )
})

test('specific source preferences and forgotten paths override the repository default', () => {
  const imported = [external.path]
  const settings = {
    externalWorktreeVisibility: 'show',
    agentWorktreeVisibility: 'hide',
    worktreeVisibilitySourcePreferences: { builtIn: { agent: 'show' }, custom: { dev: 'hide' } }
  } as const
  const agent = { ...external, ownership: 'agent-scratch' }
  const builtIn = { ...agent, visibilitySource: { kind: 'built-in', id: 'agent' } } as const
  const custom = { ...external, visibilitySource: { kind: 'custom', id: 'dev' } } as const
  assert.equal(classifyWorktree(external, imported, settings).action, null)
  assert.equal(classifyWorktree(agent, imported, settings).action, 'hide')
  assert.equal(classifyWorktree(builtIn, imported, settings).action, null)
  assert.equal(classifyWorktree(custom, imported, settings).action, 'hide')
  assert.equal(
    classifyWorktree(builtIn, imported, { ...settings, forgottenWorktreePaths: imported }).action,
    'hide'
  )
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
  assert.equal(
    classifyWorktree({ ...external, path: '/work/café' }, ['/work/café/']).action,
    'hide'
  )
  assert.deepEqual(changeImports(['/work/café/', '/work/Café'], ['/work/café'], false), [
    '/work/Café'
  ])
})
