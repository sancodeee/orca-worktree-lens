import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyWorktree,
  changeImports,
  changeBaseline,
  isExternalWorktree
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
