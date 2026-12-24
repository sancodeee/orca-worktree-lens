import { execFile } from 'node:child_process'
import { isAbsolute } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const cache = new Map<string, { time?: number; retryAt?: number }>()
const cacheLimit = 4096

async function queryCommits(repoPath: string, heads: Set<string>): Promise<string> {
  try {
    const { stdout } = await run(
      'git',
      [
        '-C',
        repoPath,
        '--no-lazy-fetch',
        '--no-replace-objects',
        'rev-list',
        '--no-walk=unsorted',
        '--ignore-missing',
        '--timestamp',
        ...heads,
        '--'
      ],
      { windowsHide: true, timeout: 3000 }
    )
    return stdout
  } catch {
    // Git may be unavailable. Visibility and creation-time sorting still work.
    return ''
  }
}

// With replacements disabled, a commit's timestamp is immutable across checkouts.
export async function readCommitTimes(
  repoPath: string,
  heads: readonly (string | undefined)[],
  query = queryCommits
): Promise<Map<string, number>> {
  const times = new Map<string, number>()
  if (typeof repoPath !== 'string' || !isAbsolute(repoPath)) return times
  const missing = new Set<string>()
  const now = Date.now()
  for (const head of heads) {
    if (typeof head !== 'string' || !commitId.test(head) || /^0+$/.test(head)) continue
    const cached = cache.get(repoPath + '\0' + head)
    if (cached?.time !== undefined) times.set(head, cached.time)
    else if (!cached?.retryAt || cached.retryAt <= now) missing.add(head)
  }
  if (!missing.size) return times

  const output = await query(repoPath, missing)
  for (const line of output.split(/\r?\n/)) {
    const [seconds, head] = line.split(' ')
    const time = Number(seconds) * 1000
    if (missing.has(head) && Number.isSafeInteger(time)) times.set(head, time)
  }
  // Avoid invoking Git every 2.5 seconds for a missing commit.
  const retryAt = Date.now() + 60_000
  for (const head of missing) {
    const time = times.get(head)
    cache.set(repoPath + '\0' + head, time === undefined ? { retryAt } : { time })
  }
  for (const key of cache.keys()) {
    if (cache.size <= cacheLimit) break
    cache.delete(key)
  }
  return times
}
