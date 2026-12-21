import assert from 'node:assert/strict'
import { hostError, mockHost, mount, test } from 'orca/testing'
import { visibilityError } from './localization.ts'
import * as panelModule from './panel.tsx'
import type { VisibilityResult } from './protocol.ts'
import type { Worktree } from './visibility.ts'

test('sort controls order the filtered worktrees by either time and keep the selection', async () => {
  const rows: Worktree[] = [
    { name: 'Alpha', path: '/a', visible: false, action: 'show', createdAt: 10, committedAt: 40 },
    { name: 'Unknown', path: '/u', visible: true, action: 'hide' },
    { name: 'Beta', path: '/b', visible: true, action: 'hide', createdAt: 30, committedAt: 20 },
    { name: 'Gamma', path: '/c', visible: false, action: 'show', createdAt: 20, committedAt: 40 }
  ]
  const host = mockHost({
    requests: {
      'visibility.projects': [
        { id: 'app', name: 'App' },
        { id: 'docs', name: 'Docs' }
      ],
      'visibility.list': ({ repoId }) => (repoId === 'app' ? rows : rows.slice(0, 3))
    }
  })
  const panel = await mount(panelModule, { host, locale: 'zh-CN' })
  const order = () => panel.findAll({ type: 'ListItem' }).map(item => item.key)
  const field = { testId: 'sort-field' }
  const menu = { testId: 'sort-menu' }
  const descending = { type: 'Button', text: '↓' }
  const ascending = { type: 'Button', text: '↑' }

  try {
    const trigger = panel.find(field)
    assert.equal(trigger?.type, 'Button')
    assert.equal(trigger?.text, '创建时间')
    assert.equal(trigger?.props.size, 'xs')
    assert.equal(trigger?.props.variant, 'ghost')
    assert.equal(panel.find(menu), null)
    await panel.press(field)
    assert.equal(panel.find({ testId: 'sort-overlay' })?.props.width, 0)
    assert.equal(panel.find(menu)?.props.direction, 'column')
    assert.equal(panel.find({ testId: 'createdAt' })?.props.icon, 'check')
    assert.equal(panel.find({ testId: 'committedAt' })?.text, '提交时间')
    assert.deepEqual(order(), ['/b', '/c', '/a', '/u'])
    await panel.press(field)
    assert.equal(panel.find(menu), null)
    await panel.press(field)
    await panel.toggle({ label: 'Gamma' })
    assert.equal(panel.find(menu), null)
    assert.equal(panel.find(descending)?.props.variant, 'ghost')
    assert.equal(panel.find(descending)?.props.tooltip, '当前倒序，点击切换为正序')
    await panel.press(descending)
    assert.deepEqual(order(), ['/a', '/c', '/b', '/u'])
    await panel.press(field)
    await panel.press({ testId: 'committedAt' })
    assert.equal(panel.find(field)?.text, '提交时间')
    assert.equal(panel.find(menu), null)
    assert.deepEqual(order(), ['/b', '/a', '/c', '/u'])
    assert.equal(panel.find(ascending)?.props.tooltip, '当前正序，点击切换为倒序')
    await panel.press(ascending)
    assert.deepEqual(order(), ['/a', '/c', '/b', '/u'])
    assert.equal(panel.valueOf({ label: 'Gamma' }), true)

    await panel.select({ label: '显示状态' }, 'hidden')
    await panel.type({ label: '搜索工作树' }, 'a')
    assert.deepEqual(order(), ['/a', '/c'])
    await panel.press(field)
    assert.equal(panel.find({ testId: 'committedAt' })?.props.icon, 'check')
    await panel.press({ testId: 'createdAt' })
    assert.deepEqual(order(), ['/c', '/a'])
    await panel.press(descending)
    await panel.select({ label: '项目' }, 'docs')
    assert.deepEqual(order(), ['/a', '/b', '/u'])
    assert.ok(panel.find(ascending))
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('manual refresh picks up new commits and a visibility change keeps the order', async () => {
  const rows: Worktree[] = [
    { name: 'Alpha', path: '/a', visible: false, action: 'show', committedAt: 10 },
    { name: 'Beta', path: '/b', visible: true, action: 'hide', committedAt: 20 }
  ]
  const host = mockHost({
    requests: {
      'visibility.projects': [{ id: 'app', name: 'App' }],
      'visibility.list': () => rows,
      'visibility.set': () => ({
        worktrees: [{ ...rows[0], visible: true, action: 'hide' }, rows[1]],
        changed: ['/a'],
        blocked: []
      })
    }
  })
  const panel = await mount(panelModule, { host, locale: 'en', visible: false })
  const order = () => panel.findAll({ type: 'ListItem' }).map(item => item.key)
  try {
    await panel.press({ type: 'Button', text: 'Created' })
    await panel.press({ type: 'Button', text: 'Last commit' })
    assert.deepEqual(order(), ['/b', '/a'])
    await panel.press({ type: 'Button', text: 'Show' })
    assert.deepEqual(order(), ['/b', '/a'])
    rows[0] = { ...rows[0], visible: true, action: 'hide', committedAt: 30 }
    await panel.press({ type: 'Button', text: 'Refresh' })
    assert.deepEqual(order(), ['/a', '/b'])
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('the panel defaults to the focused workspace project and follows project changes', async () => {
  const project = { label: 'Project' }
  const workspace = (workspaceId: string) => ({
    workspaceId,
    branch: 'main',
    displayName: 'Main',
    terminals: []
  })
  const host = mockHost({
    capabilities: ['workspace:read'],
    results: { 'workspace.readContext': workspace('active-app') },
    requests: {
      'visibility.projects': [
        { id: 'docs', name: 'Documentation' },
        { id: 'app', name: 'App' }
      ],
      'visibility.projectForWorkspace': ({ workspaceId }) =>
        workspaceId === 'folder' ? null : workspaceId === 'active-app' ? 'app' : 'docs',
      'visibility.list': ({ repoId }) => [
        { name: repoId, path: '/' + repoId, visible: false, action: 'show' }
      ]
    }
  })
  const panel = await mount(panelModule, { host, locale: 'en' })

  try {
    assert.equal(panel.valueOf(project), 'app')
    assert.ok(panel.find({ label: 'app' }))
    assert.equal(panel.find({ label: 'docs' }), null)
    await panel.emit('workspace.changed', { context: workspace('active-docs') })
    assert.equal(panel.valueOf(project), 'docs')
    assert.ok(panel.find({ label: 'docs' }))

    await panel.select(project, 'app')
    await panel.emit('workspace.changed', { context: workspace('active-docs') })
    await panel.emit('workspace.changed', { context: workspace('another-docs-worktree') })
    assert.equal(panel.valueOf(project), 'app')
    await panel.emit('workspace.changed', { context: workspace('folder') })
    assert.equal(panel.valueOf(project), 'app')
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('a visibility change that finishes after switching projects cannot overwrite the new list', async () => {
  const draft: Worktree = { name: 'Draft', path: '/docs/draft', visible: false, action: 'show' }
  const release: Worktree = { name: 'Release', path: '/app/release', visible: true, action: 'hide' }
  let finishChange!: (result: VisibilityResult) => void
  const pendingChange = new Promise<VisibilityResult>(resolve => {
    finishChange = resolve
  })
  const host = mockHost({
    capabilities: ['workspace:read'],
    results: { 'workspace.readContext': null },
    requests: {
      'visibility.projects': [
        { id: 'docs', name: 'Documentation' },
        { id: 'app', name: 'App' }
      ],
      'visibility.projectForWorkspace': 'app',
      'visibility.list': ({ repoId }) => (repoId === 'docs' ? [draft] : [release]),
      'visibility.set': () => pendingChange
    }
  })
  const panel = await mount(panelModule, { host, locale: 'en' })

  try {
    const show = panel.press({ type: 'Button', text: 'Show' })
    await new Promise<void>(resolve => setImmediate(resolve))
    const switchProject = panel.emit('workspace.changed', {
      context: { workspaceId: 'active-app', branch: 'main', displayName: 'Main', terminals: [] }
    })
    try {
      await new Promise<void>(resolve => setImmediate(resolve))
      assert.ok(panel.find({ label: 'Release' }))
    } finally {
      finishChange({
        worktrees: [{ ...draft, visible: true, action: 'hide' }],
        changed: [draft.path],
        blocked: []
      })
      await Promise.all([show, switchProject])
    }
    assert.equal(panel.valueOf({ label: 'Project' }), 'app')
    assert.ok(panel.find({ label: 'Release' }))
    assert.equal(panel.find({ label: 'Draft' }), null)
    assert.equal(panel.find({ type: 'Button', text: 'Undo' }), null)
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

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
  const panel = await mount(panelModule, { host, locale: 'zh-CN' })
  const status = { label: '显示状态' }

  try {
    assert.ok(panel.find({ type: 'Heading', text: '工作树视图' }))
    assert.equal(panel.valueOf(status), 'all')
    assert.equal(panel.find({ label: 'Guide' })?.props.description, '侧栏已显示')
    assert.equal(panel.find({ label: 'Draft' })?.props.description, '侧栏已隐藏')
    await panel.type({ label: '搜索工作树' }, '/docs/draft')
    assert.equal(panel.find({ label: 'Draft' })?.props.description, undefined)
    assert.equal(panel.find({ type: 'Button', text: /^[↑↓]$/ }), null)
    await panel.type({ label: '搜索工作树' }, '', { replace: true })
    await panel.select(status, 'shown')
    assert.ok(panel.find({ label: 'Guide' }))
    assert.equal(panel.find({ testId: 'sort-field' }), null)
    assert.equal(panel.find({ label: 'Draft' }), null)

    await panel.select(status, 'hidden')
    assert.equal(panel.find({ label: 'Guide' }), null)
    assert.equal(panel.find({ testId: 'sort-field' })?.text, '创建时间')
    await panel.press({ testId: 'sort-field' })
    assert.ok(panel.find({ testId: 'sort-menu' }))
    assert.ok(panel.find({ label: 'Draft' }))
    assert.ok(panel.find({ label: 'Notes' }))

    await panel.type({ label: '搜索工作树' }, 'draft')
    assert.equal(panel.find({ testId: 'sort-field' }), null)
    assert.ok(panel.find({ label: 'Draft' }))
    assert.equal(panel.find({ label: 'Notes' }), null)

    await panel.toggle({ label: '全选' })
    assert.equal(panel.valueOf({ label: '全选' }), true)
    assert.equal(panel.valueOf({ label: 'Draft' }), true)
    assert.ok(panel.find({ type: 'Text', text: '已选 1 项' }))
    assert.ok(panel.find({ type: 'Button', text: '显示选中' }))
    assert.equal(panel.find({ type: 'Button', text: '隐藏选中' }), null)

    await panel.type({ label: '搜索工作树' }, 'missing', { replace: true })
    assert.ok(panel.find({ label: '没有符合条件的工作树' }))
    assert.equal(panel.find({ testId: 'sort-field' }), null)
    await panel.press({ type: 'Button', text: '清除搜索' })
    assert.equal(panel.find({ testId: 'sort-menu' }), null)
    assert.equal(panel.find({ testId: 'sort-field' })?.text, '创建时间')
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
  const panel = await mount(panelModule, { host, locale: 'zh-Hans-CN' })
  const status = { label: '显示状态' }

  try {
    await panel.select(status, 'hidden')
    await panel.toggle({ label: '全选' })
    assert.equal(panel.valueOf({ label: '全选' }), true)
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

test('manual refresh dismisses operation feedback and shows progress until it reads new worktrees', async () => {
  const hiddenWorktree: Worktree = {
    name: 'Draft',
    path: '/docs/draft',
    visible: false,
    action: 'show'
  }
  let worktrees: Worktree[] = [{ ...hiddenWorktree, visible: true, action: 'hide' }]
  let pendingRead: Promise<Worktree[]> | undefined
  let signalReadStarted: () => void
  const readStarted = new Promise<void>(resolve => {
    signalReadStarted = resolve
  })
  const host = mockHost({
    requests: {
      'visibility.projects': [{ id: 'docs', name: 'Documentation' }],
      'visibility.list': () => {
        if (!pendingRead) return worktrees
        signalReadStarted()
        return pendingRead
      },
      'visibility.set': () => {
        worktrees = [hiddenWorktree]
        return { worktrees, changed: [hiddenWorktree.path], blocked: [] }
      }
    }
  })
  const panel = await mount(panelModule, { host, locale: 'zh-CN', visible: false })
  const feedback = { type: 'Text', text: '已隐藏 1 项' }
  const undo = { type: 'Button', text: '撤销' }
  const spinner = { type: 'Spinner', label: '正在刷新工作树' }

  try {
    await panel.press({ type: 'Button', text: '隐藏' })
    assert.ok(panel.find(feedback))
    assert.ok(panel.find(undo))

    let finishRead!: (rows: Worktree[]) => void
    pendingRead = new Promise(resolve => {
      finishRead = resolve
    })
    const refresh = panel.press({ type: 'Button', text: '刷新' })
    try {
      await readStarted
      await new Promise<void>(resolve => setImmediate(resolve))
      assert.equal(panel.find(feedback), null)
      assert.equal(panel.find(undo), null)
      assert.ok(panel.find(spinner))
      assert.equal(panel.find({ type: 'Button', text: '刷新中' })?.disabled, true)
    } finally {
      finishRead([{ ...hiddenWorktree, name: 'Updated draft' }])
      await refresh
    }

    assert.ok(panel.find({ label: 'Updated draft' }))
    // Allow the minimum visible spin to finish after the mock has answered.
    await new Promise<void>(resolve => setTimeout(resolve, 500))
    await panel.settled()
    assert.equal(panel.find(spinner), null)
    assert.equal(panel.find({ type: 'Button', text: '刷新' })?.disabled, false)
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('English Orca renders the worktree controls and operation feedback in English', async () => {
  let worktrees: Worktree[] = [
    { name: 'Guide', path: '/docs/guide', visible: true, action: null },
    { name: 'Draft', path: '/docs/draft', visible: false, action: 'show' }
  ]
  const host = mockHost({
    requests: {
      'visibility.projects': [{ id: 'docs', name: 'Documentation' }],
      'visibility.list': () => worktrees,
      'visibility.set': ({ paths, show }) => {
        assert.deepEqual(paths, ['/docs/draft'])
        worktrees = worktrees.map(row =>
          paths.includes(row.path) ? { ...row, visible: show, action: show ? 'hide' : 'show' } : row
        )
        return { worktrees, changed: paths, blocked: [] }
      }
    }
  })
  const panel = await mount(panelModule, { host, locale: 'en-GB' })
  const status = { label: 'Visibility' }

  try {
    assert.ok(panel.find({ type: 'Heading', text: 'Worktree Lens' }))
    assert.equal(panel.valueOf({ label: 'Project' }), 'docs')
    assert.equal(panel.find({ type: 'Button', text: 'Created' })?.props.tooltip, 'Sort by')
    assert.equal(
      panel.find({ type: 'Button', text: '↓' })?.props.tooltip,
      'Newest first. Switch to oldest first'
    )
    assert.ok(panel.find({ type: 'Tab', label: 'All 2' }))
    assert.ok(panel.find({ type: 'Tab', label: 'Hidden 1' }))
    assert.ok(panel.find({ type: 'Text', text: 'Shown by Orca source settings' }))
    assert.doesNotMatch(JSON.stringify(panel.tree()), /\p{Script=Han}/u)

    await panel.select(status, 'hidden')
    await panel.type({ label: 'Search worktrees' }, 'missing')
    assert.ok(panel.find({ label: 'No matching worktrees' }))
    await panel.press({ type: 'Button', text: 'Clear search' })
    await panel.press({ type: 'Button', text: 'Show' })
    assert.ok(panel.find({ type: 'Text', text: 'Shown 1 worktree' }))
    assert.ok(panel.find({ label: 'No hidden worktrees in this project' }))

    await panel.press({ type: 'Button', text: 'Undo' })
    assert.ok(panel.find({ type: 'Text', text: 'Undid changes to 1 worktree' }))
    assert.ok(panel.find({ label: 'Draft' }))
    assert.doesNotMatch(JSON.stringify(panel.tree()), /\p{Script=Han}/u)
    assert.deepEqual(panel.errors, [])
  } finally {
    await panel.unmount()
  }
})

test('worktree read errors use the panel language and English as a fallback', async () => {
  const cases = [
    ['zh-CN', 'Orca 暂时无法确认工作树状态，请刷新重试。'],
    ['fr-FR', 'Orca could not confirm worktree visibility. Refresh and try again.']
  ] as const

  for (const [locale, message] of cases) {
    const host = mockHost({
      requests: {
        'visibility.projects': [{ id: 'docs', name: 'Documentation' }],
        'visibility.list': () => {
          const failure = visibilityError('visibility_status_unconfirmed')
          throw hostError('action_failed', failure.message)
        }
      }
    })
    const panel = await mount(panelModule, { host, locale })
    try {
      assert.ok(panel.find({ type: 'Text', text: message }))
      assert.deepEqual(panel.errors, [])
    } finally {
      await panel.unmount()
    }
  }
})
