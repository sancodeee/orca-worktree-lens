import {
  atom,
  Box,
  Button,
  Callout,
  Checkbox,
  EmptyState,
  env,
  Heading,
  host,
  Input,
  List,
  ListItem,
  on,
  plugin,
  read,
  Row,
  Select,
  Separator,
  set,
  Skeleton,
  Spinner,
  Stack,
  Tab,
  Tabs,
  Text,
  type PanelContext
} from 'orca'
import { getText, localizeError } from './localization.ts'
import type { Project } from './protocol.ts'
import type { Worktree } from './visibility.ts'

const visibilityFilters = ['all', 'shown', 'hidden'] as const
const sortFields = ['createdAt', 'committedAt'] as const

type Filter = (typeof visibilityFilters)[number]
type SortField = (typeof sortFields)[number]
type Undo = { paths: string[]; show: boolean }
const projects = atom<Project[] | null>(null)
const project = atom('')
const focusedProject = atom<string | null>(null)
const worktrees = atom<Worktree[] | null>(null)
const search = atom('')
const filter = atom<Filter>('all')
const sortField = atom<SortField>('createdAt')
const sortMenuOpen = atom(false)
const descending = atom(true)
const selected = atom<string[]>([])
const busy = atom(false)
const refreshing = atom(false)
const message = atom('')
const actionError = atom('')
const readError = atom('')
const undo = atom<Undo | null>(null)
let projectRevision = 0
let refreshId = 0
let pendingRefresh = 0

async function refresh(force = false): Promise<void> {
  const repoId = read(project)
  if (!repoId || (!force && (read(busy) || pendingRefresh))) return
  const id = ++refreshId
  pendingRefresh = id
  try {
    const result = await plugin.request('visibility.list', { repoId })
    if (id !== refreshId || repoId !== read(project)) return
    if (JSON.stringify(read(worktrees)) !== JSON.stringify(result)) set(worktrees, result)
    set(readError, '')
  } catch (cause) {
    if (id === refreshId && repoId === read(project))
      set(readError, localizeError(cause, env.locale))
  } finally {
    if (pendingRefresh === id) pendingRefresh = 0
  }
}

async function chooseProject(id: string): Promise<void> {
  if (id === read(project)) return
  ++projectRevision
  set(project, id)
  set(worktrees, null)
  set(search, '')
  set(filter, 'all')
  changeSelection([])
  set(undo, null)
  set(message, '')
  set(actionError, '')
  set(readError, '')
  await refresh(true)
}

async function loadProjects(preferFocused = false, pendingFocus?: Promise<void>): Promise<void> {
  try {
    const [available] = await Promise.all([plugin.request('visibility.projects'), pendingFocus])
    set(projects, available)
    const active = read(project)
    const focused = read(focusedProject)
    const next =
      (preferFocused ? available.find(item => item.id === focused)?.id : undefined) ??
      available.find(item => item.id === active)?.id ??
      available[0]?.id ??
      ''
    if (next !== active) await chooseProject(next)
    else await refresh(true)
    if (!next) set(worktrees, [])
  } catch (cause) {
    set(readError, localizeError(cause, env.locale))
  }
}

async function refreshProjects(): Promise<void> {
  if (read(busy) || read(refreshing)) return
  set(sortMenuOpen, false)
  set(refreshing, true)
  set(message, '')
  set(undo, null)
  set(actionError, '')
  try {
    // Keep the indicator visible even when the local request returns immediately.
    await Promise.all([loadProjects(), new Promise<void>(resolve => setTimeout(resolve, 450))])
  } finally {
    set(refreshing, false)
  }
}

async function changeVisibility(paths: string[], show: boolean, isUndo = false): Promise<void> {
  if (read(busy) || read(refreshing) || !paths.length) return
  const repoId = read(project)
  if (!repoId) return
  const revision = projectRevision
  ++refreshId
  set(sortMenuOpen, false)
  set(busy, true)
  set(actionError, '')
  set(message, '')
  try {
    const result = await plugin.request('visibility.set', { repoId, paths, show })
    if (revision !== projectRevision) return
    const feedback = getText(env.locale).feedback
    set(worktrees, result.worktrees)
    set(readError, '')
    set(selected, [])
    if (isUndo) set(undo, result.blocked.length ? { paths: result.blocked, show } : null)
    else if (result.changed.length) set(undo, { paths: result.changed, show: !show })
    if (result.changed.length)
      set(message, feedback[isUndo ? 'undone' : show ? 'shown' : 'hidden'](result.changed.length))
    if (result.blocked.length) set(actionError, feedback.blocked(result.blocked.length))
  } catch (cause) {
    if (revision !== projectRevision) return
    await refresh(true)
    if (revision === projectRevision) set(actionError, localizeError(cause, env.locale))
  } finally {
    set(busy, false)
    if (revision !== projectRevision && repoId === read(project)) await refresh(true)
  }
}

export function setup(ctx: PanelContext): () => void {
  let workspaceId: string | undefined
  let focusRevision = 0
  let pendingFocus: Promise<void> | undefined

  function followWorkspace(id?: string): Promise<void> | undefined {
    if (id === workspaceId) return pendingFocus
    workspaceId = id
    const revision = ++focusRevision
    // Manual project selection stays available when Orca cannot resolve the focused workspace.
    const lookup = id
      ? plugin.request('visibility.projectForWorkspace', { workspaceId: id }).catch(() => null)
      : Promise.resolve(null)
    pendingFocus = lookup.then(async repoId => {
      if (ctx.signal.aborted || revision !== focusRevision || repoId === read(focusedProject))
        return
      set(focusedProject, repoId)
      const available = read(projects)
      if (!repoId || !available || repoId === read(project)) return
      if (available.some(item => item.id === repoId)) await chooseProject(repoId)
      else await loadProjects(true)
    })
    return pendingFocus
  }

  ctx.subscriptions.push(
    on('workspace.changed', ({ context }) => {
      void followWorkspace(context?.workspaceId)
    })
  )
  const initialFocus = host.call('workspace.readContext', {}, { signal: ctx.signal }).then(
    context => pendingFocus ?? followWorkspace(context?.workspaceId),
    () => pendingFocus
  )
  void loadProjects(true, initialFocus)
  const timer = setInterval(() => {
    if (read(ctx.visible) && !read(refreshing)) void refresh()
  }, 2500)
  return () => clearInterval(timer)
}

function chooseSortField(value: SortField): void {
  set(sortField, value)
  set(sortMenuOpen, false)
}

function changeSelection(paths: string[]): void {
  set(sortMenuOpen, false)
  set(selected, paths)
}

function chooseFilter(value: string): void {
  const option = visibilityFilters.find(candidate => candidate === value)
  if (!option || option === read(filter)) return
  set(filter, option)
  changeSelection([])
}

function updateSearch(value: string): void {
  set(search, value)
  changeSelection([])
}

export default function Panel() {
  const text = getText(env.locale)
  const snapshot = read(worktrees)
  const rows = snapshot ?? []
  const field = read(sortField)
  const actionFailure = read(actionError)
  const readFailure = read(readError)
  const failure = actionFailure || readFailure
  const feedback = read(message)
  const query = read(search).trim().toLowerCase()
  const mode = read(filter)
  const newestFirst = read(descending)
  const shown = rows.filter(row => row.visible).length
  const displayed = rows.filter(
    row =>
      (mode === 'all' || row.visible === (mode === 'shown')) &&
      (row.name.toLowerCase().includes(query) || row.path.toLowerCase().includes(query))
  )
  // Only sort the filtered copy. Ties retain Orca's order and unknown times stay last.
  displayed.sort((left, right) => {
    const a = left[field]
    const b = right[field]
    if (a === b) return 0
    if (a === undefined) return 1
    if (b === undefined) return -1
    return newestFirst ? b - a : a - b
  })
  const selection = new Set(read(selected))
  const canSort = displayed.length > 1
  const menuOpen = canSort && read(sortMenuOpen)
  const mixedVisibility = displayed.some(row => row.visible) && displayed.some(row => !row.visible)
  const selectable = displayed.filter(row => row.action)
  const selectedRows = selectable.filter(row => selection.has(row.path))
  const pathsToShow = selectedRows.filter(row => row.action === 'show').map(row => row.path)
  const pathsToHide = selectedRows.filter(row => row.action === 'hide').map(row => row.path)
  const nameCounts = new Map<string, number>()
  for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
  const isRefreshing = read(refreshing)
  const locked = read(busy) || isRefreshing
  const undoAction = read(undo)
  const options = (read(projects) ?? []).map(item => ({ value: item.id, label: item.name }))
  const counts = { all: rows.length, shown, hidden: rows.length - shown }
  const emptyTitle = !options.length ? text.noProjects : query ? text.noMatches : text.empty[mode]

  const results = (
    <Stack gap="sm">
      {failure && (
        <Callout tone="danger" title={actionFailure ? text.updateFailed : text.readFailed}>
          <Text size="sm">{failure}</Text>
        </Callout>
      )}
      {(feedback || undoAction) && (
        <Box
          direction="row"
          align="center"
          justify="between"
          gap="xs"
          paddingX="sm"
          paddingY="xs"
          radius="md"
          background={feedback ? 'success' : 'muted'}
        >
          {feedback && (
            <Text tone="success" size="sm" weight="medium">
              {feedback}
            </Text>
          )}
          {undoAction && (
            <Button
              size="sm"
              variant="ghost"
              disabled={locked}
              onPress={() => changeVisibility(undoAction.paths, undoAction.show, true)}
            >
              {text.undo}
            </Button>
          )}
        </Box>
      )}
      {snapshot === null ? (
        !readFailure && <Skeleton label={text.loadingWorktrees} lines={3} />
      ) : displayed.length === 0 ? (
        <EmptyState title={emptyTitle} icon={query ? 'search' : 'folder'}>
          {query ? (
            <Button size="sm" onPress={() => updateSearch('')}>
              {text.clearSearch}
            </Button>
          ) : rows.length > 0 && mode !== 'all' ? (
            <Button size="sm" onPress={() => chooseFilter('all')}>
              {text.viewAll}
            </Button>
          ) : null}
        </EmptyState>
      ) : (
        <>
          {(canSort || selectable.length > 0 || query) && (
            <Box
              gap="xs"
              paddingX="md"
              paddingY={selectedRows.length ? 'xs' : 'none'}
              radius="md"
              background={selectedRows.length > 0 ? 'accent' : 'none'}
            >
              <Row gap="xs" align="center" justify="between" wrap>
                <Box grow minWidth={0} gap="xs">
                  {selectable.length > 0 && (
                    <Checkbox
                      label={text.selectAll}
                      checked={selectable.every(row => selection.has(row.path))}
                      disabled={locked}
                      onChange={checked =>
                        changeSelection(checked ? selectable.map(row => row.path) : [])
                      }
                    />
                  )}
                  {query && !selectedRows.length && (
                    <Text muted size="xs">
                      {text.resultCount(displayed.length)}
                    </Text>
                  )}
                </Box>
                {canSort && (
                  <Box direction="row" align="center" gap="none" shrink={false}>
                    <Button
                      key="sort-field"
                      size="xs"
                      variant="ghost"
                      icon={menuOpen ? 'collapse' : 'expand'}
                      tooltip={text.sortBy}
                      onPress={() => set(sortMenuOpen, !read(sortMenuOpen))}
                    >
                      {text[field]}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      tooltip={newestFirst ? text.switchToAscending : text.switchToDescending}
                      onPress={() => {
                        set(sortMenuOpen, false)
                        set(descending, !read(descending))
                      }}
                    >
                      {newestFirst ? '↓' : '↑'}
                    </Button>
                  </Box>
                )}
              </Row>
              {canSort && field === 'committedAt' && displayed[0].committedAt === undefined && (
                <Text size="xs" muted>
                  {text.noCommitTimes}
                </Text>
              )}
              {selectedRows.length > 0 && (
                <Row gap="xs" align="center" wrap>
                  <Text size="sm" tone="accent" weight="medium">
                    {text.selectedCount(selectedRows.length)}
                  </Text>
                  {pathsToShow.length > 0 && (
                    <Button
                      size="sm"
                      tone="accent"
                      disabled={locked}
                      onPress={() => changeVisibility(pathsToShow, true)}
                    >
                      {text.showSelected}
                    </Button>
                  )}
                  {pathsToHide.length > 0 && (
                    <Button
                      size="sm"
                      tone="accent"
                      disabled={locked}
                      onPress={() => changeVisibility(pathsToHide, false)}
                    >
                      {text.hideSelected}
                    </Button>
                  )}
                </Row>
              )}
            </Box>
          )}
          <Row gap="none" align="start">
            <Box grow minWidth={0} gap="sm">
              <Separator />
              <List label={text.lists[mode]}>
                {displayed.map(row => (
                  <ListItem key={row.path}>
                    <Box
                      direction="row"
                      align="center"
                      gap="xs"
                      width="100%"
                      minHeight={32}
                      paddingX="xs"
                      radius="md"
                      background={row.action && selection.has(row.path) ? 'accent' : 'none'}
                    >
                      <Box grow minWidth={0} gap="xs">
                        {row.action ? (
                          <Checkbox
                            label={row.name}
                            description={
                              mixedVisibility
                                ? row.visible
                                  ? text.shownInSidebar
                                  : text.hiddenInSidebar
                                : undefined
                            }
                            checked={selection.has(row.path)}
                            disabled={locked}
                            onChange={checked => {
                              changeSelection(
                                checked
                                  ? [...new Set([...read(selected), row.path])]
                                  : read(selected).filter(path => path !== row.path)
                              )
                            }}
                          />
                        ) : (
                          <Stack gap="xs">
                            <Text weight="semibold">{row.name}</Text>
                            <Text muted size="xs">
                              {text.shownBySource}
                            </Text>
                          </Stack>
                        )}
                        {(nameCounts.get(row.name) ?? 0) > 1 && (
                          <Text muted size="xs" truncate>
                            {row.path}
                          </Text>
                        )}
                      </Box>
                      {row.action && (
                        <Box shrink={false}>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={locked}
                            tooltip={row.path}
                            onPress={() => changeVisibility([row.path], row.action === 'show')}
                          >
                            {row.action === 'show' ? text.show : text.hide}
                          </Button>
                        </Box>
                      )}
                    </Box>
                  </ListItem>
                ))}
              </List>
            </Box>
            {/* Anchor the menu at the right edge without reserving space in the list. */}
            {menuOpen && (
              <Box
                key="sort-overlay"
                direction="row"
                width={0}
                shrink={false}
                justify="end"
                align="start"
              >
                <Box
                  key="sort-menu"
                  direction="column"
                  shrink={false}
                  align="stretch"
                  padding="xs"
                  background="card"
                  border
                  radius="md"
                >
                  {sortFields.map(value => (
                    <Button
                      key={value}
                      size="xs"
                      variant="ghost"
                      icon={field === value ? 'check' : undefined}
                      onPress={() => chooseSortField(value)}
                    >
                      {text[value]}
                    </Button>
                  ))}
                </Box>
                <Box width={12} shrink={false} />
              </Box>
            )}
          </Row>
        </>
      )}
    </Stack>
  )

  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" justify="between" wrap>
        <Heading level={1}>{text.title}</Heading>
        <Row gap="none" align="center">
          {isRefreshing && <Spinner label={text.refreshingWorktrees} labelHidden />}
          <Button
            key="refresh"
            variant="ghost"
            size="sm"
            icon={isRefreshing ? undefined : 'refresh'}
            disabled={locked}
            onPress={refreshProjects}
          >
            {isRefreshing ? text.refreshing : text.refresh}
          </Button>
        </Row>
      </Row>
      <Select
        label={text.project}
        labelHidden
        placeholder={text.chooseProject}
        value={read(project)}
        options={options}
        disabled={locked || options.length === 0}
        onChange={chooseProject}
      />
      <Input
        label={text.search}
        labelHidden
        type="search"
        placeholder={text.searchPlaceholder}
        value={read(search)}
        disabled={options.length === 0}
        onChange={updateSearch}
      />
      <Tabs label={text.visibility} value={mode} onChange={chooseFilter}>
        {visibilityFilters.map(value => (
          <Tab
            key={value}
            value={value}
            label={
              snapshot === null ? text.filters[value] : `${text.filters[value]} ${counts[value]}`
            }
          >
            {value === mode && results}
          </Tab>
        ))}
      </Tabs>
    </Stack>
  )
}
