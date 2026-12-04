import {
  atom,
  Box,
  Button,
  Callout,
  Checkbox,
  EmptyState,
  env,
  Heading,
  Input,
  List,
  ListItem,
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

type Filter = (typeof visibilityFilters)[number]
type Undo = { paths: string[]; show: boolean }
const projects = atom<Project[]>([])
const project = atom('')
const worktrees = atom<Worktree[] | null>(null)
const search = atom('')
const filter = atom<Filter>('all')
const selected = atom<string[]>([])
const busy = atom(false)
const refreshing = atom(false)
const message = atom('')
const actionError = atom('')
const readError = atom('')
const undo = atom<Undo | null>(null)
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
  set(project, id)
  set(worktrees, null)
  set(search, '')
  set(filter, 'all')
  set(selected, [])
  set(undo, null)
  set(message, '')
  set(actionError, '')
  set(readError, '')
  await refresh(true)
}

async function loadProjects(): Promise<void> {
  try {
    const available = await plugin.request('visibility.projects')
    set(projects, available)
    const active = read(project)
    if (available.some(item => item.id === active)) await refresh(true)
    else if (available.length) await chooseProject(available[0].id)
    else set(worktrees, [])
  } catch (cause) {
    set(readError, localizeError(cause, env.locale))
  }
}

async function refreshProjects(): Promise<void> {
  if (read(busy) || read(refreshing)) return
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
  ++refreshId
  set(busy, true)
  set(actionError, '')
  set(message, '')
  try {
    const result = await plugin.request('visibility.set', { repoId, paths, show })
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
    await refresh(true)
    set(actionError, localizeError(cause, env.locale))
  } finally {
    set(busy, false)
  }
}

export function setup(ctx: PanelContext): () => void {
  void loadProjects()
  const timer = setInterval(() => {
    if (read(ctx.visible) && !read(refreshing)) void refresh()
  }, 2500)
  return () => clearInterval(timer)
}

function chooseFilter(value: string): void {
  const option = visibilityFilters.find(candidate => candidate === value)
  if (!option || option === read(filter)) return
  set(filter, option)
  set(selected, [])
}

function updateSearch(value: string): void {
  set(search, value)
  set(selected, [])
}

export default function Panel() {
  const text = getText(env.locale)
  const snapshot = read(worktrees)
  const rows = snapshot ?? []
  const actionFailure = read(actionError)
  const readFailure = read(readError)
  const failure = actionFailure || readFailure
  const feedback = read(message)
  const query = read(search).trim().toLowerCase()
  const mode = read(filter)
  const shown = rows.filter(row => row.visible).length
  const displayed = rows.filter(
    row =>
      (mode === 'all' || row.visible === (mode === 'shown')) &&
      (row.name.toLowerCase().includes(query) || row.path.toLowerCase().includes(query))
  )
  const selection = new Set(read(selected))
  const selectable = displayed.filter(row => row.action)
  const selectedRows = selectable.filter(row => selection.has(row.path))
  const pathsToShow = selectedRows.filter(row => row.action === 'show').map(row => row.path)
  const pathsToHide = selectedRows.filter(row => row.action === 'hide').map(row => row.path)
  const nameCounts = new Map<string, number>()
  for (const row of rows) nameCounts.set(row.name, (nameCounts.get(row.name) ?? 0) + 1)
  const isRefreshing = read(refreshing)
  const locked = read(busy) || isRefreshing
  const undoAction = read(undo)
  const options = read(projects).map(item => ({ value: item.id, label: item.name }))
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
          {(selectable.length > 0 || query) && (
            <Box
              gap="xs"
              paddingX="md"
              paddingY="xs"
              radius="md"
              background={selectedRows.length > 0 ? 'accent' : 'none'}
            >
              <Row gap="xs" align="center" justify="between" wrap>
                {selectable.length > 0 && (
                  <Checkbox
                    label={text.selectAll}
                    checked={selectable.every(row => selection.has(row.path))}
                    disabled={locked}
                    onChange={checked =>
                      set(selected, checked ? selectable.map(row => row.path) : [])
                    }
                  />
                )}
                {selectedRows.length > 0 ? (
                  <Text size="sm" tone="accent" weight="medium">
                    {text.selectedCount(selectedRows.length)}
                  </Text>
                ) : (
                  query && (
                    <Text muted size="sm">
                      {text.resultCount(displayed.length)}
                    </Text>
                  )
                )}
              </Row>
              {selectedRows.length > 0 && (
                <Row gap="xs" wrap>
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
                          mode === 'all'
                            ? row.visible
                              ? text.shownInSidebar
                              : text.hiddenInSidebar
                            : undefined
                        }
                        checked={selection.has(row.path)}
                        disabled={locked}
                        onChange={checked => {
                          set(
                            selected,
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
                        size="sm"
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
        </>
      )}
    </Stack>
  )

  return (
    <Stack gap="md">
      <Row gap="sm" align="center" justify="between" wrap>
        <Heading level={2}>{text.title}</Heading>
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
      <Box background="muted" border radius="lg" padding="sm" gap="sm">
        <Select
          label={text.project}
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
      </Box>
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
