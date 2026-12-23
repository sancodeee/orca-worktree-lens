import { WorktreePanel, sortFields, visibilityFilters } from './panel.ts'
import type { Worktree } from './visibility.ts'

const panel = new WorktreePanel(orca.plugin, orca.locale, render)
const { text } = panel
document.documentElement.lang = orca.locale

function get<T extends HTMLElement = HTMLElement>(selector: string) {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error('Missing panel element ' + selector)
  return element
}

function button(label: string, action: () => void) {
  const element = document.createElement('button')
  element.textContent = label
  element.onclick = action
  return element
}

function caption(label: string) {
  const element = document.createElement('small')
  element.textContent = label
  return element
}

const projects = get<HTMLSelectElement>('#project')
const search = get<HTMLInputElement>('#search')
const refresh = get<HTMLButtonElement>('#refresh')
const selectAll = get<HTMLInputElement>('#select-all input')
const sort = get<HTMLButtonElement>('#sort-field')
const direction = get<HTMLButtonElement>('#direction')
const list = get('#worktrees')
const sortMenu = get('#sort-menu')
const rowMenu = get('#row-menu')
const copy = get<HTMLButtonElement>('#copy-name')
const notice = get('#notice')
let noticeTimer: number | undefined

function closeMenus() {
  sortMenu.hidePopover()
  rowMenu.hidePopover()
}

function positionMenu(menu: HTMLElement, x: number, y: number, above = y) {
  const margin = 6
  const maxX = document.documentElement.clientWidth - menu.offsetWidth - margin
  const maxY = document.documentElement.clientHeight - menu.offsetHeight - margin
  menu.style.left = Math.max(margin, Math.min(x, maxX)) + 'px'
  const top = y <= maxY ? y : above - menu.offsetHeight
  menu.style.top = Math.max(margin, Math.min(top, maxY)) + 'px'
}

function openRowMenu(event: MouseEvent | KeyboardEvent, item: HTMLElement, row: Worktree) {
  event.preventDefault()
  closeMenus()
  notice.hidden = true
  const bounds = item.getBoundingClientRect()
  const pointer = event instanceof MouseEvent && (event.clientX || event.clientY)
  const x = pointer ? event.clientX : bounds.left + 24
  const y = pointer ? event.clientY : bounds.bottom
  item.classList.add('context-target')
  rowMenu.onbeforetoggle = event => {
    if (event.newState === 'closed') {
      item.classList.remove('context-target')
      copy.onclick = null
      rowMenu.onbeforetoggle = null
    }
  }
  copy.onclick = async () => {
    rowMenu.hidePopover()
    const result = await panel.copyName(row)
    window.clearTimeout(noticeTimer)
    notice.textContent = result
    notice.hidden = false
    noticeTimer = window.setTimeout(() => (notice.hidden = true), 1800)
  }
  rowMenu.showPopover()
  positionMenu(rowMenu, x, y, pointer ? y : bounds.top)
  copy.focus({ preventScroll: true })
}

function renderRow(row: Worktree, mixed: boolean, duplicate: boolean) {
  const item = document.createElement('li')
  const details = document.createElement('div')
  item.append(details)
  item.oncontextmenu = event => openRowMenu(event, item, row)
  item.onkeydown = event => {
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      openRowMenu(event, item, row)
    }
  }

  if (row.action) {
    const label = document.createElement('label')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = panel.selected.has(row.path)
    checkbox.disabled = panel.locked
    checkbox.setAttribute('aria-label', row.name)
    checkbox.onchange = () => {
      if (checkbox.checked) panel.selected.add(row.path)
      else panel.selected.delete(row.path)
      renderControls(panel.results)
    }
    const name = document.createElement('span')
    name.textContent = row.name
    if (mixed) name.append(caption(row.visible ? text.shownInSidebar : text.hiddenInSidebar))
    label.append(checkbox, name)
    details.append(label)
    const action = button(text[row.action], () =>
      panel.changeVisibility([row.path], row.action === 'show')
    )
    action.title = row.path
    action.disabled = panel.locked
    item.append(action)
  } else {
    item.tabIndex = 0
    const name = document.createElement('strong')
    name.textContent = row.name
    details.append(name, caption(text.shownBySource))
  }
  if (duplicate) details.append(caption(row.path))
  return item
}

function renderControls(results: WorktreePanel['results']) {
  const { displayed, selectable, selected, pathsToShow, pathsToHide, query, canSort } = results
  get('#controls').hidden = !displayed.length || (!selectable.length && !canSort && !query)
  get('#select-all').hidden = !selectable.length
  selectAll.disabled = panel.locked
  selectAll.checked = !!selectable.length && selected.length === selectable.length
  selectAll.indeterminate = !!selected.length && !selectAll.checked
  selectAll.onchange = () => {
    panel.selected = new Set(selectAll.checked ? selectable.map(row => row.path) : [])
    render()
    selectAll.focus({ preventScroll: true })
  }
  get('#count').hidden = !query || !!selected.length
  get('#count').textContent = text.resultCount(displayed.length)
  get('#sorting').hidden = !canSort
  sort.textContent = text[panel.sortField]
  direction.title = panel.descending ? text.switchToAscending : text.switchToDescending
  direction.textContent = panel.descending ? '↓' : '↑'
  get('#no-times').hidden =
    !canSort || panel.sortField !== 'committedAt' || displayed[0].committedAt !== undefined
  get('#bulk').hidden = !selected.length
  get('#bulk span').textContent = text.selectedCount(selected.length)
  const show = get<HTMLButtonElement>('#show-selected')
  const hide = get<HTMLButtonElement>('#hide-selected')
  show.hidden = !pathsToShow.length
  hide.hidden = !pathsToHide.length
  show.disabled = hide.disabled = panel.locked
  show.onclick = () => panel.changeVisibility(pathsToShow, true)
  hide.onclick = () => panel.changeVisibility(pathsToHide, false)
}

const tabs = visibilityFilters.map(mode => {
  const tab = button(text.filters[mode], () => panel.chooseFilter(mode))
  get('#tabs').append(tab)
  return { mode, tab }
})
const sortChoices = sortFields.map(field => {
  const choice = button(text[field], () => {
    panel.sortField = field
    render()
    sort.focus({ preventScroll: true })
  })
  choice.setAttribute('role', 'menuitemradio')
  sortMenu.append(choice)
  return { field, choice }
})

function render() {
  closeMenus()
  const results = panel.results
  const { counts, displayed, query, mixedVisibility, nameCounts } = results
  const loading = panel.worktrees === null
  refresh.disabled = panel.locked
  refresh.setAttribute('aria-busy', String(panel.refreshing))
  get('#refresh span').textContent = panel.refreshing ? text.refreshing : text.refresh
  const available = panel.projects ?? []
  // Clear only the options so the select keeps its native display button.
  projects.length = 0
  for (const project of available) projects.add(new Option(project.name, project.id))
  if (!available.length) projects.add(new Option(text.chooseProject, ''))
  projects.value = panel.project
  projects.disabled = panel.locked || !available.length
  search.disabled = !available.length
  if (search.value !== panel.search) search.value = panel.search
  for (const { mode, tab } of tabs) {
    tab.setAttribute('aria-pressed', String(mode === panel.filter))
    tab.textContent = loading ? text.filters[mode] : text.filters[mode] + ' ' + counts[mode]
  }
  for (const { field, choice } of sortChoices) {
    choice.setAttribute('aria-checked', String(field === panel.sortField))
  }

  const error = panel.actionError || panel.readError
  get('#failure').hidden = !error
  get('#failure').textContent = error
    ? (panel.actionError ? text.updateFailed : text.readFailed) + ' · ' + error
    : ''
  get('#feedback').hidden = !panel.message && !panel.undo
  get('#feedback span').textContent = panel.message
  const undo = get<HTMLButtonElement>('#undo')
  undo.hidden = !panel.undo
  undo.disabled = panel.locked
  undo.onclick = () => {
    if (panel.undo) void panel.changeVisibility(panel.undo.paths, panel.undo.show, true)
  }
  get('#empty').hidden = !!displayed.length || (loading && !!error)
  get('#empty span').textContent = loading ? text.loadingWorktrees : results.emptyTitle
  const reset = get('#empty button')
  reset.hidden = loading || (!query && (!counts.all || panel.filter === 'all'))
  reset.textContent = query ? text.clearSearch : text.viewAll
  reset.onclick = () => (query ? panel.updateSearch('') : panel.chooseFilter('all'))
  renderControls(results)
  list.hidden = !displayed.length
  list.setAttribute('aria-label', text.lists[panel.filter])
  list.replaceChildren(
    ...displayed.map(row => renderRow(row, mixedVisibility, (nameCounts.get(row.name) ?? 0) > 1))
  )
}

get('h1').textContent = text.title
refresh.onclick = () => panel.refreshProjects()
projects.setAttribute('aria-label', text.project)
projects.onchange = () => panel.chooseProject(projects.value)
search.placeholder = text.searchPlaceholder
search.setAttribute('aria-label', text.search)
search.oninput = () => panel.updateSearch(search.value)
get('#tabs').setAttribute('aria-label', text.visibility)
get('#select-all span').textContent = text.selectAll
get('#no-times').textContent = text.noCommitTimes
get('#show-selected').textContent = text.showSelected
get('#hide-selected').textContent = text.hideSelected
get('#undo').textContent = text.undo
get('#copy-name span').textContent = text.copyName
rowMenu.setAttribute('aria-label', text.copyName)
sort.title = text.sortBy
sort.popoverTargetElement = sortMenu
sortMenu.setAttribute('aria-label', text.sortBy)
sortMenu.ontoggle = () => {
  const open = sortMenu.matches(':popover-open')
  sort.setAttribute('aria-expanded', String(open))
  if (!open) return
  const bounds = sort.getBoundingClientRect()
  positionMenu(sortMenu, bounds.left, bounds.bottom + 4, bounds.top - 4)
  sortChoices
    .find(option => option.field === panel.sortField)
    ?.choice.focus({ preventScroll: true })
}
sortMenu.onkeydown = event => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = sortChoices.find(option => option.choice !== document.activeElement)
    next?.choice.focus({ preventScroll: true })
  }
}
direction.onclick = () => {
  panel.descending = !panel.descending
  render()
}

window.addEventListener('blur', closeMenus)
window.addEventListener('resize', closeMenus)
window.addEventListener('scroll', closeMenus)
const subscription = orca.on('workspace.changed', ({ context }) =>
  panel.followWorkspace(context?.workspaceId)
)
render()
void panel.start(orca.host.call('workspace.readContext', {}))
const timer = window.setInterval(() => {
  if (!document.hidden) void panel.refresh()
}, 2500)
window.addEventListener('pagehide', () => {
  window.clearInterval(timer)
  window.clearTimeout(noticeTimer)
  subscription.dispose()
})
