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
