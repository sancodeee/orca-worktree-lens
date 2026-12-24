export type DetectedWorktree = {
  id: string
  path: string
  head?: string
  displayName: string
  visible: boolean
  ownership: string
  visibilitySource?: { kind: 'built-in' | 'custom'; id: string }
  selectedCheckout: boolean
  isBare: boolean
}

type Visibility = 'show' | 'hide'
export type VisibilitySettings = {
  externalWorktreeVisibility?: Visibility
  externalWorktreeVisibilityLegacy?: boolean
  agentWorktreeVisibility?: Visibility
  importedExternalWorktreePaths?: string[]
  forgottenWorktreePaths?: string[]
  worktreeVisibilitySourcePreferences?: {
    builtIn?: Record<string, Visibility>
    custom?: Record<string, Visibility>
  }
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

export function isWindowsPath(path: string) {
  return /^(?:[a-z]:[\\/]|\\\\|\/\/)/i.test(path)
}

// Only compare keys. Orca should always receive the original detected path.
export function pathKey(path: string): string {
  const value = path.normalize('NFC')
  if (!isWindowsPath(value)) return value.replace(/\/+$/, '') || '/'
  const normalized = value.replace(/[\\/]+/g, '/')
  if (normalized.startsWith('/')) {
    const unc = '/' + normalized.replace(/\/$/, '')
    // The two WSL server aliases refer to the same case-sensitive Linux tree.
    const wsl = unc.match(/^\/\/(?:wsl\.localhost|wsl\$)\/([^/]+)(\/.*)?$/i)
    if (wsl) return '//wsl.localhost/' + wsl[1].toLowerCase() + (wsl[2] ?? '')
    return unc.toLowerCase()
  }
  const drive = normalized.toLowerCase()
  return drive.length === 3 ? drive : drive.replace(/\/$/, '')
}

export function isExternalWorktree(row: DetectedWorktree): boolean {
  return !row.selectedCheckout && !row.isBare && externalOwners.has(row.ownership)
}

// Predict what Orca would show without the explicit import. More specific
// sources take precedence over the repository's external-worktree default.
function shownBySource(row: DetectedWorktree, settings: VisibilitySettings): boolean {
  const source = row.visibilitySource
  const preferences = settings.worktreeVisibilitySourcePreferences
  if (source?.kind === 'custom') return preferences?.custom?.[source.id] === 'show'
  if (source?.kind === 'built-in') {
    return (preferences?.builtIn?.[source.id] ?? settings.agentWorktreeVisibility) === 'show'
  }
  if (row.ownership === 'agent-scratch') return settings.agentWorktreeVisibility === 'show'
  if (row.ownership === 'unknown-legacy' && settings.externalWorktreeVisibilityLegacy) return true
  return settings.externalWorktreeVisibility === 'show'
}

// Index each repository's paths once per snapshot, never across refreshes.
export function createActionResolver(settings: VisibilitySettings) {
  const imported = new Set(settings.importedExternalWorktreePaths?.map(pathKey))
  const forgotten = new Set(settings.forgottenWorktreePaths?.map(pathKey))
  return (row: DetectedWorktree): Worktree['action'] => {
    if (!isExternalWorktree(row)) return null
    if (!row.visible) return 'show'
    const key = pathKey(row.path)
    if (!imported.has(key)) return null
    if (forgotten.has(key)) return 'hide'
    return shownBySource(row, settings) ? null : 'hide'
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
