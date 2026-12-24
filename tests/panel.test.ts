import assert from 'node:assert/strict'
import test from 'node:test'
import type { PluginBridgeApi } from 'orca/host'
import type { MockRequests } from 'orca/testing'
import { localizeError, visibilityError } from '../src/localization.ts'
import { WorktreePanel } from '../src/panel.ts'
import type { VisibilityResult } from '../src/protocol.ts'
import type { Worktree } from '../src/visibility.ts'

const docs = { id: 'docs', name: 'Documentation' }
const app = { id: 'app', name: 'Application' }
const draft: Worktree = { name: 'Draft', path: '/docs/draft', visible: false, action: 'show' }
const guide: Worktree = { name: 'Guide', path: '/docs/guide', visible: true, action: 'hide' }
const notes: Worktree = { name: 'Notes', path: '/docs/notes', visible: false, action: 'show' }
const release: Worktree = { name: 'Release', path: '/app/release', visible: true, action: 'hide' }

function createPanel(handlers: MockRequests, locale = 'zh-CN', render = () => {}) {
  const requests: MockRequests = { 'visibility.projects': [docs], ...handlers }
  const request = async (method: string, input: unknown) => {
    const handler = requests[method]
    assert.notEqual(handler, undefined, method)
    return typeof handler === 'function' ? handler(input) : handler
  }
  return new WorktreePanel({ request: request as PluginBridgeApi['request'] }, locale, render)
}

const order = (panel: WorktreePanel) => panel.results.displayed.map(row => row.name)

test('search accepts Git and Explorer separators and sends original Windows paths for undo', async () => {
  const paths = ['D:\\我的项目\\Search-UI', 'D:/我的项目/search-api']
  const rows = paths.map((path, index) => ({ ...draft, name: String(index), path }))
  const writes: { paths: string[]; show: boolean }[] = []
  const panel = createPanel({
    'visibility.list': rows,
    'visibility.set': ({ paths, show }) => {
      writes.push({ paths, show })
      return {
        changed: paths,
        blocked: [],
        worktrees: rows.map(row => ({
          ...row,
          visible: show,
          action: show ? 'hide' : 'show'
        }))
      }
    }
  })
  await panel.start(Promise.resolve(null))
  for (const term of ['d:/我的项目/search', '我的项目\\SEARCH']) {
    panel.updateSearch(term)
    assert.deepEqual(order(panel), ['0', '1'])
  }
  panel.selected = new Set(paths)
  await panel.changeVisibility(panel.results.pathsToShow, true)
  assert.ok(panel.undo)
  await panel.changeVisibility(panel.undo.paths, panel.undo.show, true)
  assert.deepEqual(writes, [
    { paths, show: true },
    { paths, show: false }
  ])
  assert.equal(panel.undo, null)
})

test('copy uses only the targeted display name and preserves selection, sort order and undo', async () => {
  const requests: unknown[] = []
  const row = { ...guide, name: 'feature/中文', action: null }
  const rows = [draft, row, { ...row, path: '/elsewhere' }]
  const panel = createPanel({
    'visibility.list': rows,
    'visibility.copyName': input => {
      requests.push(input)
      return null
    }
  })
  await panel.start(Promise.resolve(null))
  panel.selected.add(draft.path)
  panel.sortField = 'committedAt'
  panel.undo = { paths: [draft.path], show: true }
  const before = panel.results
  assert.deepEqual(requests, [])
  assert.equal(await panel.copyName(row), '已复制工作树名称')
  assert.deepEqual(requests, [{ name: 'feature/中文' }])
  assert.deepEqual(panel.results, before)
  assert.deepEqual(panel.undo, { paths: [draft.path], show: true })
  assert.equal(panel.sortField, 'committedAt')
  assert.equal(panel.text.copyName, '复制工作树名称')
})

test('a clipboard failure reports a localized error independently of visibility feedback', async () => {
  const panel = createPanel(
    {
      'visibility.copyName': () => {
        throw new Error('failed')
      }
    },
    'en-US'
  )
  panel.message = 'Shown 1 worktree'
  assert.equal(panel.text.copyName, 'Copy worktree name')
  assert.equal(await panel.copyName(draft), 'Could not copy the worktree name. Try again.')
  assert.equal(panel.message, 'Shown 1 worktree')
  assert.equal(panel.actionError, '')
})

test('sorting by either time preserves selection, uses stable ties and keeps unknown times last', async () => {
  const rows = [
    { ...draft, createdAt: 10, committedAt: 40 },
    release,
    { ...guide, createdAt: 30, committedAt: 20 },
    { ...notes, createdAt: 20, committedAt: 40 }
  ]
  const panel = createPanel({
    'visibility.projects': [app, docs],
    'visibility.list': ({ repoId }) => (repoId === 'app' ? rows : rows.slice(0, 3))
  })
  await panel.start(Promise.resolve(null))
  assert.deepEqual(order(panel), ['Guide', 'Notes', 'Draft', 'Release'])
  panel.selected.add(notes.path)
  panel.descending = false
  assert.deepEqual(order(panel), ['Draft', 'Notes', 'Guide', 'Release'])
  panel.sortField = 'committedAt'
  assert.deepEqual(order(panel), ['Guide', 'Draft', 'Notes', 'Release'])
  panel.descending = true
  assert.deepEqual(order(panel), ['Draft', 'Notes', 'Guide', 'Release'])
  assert.deepEqual(panel.results.pathsToShow, [notes.path])
  panel.chooseFilter('hidden')
  panel.updateSearch('/docs')
  assert.deepEqual(order(panel), ['Draft', 'Notes'])
  panel.sortField = 'createdAt'
  assert.deepEqual(order(panel), ['Notes', 'Draft'])
  panel.descending = false
  await panel.chooseProject('docs')
  assert.deepEqual(order(panel), ['Draft', 'Guide', 'Release'])
})

test('manual refresh picks up new commits and a visibility change keeps the order', async () => {
  let rows: Worktree[] = [
    { ...draft, committedAt: 10 },
    { ...guide, committedAt: 20 }
  ]
  const panel = createPanel({
    'visibility.list': () => rows,
    'visibility.set': () => {
      rows = [{ ...rows[0], visible: true, action: 'hide' }, rows[1]]
      return { worktrees: rows, changed: [draft.path], blocked: [] }
    }
  })
  await panel.start(Promise.resolve(null))
  panel.sortField = 'committedAt'
  assert.deepEqual(order(panel), ['Guide', 'Draft'])
  await panel.changeVisibility([draft.path], true)
  assert.deepEqual(order(panel), ['Guide', 'Draft'])
  rows = [{ ...rows[0], committedAt: 30 }, rows[1]]
  await panel.refreshProjects()
  assert.deepEqual(order(panel), ['Draft', 'Guide'])
})

test('follows workspace project changes without overriding a manual choice within one project', async () => {
  const panel = createPanel({
    'visibility.projects': [docs, app],
    'visibility.projectForWorkspace': ({ workspaceId }) =>
      workspaceId === 'folder' ? null : workspaceId === 'active-app' ? 'app' : 'docs',
    'visibility.list': ({ repoId }) => (repoId === 'app' ? [release] : [guide])
  })
  await panel.start(Promise.resolve({ workspaceId: 'active-app' }))
  assert.equal(panel.project, 'app')
  assert.deepEqual(order(panel), ['Release'])
  await panel.followWorkspace('active-docs')
  assert.equal(panel.project, 'docs')
  assert.deepEqual(order(panel), ['Guide'])
  await panel.chooseProject('app')
  await panel.followWorkspace('active-docs')
  await panel.followWorkspace('another-docs-worktree')
  await panel.followWorkspace('folder')
  assert.equal(panel.project, 'app')
})

test('follows the first workspace opened after starting with no projects', async () => {
  let available: (typeof docs)[] = []
  const panel = createPanel({
    'visibility.projects': () => available,
    'visibility.projectForWorkspace': 'docs',
    'visibility.list': [guide]
  })
  await panel.start(Promise.resolve(null))
  assert.deepEqual(order(panel), [])
  available = [docs]
  await panel.followWorkspace('new-docs')
  assert.deepEqual(order(panel), ['Guide'])
})

test('a visibility change that finishes after switching projects cannot overwrite the new list', async () => {
  let finishChange!: (result: VisibilityResult) => void
  const pending = new Promise<VisibilityResult>(resolve => {
    finishChange = resolve
  })
  const panel = createPanel({
    'visibility.projects': [docs, app],
    'visibility.projectForWorkspace': 'app',
    'visibility.list': ({ repoId }) => (repoId === 'docs' ? [draft] : [release]),
    'visibility.set': () => pending
  })
  await panel.start(Promise.resolve(null))
  const show = panel.changeVisibility([draft.path], true)
  await panel.followWorkspace('active-app')
  assert.deepEqual(order(panel), ['Release'])
  finishChange({
    worktrees: [{ ...draft, visible: true, action: 'hide' }],
    changed: [draft.path],
    blocked: []
  })
  await show
  assert.equal(panel.project, 'app')
  assert.deepEqual(order(panel), ['Release'])
  assert.equal(panel.undo, null)
})

test('project selection, visibility filters and searches update counts and clear stale selections', async () => {
  const panel = createPanel({
    'visibility.projects': [docs, app],
    'visibility.list': ({ repoId }) => (repoId === 'docs' ? [guide, draft, notes] : [release])
  })
  await panel.start(Promise.resolve(null))
  assert.deepEqual(panel.results.counts, { all: 3, shown: 1, hidden: 2 })
  assert.ok(panel.results.mixedVisibility)
  panel.updateSearch('/DOCS/draft')
  assert.ok(!panel.results.mixedVisibility)
  assert.ok(!panel.results.canSort)
  panel.updateSearch('')
  panel.chooseFilter('shown')
  assert.deepEqual(order(panel), ['Guide'])
  panel.chooseFilter('hidden')
  assert.ok(panel.results.canSort)
  assert.deepEqual(order(panel), ['Draft', 'Notes'])
  panel.updateSearch('draft')
  panel.selected.add(draft.path)
  assert.deepEqual(panel.results.pathsToShow, [draft.path])
  assert.deepEqual(panel.results.pathsToHide, [])
  panel.updateSearch('missing')
  assert.equal(panel.results.emptyTitle, '没有符合条件的工作树')
  panel.updateSearch('')
  assert.equal(panel.selected.size, 0)
  assert.equal(panel.filter, 'hidden')
  await panel.chooseProject('app')
  assert.equal(panel.filter, 'all')
  assert.deepEqual(order(panel), ['Release'])
  panel.chooseFilter('hidden')
  assert.equal(panel.results.emptyTitle, '当前项目没有已隐藏的工作树')
})

for (const locale of ['zh-Hans-CN', 'en-GB']) {
  test('bulk actions update visibility and can be undone in ' + locale, async () => {
    let rows: Worktree[] = [draft, notes, { ...guide, action: null }]
    const panel = createPanel(
      {
        'visibility.list': () => rows,
        'visibility.set': ({ repoId, paths, show }) => {
          assert.equal(repoId, 'docs')
          assert.deepEqual(paths, [draft.path, notes.path])
          rows = rows.map(row =>
            paths.includes(row.path)
              ? { ...row, visible: show, action: show ? 'hide' : 'show' }
              : row
          )
          return { worktrees: rows, changed: paths, blocked: [] }
        }
      },
      locale
    )
    await panel.start(Promise.resolve(null))
    assert.equal(panel.results.selectable.length, 2)
    panel.chooseFilter('hidden')
    panel.selected = new Set(panel.results.selectable.map(row => row.path))
    await panel.changeVisibility(panel.results.pathsToShow, true)
    assert.equal(panel.message, locale === 'en-GB' ? 'Shown 2 worktrees' : '已显示 2 项')
    assert.deepEqual(order(panel), [])
    assert.ok(panel.undo)
    await panel.changeVisibility(panel.undo.paths, panel.undo.show, true)
    assert.equal(panel.message, locale === 'en-GB' ? 'Undid changes to 2 worktrees' : '已撤销 2 项')
    assert.deepEqual(order(panel), ['Draft', 'Notes'])
    assert.equal(panel.undo, null)
  })
}

test('unchanged background refresh keeps the menu intact, manual refresh clears feedback and shows progress', async () => {
  let renders = 0
  let rows = [draft]
  const panel = createPanel({ 'visibility.list': () => rows }, 'zh-CN', () => {
    renders++
  })
  await panel.start(Promise.resolve(null))
  const before = renders
  await panel.refresh()
  assert.equal(renders, before)
  panel.message = '已隐藏 1 项'
  panel.undo = { paths: [draft.path], show: true }
  rows = [{ ...draft, name: 'Updated draft' }]
  const refresh = panel.refreshProjects()
  assert.ok(panel.refreshing && panel.locked)
  assert.equal(panel.message, '')
  assert.equal(panel.undo, null)
  await refresh
  assert.deepEqual(order(panel), ['Updated draft'])
  assert.ok(!panel.refreshing && !panel.locked)
})

test('worktree read errors use the panel language and English as a fallback', async () => {
  for (const [locale, message] of [
    ['zh-CN', 'Orca 暂时无法确认工作树状态，请刷新重试。'],
    ['fr-FR', 'Orca could not confirm worktree visibility. Refresh and try again.']
  ]) {
    const panel = createPanel(
      {
        'visibility.list': () => {
          throw visibilityError('visibility_status_unconfirmed')
        }
      },
      locale
    )
    await panel.start(Promise.resolve(null))
    assert.equal(panel.readError, message)
  }
})

test('bridge errors have localized messages even without a plugin-specific code', () => {
  for (const method of ['visibility.list', 'visibility.set']) {
    const failure = Object.assign(new Error(method + ' answered with a non-JSON value'), {
      code: 'action_failed'
    })
    assert.match(localizeError(failure, 'zh-CN'), /返回.*格式/)
    assert.match(localizeError(failure, 'en'), /invalid response/)
  }
  assert.match(localizeError({ code: 'capability_denied' }, 'zh-CN'), /权限/)
  assert.match(localizeError(new Error('unhandled failure'), 'zh-CN'), /重试/)
  assert.match(localizeError(Object.assign(new Error('failed'), { code: 'timeout' }), 'zh'), /超时/)
})
