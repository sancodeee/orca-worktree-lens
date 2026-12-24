import type { PluginBridgeApi } from 'orca/host'
import { getText, localizeError } from './localization.ts'
import type { Project } from './protocol.ts'
import { isWindowsPath, type Worktree } from './visibility.ts'

export const visibilityFilters = ['all', 'shown', 'hidden'] as const
export const sortFields = ['createdAt', 'committedAt'] as const
type Filter = (typeof visibilityFilters)[number]
type SortField = (typeof sortFields)[number]

export class WorktreePanel {
  readonly text
  projects: Project[] | null = null
  project = ''
  worktrees: Worktree[] | null = null
  search = ''
  filter: Filter = 'all'
  sortField: SortField = 'createdAt'
  descending = true
  selected = new Set<string>()
  busy = false
  refreshing = false
  message = ''
  actionError = ''
  readError = ''
  undo: { paths: string[]; show: boolean } | null = null

  private workspaceId?: string
  private focusedProject: string | null = null
  private pendingFocus?: Promise<void>
  private focusRevision = 0
  private projectRevision = 0
  private refreshId = 0
  private pendingRefresh = 0

  constructor(
    private readonly plugin: Pick<PluginBridgeApi, 'request'>,
    private readonly locale: string,
    private readonly render: () => void
  ) {
    this.text = getText(locale)
  }

  get locked() {
    return this.busy || this.refreshing
  }

  get results() {
    const rows = this.worktrees ?? []
    const query = this.search.trim().toLowerCase()
    const windowsQuery = query.replaceAll('\\', '/')
    const mode = this.filter
    const shown = rows.filter(row => row.visible).length
    const displayed = rows.filter(
      row =>
        (mode === 'all' || row.visible === (mode === 'shown')) &&
        (row.name.toLowerCase().includes(query) ||
          (isWindowsPath(row.path)
            ? row.path.toLowerCase().replaceAll('\\', '/').includes(windowsQuery)
            : row.path.toLowerCase().includes(query)))
    )
    // Only sort the filtered copy. Ties retain Orca's order and unknown times stay last.
    displayed.sort((left, right) => {
      const a = left[this.sortField]
      const b = right[this.sortField]
      if (a === b) return 0
      if (a === undefined) return 1
      if (b === undefined) return -1
      return this.descending ? b - a : a - b
    })
    const selectable = displayed.filter(row => row.action)
    const selected = selectable.filter(row => this.selected.has(row.path))
    const nameCounts = new Map<string, number>()
    for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
    return {
      displayed,
      selectable,
      selected,
      nameCounts,
      query,
      counts: { all: rows.length, shown, hidden: rows.length - shown },
      canSort: displayed.length > 1,
      mixedVisibility: displayed.some(row => row.visible) && displayed.some(row => !row.visible),
      pathsToShow: selected.filter(row => row.action === 'show').map(row => row.path),
      pathsToHide: selected.filter(row => row.action === 'hide').map(row => row.path),
      emptyTitle: !this.projects?.length
        ? this.text.noProjects
        : query
          ? this.text.noMatches
          : this.text.empty[mode]
    }
  }

  async start(context: Promise<{ workspaceId?: string } | null>) {
    const initialFocus = context.then(
      current => this.pendingFocus ?? this.followWorkspace(current?.workspaceId),
      () => this.pendingFocus
    )
    await this.loadProjects(true, initialFocus)
  }

  followWorkspace(id?: string): Promise<void> | undefined {
    if (id === this.workspaceId) return this.pendingFocus
    this.workspaceId = id
    const revision = ++this.focusRevision
    // Manual selection stays available when Orca cannot resolve the workspace.
    const lookup = id
      ? this.plugin.request('visibility.projectForWorkspace', { workspaceId: id }).catch(() => null)
      : Promise.resolve(null)
    this.pendingFocus = lookup.then(async repoId => {
      if (revision !== this.focusRevision || repoId === this.focusedProject) return
      this.focusedProject = repoId
      if (!repoId || !this.projects || repoId === this.project) return
      if (this.projects.some(item => item.id === repoId)) await this.chooseProject(repoId)
      else await this.loadProjects(true)
    })
    return this.pendingFocus
  }

  private async loadProjects(preferFocused = false, pendingFocus?: Promise<void>) {
    try {
      const [available] = await Promise.all([
        this.plugin.request('visibility.projects'),
        pendingFocus
      ])
      this.projects = available
      const next =
        (preferFocused ? available.find(item => item.id === this.focusedProject)?.id : undefined) ??
        available.find(item => item.id === this.project)?.id ??
        available[0]?.id ??
        ''
      if (next !== this.project) await this.chooseProject(next)
      else if (next) await this.refresh(true)
      if (!next) {
        this.worktrees = []
        this.readError = ''
        this.render()
      }
    } catch (cause) {
      this.readError = localizeError(cause, this.locale)
      this.render()
    }
  }

  async chooseProject(id: string) {
    if (id === this.project) return
    ++this.projectRevision
    this.project = id
    this.worktrees = null
    this.search = ''
    this.filter = 'all'
    this.selected.clear()
    this.undo = null
    this.message = this.actionError = this.readError = ''
    this.render()
    await this.refresh(true)
  }

  async refresh(force = false) {
    const repoId = this.project
    if (!repoId || (!force && (this.locked || this.pendingRefresh))) return
    const id = ++this.refreshId
    this.pendingRefresh = id
    try {
      const result = await this.plugin.request('visibility.list', { repoId })
      if (id !== this.refreshId || repoId !== this.project) return
      // Keep focus, open menus and scroll position intact during background polling.
      if (!force && !this.readError && JSON.stringify(this.worktrees) === JSON.stringify(result))
        return
      this.worktrees = result
      this.readError = ''
      this.render()
    } catch (cause) {
      if (id !== this.refreshId || repoId !== this.project) return
      const error = localizeError(cause, this.locale)
      if (error !== this.readError) {
        this.readError = error
        this.render()
      }
    } finally {
      if (this.pendingRefresh === id) this.pendingRefresh = 0
    }
  }

  async refreshProjects() {
    if (this.locked) return
    this.refreshing = true
    this.message = this.actionError = ''
    this.undo = null
    this.render()
    try {
      await Promise.all([
        this.loadProjects(),
        new Promise<void>(resolve => setTimeout(resolve, 450))
      ])
    } finally {
      this.refreshing = false
      this.render()
    }
  }

  async changeVisibility(paths: string[], show: boolean, isUndo = false) {
    const repoId = this.project
    if (this.locked || !paths.length || !repoId) return
    const revision = this.projectRevision
    ++this.refreshId
    this.busy = true
    this.actionError = this.message = ''
    this.render()
    try {
      const result = await this.plugin.request('visibility.set', { repoId, paths, show })
      if (revision !== this.projectRevision) return
      const { changed, blocked } = result
      this.worktrees = result.worktrees
      this.readError = ''
      this.selected.clear()
      if (isUndo) this.undo = blocked.length ? { paths: blocked, show } : null
      else if (changed.length) this.undo = { paths: changed, show: !show }
      if (changed.length) {
        this.message = this.text.feedback[isUndo ? 'undone' : show ? 'shown' : 'hidden'](
          changed.length
        )
      }
      if (blocked.length) this.actionError = this.text.feedback.blocked(blocked.length)
    } catch (cause) {
      if (revision !== this.projectRevision) return
      await this.refresh(true)
      if (revision === this.projectRevision) this.actionError = localizeError(cause, this.locale)
    } finally {
      this.busy = false
      this.render()
      if (revision !== this.projectRevision && repoId === this.project) await this.refresh(true)
    }
  }

  chooseFilter(mode: Filter) {
    if (mode === this.filter) return
    this.filter = mode
    this.selected.clear()
    this.render()
  }

  updateSearch(value: string) {
    this.search = value
    this.selected.clear()
    this.render()
  }

  async copyName(row: Worktree) {
    try {
      await this.plugin.request('visibility.copyName', { name: row.name })
      return this.text.nameCopied
    } catch {
      return this.text.copyFailed
    }
  }
}
