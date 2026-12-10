/**
 * Baton (任务板) — Host half.
 *
 * Owns the task records, the one-time Schedule triggers for delegated tasks,
 * the model-facing tools, and the small HTTP surface the board page reads and
 * writes. The page is a client plugin; this half is the authority for data.
 *
 * Design notes:
 * - Tasks live in this plugin's own storage domain (`baton`); the Schedule
 *   records are only alarms, weakly linked through `scheduleId`.
 * - A `notify` task has no Schedule record at all: the board page raises the
 *   reminder in the browser. An `auto` task gets one `at` trigger delivering a
 *   new Session whose cwd is the task's Workspace.
 * - Every write is validated here; the client never sends a record it invented.
 *
 * @module dsh-baton
 */

import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { stat } from 'node:fs/promises'

/** Plugin display name used by the Loader. */
export const name = 'baton'

/** Required services; the plugin stays pending without them. */
export const inject = ['tools', 'storageDomain']

const DOMAIN = 'baton'
const UNCAT = 'uncat'
const API_PATH = '/baton/api'
const MAX_BODY_BYTES = 256 * 1024
const MAX_TITLE = 120
const MAX_PROMPT = 8000
const RECONCILE_MS = 20_000

const TASK_STATUSES = ['pending', 'running', 'done']
const EXEC_MODES = ['notify', 'auto']

/** Categories every board starts with; `uncat` is the reserved fallback. */
const SEED_CATEGORIES = [
  { id: 'uncat', name: '未分类', color: '#6f7a8d', reserved: true },
  { id: 'work', name: '工作', color: '#3aa76d' },
  { id: 'study', name: '学习', color: '#4d6bfe' },
  { id: 'life', name: '生活', color: '#8c6ce0' },
]

/** One validation failure the caller is allowed to see. */
class InvalidInput extends Error {
  /**
   * @param {string} message - user-facing reason.
   */
  constructor(message) {
    super(message)
    this.code = 'baton/invalid'
  }
}

/**
 * @param {string} message - reason text.
 * @returns {never}
 */
function bad(message) {
  throw new InvalidInput(message)
}

/**
 * Trim a required single-line string.
 * @param {unknown} value - caller value.
 * @param {string} field - field name for the message.
 * @param {number} max - maximum length.
 * @returns {string} the trimmed value.
 */
function requireText(value, field, max) {
  if (typeof value !== 'string') bad(`${field} 必填`)
  const text = value.trim()
  if (text.length === 0) bad(`${field} 不能为空`)
  if (text.length > max) bad(`${field} 不能超过 ${max} 个字符`)
  return text
}

/**
 * Trim an optional multi-line string.
 * @param {unknown} value - caller value.
 * @param {number} max - maximum length.
 * @returns {string} the trimmed value, or an empty string.
 */
function optionalText(value, max) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') bad('内容必须是字符串')
  const text = value.trim()
  if (text.length > max) bad(`内容不能超过 ${max} 个字符`)
  return text
}

const INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?(Z|[+-]\d{2}:?\d{2})?$/

/**
 * Parse a caller-supplied instant. A bare or offset-less local form is read in
 * the Host's own time zone, which is what the board page sends.
 * @param {unknown} value - caller value.
 * @param {string} field - field name for the message.
 * @returns {Date} the parsed instant.
 */
function requireInstant(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) bad(`${field} 必填`)
  const text = value.trim()
  const match = INSTANT_RE.exec(text)
  if (match !== null) {
    const [, year, month, day, hour = '00', minute = '00', second = '00', zone] = match
    if (zone !== undefined) {
      const offset = zone === 'Z' ? 'Z' : zone
      const parsed = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`)
      if (Number.isNaN(parsed.getTime())) bad(`${field} 不是有效时刻：${text}`)
      return parsed
    }
    const local = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second))
    if (Number.isNaN(local.getTime())) bad(`${field} 不是有效时刻：${text}`)
    return local
  }
  const parsed = new Date(text)
  if (Number.isNaN(parsed.getTime())) bad(`${field} 不是有效时刻：${text}`)
  return parsed
}

/**
 * @param {unknown} value - candidate record.
 * @returns {string[]} validation problems.
 */
function taskProblems(value) {
  if (value === null || typeof value !== 'object') return ['record is not an object']
  const record = /** @type {Record<string, unknown>} */ (value)
  const problems = []
  if (typeof record.id !== 'string' || record.id.length === 0) problems.push('id')
  if (typeof record.title !== 'string' || record.title.length === 0) problems.push('title')
  if (typeof record.prompt !== 'string') problems.push('prompt')
  if (typeof record.startAt !== 'string' || Number.isNaN(Date.parse(record.startAt))) problems.push('startAt')
  if (record.endAt !== null && (typeof record.endAt !== 'string' || Number.isNaN(Date.parse(record.endAt)))) problems.push('endAt')
  if (record.workspaceId !== null && typeof record.workspaceId !== 'string') problems.push('workspaceId')
  if (typeof record.categoryId !== 'string') problems.push('categoryId')
  if (!EXEC_MODES.includes(/** @type {string} */ (record.execMode))) problems.push('execMode')
  if (!TASK_STATUSES.includes(/** @type {string} */ (record.status))) problems.push('status')
  if (record.scheduleId !== null && typeof record.scheduleId !== 'string') problems.push('scheduleId')
  if (!Array.isArray(record.repair)) problems.push('repair')
  if (typeof record.createdAt !== 'string') problems.push('createdAt')
  if (typeof record.updatedAt !== 'string') problems.push('updatedAt')
  return problems
}

/**
 * Normalize one stored task record, filling fields older records lack.
 * @param {unknown} value - stored value.
 * @returns {Record<string, unknown>} the normalized record.
 */
function normalizeTask(value) {
  const problems = taskProblems(value)
  if (problems.length > 0) throw new Error(`baton: invalid task record (${problems.join(', ')})`)
  const record = /** @type {Record<string, any>} */ (value)
  return {
    id: record.id,
    title: record.title,
    prompt: record.prompt,
    startAt: record.startAt,
    endAt: record.endAt ?? null,
    workspaceId: record.workspaceId ?? null,
    categoryId: record.categoryId,
    execMode: record.execMode,
    status: record.status,
    scheduleId: record.scheduleId ?? null,
    repair: record.repair.slice(),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  }
}

/**
 * Normalize one stored category record.
 * @param {unknown} value - stored value.
 * @returns {Record<string, unknown>} the normalized record.
 */
function normalizeCategory(value) {
  if (value === null || typeof value !== 'object') throw new Error('baton: invalid category record')
  const record = /** @type {Record<string, any>} */ (value)
  if (typeof record.id !== 'string' || record.id.length === 0) throw new Error('baton: category id')
  if (typeof record.name !== 'string' || record.name.length === 0) throw new Error('baton: category name')
  if (typeof record.color !== 'string') throw new Error('baton: category color')
  return { id: record.id, name: record.name, color: record.color, reserved: record.reserved === true }
}

const taskTable = { valueSchema: { parse: normalizeTask } }
const categoryTable = { valueSchema: { parse: normalizeCategory } }

const domainSpec = {
  name: DOMAIN,
  version: 1,
  tables: { tasks: taskTable, categories: categoryTable },
}

/**
 * Local-calendar day key, used for the "end of the start day" deadline.
 * @param {Date} date - the instant.
 * @returns {Date} local midnight of that day.
 */
function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

/**
 * The instant after which a `pending` task reads as expired: its end, else the
 * end of its start day (23:59:59.999 local).
 * @param {{ startAt: string, endAt: string | null }} task - the task.
 * @returns {Date} the deadline.
 */
function deadlineOf(task) {
  if (typeof task.endAt === 'string' && task.endAt.length > 0) return new Date(task.endAt)
  const start = new Date(task.startAt)
  return new Date(startOfDay(start).getTime() + 24 * 60 * 60 * 1000 - 1)
}

/**
 * Human-readable time range for reminder prompts.
 * @param {{ startAt: string, endAt: string | null }} task - the task.
 * @returns {string} e.g. `12月10日 19:30–20:30`.
 */
function promptRange(task) {
  const start = new Date(task.startAt)
  const pad = (n) => String(n).padStart(2, '0')
  const head = `${start.getMonth() + 1}月${start.getDate()}日 ${pad(start.getHours())}:${pad(start.getMinutes())}`
  if (typeof task.endAt === 'string' && task.endAt.length > 0) {
    const end = new Date(task.endAt)
    const tail = start.toDateString() === end.toDateString()
      ? `${pad(end.getHours())}:${pad(end.getMinutes())}`
      : `${end.getMonth() + 1}月${end.getDate()}日 ${pad(end.getHours())}:${pad(end.getMinutes())}`
    return `${head}–${tail}`
  }
  return head
}

/**
 * The instruction a delegated task delivers. Kept short: the task's own text is
 * the content, the wrapper only says what arrived and that status is the user's.
 * @param {Record<string, any>} task - the task.
 * @returns {string} the prompt.
 */
function schedulePrompt(task) {
  const body = task.prompt.length > 0 ? task.prompt : '（这条任务没有额外说明，按标题做。）'
  return `[Baton 任务] ${promptRange(task)} · ${task.title}\n\n${body}\n\n`
    + '（来自任务板的「代干」任务，直接开始做即可，不必回复"收到"。任务状态由我自己在任务板上更新。）'
}

/**
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - status code.
 * @param {unknown} payload - JSON body.
 */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/**
 * Collect the request body under a byte ceiling.
 * @param {import('node:http').IncomingMessage} req - request.
 * @returns {Promise<string | null>} the text, or null past the ceiling.
 */
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Install the task board: domain, tools, reminder reconciliation, HTTP surface.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @returns {Promise<void>} resolution after the domain is open and wired.
 */
export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(domainSpec)
  ctx.effect(() => () => { void domain.close() }, 'baton: domain')
  const tasks = domain.table('tasks')
  const categories = domain.table('categories')

  /** Bumped after every write so the page can tell a fresh snapshot apart. */
  let revision = 0
  const bump = () => { revision += 1 }

  await ensureCategories(tasks, categories)

  /**
   * @param {string} service - service key.
   * @returns {any} the service.
   */
  const service = (key) => ctx.get(key)

  /**
   * Resolve one workspace id from an id, title, path tail, or absolute path.
   * @param {unknown} value - caller value.
   * @param {{ create?: boolean }} [options] - whether a real directory may be registered.
   * @returns {Promise<string | null>} the workspace id.
   */
  async function resolveWorkspace(value, options = {}) {
    if (value === undefined || value === null || value === '') return null
    if (typeof value !== 'string') bad('工作区必须是一个名字或路径')
    const wanted = value.trim()
    if (wanted.length === 0) return null
    const registry = service('workspaceRegistry')
    const rows = typeof registry?.list === 'function' ? registry.list() : []
    const direct = rows.find(row => row.id === wanted)
    if (direct !== undefined) return direct.id
    const lowered = wanted.toLowerCase()
    const byTitle = rows.find(row => String(row.title).toLowerCase() === lowered)
    if (byTitle !== undefined) return byTitle.id
    const byPath = rows.find(row => String(row.path).toLowerCase() === lowered)
    if (byPath !== undefined) return byPath.id
    const byTail = rows.filter(row => String(row.path).toLowerCase().endsWith(`/${lowered}`) || String(row.path).toLowerCase().endsWith(`\\${lowered}`))
    if (byTail.length === 1) return byTail[0].id
    if (options.create === true && isAbsolute(wanted) && registry !== undefined) {
      try {
        const info = await stat(wanted)
        if (info.isDirectory()) {
          const created = await registry.create(wanted)
          return created.id
        }
      } catch (error) {
        bad(`新建工作区失败：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    bad(`找不到工作区「${wanted}」；先用宿主的工作区入口注册一个目录`)
  }

  /**
   * @param {string | null} workspaceId - workspace id.
   * @returns {string | undefined} its directory, when known.
   */
  function workspacePath(workspaceId) {
    if (workspaceId === null) return undefined
    const registry = service('workspaceRegistry')
    const row = typeof registry?.get === 'function' ? registry.get(workspaceId) : undefined
    return row?.path
  }

  /**
   * Resolve a category by id or name, defaulting to the reserved fallback.
   * @param {unknown} value - caller value.
   * @returns {string} a category id.
   */
  function resolveCategory(value) {
    if (value === undefined || value === null || value === '') return UNCAT
    if (typeof value !== 'string') bad('分类必须是一个名字')
    const wanted = value.trim()
    if (wanted.length === 0) return UNCAT
    if (wanted === UNCAT) return UNCAT
    for (const [, category] of categories.entries()) {
      if (category.id === wanted) return category.id
    }
    const lowered = wanted.toLowerCase()
    for (const [, category] of categories.entries()) {
      if (category.name.toLowerCase() === lowered) return category.id
    }
    bad(`找不到分类「${wanted}」；先用「分类」面板建一个`)
  }

  /**
   * Create the Schedule trigger of one delegated task.
   * @param {Record<string, any>} task - the task, already normalized.
   * @returns {Promise<string | undefined>} the schedule id, when created.
   */
  async function createSchedule(task) {
    const schedule = service('schedule')
    if (schedule === undefined) return undefined
    const cwd = workspacePath(task.workspaceId)
    const entry = await schedule.create({
      title: task.title.slice(0, MAX_TITLE),
      prompt: schedulePrompt(task),
      timing: { kind: 'at', at: task.startAt },
      target: { kind: 'new_once', ...(cwd === undefined ? {} : { create: { cwd } }) },
    })
    return entry.id
  }

  /**
   * Update the Schedule trigger of one task, best-effort: a failure removes the
   * stale trigger so nothing fires at the old time.
   * @param {Record<string, any>} task - the task carrying `scheduleId`.
   * @returns {Promise<string | null>} the schedule id that is now registered.
   */
  async function syncSchedule(task) {
    const schedule = service('schedule')
    if (schedule === undefined) return task.scheduleId
    const cwd = workspacePath(task.workspaceId)
    const patch = {
      title: task.title.slice(0, MAX_TITLE),
      prompt: schedulePrompt(task),
      timing: { kind: 'at', at: task.startAt },
      ...(cwd === undefined ? {} : { target: { kind: 'new_once', create: { cwd } } }),
    }
    if (task.scheduleId === null) {
      const id = await createSchedule(task)
      return id ?? null
    }
    try {
      const result = await schedule.edit({ id: task.scheduleId, action: 'update', patch })
      if (result !== undefined && result !== null && typeof result === 'object' && 'code' in result) {
        throw new Error(String(result.code))
      }
      return task.scheduleId
    } catch {
      try {
        await schedule.edit({ id: task.scheduleId, action: 'delete' })
      } catch { /* the old trigger may already be gone */ }
      try {
        return (await createSchedule(task)) ?? null
      } catch {
        return null
      }
    }
  }

  /**
   * @param {string} scheduleId - schedule id.
   * @returns {Promise<boolean>} whether it is gone afterwards.
   */
  async function deleteSchedule(scheduleId) {
    const schedule = service('schedule')
    if (schedule === undefined) return true
    try {
      await schedule.edit({ id: scheduleId, action: 'delete' })
      return true
    } catch {
      return false
    }
  }

  /**
   * Validate and store one new task.
   * @param {Record<string, any>} input - caller fields.
   * @returns {Promise<{ task: Record<string, any>, notes: string[] }>} the stored task.
   */
  async function createTask(input) {
    const title = requireText(input.title, '任务名', MAX_TITLE)
    const prompt = optionalText(input.prompt, MAX_PROMPT)
    const start = requireInstant(input.startAt, '开始时间')
    const endAt = input.endAt === undefined || input.endAt === null || input.endAt === '' ? null : requireInstant(input.endAt, '结束时间')
    if (endAt !== null && endAt.getTime() < start.getTime()) bad('结束时间不能早于开始时间')
    const execMode = input.execMode === undefined || input.execMode === null ? 'notify' : input.execMode
    if (!EXEC_MODES.includes(execMode)) bad('执行方式只能是 notify 或 auto')
    const categoryId = resolveCategory(input.categoryId)
    const workspaceId = await resolveWorkspace(input.workspaceId, { create: input.createWorkspace === true })
    const now = new Date().toISOString()
    /** @type {Record<string, any>} */
    const task = {
      id: randomUUID(),
      title,
      prompt,
      startAt: start.toISOString(),
      endAt: endAt === null ? null : endAt.toISOString(),
      workspaceId,
      categoryId,
      execMode,
      status: 'pending',
      scheduleId: null,
      repair: [],
      createdAt: now,
      updatedAt: now,
    }
    const notes = []
    if (execMode === 'auto') {
      if (start.getTime() <= Date.now()) {
        task.repair.push('schedule-past')
        notes.push('开始时间已过，没有创建触发；把它改到未来后会自动补上。')
      } else {
        try {
          const scheduleId = await createSchedule(task)
          if (scheduleId === undefined) {
            task.repair.push('schedule-unavailable')
            notes.push('当前组合没有 Schedule 服务，代干任务不会被触发。')
          } else task.scheduleId = scheduleId
        } catch (error) {
          task.repair.push('schedule-failed')
          notes.push(`创建触发失败：${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    await tasks.put(task.id, task)
    bump()
    return { task, notes }
  }

  /**
   * Patch one task. Fields absent from `patch` keep their stored value.
   * @param {string} id - task id.
   * @param {Record<string, any>} patch - caller fields.
   * @returns {Promise<{ task: Record<string, any>, notes: string[] }>} the stored task.
   */
  async function updateTask(id, patch) {
    const current = tasks.get(id)
    if (current === undefined) bad('任务不存在（可能已被删除）')
    if (current.status === 'done') bad('已完成的任务不能再改；需要的话先新建一条')
    const next = { ...current, repair: current.repair.slice() }
    const notes = []
    let touchedSchedule = false

    if (patch.title !== undefined) next.title = requireText(patch.title, '任务名', MAX_TITLE)
    if (patch.prompt !== undefined) next.prompt = optionalText(patch.prompt, MAX_PROMPT)
    if (patch.startAt !== undefined) {
      next.startAt = requireInstant(patch.startAt, '开始时间').toISOString()
      touchedSchedule = true
    }
    if (patch.endAt !== undefined) {
      next.endAt = patch.endAt === null || patch.endAt === ''
        ? null
        : requireInstant(patch.endAt, '结束时间').toISOString()
    }
    if (next.endAt !== null && Date.parse(next.endAt) < Date.parse(next.startAt)) bad('结束时间不能早于开始时间')
    if (patch.categoryId !== undefined) next.categoryId = resolveCategory(patch.categoryId)
    if (patch.workspaceId !== undefined) {
      next.workspaceId = await resolveWorkspace(patch.workspaceId, { create: patch.createWorkspace === true })
      touchedSchedule = true
    }
    if (patch.execMode !== undefined) {
      if (!EXEC_MODES.includes(patch.execMode)) bad('执行方式只能是 notify 或 auto')
      if (patch.execMode !== next.execMode) {
        next.execMode = patch.execMode
        touchedSchedule = true
      }
    }
    if (patch.status !== undefined) {
      if (!TASK_STATUSES.includes(patch.status)) bad('状态只能是 pending / running / done')
      next.status = patch.status
    }

    if (touchedSchedule || next.title !== current.title || next.prompt !== current.prompt) touchedSchedule = true

    if (next.execMode === 'notify') {
      if (next.scheduleId !== null) {
        const gone = await deleteSchedule(next.scheduleId)
        if (!gone) next.repair.push('schedule-delete-failed')
        next.scheduleId = null
      }
    } else if (Date.parse(next.startAt) <= Date.now()) {
      if (next.scheduleId !== null) {
        await deleteSchedule(next.scheduleId)
        next.scheduleId = null
      }
      if (!next.repair.includes('schedule-past')) next.repair.push('schedule-past')
      notes.push('开始时间已过，这条代干任务没有触发。')
    } else if (touchedSchedule) {
      const scheduleId = await syncSchedule(next)
      next.scheduleId = scheduleId
      if (scheduleId === null) {
        next.repair.push('schedule-failed')
        notes.push('触发没建起来，到点不会自动跑。')
      } else {
        next.repair = next.repair.filter(flag => flag !== 'schedule-failed' && flag !== 'schedule-past' && flag !== 'schedule-missing')
      }
    }

    next.updatedAt = new Date().toISOString()
    await tasks.put(id, next)
    bump()
    return { task: next, notes }
  }

  /**
   * Delete one task and its trigger; a trigger that will not delete blocks the
   * record removal so no orphan alarm can fire later.
   * @param {string} id - task id.
   * @returns {Promise<void>} resolution after removal.
   */
  async function deleteTask(id) {
    const current = tasks.get(id)
    if (current === undefined) return
    if (current.scheduleId !== null) {
      const gone = await deleteSchedule(current.scheduleId)
      if (!gone) {
        const next = { ...current, repair: [...new Set([...current.repair, 'schedule-delete-failed'])], updatedAt: new Date().toISOString() }
        await tasks.put(id, next)
        bump()
        bad('删不掉对应的触发记录，任务先留着（已标记待修复）；稍后再删一次')
      }
    }
    await tasks.delete(id)
    bump()
  }

  /**
   * Move one task's business status. `done` is terminal.
   * @param {string} id - task id.
   * @param {string} status - target status.
   * @returns {Promise<Record<string, any>>} the stored task.
   */
  async function setStatus(id, status) {
    if (!TASK_STATUSES.includes(status)) bad('状态只能是 pending / running / done')
    const current = tasks.get(id)
    if (current === undefined) bad('任务不存在（可能已被删除）')
    if (current.status === status) return current
    if (current.status === 'done') bad('已完成的任务不能改回去')
    const next = { ...current, status, updatedAt: new Date().toISOString() }
    await tasks.put(id, next)
    bump()
    return next
  }

  /**
   * Read the whole board for the page.
   * @returns {Record<string, unknown>} one snapshot.
   */
  function snapshot() {
    const registry = service('workspaceRegistry')
    const workspaces = typeof registry?.list === 'function'
      ? registry.list().map(row => ({ id: row.id, title: row.title, path: row.path, status: row.status }))
      : []
    return {
      revision,
      now: new Date().toISOString(),
      tasks: [...tasks.entries()].map(([, value]) => value),
      categories: [...categories.entries()].map(([, value]) => value),
      workspaces,
      hasSchedule: service('schedule') !== undefined,
    }
  }

  /**
   * Reconcile delegated tasks with their triggers: a delivered trigger moves a
   * pending task to running, a missing one is flagged, and a task whose start
   * moved into the future gets its trigger back.
   * @returns {Promise<void>} resolution after the pass.
   */
  async function reconcile() {
    const schedule = service('schedule')
    if (schedule === undefined) return
    for (const [, task] of [...tasks.entries()]) {
      if (task.execMode !== 'auto' || task.status !== 'pending') continue
      if (task.scheduleId === null) {
        if (Date.parse(task.startAt) > Date.now() + 1_000) {
          try {
            const id = await createSchedule(task)
            if (id !== undefined) {
              await tasks.put(task.id, { ...task, scheduleId: id, updatedAt: new Date().toISOString() })
              bump()
            }
          } catch { /* retried on the next pass */ }
        }
        continue
      }
      let view
      try {
        view = await schedule.view({ id: task.scheduleId })
      } catch {
        continue
      }
      if (view === undefined || view === null) continue
      if (view.code === 'schedule_not_found') {
        const repair = [...new Set([...task.repair, 'schedule-missing'])]
        await tasks.put(task.id, { ...task, scheduleId: null, repair, updatedAt: new Date().toISOString() })
        bump()
        continue
      }
      const delivery = view.lastDelivery
      if (delivery !== undefined && Date.parse(delivery.scheduledAt) >= Date.parse(task.startAt)) {
        await tasks.put(task.id, { ...task, status: 'running', updatedAt: new Date().toISOString() })
        bump()
      }
    }
  }

  // ---- HTTP surface -------------------------------------------------------

  /**
   * The composition's Host/Origin fence plus browser authentication, when that
   * carrier is mounted. Without it, fall back to a same-origin check.
   * @param {import('node:http').IncomingMessage} req - request.
   * @returns {number | undefined} a rejection status.
   */
  function rejectRequest(req) {
    const connection = service('connection')
    if (typeof connection?.requestRejection === 'function') return connection.requestRejection(req)
    const origin = req.headers.origin
    if (typeof origin === 'string' && origin.length > 0) {
      try {
        if (new URL(origin).host !== req.headers.host) return 403
      } catch {
        return 403
      }
    }
    return undefined
  }

  /**
   * Apply one page operation. Every branch validates before writing.
   * @param {Record<string, any>} body - decoded request body.
   * @returns {Promise<Record<string, unknown>>} the outcome.
   */
  async function applyOperation(body) {
    const operation = body.op
    const notes = []
    switch (operation) {
      case 'task.create': {
        const created = await createTask(body)
        notes.push(...created.notes)
        return { task: created.task, notes }
      }
      case 'task.update': {
        if (typeof body.id !== 'string' || body.id.length === 0) bad('缺少任务 id')
        const updated = await updateTask(body.id, body.patch ?? {})
        notes.push(...updated.notes)
        return { task: updated.task, notes }
      }
      case 'task.status':
        return { task: await setStatus(String(body.id), String(body.status)) }
      case 'task.delete':
        await deleteTask(String(body.id))
        return {}
      case 'category.create': {
        const name = requireText(body.name, '分类名', 40)
        const color = requireColor(body.color)
        const id = `c_${randomUUID().slice(0, 8)}`
        await categories.put(id, { id, name, color })
        bump()
        return { category: { id, name, color } }
      }
      case 'category.update': {
        const current = categories.get(String(body.id))
        if (current === undefined) bad('分类不存在')
        if (current.reserved === true && body.name !== undefined) bad('「未分类」是兜底分类，不能改名')
        const next = {
          ...current,
          name: body.name === undefined ? current.name : requireText(body.name, '分类名', 40),
          color: body.color === undefined ? current.color : requireColor(body.color),
        }
        await categories.put(next.id, next)
        bump()
        return { category: next }
      }
      case 'category.delete': {
        const id = String(body.id)
        const current = categories.get(id)
        if (current === undefined) return {}
        if (current.reserved === true) bad('「未分类」是兜底分类，不能删除')
        for (const [, task] of [...tasks.entries()]) {
          if (task.categoryId === id) await tasks.put(task.id, { ...task, categoryId: UNCAT, updatedAt: new Date().toISOString() })
        }
        await categories.delete(id)
        bump()
        return {}
      }
      case 'workspace.create': {
        const path = requireText(body.path, '目录', 4000)
        const registry = service('workspaceRegistry')
        if (registry === undefined) bad('当前组合没有工作区服务')
        if (!isAbsolute(path)) bad('请填绝对路径')
        const info = await stat(path).catch(() => undefined)
        if (info === undefined || !info.isDirectory()) bad('目录不存在')
        const created = await registry.create(path, typeof body.title === 'string' && body.title.trim().length > 0 ? body.title.trim() : undefined)
        bump()
        return { workspace: { id: created.id, title: created.title, path: created.path } }
      }
      default:
        bad(`未知操作：${String(operation)}`)
    }
  }

  /**
   * @param {unknown} value - caller color.
   * @returns {string} a `#rrggbb` color.
   */
  function requireColor(value) {
    if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value.trim())) bad('颜色必须是 #rrggbb')
    return value.trim().toLowerCase()
  }

  ctx.inject(['webServer'], (web) => {
    web.effect(() => web.webServer.register({
      kind: 'exact',
      path: API_PATH,
      handler: async (req, res) => {
        const rejected = rejectRequest(req)
        if (rejected !== undefined) {
          res.statusCode = rejected
          res.end()
          return
        }
        try {
          if (req.method === 'GET' || req.method === 'HEAD') {
            sendJson(res, 200, { ok: true, ...snapshot() })
            return
          }
          if (req.method !== 'POST') {
            res.statusCode = 405
            res.setHeader('allow', 'GET, HEAD, POST')
            res.end()
            return
          }
          const essence = String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase()
          if (essence !== 'application/json') {
            sendJson(res, 415, { ok: false, error: 'content-type must be application/json' })
            return
          }
          const text = await readBody(req)
          if (text === null) {
            sendJson(res, 413, { ok: false, error: '请求体过大' })
            return
          }
          let body
          try {
            body = JSON.parse(text)
          } catch {
            sendJson(res, 400, { ok: false, error: '请求体不是 JSON' })
            return
          }
          if (body === null || typeof body !== 'object') {
            sendJson(res, 400, { ok: false, error: '请求体必须是对象' })
            return
          }
          const result = await applyOperation(body)
          sendJson(res, 200, { ok: true, ...result, ...snapshot() })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          sendJson(res, error instanceof InvalidInput ? 400 : 500, { ok: false, error: message })
        }
      },
    }), `baton: ${API_PATH}`)
  })

  // ---- tools --------------------------------------------------------------

  const toolTaskSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      id: { type: 'string', description: '任务 id。' },
      title: { type: 'string', description: '任务名。' },
      prompt: { type: 'string', description: '给 agent 的指令，也可以是给人看的说明。' },
      start: { type: 'string', description: '开始时间，ISO 8601；也可以写本地时间 `YYYY-MM-DD HH:mm`。' },
      end: { type: 'string', description: '结束时间，可留空。只用于画时间块，到点不触发。' },
      status: { type: 'string', enum: TASK_STATUSES, description: 'pending 未开始 / running 进行中 / done 已完成。' },
      mode: { type: 'string', enum: EXEC_MODES, description: 'notify 只提醒 / auto 到点让 agent 跑。' },
      category: { type: 'string', description: '分类名。' },
      workspace: { type: 'string', description: '工作区名、目录名或绝对路径。' },
      expired: { type: 'boolean', description: '这条任务是否已过期（派生值，不是存储状态）。' },
    },
    required: ['id', 'title', 'start', 'status', 'mode'],
  }

  /**
   * Project one task for a tool result.
   * @param {Record<string, any>} task - the task.
   * @returns {Record<string, unknown>} the wire view.
   */
  function toolTaskView(task) {
    const category = categories.get(task.categoryId)
    const registry = service('workspaceRegistry')
    const workspace = task.workspaceId === null ? undefined : registry?.get?.(task.workspaceId)
    return {
      id: task.id,
      title: task.title,
      prompt: task.prompt,
      start: task.startAt,
      end: task.endAt ?? '',
      status: task.status,
      mode: task.execMode,
      category: category?.name ?? '未分类',
      workspace: workspace?.title ?? '',
      expired: task.status === 'pending' && deadlineOf(task).getTime() < Date.now(),
    }
  }

  ctx.effect(() => ctx.tools.register({
    name: 'baton_create',
    description: '在任务板里建一条一次性任务。start/mode 决定它怎么发生：notify（默认）到点只在页面弹提醒，不会开对话；auto 到点会自动开一个新会话、让 agent 按 prompt 去干。时间是绝对时刻，'
      + '请用 ISO 8601 带时区（例如 2026-12-10T19:30:00+08:00）或本地时间 `YYYY-MM-DD HH:mm`。用户说"提醒我""记一下"用 notify；说"帮我把…做了"用 auto。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', description: '任务名，一行能看懂，最多 120 字。' },
        start: { type: 'string', description: '开始时间。ISO 8601，或本地时间 `YYYY-MM-DD HH:mm`。' },
        prompt: { type: 'string', description: '任务内容。auto 任务里这是 agent 要执行的指令；notify 任务里这是给人看的说明。' },
        end: { type: 'string', description: '结束时间，可留空。只用于算时长和画块，到点不触发。' },
        mode: { type: 'string', enum: EXEC_MODES, description: 'notify（只提醒，默认）或 auto（代干）。' },
        category: { type: 'string', description: '分类名，例如 工作 / 学习 / 生活；不确定就留空。' },
        workspace: { type: 'string', description: '关联的工作区名或目录；auto 任务的新会话会在这个目录里跑。留空表示不绑定。' },
      },
      required: ['title', 'start'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          task: toolTaskSchema,
          note: { type: 'string', description: '需要告诉用户的补充说明，例如触发没建起来。' },
        },
        required: ['task'],
      },
      render: (_args, value) => [{ type: 'text', text: renderTask(value.task, value.note) }],
    },
    execute: async (args) => {
      const created = await createTask({
        title: args.title,
        prompt: args.prompt,
        startAt: args.start,
        endAt: args.end,
        execMode: args.mode,
        categoryId: args.category,
        workspaceId: args.workspace,
      })
      return { task: toolTaskView(created.task), note: created.notes.join(' ') }
    },
  }), 'baton: baton_create')

  ctx.effect(() => ctx.tools.register({
    name: 'baton_update',
    description: '改任务板上已有的一条任务：改期、改名、改内容、改执行方式、改分类或工作区，或者推进状态（pending→running→done）。已完成的（done）不能改。只传要改的字段。'
      + '注意：改开始时间不会顺手挪结束时间，需要一起给。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        id: { type: 'string', description: '任务 id，来自 baton_list 或建任务时的返回。' },
        title: { type: 'string', description: '新的任务名。' },
        start: { type: 'string', description: '新的开始时间。' },
        end: { type: 'string', description: '新的结束时间；传空字符串表示清掉。' },
        prompt: { type: 'string', description: '新的内容。' },
        mode: { type: 'string', enum: EXEC_MODES, description: '新的执行方式。' },
        status: { type: 'string', enum: TASK_STATUSES, description: '新的状态。' },
        category: { type: 'string', description: '新的分类名。' },
        workspace: { type: 'string', description: '新的工作区名或目录；传空字符串表示解绑。' },
      },
      required: ['id'],
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          task: toolTaskSchema,
          note: { type: 'string' },
        },
        required: ['task'],
      },
      render: (_args, value) => [{ type: 'text', text: renderTask(value.task, value.note) }],
    },
    execute: async (args) => {
      const patch = {}
      if (args.title !== undefined) patch.title = args.title
      if (args.start !== undefined) patch.startAt = args.start
      if (args.end !== undefined) patch.endAt = args.end
      if (args.prompt !== undefined) patch.prompt = args.prompt
      if (args.mode !== undefined) patch.execMode = args.mode
      if (args.category !== undefined) patch.categoryId = args.category
      if (args.workspace !== undefined) patch.workspaceId = args.workspace
      if (Object.keys(patch).length > 0) {
        const updated = await updateTask(String(args.id), patch)
        if (args.status !== undefined) await setStatus(String(args.id), String(args.status))
        const stored = tasks.get(String(args.id)) ?? updated.task
        return { task: toolTaskView(stored), note: updated.notes.join(' ') }
      }
      if (args.status !== undefined) {
        const stored = await setStatus(String(args.id), String(args.status))
        return { task: toolTaskView(stored), note: '' }
      }
      bad('没有要改的字段')
    },
  }), 'baton: baton_update')

  ctx.effect(() => ctx.tools.register({
    name: 'baton_list',
    description: '读任务板上的任务。默认只列未完成（pending/running）的，按开始时间升序、已过期置顶。用户问"我这周还有什么事""有没有过期没做的"时用它。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: {
          type: 'string',
          enum: ['open', 'pending', 'running', 'done', 'expired', 'all'],
          description: 'open 未完成（默认）、pending 未开始、running 进行中、done 已完成、expired 已过期、all 全部。',
        },
        range: {
          type: 'string',
          enum: ['all', 'today', 'tomorrow', 'week', 'month', 'overdue'],
          description: '按开始时间筛范围，默认 all。',
        },
        limit: { type: 'integer', description: '最多返回几条，默认 50，上限 200。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          count: { type: 'integer' },
          tasks: { type: 'array', items: toolTaskSchema },
          categories: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: { id: { type: 'string' }, name: { type: 'string' } },
              required: ['id', 'name'],
            },
          },
        },
        required: ['count', 'tasks', 'categories'],
      },
      render: (_args, value) => [{ type: 'text', text: renderList(value) }],
    },
    execute: async (args) => {
      const status = args.status ?? 'open'
      const range = args.range ?? 'all'
      const limit = Math.min(200, Math.max(1, Number(args.limit ?? 50)))
      const now = Date.now()
      const today = startOfDay(new Date())
      const weekStart = new Date(today)
      weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7))
      const rows = [...tasks.entries()].map(([, value]) => value).filter(task => {
        const expired = task.status === 'pending' && deadlineOf(task).getTime() < now
        if (status === 'open' && task.status === 'done') return false
        if (status !== 'open' && status !== 'all' && status !== 'expired' && task.status !== status) return false
        if (status === 'expired' && !expired) return false
        const start = new Date(task.startAt)
        if (range === 'today' && (start < today || start.getTime() >= today.getTime() + 86_400_000)) return false
        if (range === 'tomorrow') {
          const tomorrow = new Date(today.getTime() + 86_400_000)
          if (start < tomorrow || start.getTime() >= tomorrow.getTime() + 86_400_000) return false
        }
        if (range === 'week' && (start < weekStart || start.getTime() >= weekStart.getTime() + 7 * 86_400_000)) return false
        if (range === 'month' && (start.getMonth() !== today.getMonth() || start.getFullYear() !== today.getFullYear())) return false
        if (range === 'overdue' && !expired) return false
        return true
      })
      const decorated = rows.map(task => ({ task, expired: task.status === 'pending' && deadlineOf(task).getTime() < now }))
      decorated.sort((a, b) => {
        if (a.expired !== b.expired) return a.expired ? -1 : 1
        const doneA = a.task.status === 'done'
        const doneB = b.task.status === 'done'
        if (doneA !== doneB) return doneA ? 1 : -1
        return Date.parse(a.task.startAt) - Date.parse(b.task.startAt)
      })
      return {
        count: decorated.length,
        tasks: decorated.slice(0, limit).map(row => toolTaskView(row.task)),
        categories: [...categories.entries()].map(([, value]) => ({ id: value.id, name: value.name })),
      }
    },
  }), 'baton: baton_list')

  // ---- housekeeping -------------------------------------------------------

  ctx.effect(() => {
    let stopped = false
    let busy = false
    const tick = async () => {
      if (stopped || busy) return
      busy = true
      try {
        await reconcile()
      } catch (error) {
        ctx.logger?.('baton')?.warn?.(`reconcile failed: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        busy = false
      }
    }
    const timer = setInterval(() => { void tick() }, RECONCILE_MS)
    if (typeof timer.unref === 'function') timer.unref()
    void tick()
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, 'baton: reconcile')

  ctx.effect(() => ctx.on('domain/changed', (change) => {
    if (change?.domain === DOMAIN) bump()
  }), 'baton: domain revision')
}

/**
 * Seed the starter categories once, keeping `uncat` reserved forever.
 * @param {any} tasks - the task table.
 * @param {any} categories - the category table.
 */
async function ensureCategories(tasks, categories) {
  const existing = [...categories.entries()]
  if (existing.length === 0) {
    for (const category of SEED_CATEGORIES) {
      await categories.put(category.id, { ...category, reserved: category.reserved === true })
    }
    return
  }
  if (categories.get(UNCAT) === undefined) {
    await categories.put(UNCAT, { id: UNCAT, name: '未分类', color: '#6f7a8d', reserved: true })
  }
  for (const [, task] of [...tasks.entries()]) {
    if (categories.get(task.categoryId) === undefined) {
      await tasks.put(task.id, { ...task, categoryId: UNCAT })
    }
  }
}

/**
 * One task as model-readable text.
 * @param {Record<string, any>} task - tool task view.
 * @param {string} [note] - extra sentence.
 * @returns {string} the text.
 */
function renderTask(task, note) {
  const parts = [
    `${task.title}`,
    `时间：${formatToolTime(task.start)}${task.end ? `–${formatToolTime(task.end)}` : ''}`,
    `状态：${statusWord(task.status)}${task.expired ? '（已过期）' : ''}`,
    `方式：${task.mode === 'auto' ? '代干' : '提醒'}`,
  ]
  if (task.category) parts.push(`分类：${task.category}`)
  if (task.workspace) parts.push(`工作区：${task.workspace}`)
  if (task.prompt) parts.push(`内容：${task.prompt}`)
  parts.push(`id：${task.id}`)
  if (note) parts.push(`注意：${note}`)
  return parts.join('\n')
}

/**
 * One list as model-readable text.
 * @param {{ count: number, tasks: any[] }} value - tool result.
 * @returns {string} the text.
 */
function renderList(value) {
  if (value.count === 0) return '任务板里没有符合条件的任务。'
  const lines = value.tasks.map((task, index) => {
    const when = formatToolTime(task.start)
    return `${index + 1}. [${statusWord(task.status)}${task.expired ? '/已过期' : ''}] ${when} · ${task.title}`
      + `${task.mode === 'auto' ? ' · 代干' : ''}${task.workspace ? ` · ${task.workspace}` : ''} (${task.id})`
  })
  return `共 ${value.count} 条：\n${lines.join('\n')}`
}

/**
 * @param {string} iso - instant.
 * @returns {string} local `MM-DD HH:mm`.
 */
function formatToolTime(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return String(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * @param {string} status - stored status.
 * @returns {string} its Chinese word.
 */
function statusWord(status) {
  if (status === 'pending') return '未开始'
  if (status === 'running') return '进行中'
  if (status === 'done') return '已完成'
  return String(status)
}
