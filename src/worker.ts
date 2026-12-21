import type { OrcaWorkerApi } from 'orca/worker'
import { copyWorktreeName } from './clipboard.ts'
import { readCommitTimes } from './commitTimes.ts'
import { visibilityError } from './localization.ts'
import type { VisibilityResult } from './protocol.ts'
import {
  detectWorktrees,
  listProjects,
  readCreatedAt,
  readRepo,
  readWorkspaceProject,
  updateImports
} from './runtime.ts'
import {
  changeBaseline,
  changeImports,
  classifyWorktree,
  isExternalWorktree,
  pathKey
} from './visibility.ts'

const pending = new Map<string, Promise<VisibilityResult>>()

async function snapshot(repoId: string) {
  const repo = await readRepo(repoId)
  const imported = repo.importedExternalWorktreePaths ?? []
  const rows = (await detectWorktrees(repoId)).filter(isExternalWorktree)
  const commitTimes = await readCommitTimes(
    repo.path,
    rows.map(row => row.head)
  )
  return Promise.all(
    rows.map(async row => ({
      ...classifyWorktree(row, imported),
      createdAt: await readCreatedAt(row.path),
      committedAt: row.head ? commitTimes.get(row.head) : undefined
    }))
  )
}

async function setVisibility(
  repoId: string,
  paths: string[],
  show: boolean
): Promise<VisibilityResult> {
  if (
    !Array.isArray(paths) ||
    paths.length > 500 ||
    paths.some(path => typeof path !== 'string') ||
    typeof show !== 'boolean'
  ) {
    throw visibilityError('visibility_invalid_selection')
  }

  const before = await snapshot(repoId)
  const requestedPaths = new Set(paths.map(pathKey))
  const selected = before.filter(row => requestedPaths.has(pathKey(row.path)))
  const action = show ? 'show' : 'hide'
  const targets = selected.filter(row => row.action === action).map(row => row.path)
  const blocked = selected
    .filter(row => row.visible !== show && row.action !== action)
    .map(row => row.path)
  for (const row of selected) requestedPaths.delete(pathKey(row.path))
  blocked.push(...requestedPaths)
  if (!targets.length) return { worktrees: before, changed: [], blocked }

  // Re-read the shared settings directly before the full-list patch.
  const latest = await readRepo(repoId)
  const previous = latest.importedExternalWorktreePaths ?? []
  await updateImports(
    repoId,
    changeImports(previous, targets, show),
    changeBaseline(latest.externalWorktreeInboxBaselinePaths ?? [], targets, show)
  )

  let after = await snapshot(repoId)
  const effective = new Map(after.map(row => [pathKey(row.path), row.visible]))
  const changed = targets.filter(path => effective.get(pathKey(path)) === show)
  const failed = targets.filter(path => effective.get(pathKey(path)) !== show)

  if (!show) {
    // A source-level Show can override removal of a manual import. Keep those
    // records if Orca confirms the worktrees are still visible through the source.
    const restore = failed.filter(
      path =>
        effective.get(pathKey(path)) === true &&
        previous.some(record => pathKey(record) === pathKey(path))
    )
    if (restore.length) {
      const current = await readRepo(repoId)
      await updateImports(
        repoId,
        changeImports(current.importedExternalWorktreePaths ?? [], restore, true)
      )
      after = await snapshot(repoId)
    }
  }
  return { worktrees: after, changed, blocked: [...blocked, ...failed] }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('visibility.projects', listProjects)
  orca.panels.handle('visibility.projectForWorkspace', ({ workspaceId }) =>
    readWorkspaceProject(workspaceId)
  )
  orca.panels.handle('visibility.list', ({ repoId }) => snapshot(repoId))
  orca.panels.handle('visibility.copyName', input => copyWorktreeName(input?.name))
  orca.panels.handle('visibility.set', ({ repoId, paths, show }) => {
    if (typeof repoId !== 'string') throw visibilityError('visibility_invalid_project')
    const previous = pending.get(repoId)
    const operation = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(() =>
      setVisibility(repoId, paths, show)
    )
    pending.set(repoId, operation)
    const clear = () => {
      if (pending.get(repoId) === operation) pending.delete(repoId)
    }
    void operation.then(clear, clear)
    return operation
  })
}
