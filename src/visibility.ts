export type DetectedWorktree = {
  id: string
  path: string
  head?: string
  displayName: string
  visible: boolean
  ownership: string
  selectedCheckout: boolean
  isBare: boolean
}

export type Worktree = {
  path: string
  name: string
  createdAt?: number
  committedAt?: number
  visible: boolean
  action: 'show' | 'hide' | null
}

const externalOwners = new Set(['external', 'unknown-legacy', 'agent-scratch'])

export function pathKey(path: string): string {
  return path.normalize('NFC').replace(/\/+$/, '') || '/'
}

export function isExternalWorktree(row: DetectedWorktree): boolean {
  return !row.selectedCheckout && !row.isBare && externalOwners.has(row.ownership)
}

export function classifyWorktree(row: DetectedWorktree, imported: readonly string[]): Worktree {
  const manuallyShown = imported.some(path => pathKey(path) === pathKey(row.path))
  return {
    path: row.path,
    name: row.displayName,
    visible: row.visible,
    action: !isExternalWorktree(row) ? null : !row.visible ? 'show' : manuallyShown ? 'hide' : null
  }
}

export function changeImports(
  existing: readonly string[],
  paths: readonly string[],
  show: boolean
): string[] {
  if (!show) {
    const removed = new Set(paths.map(pathKey))
    return existing.filter(path => !removed.has(pathKey(path)))
  }
  const known = new Set(existing.map(pathKey))
  const next = [...existing]
  for (const path of paths) {
    const key = pathKey(path)
    if (!known.has(key)) {
      next.push(path)
      known.add(key)
    }
  }
  return next
}

export function changeBaseline(
  existing: readonly string[],
  paths: readonly string[],
  show: boolean
): string[] | undefined {
  return show ? changeImports(existing, paths, true) : undefined
}
