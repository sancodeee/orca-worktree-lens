import assert from 'node:assert/strict'
import { mockHost, mount, test } from 'orca/testing'
import * as panelModule from './panel.tsx'
import type { Worktree } from './visibility.ts'

test('the display status selector filters only the active project and combines with search', async () => {
  const projectWorktrees: Record<string, Worktree[]> = {
    docs: [
      { name: 'Guide', path: '/docs/guide', visible: true, action: 'hide' },
      { name: 'Draft', path: '/docs/draft', visible: false, action: 'show' },
      { name: 'Notes', path: '/docs/notes', visible: false, action: 'show' }
    ],
    app: [{ name: 'Release', path: '/app/release', visible: true, action: 'hide' }]
  }
  const host = mockHost({
    requests: {
      'visibility.projects': [
        { id: 'docs', name: 'Documentation' },
        { id: 'app', name: 'App' }
      ],
      'visibility.list': ({ repoId }) => projectWorktrees[repoId]
    }
  })
  const panel = await mount(panelModule, { host })
  const status = { label: '显示状态' }

  try {
    assert.equal(panel.valueOf(status), 'all')
    await panel.select(status, 'shown')
    assert.ok(panel.find({ label: 'Guide' }))
    assert.equal(panel.find({ label: 'Draft' }), null)

    await panel.select(status, 'hidden')
    assert.equal(panel.find({ label: 'Guide' }), null)
    assert.ok(panel.find({ label: 'Draft' }))
    assert.ok(panel.find({ label: 'Notes' }))

    await panel.type({ label: '搜索工作树' }, 'draft')
    assert.ok(panel.find({ label: 'Draft' }))
    assert.equal(panel.find({ label: 'Notes' }), null)

    await panel.toggle({ label: '全选结果' })
    assert.equal(panel.valueOf({ label: '全选结果' }), true)
    assert.equal(panel.valueOf({ label: 'Draft' }), true)
    assert.ok(panel.find({ type: 'Text', text: '已选 1 项' }))
    assert.ok(panel.find({ type: 'Button', text: '显示选中' }))
    assert.equal(panel.find({ type: 'Button', text: '隐藏选中' }), null)

    await panel.type({ label: '搜索工作树' }, 'missing', { replace: true })
    assert.ok(panel.find({ label: '没有符合条件的工作树' }))
    await panel.press({ type: 'Button', text: '清除搜索' })
    assert.equal(panel.valueOf(status), 'hidden')
    assert.ok(panel.find({ label: 'Draft' }))
    assert.ok(panel.find({ label: 'Notes' }))
    assert.equal(panel.find({ type: 'Button', text: '显示选中' }), null)

    await panel.select({ label: '项目' }, 'app')
    assert.equal(panel.valueOf(status), 'all')
    assert.ok(panel.find({ label: 'Release' }))
    assert.equal(panel.find({ label: 'Draft' }), null)

    await panel.select(status, 'hidden')
    assert.ok(panel.find({ label: '当前项目没有已隐藏的工作树' }))
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('bulk actions update worktree visibility and can be undone from their feedback', async () => {
  let worktrees: Worktree[] = [
    { name: 'Draft', path: '/docs/draft', visible: false, action: 'show' },
    { name: 'Notes', path: '/docs/notes', visible: false, action: 'show' },
    { name: 'Guide', path: '/docs/guide', visible: true, action: 'hide' }
  ]
  const host = mockHost({
    requests: {
      'visibility.projects': [{ id: 'docs', name: 'Documentation' }],
      'visibility.list': () => worktrees,
      'visibility.set': ({ repoId, paths, show }) => {
        assert.equal(repoId, 'docs')
        assert.deepEqual(paths, ['/docs/draft', '/docs/notes'])
        worktrees = worktrees.map(row =>
          paths.includes(row.path) ? { ...row, visible: show, action: show ? 'hide' : 'show' } : row
        )
        return { worktrees, changed: paths, blocked: [] }
      }
    }
  })
  const panel = await mount(panelModule, { host })
  const status = { label: '显示状态' }

  try {
    await panel.select(status, 'hidden')
    await panel.toggle({ label: '全选结果' })
    assert.equal(panel.valueOf({ label: '全选结果' }), true)
    assert.equal(panel.valueOf({ label: 'Draft' }), true)
    await panel.press({ type: 'Button', text: '显示选中' })
    assert.ok(panel.find({ type: 'Text', text: '已显示 2 项' }))
    assert.ok(panel.find({ label: '当前项目没有已隐藏的工作树' }))

    await panel.press({ type: 'Button', text: '撤销' })
    assert.ok(panel.find({ type: 'Text', text: '已撤销 2 项' }))
    assert.ok(panel.find({ label: 'Draft' }))
    assert.ok(panel.find({ label: 'Notes' }))
    assert.equal(panel.find({ label: 'Guide' }), null)
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})
