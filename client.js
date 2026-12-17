/**
 * Baton (任务板) — browser half.
 *
 * Registers one global panel (`main` keyed `baton`), its sidebar entry, and a
 * root overlay for start-time reminders. All board data comes from the Host
 * half over `/baton/api`; this file holds no authority, only the view.
 *
 * @module dsh-baton/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-baton',
  factory(require) {
    'use strict'

    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback } = React

    /**
     * `useSyncExternalStore` with a minimal fallback for older React builds.
     * @param {(listener: () => void) => () => void} subscribe - subscription.
     * @param {() => any} getSnapshot - reader.
     * @returns {any} the snapshot.
     */
    const useSyncStore = React.useSyncExternalStore
      ? React.useSyncExternalStore
      : (subscribe, getSnapshot) => {
        const [value, setValue] = useState(getSnapshot)
        useEffect(() => {
          const unsubscribe = subscribe(() => setValue(getSnapshot()))
          return typeof unsubscribe === 'function' ? unsubscribe : undefined
        }, [subscribe, getSnapshot])
        return value
      }

    const PANEL_ID = 'baton'
    const API = '/baton/api'
    const POLL_VISIBLE_MS = 3000
    const POLL_HIDDEN_MS = 10000
    const REMINDER_WINDOW_MS = 120000

    /* ------------------------------------------------------------------ i18n */

    const TEXT = {
      zh: {
        panel: '任务板',
        title: '任务板',
        newTask: '新建',
        soundOn: '声音 开',
        soundOff: '声音 关',
        soundHint: '提醒出现时响一声',
        refresh: '刷新',
        refreshNow: '刷新',
        empty: '这个条件下没有任务',
        emptyHint: '在对话里说一句“明天 19:30 读第三章，提醒我”，或者点右上角「新建」。',
        errorLoad: '读不到任务板数据',
        errorOp: '操作没有完成',
        retry: '重试',
        colTask: '任务',
        colCategory: '分类',
        colStart: '开始',
        colEnd: '结束',
        colStatus: '状态',
        colMode: '执行方式',
        colWorkspace: '工作区',
        columns: '列',
        showSummary: '任务下方的摘要（内容首行）',
        filterStatus: '状态',
        filterRange: '时间',
        categories: '分类',
        dragCategory: '拖动调整顺序；按分类分组时也按这个顺序',
        sort: '排序',
        sortStartAsc: '开始 ↑',
        sortStartDesc: '开始 ↓',
        sortCategory: '分类',
        sortStatus: '状态',
        group: '分组',
        groupNone: '不分组',
        groupCategory: '按分类',
        groupStatus: '按状态',
        statusOpen: '未完成',
        statusAll: '全部',
        statusPending: '未开始',
        statusRunning: '进行中',
        statusDone: '已完成',
        doneLocked: '已完成不能改回未开始或进行中',
        statusExpired: '已过期',
        rangeAll: '全部',
        rangeToday: '今天',
        rangeTomorrow: '明天',
        rangeWeek: '本周',
        rangeMonth: '本月',
        rangeNext7: '未来 7 天',
        rangePast7: '过去 7 天',
        rangeOverdue: '已过期',
        modeNotify: '提醒',
        modeAuto: '代干',
        today: '今天',
        tomorrow: '明天',
        viewList: '列表',
        viewWeek: '周',
        viewMonth: '月',
        weekDays: ['一', '二', '三', '四', '五', '六', '日'],
        prev: '上一页',
        next: '下一页',
        thisWeek: '今天',
        dragHint: '拖动任务块改时间',
        detailContent: '内容（发给 agent 的指令）',
        detailNone: '（没有填内容）',
        editHint: '点一下就能改',
        detailStart: '开始',
        detailEnd: '结束',
        detailCategory: '分类',
        detailWorkspace: '工作区',
        detailMode: '执行方式',
        detailUnset: '未设置',
        detailNoWorkspace: '未绑定',
        detailNoCategory: '未分类',
        start: '开始',
        done: '完成',
        delete: '删除',
        close: '关闭',
        cancel: '取消',
        confirm: '确定',
        save: '保存',
        create: '建任务',
        clear: '清除',
        expiredHint: '仍可点开始',
        overdueMark: '超时',
        repair: '待修复',
        newTitle: '任务名',
        newTitlePlaceholder: '一行能看懂',
        newStart: '开始时间',
        newEnd: '结束时间（可留空）',
        newDay: '哪天做',
        whenLabel: '什么时候',
        whenTimed: '排个时刻',
        whenTimedHint: '到点提醒 / 到点代干',
        whenDay: '只定日期',
        whenDayHint: '当天做，没定几点；之后拖到周视图里排',
        dayNoAuto: '只定日期的任务不能代干：先排个时刻，它才会在那一刻自动跑。',
        noTime: '未定时间',
        noTimeShort: '未定',
        dragToSchedule: '拖到右边的时间格子里排时刻',
        pickFolder: '选择文件夹…',
        pickFolderBusy: '正在打开文件夹选择器…',
        manualPath: '手动输入路径',
        dayOnlyLabel: '只定日期（当天做，不排时刻）',
        newContent: '内容',
        newContentPlaceholder: '提醒类任务写给自己看；代干类任务写给 agent 的指令。',
        newMode: '执行方式',
        newModeNotifyHint: '到点只在页面弹提醒，不开对话',
        newModeAutoHint: '到点自动开一个新会话，让 agent 按内容去做',
        autoNoWorkspace: '不绑工作区也能代干，新会话会用宿主的默认项目目录。',
        newWorkspace: '工作区',
        newCategory: '分类',
        none: '不绑定',
        pickWorkspace: '选择工作区',
        createWorkspace: '新建工作区（填目录绝对路径）',
        createWorkspaceAction: '新建并选用',
        workspacePathPlaceholder: '例如 D:\\KnowledgeBase\\1 English',
        deleteTitle: '删除这条任务？',
        deleteBody: '删除后不能恢复，到点触发的记录也会一起删掉。',
        reminderTitle: '任务开始了',
        reminderGo: '去任务板',
        reminderOk: '知道了',
        askNotify: '开启系统通知',
        notifyGranted: '系统通知已开启',
        notifyDenied: '浏览器拒绝了通知权限',
        addCategory: '＋ 新增分类',
        obsidianHint: '',
        reserved: '兜底',
        cannotDeleteReserved: '兜底分类不能删除',
        justNow: '刚刚',
        loading: '读取中…',
        countSuffix: '条',
        warningPast: '开始时间已过，没有触发',
        warningSchedule: '触发没建起来',
        warningMissing: '触发记录不见了，改一下时间会重建',
        warningDeleteFailed: '旧触发删不掉',
      },
      en: {
        panel: 'Task board',
        title: 'Task board',
        newTask: 'New',
        soundOn: 'Sound on',
        soundOff: 'Sound off',
        soundHint: 'Play a short chime when a reminder appears',
        refresh: 'Refresh',
        refreshNow: 'Refresh',
        empty: 'No tasks match this filter',
        emptyHint: 'Ask in chat for one, or use New in the top right.',
        errorLoad: 'Could not read the task board',
        errorOp: 'The operation did not complete',
        retry: 'Retry',
        colTask: 'Task',
        colCategory: 'Category',
        colStart: 'Start',
        colEnd: 'End',
        colStatus: 'Status',
        colMode: 'Mode',
        colWorkspace: 'Workspace',
        columns: 'Columns',
        showSummary: 'Summary under the task (first line of the content)',
        filterStatus: 'Status',
        filterRange: 'Time',
        categories: 'Categories',
        dragCategory: 'Drag to reorder; grouping by category follows this order',
        sort: 'Sort',
        sortStartAsc: 'Start ↑',
        sortStartDesc: 'Start ↓',
        sortCategory: 'Category',
        sortStatus: 'Status',
        group: 'Group',
        groupNone: 'No grouping',
        groupCategory: 'By category',
        groupStatus: 'By status',
        statusOpen: 'Open',
        statusAll: 'All',
        statusPending: 'Not started',
        statusRunning: 'In progress',
        statusDone: 'Done',
        doneLocked: 'Done cannot go back to not started or in progress',
        statusExpired: 'Expired',
        rangeAll: 'All',
        rangeToday: 'Today',
        rangeTomorrow: 'Tomorrow',
        rangeWeek: 'This week',
        rangeMonth: 'This month',
        rangeNext7: 'Next 7 days',
        rangePast7: 'Past 7 days',
        rangeOverdue: 'Expired',
        modeNotify: 'Remind',
        modeAuto: 'Delegate',
        today: 'Today',
        tomorrow: 'Tomorrow',
        viewList: 'List',
        viewWeek: 'Week',
        viewMonth: 'Month',
        weekDays: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],
        prev: 'Previous',
        next: 'Next',
        thisWeek: 'Today',
        dragHint: 'Drag a block to reschedule',
        detailContent: 'Content (instruction for the agent)',
        detailNone: '(no content)',
        editHint: 'Click to edit',
        detailStart: 'Start',
        detailEnd: 'End',
        detailCategory: 'Category',
        detailWorkspace: 'Workspace',
        detailMode: 'Mode',
        detailUnset: 'Not set',
        detailNoWorkspace: 'Not bound',
        detailNoCategory: 'Uncategorized',
        start: 'Start',
        done: 'Done',
        delete: 'Delete',
        close: 'Close',
        cancel: 'Cancel',
        confirm: 'OK',
        save: 'Save',
        create: 'Create',
        clear: 'Clear',
        expiredHint: 'you can still start it',
        overdueMark: 'late',
        repair: 'Needs repair',
        newTitle: 'Task name',
        newTitlePlaceholder: 'One readable line',
        newStart: 'Start time',
        newEnd: 'End time (optional)',
        newDay: 'Which day',
        whenLabel: 'When',
        whenTimed: 'A specific time',
        whenTimedHint: 'Reminds or runs the agent at that time',
        whenDay: 'Day only',
        whenDayHint: 'Do it that day, no time set; drag it into the week grid later',
        dayNoAuto: 'A day-only task cannot be delegated: give it a time first so it can run then.',
        noTime: 'no time',
        noTimeShort: 'No time',
        dragToSchedule: 'Drag into the time grid to schedule it',
        pickFolder: 'Choose folder…',
        pickFolderBusy: 'Opening the folder picker…',
        manualPath: 'Type a path',
        dayOnlyLabel: 'Day only (no specific time)',
        newContent: 'Content',
        newContentPlaceholder: 'For reminders write to yourself; for delegated tasks write the instruction.',
        newMode: 'Mode',
        newModeNotifyHint: 'Only raises a reminder in the page, opens no conversation',
        newModeAutoHint: 'Opens a new conversation and lets the agent do the work',
        autoNoWorkspace: 'Delegating works without a workspace; the new conversation uses the Host default directory.',
        newWorkspace: 'Workspace',
        newCategory: 'Category',
        none: 'None',
        pickWorkspace: 'Pick a workspace',
        createWorkspace: 'New workspace (absolute directory path)',
        createWorkspaceAction: 'Create and use',
        workspacePathPlaceholder: 'e.g. D:\\KnowledgeBase\\1 English',
        deleteTitle: 'Delete this task?',
        deleteBody: 'It cannot be undone, and its trigger record is removed with it.',
        reminderTitle: 'A task just started',
        reminderGo: 'Open the board',
        reminderOk: 'Dismiss',
        askNotify: 'Enable system notifications',
        notifyGranted: 'System notifications are on',
        notifyDenied: 'The browser refused notification permission',
        addCategory: '＋ New category',
        obsidianHint: '',
        reserved: 'fallback',
        cannotDeleteReserved: 'The fallback category cannot be deleted',
        justNow: 'just now',
        loading: 'Loading…',
        countSuffix: '',
        warningPast: 'The start time has passed, so nothing was scheduled',
        warningSchedule: 'The trigger was not created',
        warningMissing: 'The trigger record is gone; change the time to rebuild it',
        warningDeleteFailed: 'The old trigger could not be deleted',
      },
    }

    const DICT = (() => {
      const raw = (typeof navigator !== 'undefined' && navigator.language) || 'zh'
      return raw.toLowerCase().indexOf('zh') === 0 ? TEXT.zh : TEXT.en
    })()

    /**
     * Translate one key, falling back to the key itself.
     * @param {string} key - dictionary key.
     * @returns {string} the text.
     */
    function t(key) {
      return DICT[key] === undefined ? key : DICT[key]
    }

    /* ------------------------------------------------------------------ API */

    /**
     * Read the whole board.
     * @returns {Promise<Record<string, any>>} the snapshot payload.
     */
    async function apiLoad() {
      const response = await fetch(API, { headers: { accept: 'application/json' }, credentials: 'same-origin' })
      const body = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }))
      if (!response.ok || body.ok !== true) throw new Error(body.error || `HTTP ${response.status}`)
      return body
    }

    /**
     * Apply one board operation.
     * @param {Record<string, any>} operation - `{ op, ...fields }`.
     * @returns {Promise<Record<string, any>>} the outcome payload.
     */
    async function apiOperate(operation) {
      const response = await fetch(API, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(operation),
      })
      const body = await response.json().catch(() => ({ ok: false, error: `HTTP ${response.status}` }))
      if (!response.ok || body.ok !== true) throw new Error(body.error || `HTTP ${response.status}`)
      return body
    }

    /* ---------------------------------------------------------------- store */

    /**
     * Minimal observable board snapshot.
     * @returns {Record<string, any>} the store.
     */
    function createBoardStore() {
      let state = {
        loaded: false,
        error: null,
        revision: -1,
        tasks: [],
        categories: [],
        workspaces: [],
        hasSchedule: true,
      }
      const listeners = new Set()
      return {
        getSnapshot() { return state },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        merge(next) {
          state = { ...state, ...next }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const board = createBoardStore()
    const reminderBus = createReminderBus()

    /**
     * Reminder queue shared by the poller (producer) and the overlay (consumer).
     * @returns {Record<string, any>} the bus.
     */
    function createReminderBus() {
      let items = []
      const listeners = new Set()
      const publish = () => {
        items = items.slice()
        for (const listener of [...listeners]) listener()
      }
      return {
        getSnapshot() { return items },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        push(item) {
          items = [...items, { ...item, key: `${item.id}:${item.startAt}` }]
          publish()
        },
        dismiss(key) {
          items = items.filter(item => item.key !== key)
          publish()
        },
        prune(keys) {
          const next = items.filter(item => keys.has(item.key))
          if (next.length === items.length) return
          items = next
          publish()
        },
      }
    }

    /* --------------------------------------------------------------- timing */

    const pad2 = value => String(value).padStart(2, '0')

    /**
     * @param {string} iso - instant.
     * @returns {Date} the date.
     */
    function asDate(iso) { return new Date(iso) }

    /**
     * Local `YYYY-MM-DDTHH:mm` for a datetime-local input.
     * @param {string | null | undefined} iso - instant.
     * @returns {string} the input value.
     */
    function toLocalInput(iso) {
      if (!iso) return ''
      const date = asDate(iso)
      if (Number.isNaN(date.getTime())) return ''
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    /**
     * @param {string} value - datetime-local value.
     * @returns {string | null} the ISO instant, or null when empty/invalid.
     */
    function fromLocalInput(value) {
      if (!value) return null
      const date = new Date(value)
      return Number.isNaN(date.getTime()) ? null : date.toISOString()
    }

    /**
     * @param {Date} date - the day.
     * @returns {Date} local midnight.
     */
    function startOfDay(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()) }

    /**
     * Whether a task carries a precise instant (rather than only a day).
     * @param {Record<string, any>} task - the task.
     * @returns {boolean} true when timed.
     */
    function hasTime(task) {
      return typeof task.startAt === 'string' && task.startAt.length > 0
    }

    /**
     * Local-midnight instant of a task, timed or day-only.
     * @param {Record<string, any>} task - the task.
     * @returns {number} epoch ms.
     */
    function taskStartMs(task) {
      if (hasTime(task)) return Date.parse(task.startAt)
      const [year, month, day] = String(task.day).split('-').map(Number)
      return new Date(year, month - 1, day).getTime()
    }

    /**
     * Start-of-day key (epoch ms) of a task, timed or day-only.
     * @param {Record<string, any>} task - the task.
     * @returns {number} local midnight.
     */
    function taskDayKey(task) {
      return dayKey(taskStartMs(task))
    }

    /**
     * Deadline after which a pending task reads as expired.
     * @param {Record<string, any>} task - the task.
     * @returns {Date} the deadline.
     */
    function deadlineOf(task) {
      if (hasTime(task) && task.endAt) return asDate(task.endAt)
      return new Date(dayKey(taskStartMs(task)) + 86400000 - 1)
    }

    /**
     * @param {Record<string, any>} task - the task.
     * @param {number} now - epoch ms.
     * @returns {string} the effective status, including the derived expired.
     */
    function effectiveStatus(task, now) {
      if (task.status === 'pending' && deadlineOf(task).getTime() < now) return 'expired'
      return task.status
    }

    /**
     * Whether a task is past its window without being done — derived, never
     * stored. A task the user has started keeps reading `running`, but flags
     * `overdue` so lateness stays visible.
     * @param {Record<string, any>} task - the task.
     * @param {number} now - epoch ms.
     * @returns {boolean} true when late and unfinished.
     */
    function isOverdue(task, now) {
      return task.status !== 'done' && deadlineOf(task).getTime() < now
    }

    /**
     * Day label (`今天` / `明天` / `M/D`) for an instant.
     * @param {number} ms - epoch ms of the day.
     * @param {number} now - epoch ms.
     * @returns {string} the label.
     */
    function dayLabel(ms, now) {
      const date = new Date(ms)
      const today = startOfDay(new Date(now))
      const diff = Math.round((startOfDay(date).getTime() - today.getTime()) / 86400000)
      if (diff === 0) return t('today')
      if (diff === 1) return t('tomorrow')
      return `${date.getMonth() + 1}/${date.getDate()}`
    }

    /**
     * `开始` cell text: a clock when timed, a bare day when not.
     * @param {Record<string, any>} task - the task.
     * @param {number} now - epoch ms.
     * @returns {string} the label.
     */
    function taskWhen(task, now) {
      const ms = taskStartMs(task)
      return hasTime(task) ? `${dayLabel(ms, now)} ${clockMs(ms)}` : `${dayLabel(ms, now)} · ${t('noTime')}`
    }

    /**
     * @param {string | null | undefined} iso - instant.
     * @param {number} now - epoch ms.
     * @returns {string} a short label such as `今天 19:30`.
     */
    function formatWhen(iso, now) {
      if (!iso) return ''
      const date = asDate(iso)
      if (Number.isNaN(date.getTime())) return ''
      const today = startOfDay(new Date(now))
      const day = startOfDay(date)
      const diff = Math.round((day.getTime() - today.getTime()) / 86400000)
      const time = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
      if (diff === 0) return `${t('today')} ${time}`
      if (diff === 1) return `${t('tomorrow')} ${time}`
      return `${date.getMonth() + 1}/${date.getDate()} ${time}`
    }

    /**
     * @param {number} ms - epoch ms.
     * @returns {string} `HH:mm`.
     */
    function clockMs(ms) {
      const date = new Date(ms)
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    /**
     * @param {string} iso - instant.
     * @returns {string} `HH:mm`.
     */
    function formatClock(iso) {
      if (!iso) return ''
      const date = asDate(iso)
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
    }

    /* ------------------------------------------------------------- filtering */

    const STATUS_ORDER = ['expired', 'pending', 'running', 'done']

    /**
     * @param {Record<string, any>} task - the task.
     * @param {{ status: string, range: string }} view - filter state.
     * @param {number} now - epoch ms.
     * @returns {boolean} whether it passes.
     */
    function passFilter(task, view, now) {
      const status = effectiveStatus(task, now)
      if (view.status === 'expired') {
        if (!isOverdue(task, now)) return false
      } else if (view.status === 'open') {
        if (status === 'done') return false
      } else if (view.status !== 'all' && view.status !== status) {
        return false
      }

      if (view.range === 'all') return true
      const start = new Date(taskStartMs(task))
      const today = startOfDay(new Date(now))
      const day = startOfDay(start)
      if (view.range === 'overdue') return isOverdue(task, now)
      if (view.range === 'today') return day.getTime() === today.getTime()
      if (view.range === 'tomorrow') return day.getTime() === today.getTime() + 86400000
      if (view.range === 'week') {
        const weekStart = new Date(today.getTime() - ((today.getDay() + 6) % 7) * 86400000)
        return day.getTime() >= weekStart.getTime() && day.getTime() < weekStart.getTime() + 7 * 86400000
      }
      if (view.range === 'month') {
        return day.getMonth() === today.getMonth() && day.getFullYear() === today.getFullYear()
      }
      if (view.range === 'next7') return day.getTime() >= today.getTime() && day.getTime() < today.getTime() + 7 * 86400000
      if (view.range === 'past7') return day.getTime() < today.getTime() && day.getTime() >= today.getTime() - 7 * 86400000
      return true
    }

    /**
     * Sort with expired first, then unfinished, then done, each by start.
     * @param {Record<string, any>[]} rows - tasks.
     * @param {string} sort - sort mode.
     * @param {number} now - epoch ms.
     * @returns {Record<string, any>[]} sorted rows.
     */
    function sortRows(rows, sort, now) {
      const copy = rows.slice()
      copy.sort((a, b) => {
        if (sort === 'start-desc') return taskStartMs(b) - taskStartMs(a)
        if (sort === 'status') {
          return STATUS_ORDER.indexOf(effectiveStatus(a, now)) - STATUS_ORDER.indexOf(effectiveStatus(b, now))
        }
        const expiredA = isOverdue(a, now)
        const expiredB = isOverdue(b, now)
        if (expiredA !== expiredB) return expiredA ? -1 : 1
        const doneA = a.status === 'done'
        const doneB = b.status === 'done'
        if (doneA !== doneB) return doneA ? 1 : -1
        return taskStartMs(a) - taskStartMs(b)
      })
      return copy
    }

    /**
     * Toolbar word for a status filter value.
     * @param {string} value - filter value.
     * @returns {string} the label.
     */
    function statusFilterWord(value) {
      if (value === 'pending') return t('statusPending')
      if (value === 'running') return t('statusRunning')
      if (value === 'done') return t('statusDone')
      if (value === 'expired') return t('statusExpired')
      if (value === 'all') return t('statusAll')
      return t('statusOpen')
    }

    /**
     * Toolbar word for a range filter value.
     * @param {string} value - filter value.
     * @returns {string} the label.
     */
    function rangeWord(value) {
      if (value === 'today') return t('rangeToday')
      if (value === 'tomorrow') return t('rangeTomorrow')
      if (value === 'week') return t('rangeWeek')
      if (value === 'month') return t('rangeMonth')
      if (value === 'next7') return t('rangeNext7')
      if (value === 'past7') return t('rangePast7')
      if (value === 'overdue') return t('rangeOverdue')
      return t('rangeAll')
    }

    /**
     * Toolbar word for a sort value.
     * @param {string} value - sort value.
     * @returns {string} the label.
     */
    function sortWord(value) {
      if (value === 'start-desc') return t('sortStartDesc')
      if (value === 'status') return t('sortStatus')
      return t('sortStartAsc')
    }

    /**
     * Toolbar word for a grouping value.
     * @param {string} value - grouping value.
     * @returns {string} the label.
     */
    function groupWord(value) {
      if (value === 'category') return t('groupCategory')
      if (value === 'status') return t('groupStatus')
      return t('groupNone')
    }

    /* ------------------------------------------------------------- persistence */

    const STORE_COLUMNS = 'baton.columns'
    const STORE_ORDER = 'baton.columnOrder'
    const STORE_HIDDEN = 'baton.columnHidden'
    const STORE_DETAIL_W = 'baton.detailWidth'
    const STORE_VIEW = 'baton.view'
    const STORE_SORT = 'baton.sort'
    const STORE_GROUP = 'baton.group'
    const STORE_MODE = 'baton.viewMode'
    const STORE_SUMMARY = 'baton.showSummary'
    const STORE_SOUND = 'baton.sound'

    const COLUMN_DEFS = [
      { key: 'task', label: 'colTask', fixed: true, flex: 'task' },
      { key: 'category', label: 'colCategory', flex: 'cat' },
      { key: 'start', label: 'colStart', flex: 'time' },
      { key: 'end', label: 'colEnd', flex: 'time' },
      { key: 'status', label: 'colStatus', flex: 'status' },
      { key: 'mode', label: 'colMode', flex: 'mode' },
      { key: 'workspace', label: 'colWorkspace', flex: 'ws' },
    ]

    const DEFAULT_COLUMNS = ['task', 'category', 'start', 'end']
    const NON_FIXED_COLUMNS = COLUMN_DEFS.filter(column => !column.fixed).map(column => column.key)
    const DEFAULT_HIDDEN = ['status', 'mode', 'workspace']

    /**
     * @param {string} key - storage key.
     * @param {any} fallback - value on absence/failure.
     * @returns {any} the stored value.
     */
    function readLocal(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key)
        return raw === null ? fallback : JSON.parse(raw)
      } catch {
        return fallback
      }
    }

    /**
     * @param {string} key - storage key.
     * @param {any} value - JSON value.
     */
    function writeLocal(key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)) } catch { /* private mode */ }
    }

    /* ------------------------------------------------------------------ style */

    const CSS = `
.bt-page,.bt-page *{box-sizing:border-box}
.bt-page{display:flex;flex-direction:column;flex:1 1 auto;align-self:stretch;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);font-size:13px;line-height:1.5}
.bt-main{display:flex;flex:1 1 auto;min-height:0}
.bt-scroll{flex:1 1 auto;min-width:0;min-height:0;overflow:auto;scrollbar-gutter:stable}
.bt-inner{max-width:1040px;margin:0 auto;padding:0 clamp(20px,4vw,40px) 64px}
.bt-head{display:flex;align-items:center;gap:10px;padding:28px 0 12px}
[data-platform=darwin] .bt-head{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.bt-head h1{margin:0;font-size:20px;font-weight:500;line-height:28px}
.bt-count{color:var(--dsw-alias-label-tertiary);font-size:12px}
.bt-grow{flex:1}
.bt-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-bottom:10px}
.bt-btn{height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}
.bt-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.bt-btn.on{
  border-color:color-mix(in srgb, var(--dsw-alias-link, #4176e6) 32%, var(--dsw-alias-border-l2));
  background:color-mix(in srgb, var(--dsw-alias-link, #4176e6) 8%, transparent);
  color:var(--dsw-alias-label-primary-bluish, var(--dsw-alias-label-primary));
}
.bt-btn.primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:var(--dsw-alias-label-primary-inverted)}
.bt-btn.primary:hover{background:var(--dsw-alias-button-primary-hover,var(--dsw-alias-brand-primary));color:var(--dsw-alias-label-primary-inverted)}
.bt-btn.danger{color:var(--dsw-alias-state-error-primary,#e5564b);border-color:var(--dsw-alias-border-l2)}
.bt-btn:disabled{opacity:.5;cursor:default}
.bt-vsep{width:1px;height:18px;background:var(--dsw-alias-border-l1);margin:0 4px}
.bt-list{border-top:1px solid var(--dsw-alias-border-l1)}
.bt-headrow{display:flex;align-items:center;height:30px;color:var(--dsw-alias-label-tertiary);font-size:11px;border-bottom:1px solid var(--dsw-alias-border-l1);padding:0 8px;position:sticky;top:0;z-index:5;background:var(--dsw-alias-bg-layer-1)}
.bt-headrow .bt-cell{user-select:none}
.bt-headrow .bt-cell.drag{cursor:grab}
.bt-headrow .bt-cell.dragging{opacity:.45}
.bt-headrow .bt-cell.over{box-shadow:inset 2px 0 0 var(--dsw-alias-brand-primary)}
.bt-grp{display:flex;align-items:center;gap:8px;height:30px;padding:0 10px;margin:8px 0 2px;color:var(--dsw-alias-label-secondary);font-size:11.5px;background:var(--dsw-alias-bg-layer-1);border-radius:6px}
.bt-grp .n{color:var(--dsw-alias-label-tertiary)}
.bt-row{display:flex;align-items:center;min-height:44px;padding:4px 8px;border-bottom:1px solid var(--dsw-alias-border-l1);border-radius:8px;cursor:default}
.bt-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.bt-row.sel{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}
.bt-gutter{width:26px;flex:0 0 26px;display:flex;align-items:center;justify-content:center}
.bt-dot{width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-state-idle-primary,#6f7a8d)}
.bt-dot.running{background:var(--dsw-alias-link, #4176e6);box-shadow:0 0 0 3px color-mix(in srgb, var(--dsw-alias-link, #4176e6) 22%, transparent)}
.bt-dot.late{box-shadow:0 0 0 3px var(--bt-row-bg,var(--dsw-alias-bg-base)),0 0 0 5px var(--dsw-alias-state-error-primary,#e5564b)}
.bt-late{color:var(--dsw-alias-state-error-primary,#e5564b)}
.bt-dot.done{background:var(--dsw-alias-state-done-primary,#3aa76d)}
.bt-dot.expired{background:var(--dsw-alias-state-error-primary,#e5564b)}
.bt-cell{padding-right:10px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary);font-size:12px;box-sizing:border-box}
.bt-cell.task{flex:1 1 220px;min-width:120px;color:var(--dsw-alias-label-primary);font-size:13px;display:flex;flex-direction:column;gap:1px;justify-content:center}
.bt-cell.cat{flex:0 0 132px}
.bt-cell.time{flex:0 0 150px}
.bt-cell.status{flex:0 0 96px}
.bt-cell.mode{flex:0 0 96px}
.bt-cell.ws{flex:0 0 132px}
.bt-cell .bt-tt{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-primary)}
.bt-cell .bt-sub{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--dsw-alias-label-tertiary);font-size:11px}
.bt-row.done .bt-cell .bt-tt{color:var(--dsw-alias-label-tertiary)}
.bt-row.done .bt-cell{color:var(--dsw-alias-label-tertiary)}
.bt-ed{border-radius:5px;padding:2px 4px;margin:-2px -4px;cursor:text;overflow:hidden;text-overflow:ellipsis}
.bt-ed:hover{background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.bt-ed input{width:100%;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:5px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:1px 4px;outline:none}
.bt-empty{color:var(--dsw-alias-label-tertiary);text-align:center;padding:64px 20px;font-size:12px;line-height:1.9}
.bt-swatch{width:8px;height:8px;border-radius:2px;flex:0 0 8px;display:inline-block;vertical-align:middle;margin-right:6px}
.bt-pill{display:inline-block;padding:1px 7px;border-radius:20px;font-size:11px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.bt-pill.auto{border-color:var(--dsw-alias-state-done-primary,#3aa76d);color:var(--dsw-alias-state-done-primary,#3aa76d)}
.bt-warn{display:inline-block;font-size:10.5px;color:var(--dsw-alias-state-warn-primary,#d9a40b);border:1px solid currentColor;border-radius:20px;padding:0 6px;line-height:16px}
.bt-detail{width:var(--bt-detail-w,340px);flex:0 0 var(--bt-detail-w,340px);border-left:1px solid var(--dsw-alias-border-l1);overflow:auto;background:var(--dsw-alias-bg-base);position:relative}
.bt-detail .bt-rz{position:absolute;left:-4px;top:0;bottom:0;width:9px;cursor:col-resize;z-index:4}
[data-platform=darwin] .bt-detail{padding-top:var(--dsh-frame-top-clearance,0px)}
.bt-detail-inner{padding:18px 18px 48px}
.bt-dhead{display:flex;align-items:flex-start;gap:8px}
.bt-dhead h2{margin:0;font-size:15px;font-weight:600;line-height:1.4;flex:1;overflow-wrap:anywhere}
.bt-ed-h2{cursor:text;border-radius:5px;padding:2px 4px;margin:-2px -4px}
.bt-ed-h2:hover{background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}
.bt-prompt-edit{min-height:92px;font-size:12.5px;line-height:1.65;resize:vertical}
.bt-kv .bt-ed{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom}
.bt-x{width:24px;height:24px;flex:0 0 24px;border-radius:6px;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:13px}
.bt-x:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.bt-state{display:flex;align-items:center;gap:7px;margin:8px 0 14px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.bt-hint{color:var(--dsw-alias-label-tertiary);font-size:11px;margin:12px 0 6px}
.bt-prompt{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 11px;font-size:12.5px;line-height:1.65;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.bt-kv{display:grid;grid-template-columns:64px 1fr;gap:8px 10px;font-size:12px;margin:16px 0 20px}
.bt-kv dt{color:var(--dsw-alias-label-tertiary);margin:0}
.bt-kv dd{margin:0;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.bt-actions{display:flex;gap:7px}
.bt-actions .bt-btn{flex:1;justify-content:center;height:30px}
.bt-pop{position:fixed;z-index:80;min-width:190px;max-height:62vh;overflow:auto;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:6px;box-shadow:0 18px 44px rgba(0,0,0,.35)}
.bt-pop-h{padding:6px 8px 4px;font-size:10.5px;color:var(--dsw-alias-label-tertiary)}
.bt-pop-i{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;font-size:12.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.bt-pop-i:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.bt-pop-i.on{color:var(--dsw-alias-label-primary)}
.bt-pop-i .ck{margin-left:auto;color:var(--dsw-alias-brand-primary);font-size:11px}
.bt-pop-check{display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;font-size:12.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
.bt-pop-check:hover{background:var(--dsw-alias-interactive-bg-hover)}
.bt-pop-check input{accent-color:var(--dsw-alias-brand-primary)}
.bt-pop-fields{padding:6px 8px 8px;display:grid;gap:8px;min-width:224px}
.bt-pop-row{display:flex;gap:6px}
.bt-pop-row .bt-btn{flex:1;justify-content:center}
.bt-catrow{display:flex;align-items:center;gap:6px;padding:4px 6px;border-radius:6px;min-width:250px}
.bt-catrow.dragging{opacity:.45}
.bt-catrow.over{background:color-mix(in srgb, var(--dsw-alias-link, #4176e6) 12%, transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-link, #4176e6) 45%, transparent)}
.bt-catdrag{cursor:grab;color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1;padding:0 2px 0 0;user-select:none;flex:0 0 auto}
.bt-catdrag:active{cursor:grabbing}
.bt-catrow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.bt-catrow input[type=color]{width:20px;height:20px;border:0;background:none;padding:0;cursor:pointer;flex:0 0 20px}
.bt-catrow input[type=text]{flex:1;min-width:0;background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);border-radius:5px;padding:3px 6px;font:inherit;font-size:12px}
.bt-catrow .bt-del{width:20px;height:20px;flex:0 0 20px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
.bt-catrow .bt-del:hover{background:var(--dsw-alias-interactive-bg-hover-danger,#3a2222);color:var(--dsw-alias-state-error-primary,#f2aaa4)}
.bt-mask{position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;background:var(--dsw-alias-bg-mask-2,rgba(0,0,0,.42))}
.bt-dialog{width:min(520px,92vw);max-height:86vh;overflow:auto;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;padding:18px 20px 16px;box-shadow:0 24px 60px rgba(0,0,0,.4)}
.bt-dialog h2{margin:0 0 14px;font-size:15px;font-weight:600}
.bt-field{display:grid;gap:6px;margin-bottom:12px}
.bt-field > label{font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
.bt-input{height:32px;width:100%;box-sizing:border-box;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:0 10px;font:inherit;font-size:13px}
textarea.bt-input{height:auto;min-height:78px;padding:8px 10px;line-height:1.6;resize:vertical}
select.bt-input{height:32px}
.bt-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#4d6bfe)}
.bt-row2{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.bt-modeopt{display:flex;gap:8px}
.bt-modeopt button{flex:1;text-align:left;padding:8px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit}
.bt-modeopt button.on{border-color:var(--dsw-alias-brand-primary,#4d6bfe);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.bt-modeopt b{display:block;font-weight:500;font-size:12.5px;margin-bottom:2px}
.bt-modeopt span{font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.5}
.bt-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.bt-dialog-actions .bt-btn{height:30px;padding:0 14px}
.bt-banner{position:fixed;left:50%;transform:translateX(-50%);top:14px;z-index:96;max-width:min(560px,92vw);background:var(--dsw-alias-toast-bg);color:var(--dsw-alias-toast-label);border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:9px 13px;font-size:12px;box-shadow:0 16px 40px rgba(0,0,0,.35)}
.bt-reminder{position:fixed;right:16px;bottom:16px;z-index:95;width:308px;background:var(--dsw-alias-toast-bg);color:var(--dsw-alias-toast-label);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px 14px;box-shadow:0 18px 44px rgba(0,0,0,.4)}
.bt-reminder .bt-r1{font-size:13px;margin-bottom:2px}
.bt-reminder .bt-r2{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-bottom:10px}
.bt-reminder .bt-acts{display:flex;gap:7px}
.bt-reminder .bt-acts button{flex:1;height:27px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-toast-label,inherit);font:inherit;font-size:12px;cursor:pointer}
.bt-reminder .bt-acts button.main{background:color-mix(in srgb, var(--dsw-alias-link, #4176e6) 18%, transparent);border-color:transparent;color:var(--dsw-alias-link, #4176e6);font-weight:500}
.bt-loading{color:var(--dsw-alias-label-tertiary);font-size:12px;padding:40px 0;text-align:center}
.bt-col{display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0}
.bt-top{width:100%;max-width:1040px;margin:0 auto;padding:0 clamp(20px,4vw,40px)}
.bt-views{display:flex;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:2px}
.bt-views button{height:24px;padding:0 12px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.bt-views button:hover{color:var(--dsw-alias-label-primary)}
.bt-views button.on{
  background:color-mix(in srgb, var(--dsw-alias-link, #4176e6) 13%, transparent);
  color:var(--dsw-alias-label-primary-bluish, var(--dsw-alias-label-primary));
  font-weight:500;
  box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-link, #4176e6) 26%, transparent);
}
.bt-row{--bt-row-bg:var(--dsw-alias-bg-base)}
.bt-row:hover{--bt-row-bg:var(--dsw-alias-interactive-bg-hover)}
.bt-row.sel{--bt-row-bg:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}
.bt-gutter{position:relative}
.bt-gutter::before{content:"";position:absolute;left:12px;top:0;bottom:0;width:1px;background:var(--dsw-alias-border-l2);opacity:.8}
.bt-row.first .bt-gutter::before{top:50%}
.bt-row.last .bt-gutter::before{bottom:50%}
.bt-dot{position:relative;z-index:1;box-shadow:0 0 0 3px var(--bt-row-bg,var(--dsw-alias-bg-base))}
.bt-dot.running{box-shadow:0 0 0 3px var(--bt-row-bg),0 0 0 6px rgba(77,107,254,.16)}
@keyframes bt-breathe{0%,100%{opacity:.12;transform:scale(.85)}50%{opacity:.7;transform:scale(1.3)}}
.bt-row .bt-dot.running::after{content:"";position:absolute;inset:-5px;border-radius:50%;border:1.5px solid var(--dsw-alias-link,#4176e6);pointer-events:none;animation:bt-breathe 2.2s ease-in-out infinite}
@media (prefers-reduced-motion: reduce){.bt-row .bt-dot.running::after{animation:none;opacity:.5;transform:none}}
.bt-cal{width:100%;max-width:1040px;margin:0 auto;padding:0 clamp(20px,4vw,40px) 48px}
.bt-calbar{display:flex;align-items:center;gap:6px;padding:2px 0 10px;position:sticky;top:0;z-index:7;background:var(--dsw-alias-bg-base)}
.bt-calbar .bt-caltitle{color:var(--dsw-alias-label-secondary);font-size:12px;margin-left:4px}
.bt-wk-grid{display:grid;grid-template-columns:56px repeat(7,minmax(0,1fr));border-top:1px solid var(--dsw-alias-border-l1)}
.bt-wk-head{position:sticky;top:42px;z-index:6;background:var(--dsw-alias-bg-base);border-bottom:1px solid var(--dsw-alias-border-l1)}
.bt-mo-head{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border-bottom:1px solid var(--dsw-alias-border-l1);position:sticky;top:42px;z-index:6;background:var(--dsw-alias-bg-base)}
.bt-wk-hd{padding:7px 8px;font-size:11px;color:var(--dsw-alias-label-tertiary);border-left:1px solid var(--dsw-alias-border-l1)}
.bt-wk-hd span{display:block;font-size:14px;color:var(--dsw-alias-label-secondary);margin-top:2px}
.bt-wk-hd.today span{color:var(--dsw-alias-brand-primary);font-weight:600}
.bt-wk-hours{position:relative}
.bt-wk-lane{height:32px;border-bottom:1px solid var(--dsw-alias-border-l1);position:sticky;top:97px;z-index:6;background:var(--dsw-alias-bg-base)}
.bt-lane-cell{border-left:1px solid var(--dsw-alias-border-l1);overflow-y:auto;overflow-x:hidden;padding:2px 3px;display:flex;flex-direction:column;gap:2px;min-width:0;scrollbar-width:thin}
.bt-lane-label{font-size:10px;color:var(--dsw-alias-label-tertiary);display:flex;align-items:center;padding-left:6px}
.bt-chip{display:flex;align-items:center;gap:4px;font-size:10.5px;line-height:1.4;color:var(--dsw-alias-label-primary);border-left:2px solid var(--dsw-alias-brand-primary);border-radius:4px;padding:1px 5px;cursor:grab;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:0 0 auto;background:var(--dsw-alias-bg-layer-1)}
.bt-chip.done{opacity:.45}
.bt-wk-hour{height:52px;border-bottom:1px solid var(--dsw-alias-border-l1);font-size:10px;color:var(--dsw-alias-label-tertiary);padding:2px 6px 0;text-align:right}
.bt-wk-day{position:relative;border-left:1px solid var(--dsw-alias-border-l1);min-height:100%}
.bt-wk-day.today{background:var(--dsw-alias-interactive-bg-hover)}
.bt-blk{position:absolute;left:2px;right:2px;border-radius:6px;overflow:hidden;padding:3px 6px;font-size:11px;line-height:1.35;cursor:grab;border-left:3px solid var(--dsw-alias-brand-primary);box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l1)}
.bt-blk:active{cursor:grabbing}
.bt-blk .bt-bt{color:var(--dsw-alias-label-primary);font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt-blk .bt-bs{color:var(--dsw-alias-label-tertiary);font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt-blk.fixed{height:26px}
.bt-blk.done{opacity:.45}
.bt-blk .bt-rh{position:absolute;left:0;right:0;height:6px;z-index:2;cursor:ns-resize}
.bt-blk .bt-rh.t{top:0}
.bt-blk .bt-rh.b{bottom:0}
.bt-blk .bt-rh::after{content:"";position:absolute;left:50%;margin-left:-14px;width:28px;height:2px;border-radius:1px;background:var(--dsw-alias-label-tertiary);top:2px;opacity:0;transition:opacity .12s}
.bt-blk:hover .bt-rh::after{opacity:.8}
.bt-nowline{position:absolute;left:56px;right:0;height:0;border-top:1px solid var(--dsw-alias-state-error-primary,#e5564b);z-index:3;pointer-events:none}
.bt-nowline span{position:absolute;left:-4px;top:-4px;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-error-primary,#e5564b)}
.bt-mo-head div{padding:7px 8px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.bt-mo-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border-left:1px solid var(--dsw-alias-border-l1)}
.bt-mo-cell{border-bottom:1px solid var(--dsw-alias-border-l1);border-right:1px solid var(--dsw-alias-border-l1);min-height:126px;display:flex;flex-direction:column;min-width:0}
.bt-mo-cell.dim{background:var(--dsw-alias-bg-layer-1)}
.bt-mo-cell.today{background:var(--dsw-alias-interactive-bg-hover)}
.bt-mo-cell.over{box-shadow:inset 0 0 0 1px var(--dsw-alias-brand-primary)}
.bt-mo-dn{padding:4px 6px 2px;font-size:11px;color:var(--dsw-alias-label-secondary);flex:0 0 auto}
.bt-mo-cell.dim .bt-mo-dn{color:var(--dsw-alias-label-tertiary);opacity:.7}
.bt-mo-cell.today .bt-mo-dn{color:var(--dsw-alias-brand-primary);font-weight:600}
.bt-mo-list{flex:1 1 auto;min-height:0;max-height:108px;overflow-y:auto;overflow-x:hidden;padding:0 3px;scrollbar-width:none;-ms-overflow-style:none}
.bt-mo-list::-webkit-scrollbar{display:none;width:0}
.bt-mo-item{display:flex;align-items:center;gap:5px;height:20px;padding:0 5px;margin-bottom:2px;border-radius:5px;font-size:11px;color:var(--dsw-alias-label-primary);cursor:grab;border-left:2px solid var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);min-width:0}
.bt-mo-item:last-child{margin-bottom:0}
.bt-mo-item span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.bt-mo-item.done{opacity:.45}
.bt-ghost{position:fixed;z-index:99;pointer-events:none;opacity:.92;box-shadow:0 10px 24px rgba(0,0,0,.35);border-radius:5px;padding:2px 6px;font-size:11px;background:var(--dsw-alias-bg-layer-3,var(--dsw-alias-bg-overlay));color:var(--dsw-alias-label-primary);border-left:2px solid var(--dsw-alias-brand-primary)}
`

    /* ------------------------------------------------------------ components */

    /**
     * Generic anchored popover.
     * @param {{ anchor: { left: number, bottom: number, top: number, right: number } | null, onClose: () => void, children: any, width?: number }} props - props.
     * @returns {any} element.
     */
    function Popover(props) {
      const { anchor, onClose, children, width } = props
      const box = useRef(null)
      const [pos, setPos] = useState(null)
      useEffect(() => {
        if (!anchor) return undefined
        const node = box.current
        const height = node ? node.offsetHeight : 240
        const w = width || (node ? node.offsetWidth : 220)
        let left = anchor.left
        left = Math.max(8, Math.min(left, window.innerWidth - w - 8))
        let top = anchor.bottom + 6
        if (top + height > window.innerHeight - 8) top = Math.max(8, anchor.top - height - 6)
        setPos({ left, top })
        return undefined
      }, [anchor, width])
      useEffect(() => {
        const onDown = event => {
          if (box.current && box.current.contains(event.target)) return
          onClose()
        }
        const onKey = event => { if (event.key === 'Escape') onClose() }
        document.addEventListener('pointerdown', onDown, true)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('pointerdown', onDown, true)
          document.removeEventListener('keydown', onKey)
        }
      }, [onClose])
      return h('div', {
        ref: box,
        className: 'bt-pop',
        style: pos ? { left: `${pos.left}px`, top: `${pos.top}px`, width: width ? `${width}px` : undefined } : { left: '-9999px', top: '-9999px' },
      }, children)
    }

    /**
     * One dialog shell: mask, Escape handling, focus containment is the host's
     * problem, so this only closes on Escape and on the mask.
     * @param {{ title: string, onClose: () => void, children: any, actions: any }} props - props.
     * @returns {any} element.
     */
    function Dialog(props) {
      useEffect(() => {
        const onKey = event => { if (event.key === 'Escape') props.onClose() }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [props.onClose])
      return h('div', {
        className: 'bt-mask',
        onPointerDown: event => { if (event.target === event.currentTarget) props.onClose() },
      }, h('div', { className: 'bt-dialog', role: 'dialog', 'aria-modal': 'true' },
        h('h2', null, props.title),
        props.children,
        h('div', { className: 'bt-dialog-actions' }, props.actions)))
    }

    /**
     * Surface one task's derived warnings.
     * @param {{ task: Record<string, any> }} props - props.
     * @returns {any} element or null.
     */
    function RepairBadge(props) {
      const flags = props.task.repair || []
      if (flags.length === 0) return null
      const label = flags.includes('schedule-past')
        ? t('warningPast')
        : flags.includes('schedule-missing')
          ? t('warningMissing')
          : flags.includes('schedule-delete-failed')
            ? t('warningDeleteFailed')
            : t('warningSchedule')
      return h('span', { className: 'bt-warn', title: flags.join(', ') }, label)
    }

    /**
     * Workspace picker contents, including on-the-spot registration.
     * @param {{ workspaces: any[], onPick: (value: string | null) => void, onClose: () => void }} props - props.
     * @returns {any} element.
     */
    function WorkspacePicker(props) {
      const [path, setPath] = useState('')
      const [busy, setBusy] = useState(false)
      const [manual, setManual] = useState(false)
      const [error, setError] = useState(null)
      const adopt = result => {
        board.merge({
          revision: result.revision,
          tasks: result.tasks,
          categories: result.categories,
          workspaces: result.workspaces,
          loaded: true,
        })
        const created = result.workspace
        props.onPick(created ? created.id : null)
        props.onClose()
      }
      const create = async target => {
        setBusy(true)
        setError(null)
        try {
          adopt(await apiOperate({ op: 'workspace.create', path: target }))
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setBusy(false)
        }
      }
      const pick = async () => {
        setBusy(true)
        setError(null)
        try {
          const picked = await apiOperate({ op: 'workspace.pick' })
          if (picked.cancelled === true) return
          if (picked.path) await create(picked.path)
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
          setManual(true)
        } finally {
          setBusy(false)
        }
      }
      return h('div', null,
        h('div', { className: 'bt-pop-h' }, t('pickWorkspace')),
        h('div', {
          className: 'bt-pop-i' + (props.current === null ? ' on' : ''),
          onClick: () => { props.onPick(null); props.onClose() },
        }, t('none'), props.current === null ? h('span', { className: 'ck' }, '✓') : null),
        props.workspaces.map(row => h('div', {
          key: row.id,
          className: 'bt-pop-i' + (props.current === row.id ? ' on' : ''),
          title: row.path,
          onClick: () => { props.onPick(row.id); props.onClose() },
        },
        row.title,
        props.current === row.id ? h('span', { className: 'ck' }, '✓') : null)),
        h('div', { className: 'bt-pop-h' }, t('createWorkspace')),
        h('div', { className: 'bt-pop-fields' },
          error ? h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '11.5px' } }, error) : null,
          h('div', { className: 'bt-pop-row' },
            h('button', { className: 'bt-btn', disabled: busy, onClick: () => { void pick() } }, busy ? t('pickFolderBusy') : t('pickFolder'))),
          manual
            ? h('div', { className: 'bt-pop-row' },
              h('input', {
                className: 'bt-input',
                placeholder: t('workspacePathPlaceholder'),
                value: path,
                onChange: event => setPath(event.target.value),
                onKeyDown: event => { if (event.key === 'Enter' && path.trim()) void create(path.trim()) },
              }),
              h('button', { className: 'bt-btn', disabled: busy, onClick: () => { if (path.trim()) void create(path.trim()) } }, t('createWorkspaceAction')))
            : h('div', {
              className: 'bt-pop-i',
              onClick: () => setManual(true),
            }, t('manualPath'))))
    }

    /**
     * Create-task dialog.
     * @param {{ categories: any[], workspaces: any[], onClose: () => void, onCreated: () => void }} props - props.
     * @returns {any} element.
     */
    function CreateDialog(props) {
      const defaultStart = (() => {
        const date = new Date(Date.now() + 3600000)
        date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0)
        return toLocalInput(date.toISOString())
      })()
      const [title, setTitle] = useState('')
      const [timed, setTimed] = useState('timed')
      const [start, setStart] = useState(defaultStart)
      const [day, setDay] = useState(() => {
        const date = new Date()
        return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
      })
      const [end, setEnd] = useState('')
      const [prompt, setPrompt] = useState('')
      const [mode, setMode] = useState('notify')
      const [categoryId, setCategoryId] = useState('uncat')
      const [workspaceId, setWorkspaceId] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const submit = async () => {
        if (title.trim().length === 0) { setError(t('newTitle')); return }
        const startIso = timed === 'timed' ? fromLocalInput(start) : null
        if (timed === 'timed' && startIso === null) { setError(t('newStart')); return }
        setBusy(true)
        setError(null)
        try {
          const result = await apiOperate({
            op: 'task.create',
            title: title.trim(),
            prompt,
            ...(timed === 'timed' ? { startAt: startIso, endAt: end === '' ? null : fromLocalInput(end) } : { day }),
            execMode: timed === 'timed' ? mode : 'notify',
            categoryId,
            workspaceId: workspaceId === '' ? null : workspaceId,
          })
          board.merge({
            revision: result.revision,
            tasks: result.tasks,
            categories: result.categories,
            workspaces: result.workspaces,
            loaded: true,
          })
          props.onCreated(result.notes || [])
          props.onClose()
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setBusy(false)
        }
      }
      return h(Dialog, {
        title: t('newTask'),
        onClose: props.onClose,
        actions: [
          h('button', { key: 'c', className: 'bt-btn', onClick: props.onClose }, t('cancel')),
          h('button', { key: 's', className: 'bt-btn primary', disabled: busy, onClick: () => { void submit() } }, t('create')),
        ],
      },
      h('div', { className: 'bt-field' },
        h('label', null, t('newTitle')),
        h('input', {
          className: 'bt-input', autoFocus: true, value: title,
          placeholder: t('newTitlePlaceholder'),
          onChange: event => setTitle(event.target.value),
        })),
      h('div', { className: 'bt-field' },
        h('label', null, t('whenLabel')),
        h('div', { className: 'bt-modeopt' },
          h('button', { className: timed === 'timed' ? 'on' : '', onClick: () => setTimed('timed') },
            h('b', null, t('whenTimed')), h('span', null, t('whenTimedHint'))),
          h('button', { className: timed === 'day' ? 'on' : '', onClick: () => setTimed('day') },
            h('b', null, t('whenDay')), h('span', null, t('whenDayHint'))))),
      timed === 'timed'
        ? h('div', { className: 'bt-row2' },
          h('div', { className: 'bt-field' },
            h('label', null, t('newStart')),
            h('input', { className: 'bt-input', type: 'datetime-local', value: start, onChange: event => setStart(event.target.value) })),
          h('div', { className: 'bt-field' },
            h('label', null, t('newEnd')),
            h('input', { className: 'bt-input', type: 'datetime-local', value: end, onChange: event => setEnd(event.target.value) })))
        : h('div', { className: 'bt-field' },
          h('label', null, t('newDay')),
          h('input', { className: 'bt-input', type: 'date', value: day, onChange: event => setDay(event.target.value) })),
      h('div', { className: 'bt-row2' },
        h('div', { className: 'bt-field' },
          h('label', null, t('newCategory')),
          h('select', {
            className: 'bt-input', value: categoryId,
            onChange: event => setCategoryId(event.target.value),
          }, props.categories.map(row => h('option', { key: row.id, value: row.id }, row.name)))),
        h('div', { className: 'bt-field' },
          h('label', null, t('newWorkspace')),
          h('select', {
            className: 'bt-input', value: workspaceId,
            onChange: event => setWorkspaceId(event.target.value),
          },
          h('option', { value: '' }, t('none')),
          props.workspaces.map(row => h('option', { key: row.id, value: row.id }, row.title))))),
        h('div', { className: 'bt-field' },
          h('label', null, t('newMode')),
          h('div', { className: 'bt-modeopt' },
            h('button', { className: mode === 'notify' ? 'on' : '', onClick: () => setMode('notify') },
              h('b', null, t('modeNotify')), h('span', null, t('newModeNotifyHint'))),
            h('button', {
              className: mode === 'auto' && timed === 'timed' ? 'on' : '',
              onClick: () => { if (timed === 'timed') setMode('auto') },
              style: timed === 'day' ? { opacity: 0.45, cursor: 'default' } : undefined,
            },
            h('b', null, t('modeAuto')), h('span', null, t('newModeAutoHint')))),
          timed === 'day'
            ? h('div', { className: 'bt-hint', style: { margin: 0 } }, t('dayNoAuto'))
            : mode === 'auto' && workspaceId === ''
              ? h('div', { className: 'bt-hint', style: { margin: 0 } }, t('autoNoWorkspace'))
              : null),
      h('div', { className: 'bt-field' },
        h('label', null, t('newContent')),
        h('textarea', {
          className: 'bt-input', value: prompt, placeholder: t('newContentPlaceholder'),
          onChange: event => setPrompt(event.target.value),
        })),
      error ? h('div', { style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' } }, error) : null)
    }

    /* ---------------------------------------------------------------- calendar */

    const HOUR_H = 52
    const DAY_MS = 86400000
    const MIN_DROP = 5

    /**
     * Project one task through an in-flight drag.
     * @param {Record<string, any>} task - the task.
     * @param {{ mode: string, deltaMin: number, dayDelta: number } | null} drag - drag state for this task, or null.
     * @returns {{ start: number, end: number | null }} epoch-ms bounds.
     */
    function projectDrag(task, drag) {
      const start0 = Date.parse(task.startAt)
      const end0 = task.endAt ? Date.parse(task.endAt) : null
      if (drag === null) return { start: start0, end: end0 }
      const deltaMs = drag.deltaMin * 60000 + drag.dayDelta * DAY_MS
      if (drag.mode === 'move') {
        return { start: start0 + deltaMs, end: end0 === null ? null : end0 + deltaMs }
      }
      if (drag.mode === 'top') {
        const end = end0 === null ? start0 + 30 * 60000 : end0
        const start = Math.min(start0 + deltaMs, end - MIN_DROP * 60000)
        return { start, end: end0 === null ? end : end0 }
      }
      const end = (end0 === null ? start0 + 30 * 60000 : end0) + drag.deltaMin * 60000
      return { start: start0, end: Math.max(end, start0 + MIN_DROP * 60000) }
    }

    /**
     * Minutes from local midnight.
     * @param {number} ms - epoch ms.
     * @returns {number} minutes.
     */
    function minutesOfDay(ms) {
      const date = new Date(ms)
      return date.getHours() * 60 + date.getMinutes()
    }

    /**
     * Local `YYYY-MM-DD` for an instant.
     * @param {number} ms - epoch ms.
     * @returns {string} the day key.
     */
    function dayString(ms) {
      const date = new Date(ms)
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
    }

    /**
     * Start-of-day key for an instant.
     * @param {number} ms - epoch ms.
     * @returns {number} local midnight.
     */
    function dayKey(ms) { return startOfDay(new Date(ms)).getTime() }

    /**
     * Week grid with drag-to-move and drag-edge-to-resize.
     * @param {{ tasks: any[], categoryOf: Function, now: number, onOpen: Function, onChange: Function }} props - props.
     * @returns {any} element.
     */
    function WeekView(props) {
      const { tasks, categoryOf, now, onOpen, onChange } = props
      const [offset, setOffset] = useState(0)
      const [drag, setDrag] = useState(null)
      const [chipDrag, setChipDrag] = useState(null)
      const rootRef = useRef(null)

      useEffect(() => {
        const scroller = rootRef.current && rootRef.current.closest('.bt-scroll')
        if (!scroller) return
        const anchor = minutesOfDay(now) / 60 * HOUR_H
        scroller.scrollTop = Math.max(0, anchor - 120)
      }, [])

      const todayStart = dayKey(now)
      const mondayStart = todayStart - ((new Date(todayStart).getDay() + 6) % 7) * DAY_MS + offset * 7 * DAY_MS
      const days = []
      for (let index = 0; index < 7; index += 1) days.push(mondayStart + index * DAY_MS)
      const weekEnd = mondayStart + 7 * DAY_MS
      const dayCount = 24

      const beginDrag = (event, task, mode) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const baseDay = dayKey(Date.parse(task.startAt))
        let moved = false

        const readDayDelta = (clientX, clientY) => {
          const under = document.elementFromPoint(clientX, clientY)
          const column = under && under.closest ? under.closest('[data-day]') : null
          if (column === null) return drag === null ? 0 : drag.dayDelta
          return Math.round((dayKey(Number(column.getAttribute('data-day'))) - baseDay) / DAY_MS)
        }

        const onMove = moveEvent => {
          const dy = moveEvent.clientY - startY
          const dx = moveEvent.clientX - startX
          if (!moved && Math.abs(dy) < 6 && Math.abs(dx) < 6) return
          moved = true
          const step = moveEvent.altKey ? 1 : 5
          const deltaMin = Math.round((dy * (60 / HOUR_H)) / step) * step
          const dayDelta = mode === 'move' ? readDayDelta(moveEvent.clientX, moveEvent.clientY) : 0
          setDrag({ id: task.id, mode, deltaMin, dayDelta })
        }

        const onUp = upEvent => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          setDrag(null)
          if (!moved) {
            onOpen(task.id)
            return
          }
          const step = upEvent.altKey ? 1 : 5
          const deltaMin = Math.round(((upEvent.clientY - startY) * (60 / HOUR_H)) / step) * step
          const dayDelta = mode === 'move' ? readDayDelta(upEvent.clientX, upEvent.clientY) : 0
          if (deltaMin === 0 && dayDelta === 0) return
          const next = projectDrag(task, { mode, deltaMin, dayDelta })
          const before = Date.parse(task.startAt)
          const beforeEnd = task.endAt ? Date.parse(task.endAt) : null
          if (next.start === before && next.end === beforeEnd) return
          onChange(task.id, {
            startAt: new Date(next.start).toISOString(),
            endAt: next.end === null ? null : new Date(next.end).toISOString(),
          })
        }

        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }

      const blocksOf = dayMs => {
        const list = []
        for (const task of tasks) {
          if (!hasTime(task) && (drag === null || drag.id !== task.id)) continue
          const own = drag !== null && drag.id === task.id ? drag : null
          const bounds = projectDrag(task, own)
          if (dayKey(bounds.start) !== dayMs) continue
          const startMin = minutesOfDay(bounds.start)
          const endMin = bounds.end === null ? startMin + 30 : minutesOfDay(bounds.end) + (dayKey(bounds.end) - dayKey(bounds.start)) / 60000
          list.push({ task, startMin, durationMin: Math.max(MIN_DROP, endMin - startMin), dragging: own !== null })
        }
        return list
      }

      const laneTasks = dayMs => tasks
        .filter(task => !hasTime(task) && dayKey(taskStartMs(task)) === dayMs)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

      /**
       * Translate a pointer position over the grid into a day and a snapped minute.
       * @param {number} clientX - pointer x.
       * @param {number} clientY - pointer y.
       * @returns {{ dayMs: number, minutes: number } | null} the slot.
       */
      const slotAt = (clientX, clientY) => {
        const under = document.elementFromPoint(clientX, clientY)
        const column = under && under.closest ? under.closest('[data-day]') : null
        if (column === null) return null
        const rect = column.getBoundingClientRect()
        const raw = ((clientY - rect.top) / HOUR_H) * 60
        const minutes = Math.max(0, Math.min(24 * 60 - MIN_DROP, Math.round(raw / 5) * 5))
        return { dayMs: Number(column.getAttribute('data-day')), minutes }
      }

      const beginChipDrag = (event, task) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        let moved = false
        const onMove = moveEvent => {
          if (!moved && Math.abs(moveEvent.clientY - startY) < 5 && Math.abs(moveEvent.clientX - startX) < 5) return
          moved = true
          setChipDrag({
            title: task.title,
            x: moveEvent.clientX,
            y: moveEvent.clientY,
            color: categoryOf(task.categoryId).color,
            slot: slotAt(moveEvent.clientX, moveEvent.clientY),
          })
        }
        const onUp = upEvent => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          setChipDrag(null)
          if (!moved) {
            onOpen(task.id)
            return
          }
          const slot = slotAt(upEvent.clientX, upEvent.clientY)
          if (slot === null) return
          onChange(task.id, { startAt: new Date(slot.dayMs + slot.minutes * 60000).toISOString() })
        }
        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }

      const lane = h('div', { className: 'bt-wk-grid bt-wk-lane' },
        h('div', { className: 'bt-lane-label' }, t('noTimeShort')),
        days.map(day => h('div', {
          key: day,
          className: 'bt-lane-cell',
          onPointerDown: event => { if (event.target === event.currentTarget) event.preventDefault() },
        }, laneTasks(day).map(task => h('div', {
          key: task.id,
          className: 'bt-chip' + (task.status === 'done' ? ' done' : ''),
          style: { borderLeftColor: categoryOf(task.categoryId).color },
          title: `${task.title} · ${t('dragToSchedule')}`,
          onPointerDown: event => beginChipDrag(event, task),
        }, task.title)))))

      const nowMinutes = minutesOfDay(now)
      const showNow = todayStart >= mondayStart && todayStart < weekEnd

      const nav = h('div', { className: 'bt-calbar' },
        h('button', { className: 'bt-btn', onClick: () => setOffset(0) }, t('thisWeek')),
        h('button', { className: 'bt-btn', onClick: () => setOffset(current => current - 1), title: t('prev') }, '‹'),
        h('button', { className: 'bt-btn', onClick: () => setOffset(current => current + 1), title: t('next') }, '›'),
        h('span', { className: 'bt-caltitle' },
          `${new Date(mondayStart).getFullYear()}年${new Date(mondayStart).getMonth() + 1}月${new Date(mondayStart).getDate()}日 – `
          + `${new Date(weekEnd - DAY_MS).getMonth() + 1}月${new Date(weekEnd - DAY_MS).getDate()}日`))

      const head = h('div', { className: 'bt-wk-grid bt-wk-head' },
        h('div', { className: 'bt-wk-hd' }, ''),
        days.map(day => h('div', {
          key: day,
          className: 'bt-wk-hd' + (dayKey(day) === todayStart ? ' today' : ''),
        }, `周${t('weekDays')[(new Date(day).getDay() + 6) % 7]}`, h('span', null, new Date(day).getDate()))))

      const hours = h('div', { className: 'bt-wk-hours' },
        Array.from({ length: dayCount }, (unused, hour) => h('div', { key: hour, className: 'bt-wk-hour' }, `${pad2(hour)}:00`)))

      const columns = days.map(day => h('div', {
        key: day,
        'data-day': day,
        className: 'bt-wk-day' + (dayKey(day) === todayStart ? ' today' : ''),
        style: { height: `${dayCount * HOUR_H}px` },
      }, blocksOf(day).map(block => {
        const category = categoryOf(block.task.categoryId)
        const top = (block.startMin / 60) * HOUR_H
        const height = Math.max(22, (block.durationMin / 60) * HOUR_H)
        const compact = height < 34
        const startInstant = day + block.startMin * 60000
        const endInstant = startInstant + block.durationMin * 60000
        const label = block.task.endAt === null && block.durationMin === 30
          ? clockMs(startInstant)
          : `${clockMs(startInstant)}–${clockMs(endInstant)}`
        return h('div', {
          key: block.task.id,
          className: 'bt-blk' + (block.task.endAt === null ? ' fixed' : '') + (block.task.status === 'done' ? ' done' : '') + (block.dragging ? ' dragging' : ''),
          style: {
            top: `${top}px`,
            height: `${height}px`,
            borderLeftColor: category.color,
            background: `color-mix(in srgb, ${category.color} 14%, transparent)`,
          },
          title: `${block.task.title}\n${label}`,
          onPointerDown: event => beginDrag(event, block.task, 'move'),
        },
        h('div', { className: 'bt-rh t', onPointerDown: event => beginDrag(event, block.task, 'top') }),
        compact
          ? h('div', { className: 'bt-bt' }, h('span', { className: 'bt-bs', style: { display: 'inline' } }, label + ' '), block.task.title)
          : h('div', null,
            h('div', { className: 'bt-bt' }, block.task.title),
            h('div', { className: 'bt-bs' }, label)),
        h('div', { className: 'bt-rh b', onPointerDown: event => beginDrag(event, block.task, 'bottom') }))
      })))

      return h('div', { className: 'bt-cal', ref: rootRef },
        nav,
        h('div', { style: { position: 'relative' } },
          head,
          lane,
          h('div', { className: 'bt-wk-grid' },
            hours,
            columns),
          showNow
            ? h('div', { className: 'bt-nowline', style: { top: `${86 + (nowMinutes / 60) * HOUR_H}px` } }, h('span', null))
            : null),
        chipDrag === null ? null : h('div', {
          className: 'bt-ghost',
          style: { left: `${chipDrag.x + 12}px`, top: `${chipDrag.y + 8}px`, borderLeftColor: chipDrag.color },
        }, chipDrag.slot === null
          ? chipDrag.title
          : `${chipDrag.title} · ${dayLabel(chipDrag.slot.dayMs, now)} ${clockMs(chipDrag.slot.dayMs + chipDrag.slot.minutes * 60000)}`))
    }

    /**
     * Month grid; a task moves to another day by dragging it there.
     * @param {{ tasks: any[], categoryOf: Function, now: number, onOpen: Function, onChange: Function }} props - props.
     * @returns {any} element.
     */
    function MonthView(props) {
      const { tasks, categoryOf, now, onOpen, onChange } = props
      const [offset, setOffset] = useState(0)
      const [overKey, setOverKey] = useState(null)
      const [ghost, setGhost] = useState(null)

      const base = new Date(now)
      const first = new Date(base.getFullYear(), base.getMonth() + offset, 1)
      const start = dayKey(first.getTime()) - ((first.getDay() + 6) % 7) * DAY_MS
      const todayKey = dayKey(now)
      const rootRef = useRef(null)

      useEffect(() => {
        const root = rootRef.current
        const scroller = root && root.closest('.bt-scroll')
        if (!scroller) return
        const cell = root.querySelector(`[data-cell="${todayKey}"]`)
        if (cell === null) {
          scroller.scrollTop = 0
          return
        }
        const cellRect = cell.getBoundingClientRect()
        const scrollRect = scroller.getBoundingClientRect()
        scroller.scrollTop += cellRect.top - scrollRect.top - (scroller.clientHeight - cellRect.height) / 2
      }, [offset])
      const cells = []
      for (let index = 0; index < 42; index += 1) cells.push(start + index * DAY_MS)

      const beginDrag = (event, task) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        let moved = false
        const baseDay = taskDayKey(task)

        const onMove = moveEvent => {
          if (!moved && Math.abs(moveEvent.clientY - startY) < 5 && Math.abs(moveEvent.clientX - startX) < 5) return
          moved = true
          setGhost({ title: task.title, x: moveEvent.clientX, y: moveEvent.clientY, color: categoryOf(task.categoryId).color })
          const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
          const cell = under && under.closest ? under.closest('[data-cell]') : null
          setOverKey(cell === null ? null : Number(cell.getAttribute('data-cell')))
        }

        const onUp = upEvent => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          setGhost(null)
          setOverKey(null)
          if (!moved) {
            onOpen(task.id)
            return
          }
          const under = document.elementFromPoint(upEvent.clientX, upEvent.clientY)
          const cell = under && under.closest ? under.closest('[data-cell]') : null
          if (cell === null) return
          const target = dayKey(Number(cell.getAttribute('data-cell')))
          if (target === baseDay) return
          const shift = target - baseDay
          if (!hasTime(task)) {
            onChange(task.id, { day: dayString(taskStartMs(task) + shift) })
            return
          }
          const startMs = Date.parse(task.startAt)
          const endMs = task.endAt ? Date.parse(task.endAt) : null
          onChange(task.id, {
            startAt: new Date(startMs + shift).toISOString(),
            endAt: endMs === null ? null : new Date(endMs + shift).toISOString(),
          })
        }

        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }

      const tasksOf = dayMs => tasks
        .filter(task => taskDayKey(task) === dayKey(dayMs))
        .sort((a, b) => {
          const doneA = a.status === 'done' ? 1 : 0
          const doneB = b.status === 'done' ? 1 : 0
          if (doneA !== doneB) return doneA - doneB
          return taskStartMs(a) - taskStartMs(b)
        })

      const nav = h('div', { className: 'bt-calbar' },
        h('button', { className: 'bt-btn', onClick: () => setOffset(0) }, t('thisWeek')),
        h('button', { className: 'bt-btn', onClick: () => setOffset(current => current - 1), title: t('prev') }, '‹'),
        h('button', { className: 'bt-btn', onClick: () => setOffset(current => current + 1), title: t('next') }, '›'),
        h('span', { className: 'bt-caltitle' }, `${first.getFullYear()}年${first.getMonth() + 1}月`))

      return h('div', { className: 'bt-cal', ref: rootRef },
        nav,
        h('div', { className: 'bt-mo-head' }, t('weekDays').map((label, index) => h('div', { key: index }, `周${label}`))),
        h('div', { className: 'bt-mo-grid' }, cells.map(day => {
          const inMonth = new Date(day).getMonth() === first.getMonth()
          const isToday = day === todayKey
          const list = tasksOf(day)
          return h('div', {
            key: day,
            'data-cell': day,
            className: 'bt-mo-cell' + (inMonth ? '' : ' dim') + (isToday ? ' today' : '') + (overKey === day ? ' over' : ''),
          },
          h('div', { className: 'bt-mo-dn' }, new Date(day).getDate() === 1 ? `${new Date(day).getMonth() + 1}月1日` : new Date(day).getDate()),
          h('div', { className: 'bt-mo-list' }, list.map(task => h('div', {
            key: task.id,
            className: 'bt-mo-item' + (task.status === 'done' ? ' done' : ''),
            style: (() => {
              const color = categoryOf(task.categoryId).color
              return { borderLeftColor: color, background: `color-mix(in srgb, ${color} 16%, transparent)` }
            })(),
            title: `${hasTime(task) ? `${formatClock(task.startAt)} ` : ''}${task.title}`,
            onPointerDown: event => beginDrag(event, task),
          }, h('span', null, task.title)))))
        })),
        ghost === null ? null : h('div', {
          className: 'bt-ghost',
          style: { left: `${ghost.x + 12}px`, top: `${ghost.y + 10}px`, borderLeftColor: ghost.color },
        }, ghost.title))
    }

    /**
     * The board page.
     * @returns {any} element.
     */
    function Board() {
      const snapshot = useSyncStore(board.subscribe, board.getSnapshot, board.getSnapshot)
      const [now, setNow] = useState(() => Date.now())
      const [view, setView] = useState(() => {
        const stored = readLocal(STORE_VIEW, null)
        if (stored !== null && typeof stored === 'object' && typeof stored.status === 'string' && typeof stored.range === 'string') return stored
        return { status: 'open', range: 'all' }
      })
      const [sort, setSort] = useState(() => readLocal(STORE_SORT, 'start-asc'))
      const [viewMode, setViewMode] = useState(() => readLocal(STORE_MODE, 'list'))
      const [selectedId, setSelectedId] = useState(null)
      const [columnOrder, setColumnOrder] = useState(() => {
        const stored = readLocal(STORE_ORDER, null)
        const base = Array.isArray(stored) ? stored.filter(key => NON_FIXED_COLUMNS.includes(key)) : []
        for (const key of NON_FIXED_COLUMNS) if (!base.includes(key)) base.push(key)
        return base
      })
      const [columnHidden, setColumnHidden] = useState(() => {
        const stored = readLocal(STORE_HIDDEN, null)
        if (Array.isArray(stored)) return stored.filter(key => NON_FIXED_COLUMNS.includes(key))
        const legacy = readLocal(STORE_COLUMNS, null)
        if (Array.isArray(legacy) && legacy.length > 0) return NON_FIXED_COLUMNS.filter(key => !legacy.includes(key))
        return DEFAULT_HIDDEN
      })
      const [columnDrag, setColumnDrag] = useState(null)
      const [group, setGroup] = useState(() => readLocal(STORE_GROUP, 'none'))
      const [sound, setSound] = useState(() => readLocal(STORE_SOUND, true) !== false)
      const [detailWidth, setDetailWidth] = useState(() => {
        const stored = readLocal(STORE_DETAIL_W, null)
        return typeof stored === 'number' && stored >= 280 && stored <= 640 ? stored : 340
      })
      const [showSummary, setShowSummary] = useState(() => readLocal(STORE_SUMMARY, true) !== false)
      const [popover, setPopover] = useState(null)
      const [dialog, setDialog] = useState(null)
      const [editing, setEditing] = useState(null)
      const [promptDraft, setPromptDraft] = useState(null)
      const [banner, setBanner] = useState(null)
      const [busy, setBusy] = useState(false)

      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 20000)
        return () => clearInterval(timer)
      }, [])

      useEffect(() => { setPromptDraft(null) }, [selectedId])

      useEffect(() => { writeLocal(STORE_VIEW, view) }, [view])
      useEffect(() => { writeLocal(STORE_SORT, sort) }, [sort])
      useEffect(() => { writeLocal(STORE_GROUP, group) }, [group])
      useEffect(() => { writeLocal(STORE_MODE, viewMode) }, [viewMode])

      useEffect(() => {
        if (banner === null) return undefined
        const timer = setTimeout(() => setBanner(null), 6000)
        return () => clearTimeout(timer)
      }, [banner])

      const fail = useCallback(message => { setBanner(message) }, [])

      const operate = useCallback(async operation => {
        setBusy(true)
        try {
          const result = await apiOperate(operation)
          board.merge({
            revision: result.revision,
            tasks: result.tasks,
            categories: result.categories,
            workspaces: result.workspaces,
            loaded: true,
            error: null,
          })
          if (Array.isArray(result.notes) && result.notes.length > 0) setBanner(result.notes.join(' '))
          return result
        } catch (failure) {
          fail(failure instanceof Error ? failure.message : String(failure))
          return null
        } finally {
          setBusy(false)
        }
      }, [fail])

      const tasks = snapshot.tasks
      const categories = snapshot.categories
      const workspaces = snapshot.workspaces
      const categoryOf = useCallback(id => {
        return categories.find(row => row.id === id) || { id: 'uncat', name: t('detailNoCategory'), color: '#6f7a8d' }
      }, [categories])

      const rows = sortRows(tasks.filter(task => passFilter(task, view, now)), sort, now)
      const selected = selectedId === null ? null : tasks.find(task => task.id === selectedId) || null

      const visibleColumns = [
        COLUMN_DEFS[0],
        ...columnOrder
          .filter(key => !columnHidden.includes(key))
          .map(key => COLUMN_DEFS.find(column => column.key === key))
          .filter(Boolean),
      ]

      const openPopover = useCallback((kind, event, taskId) => {
        const rect = event.currentTarget.getBoundingClientRect()
        setPopover({ kind, taskId, anchor: { left: rect.left, top: rect.top, bottom: rect.bottom, right: rect.right } })
      }, [])

      const closePopover = useCallback(() => setPopover(null), [])

      const setColumnVisible = useCallback((key, visible) => {
        setColumnHidden(current => {
          const next = visible ? current.filter(item => item !== key) : [...new Set([...current, key])]
          writeLocal(STORE_HIDDEN, next)
          return next
        })
      }, [])

      const colDragRef = useRef(null)

      const beginColumnDrag = useCallback((event, key) => {
        if (event.button !== 0 || key === 'task') return
        event.preventDefault()
        const startX = event.clientX
        let moved = false
        const onMove = moveEvent => {
          if (!moved && Math.abs(moveEvent.clientX - startX) < 5) return
          moved = true
          const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
          const head = under && under.closest ? under.closest('[data-col]') : null
          const overKey = head === null ? null : head.getAttribute('data-col')
          colDragRef.current = { key, overKey }
          setColumnDrag({ key, overKey })
        }
        const onUp = () => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          const finished = colDragRef.current
          colDragRef.current = null
          setColumnDrag(null)
          if (moved && finished && finished.overKey && finished.overKey !== finished.key && finished.overKey !== 'task') {
            setColumnOrder(order => {
              const next = order.filter(item => item !== finished.key)
              const index = next.indexOf(finished.overKey)
              next.splice(index < 0 ? next.length : index, 0, finished.key)
              writeLocal(STORE_ORDER, next)
              return next
            })
          }
        }
        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }, [])

      const resizeRef = useRef(null)

      const beginDetailResize = useCallback(event => {
        if (event.button !== 0) return
        event.preventDefault()
        const onMove = moveEvent => {
          const width = Math.max(280, Math.min(640, window.innerWidth - moveEvent.clientX))
          resizeRef.current = width
          setDetailWidth(width)
        }
        const onUp = () => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          if (resizeRef.current !== null) writeLocal(STORE_DETAIL_W, resizeRef.current)
          resizeRef.current = null
        }
        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }, [])

      const toggleSummary = useCallback(value => {
        setShowSummary(value)
        writeLocal(STORE_SUMMARY, value)
      }, [])

      const patchTask = useCallback(async (id, patch) => {
        await operate({ op: 'task.update', id, patch })
      }, [operate])

      const savePrompt = useCallback(async (task, value) => {
        setPromptDraft(null)
        if (value === task.prompt) return
        await operate({ op: 'task.update', id: task.id, patch: { prompt: value } })
      }, [operate])

      const commitTitle = useCallback(async (task, value) => {        setEditing(null)
        const title = value.trim()
        if (title.length === 0 || title === task.title) return
        await operate({ op: 'task.update', id: task.id, patch: { title } })
      }, [operate])

      const setTime = useCallback(async (task, field, value) => {
        closePopover()
        const iso = fromLocalInput(value)
        if (iso === null) return
        await operate({
          op: 'task.update',
          id: task.id,
          patch: field === 'start' ? { startAt: iso } : { endAt: iso },
        })
      }, [closePopover, operate])

      const clearEnd = useCallback(async task => {
        closePopover()
        await operate({ op: 'task.update', id: task.id, patch: { endAt: null } })
      }, [closePopover, operate])

      const setDayOf = useCallback(async (task, value) => {
        closePopover()
        if (!value) return
        await operate({ op: 'task.update', id: task.id, patch: { day: value } })
      }, [closePopover, operate])

      const setStatus = useCallback(async (task, status) => {
        closePopover()
        await operate({ op: 'task.status', id: task.id, status })
      }, [closePopover, operate])

      const setMode = useCallback(async (task, mode) => {
        closePopover()
        await operate({ op: 'task.update', id: task.id, patch: { execMode: mode } })
      }, [closePopover, operate])

      const setCategory = useCallback(async (task, categoryId) => {
        closePopover()
        await operate({ op: 'task.update', id: task.id, patch: { categoryId } })
      }, [closePopover, operate])

      const setWorkspace = useCallback(async (task, workspaceId) => {
        closePopover()
        await operate({ op: 'task.update', id: task.id, patch: { workspaceId } })
      }, [closePopover, operate])

      const cellText = (task, key) => {
        const category = categoryOf(task.categoryId)
        switch (key) {
          case 'category':
            return h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('category', event, task.id),
            }, h('span', { className: 'bt-swatch', style: { background: category.color } }), category.name)
          case 'start':
            return h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('start', event, task.id),
            }, taskWhen(task, now))
          case 'end':
            return h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('end', event, task.id),
            }, task.endAt ? formatWhen(task.endAt, now) : '—')
          case 'status': {
            const late = isOverdue(task, now) && effectiveStatus(task, now) === 'running'
            return h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('status', event, task.id),
            }, statusWord(effectiveStatus(task, now)),
            late ? h('span', { className: 'bt-late' }, ` · ${t('overdueMark')}`) : null)
          }
          case 'mode':
            return h('span', {
              className: 'bt-ed bt-pill ' + task.execMode,
              onClick: event => openPopover('mode', event, task.id),
            }, task.execMode === 'auto' ? t('modeAuto') : t('modeNotify'))
          case 'workspace': {
            const workspace = workspaces.find(row => row.id === task.workspaceId)
            return h('span', {
              className: 'bt-ed',
              title: workspace ? workspace.path : '',
              onClick: event => openPopover('workspace', event, task.id),
            }, workspace ? workspace.title : '—')
          }
          default:
            return null
        }
      }

      const statusWord = value => {
        if (value === 'pending') return t('statusPending')
        if (value === 'running') return t('statusRunning')
        if (value === 'done') return t('statusDone')
        if (value === 'expired') return t('statusExpired')
        return value
      }

      const popoverTask = popover === null ? null : tasks.find(task => task.id === popover.taskId) || null

      const headEl = h('div', { className: 'bt-head' },
        h('h1', null, t('title')),
        h('span', { className: 'bt-count' }, snapshot.loaded ? `${rows.length} / ${tasks.length}` : t('loading')),
        h('span', { className: 'bt-grow' }),
        h('button', { className: 'bt-btn primary', onClick: () => setDialog({ kind: 'create' }) }, t('newTask')))

      const toolbarEl = h('div', { className: 'bt-toolbar' },
        h('div', { className: 'bt-views' },
          [['list', t('viewList')], ['week', t('viewWeek')], ['month', t('viewMonth')]].map(([value, label]) => h('button', {
            key: value,
            className: viewMode === value ? 'on' : '',
            onClick: () => setViewMode(value),
          }, label))),
        h('span', { className: 'bt-vsep' }),
        viewMode === 'list'
          ? h('button', {
            className: 'bt-btn' + (view.status === 'open' ? '' : ' on'),
            onClick: event => openPopover('filterStatus', event),
          }, `${t('filterStatus')} · ${statusFilterWord(view.status)}`)
          : null,
        viewMode === 'list'
          ? h('button', {
            className: 'bt-btn' + (view.range === 'all' ? '' : ' on'),
            onClick: event => openPopover('filterRange', event),
          }, `${t('filterRange')} · ${rangeWord(view.range)}`)
          : null,
        viewMode === 'list'
          ? h('button', {
            className: 'bt-btn' + (sort === 'start-asc' ? '' : ' on'),
            onClick: event => openPopover('sort', event),
          }, `${t('sort')} · ${sortWord(sort)}`)
          : null,
        viewMode === 'list'
          ? h('button', {
            className: 'bt-btn' + (group === 'none' ? '' : ' on'),
            onClick: event => openPopover('group', event),
          }, `${t('group')} · ${groupWord(group)}`)
          : null,
        viewMode === 'list' ? h('span', { className: 'bt-vsep' }) : null,
        viewMode === 'list'
          ? h('button', { className: 'bt-btn', onClick: event => openPopover('columns', event) }, `${t('columns')} ▾`)
          : null,
        h('button', { className: 'bt-btn', onClick: event => openPopover('categories', event) }, `${t('categories')} ▾`),
        h('span', { className: 'bt-grow' }),
        h('button', {
          className: 'bt-btn' + (sound ? ' on' : ''),
          title: t('soundHint'),
          onClick: () => {
            const next = !sound
            setSound(next)
            writeLocal(STORE_SOUND, next)
            if (next) {
              const context = unlockAudio()
              if (context !== null && context.state !== 'running') {
                const resumed = context.resume()
                if (resumed && typeof resumed.then === 'function') {
                  resumed.then(() => playChime()).catch(() => {})
                }
              } else {
                playChime()
              }
            }
          },
        }, sound ? t('soundOn') : t('soundOff')),
        typeof Notification !== 'undefined' && Notification.permission !== 'granted'
          ? h('button', {
            className: 'bt-btn',
            onClick: () => { void Notification.requestPermission().then(permission => { if (permission !== 'granted') fail(t('notifyDenied')) }) },
          }, t('askNotify'))
          : null)

      const groupLabel = key => {
        if (group === 'category') {
          const category = categoryOf(key)
          return h('span', null, h('span', { className: 'bt-swatch', style: { background: category.color } }), category.name)
        }
        return h('span', null, statusWord(key))
      }

      const sections = (() => {
        if (group === 'none') return [{ key: null, rows }]
        const buckets = new Map()
        for (const task of rows) {
          const key = group === 'category' ? task.categoryId : effectiveStatus(task, now)
          if (!buckets.has(key)) buckets.set(key, [])
          buckets.get(key).push(task)
        }
        // Category groups follow the category list order, not the order tasks happen to appear in.
        const order = group === 'category'
          ? [
            ...categories.map(row => row.id).filter(id => buckets.has(id)),
            ...[...buckets.keys()].filter(key => !categories.some(row => row.id === key)),
          ]
          : [...buckets.keys()]
        return order.map(key => ({ key, rows: buckets.get(key) }))
      })()

      const rowNode = (task, index, count) => {
        const status = effectiveStatus(task, now)
        return h('div', {
          key: task.id,
          className: 'bt-row'
            + (task.status === 'done' ? ' done' : '')
            + (selectedId === task.id ? ' sel' : '')
            + (index === 0 ? ' first' : '')
            + (index === count - 1 ? ' last' : ''),
          role: 'button',
          tabIndex: 0,
          'aria-label': task.title,
          onClick: event => {
            if (event.target.closest('.bt-ed')) return
            setSelectedId(task.id)
          },
          onKeyDown: event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              setSelectedId(task.id)
            }
          },
        },
        h('div', { className: 'bt-gutter' },
          h('span', {
            className: 'bt-dot ' + status + (isOverdue(task, now) && status === 'running' ? ' late' : ''),
            title: statusWord(status) + (isOverdue(task, now) && status === 'running' ? ` · ${t('overdueMark')}` : ''),
            onClick: event => openPopover('status', event, task.id),
          })),
        visibleColumns.map(column => {
          if (column.key === 'task') {
            return h('div', { key: 'task', className: 'bt-cell task' },
              editing !== null && editing.id === task.id
                ? h('input', {
                  autoFocus: true,
                  defaultValue: task.title,
                  onClick: event => event.stopPropagation(),
                  onKeyDown: event => {
                    if (event.key === 'Enter') { void commitTitle(task, event.currentTarget.value) }
                    if (event.key === 'Escape') setEditing(null)
                  },
                  onBlur: event => { void commitTitle(task, event.currentTarget.value) },
                })
                : h('span', {
                  className: 'bt-tt',
                  onClick: event => { event.stopPropagation(); setEditing({ id: task.id }) },
                }, task.title),
              showSummary && task.prompt
                ? h('span', { className: 'bt-sub', title: task.prompt }, task.prompt)
                : null,
              (task.repair || []).length > 0 ? h('span', null, h(RepairBadge, { task })) : null)
          }
          return h('div', {
            key: column.key,
            className: 'bt-cell ' + column.flex,
          }, cellText(task, column.key))
        }))
      }

      const listNodes = []
      sections.forEach(section => {
        if (group !== 'none') {
          listNodes.push(h('div', { key: `grp-${section.key}`, className: 'bt-grp' },
            groupLabel(section.key),
            h('span', { className: 'n' }, `${section.rows.length}`)))
        }
        section.rows.forEach((task, index) => {
          listNodes.push(rowNode(task, index, section.rows.length))
        })
      })

      const listBody = snapshot.error !== null
        ? h('div', { className: 'bt-empty' },
          snapshot.error,
          h('div', null, h('button', {
            className: 'bt-btn',
            onClick: () => {
              void apiLoad()
                .then(payload => board.merge({ ...payload, loaded: true, error: null }))
                .catch(failure => board.merge({ error: String(failure.message || failure) }))
            },
          }, t('retry'))))
        : rows.length === 0
          ? h('div', { className: 'bt-empty' },
            snapshot.loaded ? t('empty') : t('loading'),
            snapshot.loaded ? h('div', null, t('emptyHint')) : null)
          : h('div', { className: 'bt-list' },
            h('div', { className: 'bt-headrow' },
              h('div', { className: 'bt-gutter' }),
              visibleColumns.map(column => h('div', {
                key: column.key,
                'data-col': column.key,
                className: 'bt-cell ' + column.flex
                  + (column.fixed ? '' : ' drag')
                  + (columnDrag !== null && columnDrag.key === column.key ? ' dragging' : '')
                  + (columnDrag !== null && columnDrag.overKey === column.key ? ' over' : ''),
                onPointerDown: event => beginColumnDrag(event, column.key),
              }, t(column.label)))),
            listNodes)

      const bodyEl = viewMode === 'list'
        ? h('div', { className: 'bt-inner' }, listBody)
        : viewMode === 'week'
          ? h(WeekView, { tasks, categoryOf, now, onOpen: setSelectedId, onChange: patchTask })
          : h(MonthView, { tasks, categoryOf, now, onOpen: setSelectedId, onChange: patchTask })

      const detailEl = selected === null ? null : h('aside', {
        className: 'bt-detail',
        style: { '--bt-detail-w': `${detailWidth}px` },
      },
      h('div', { className: 'bt-rz', onPointerDown: beginDetailResize, title: t('dragHint') }),
      h('div', { className: 'bt-detail-inner' },
          h('div', { className: 'bt-dhead' },
            editing !== null && editing.id === selected.id
              ? h('input', {
                autoFocus: true,
                className: 'bt-input',
                defaultValue: selected.title,
                style: { height: '28px', flex: 1 },
                onKeyDown: event => {
                  if (event.key === 'Enter') { void commitTitle(selected, event.currentTarget.value) }
                  if (event.key === 'Escape') setEditing(null)
                },
                onBlur: event => { void commitTitle(selected, event.currentTarget.value) },
              })
              : h('h2', {
                className: 'bt-ed-h2',
                title: t('editHint'),
                onClick: () => setEditing({ id: selected.id }),
              }, selected.title),
            h('button', { className: 'bt-x', onClick: () => setSelectedId(null), title: t('close') }, '✕')),
          h('div', { className: 'bt-state' },
            h('span', { className: 'bt-dot ' + effectiveStatus(selected, now) + (isOverdue(selected, now) && selected.status === 'running' ? ' late' : '') }),
            statusWord(effectiveStatus(selected, now)),
            effectiveStatus(selected, now) === 'expired' ? h('span', { className: 'bt-hint' }, '· ' + t('expiredHint')) : null,
            isOverdue(selected, now) && selected.status === 'running' ? h('span', { className: 'bt-late' }, '· ' + t('overdueMark')) : null,
            (selected.repair || []).length > 0 ? h(RepairBadge, { task: selected }) : null),
          h('div', { className: 'bt-hint' }, t('detailContent')),
          h('textarea', {
            className: 'bt-input bt-prompt-edit',
            value: promptDraft === null ? selected.prompt : promptDraft,
            placeholder: t('detailNone'),
            onChange: event => setPromptDraft(event.target.value),
            onBlur: event => { void savePrompt(selected, event.target.value) },
            onKeyDown: event => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') event.currentTarget.blur()
            },
          }),
          h('dl', { className: 'bt-kv' },
            h('dt', null, t('detailStart')),
            h('dd', null, h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('start', event, selected.id),
            }, taskWhen(selected, now))),
            h('dt', null, t('detailEnd')),
            h('dd', null, h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('end', event, selected.id),
            }, selected.endAt ? formatWhen(selected.endAt, now) : t('detailUnset'))),
            h('dt', null, t('detailCategory')),
            h('dd', null, h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('category', event, selected.id),
            }, h('span', { className: 'bt-swatch', style: { background: categoryOf(selected.categoryId).color } }), categoryOf(selected.categoryId).name)),
            h('dt', null, t('detailWorkspace')),
            h('dd', null, h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('workspace', event, selected.id),
            }, (() => {
              const workspace = workspaces.find(row => row.id === selected.workspaceId)
              if (workspace !== undefined) return workspace.title
              return selected.execMode === 'auto' ? `${t('detailNoWorkspace')} · ${t('autoNoWorkspace')}` : t('detailNoWorkspace')
            })())),
            h('dt', null, t('detailMode')),
            h('dd', null, h('span', {
              className: 'bt-ed',
              onClick: event => openPopover('mode', event, selected.id),
            }, selected.execMode === 'auto' ? t('modeAuto') : t('modeNotify')))),
          h('div', { className: 'bt-actions' },
            selected.status === 'done'
              ? null
              : h('button', {
                className: 'bt-btn',
                disabled: busy || selected.status === 'running',
                onClick: () => { void operate({ op: 'task.status', id: selected.id, status: 'running' }) },
              }, t('start')),
            selected.status === 'done'
              ? null
              : h('button', {
                className: 'bt-btn',
                disabled: busy,
                onClick: () => { void operate({ op: 'task.status', id: selected.id, status: 'done' }) },
              }, t('done')),
            h('button', {
              className: 'bt-btn danger',
              onClick: () => setDialog({ kind: 'delete', task: selected }),
            }, t('delete')))))

      return h('div', { className: 'bt-page' },
        h('div', { className: 'bt-main' },
          h('div', { className: 'bt-col' },
            h('div', { className: 'bt-top' }, headEl, toolbarEl),
            h('div', { className: 'bt-scroll' }, bodyEl)),
          detailEl),
        popover === null ? null : h(Popover, {
          anchor: popover.anchor,
          onClose: closePopover,
          width: popover.kind === 'categories' ? 320
            : popover.kind === 'workspace' ? 280
              : popover.kind === 'start' || popover.kind === 'end' ? 260
                : undefined,
        }, popoverBody()),
        banner === null ? null : h('div', { className: 'bt-banner', role: 'status' }, banner),
        dialog === null || dialog.kind !== 'create' ? null : h(CreateDialog, {
          categories,
          workspaces,
          onClose: () => setDialog(null),
          onCreated: notes => { if (notes.length > 0) setBanner(notes.join(' ')) },
        }),
        dialog === null || dialog.kind !== 'delete' ? null : h(Dialog, {
          title: t('deleteTitle'),
          onClose: () => setDialog(null),
          actions: [
            h('button', { key: 'c', className: 'bt-btn', onClick: () => setDialog(null) }, t('cancel')),
            h('button', {
              key: 'd',
              className: 'bt-btn danger',
              disabled: busy,
              onClick: () => {
                const task = dialog.task
                setDialog(null)
                setSelectedId(null)
                void operate({ op: 'task.delete', id: task.id })
              },
            }, t('delete')),
          ],
        }, h('div', { style: { fontSize: '12.5px', color: 'var(--dsw-alias-label-secondary)', lineHeight: 1.7 } },
          dialog.task.title,
          h('div', { style: { marginTop: '6px' } }, t('deleteBody')))))

        /**
         * Content of the currently open popover.
         * @returns {any} element.
         */
        function popoverBody() {
          if (popover.kind === 'filterStatus') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('filterStatus')),
              ...[['open', t('statusOpen')], ['pending', t('statusPending')], ['running', t('statusRunning')], ['expired', t('statusExpired')], ['done', t('statusDone')], ['all', t('statusAll')]]
                .map(([value, label]) => h('div', {
                  key: value,
                  className: 'bt-pop-i' + (view.status === value ? ' on' : ''),
                  onClick: () => { setView(current => ({ ...current, status: value })); closePopover() },
                }, label, view.status === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'filterRange') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('filterRange')),
              ...[['all', t('rangeAll')], ['today', t('rangeToday')], ['tomorrow', t('rangeTomorrow')], ['week', t('rangeWeek')], ['month', t('rangeMonth')], ['next7', t('rangeNext7')], ['past7', t('rangePast7')], ['overdue', t('rangeOverdue')]]
                .map(([value, label]) => h('div', {
                  key: value,
                  className: 'bt-pop-i' + (view.range === value ? ' on' : ''),
                  onClick: () => { setView(current => ({ ...current, range: value })); closePopover() },
                }, label, view.range === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'sort') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('sort')),
              ...[['start-asc', t('sortStartAsc')], ['start-desc', t('sortStartDesc')], ['status', t('sortStatus')]]
                .map(([value, label]) => h('div', {
                  key: value,
                  className: 'bt-pop-i' + (sort === value ? ' on' : ''),
                  onClick: () => { setSort(value); closePopover() },
                }, label, sort === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'columns') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('columns')),
              ...columnOrder.map(key => {
                const column = COLUMN_DEFS.find(entry => entry.key === key)
                return h('label', { key, className: 'bt-pop-check' },
                  h('input', {
                    type: 'checkbox',
                    checked: !columnHidden.includes(key),
                    onChange: event => setColumnVisible(key, event.target.checked),
                  }),
                  t(column.label))
              }),
              h('div', { key: 'h2', className: 'bt-pop-h' }, t('colTask')),
              h('label', { key: 'summary', className: 'bt-pop-check' },
                h('input', { type: 'checkbox', checked: showSummary, onChange: event => toggleSummary(event.target.checked) }),
                t('showSummary')),
            ]
          }
          if (popover.kind === 'group') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('group')),
              ...[['none', t('groupNone')], ['category', t('groupCategory')], ['status', t('groupStatus')]]
                .map(([value, label]) => h('div', {
                  key: value,
                  className: 'bt-pop-i' + (group === value ? ' on' : ''),
                  onClick: () => { setGroup(value); closePopover() },
                }, label, group === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'categories') {
            return h(CategoryPanel, { categories, closePopover, fail })
          }
          const task = popoverTask
          if (task === null) return null
          if (popover.kind === 'category') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('detailCategory')),
              ...categories.map(category => h('div', {
                key: category.id,
                className: 'bt-pop-i' + (task.categoryId === category.id ? ' on' : ''),
                onClick: () => { void setCategory(task, category.id) },
              },
              h('span', { className: 'bt-swatch', style: { background: category.color } }),
              category.name,
              task.categoryId === category.id ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'status') {
            if (task.status === 'done') {
              return [
                h('div', { key: 'h', className: 'bt-pop-h' }, t('filterStatus')),
                h('div', { key: 'done', className: 'bt-pop-i on' }, t('statusDone'), h('span', { className: 'ck' }, '✓')),
                h('div', { key: 'hint', className: 'bt-pop-h' }, t('doneLocked')),
              ]
            }
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('filterStatus')),
              ...['pending', 'running', 'done'].map(value => h('div', {
                key: value,
                className: 'bt-pop-i' + (task.status === value ? ' on' : ''),
                onClick: () => { void setStatus(task, value) },
              }, statusWord(value), task.status === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'mode') {
            return [
              h('div', { key: 'h', className: 'bt-pop-h' }, t('detailMode')),
              ...[['notify', t('modeNotify')], ['auto', t('modeAuto')]].map(([value, label]) => h('div', {
                key: value,
                className: 'bt-pop-i' + (task.execMode === value ? ' on' : ''),
                onClick: () => { void setMode(task, value) },
              }, label, task.execMode === value ? h('span', { className: 'ck' }, '✓') : null)),
            ]
          }
          if (popover.kind === 'workspace') {
            return h(WorkspacePicker, {
              workspaces,
              current: task.workspaceId,
              onPick: value => { void setWorkspace(task, value) },
              onClose: closePopover,
            })
          }
          if (popover.kind === 'start' || popover.kind === 'end') {
            const isEnd = popover.kind === 'end'
            return h(TimeEditor, {
              initial: isEnd
                ? toLocalInput(task.endAt || task.startAt)
                : (hasTime(task) ? toLocalInput(task.startAt) : `${task.day}T09:00`),
              initialDay: hasTime(task) ? dayString(taskStartMs(task)) : task.day,
              dayOnly: !isEnd && !hasTime(task),
              isEnd,
              onCommit: value => { void setTime(task, isEnd ? 'end' : 'start', value) },
              onDay: isEnd ? null : value => { void setDayOf(task, value) },
              onClear: isEnd ? () => { void clearEnd(task) } : null,
              onClose: closePopover,
            })
          }
          return null
        }
    }

    /**
     * Category management panel.
     * @param {{ categories: any[], closePopover: () => void, fail: (message: string) => void }} props - props.
     * @returns {any} element.
     */
    function CategoryPanel(props) {
      const [newColor] = useState('#4d6bfe')
      const [drag, setDrag] = useState(null)

      const commit = result => {
        board.merge({ revision: result.revision, tasks: result.tasks, categories: result.categories })
      }

      /**
       * Drag a category by its handle onto another row; release reorders the list.
       * @param {PointerEvent} event - pointerdown on the handle.
       * @param {string} draggedId - category being moved.
       * @returns {void}
       */
      const beginDrag = (event, draggedId) => {
        event.preventDefault()
        event.stopPropagation()
        const startY = event.clientY
        let moved = false
        let overId = draggedId
        const onMove = moveEvent => {
          if (!moved && Math.abs(moveEvent.clientY - startY) < 4) return
          moved = true
          const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
          const row = under && under.closest ? under.closest('[data-cat]') : null
          if (row !== null) overId = row.getAttribute('data-cat')
          setDrag({ id: draggedId, overId })
        }
        const onUp = () => {
          document.removeEventListener('pointermove', onMove, true)
          document.removeEventListener('pointerup', onUp, true)
          setDrag(null)
          if (!moved || overId === draggedId) return
          const ids = props.categories.map(row => row.id)
          const from = ids.indexOf(draggedId)
          const to = ids.indexOf(overId)
          if (from < 0 || to < 0) return
          ids.splice(from, 1)
          ids.splice(to, 0, draggedId)
          apiOperate({ op: 'category.reorder', ids }).then(commit).catch(failure => props.fail(failure.message || String(failure)))
        }
        document.addEventListener('pointermove', onMove, true)
        document.addEventListener('pointerup', onUp, true)
      }

      return [
        h('div', { key: 'h', className: 'bt-pop-h' }, t('categories')),
        ...props.categories.map(category => h('div', {
          key: category.id,
          'data-cat': category.id,
          className: 'bt-catrow'
            + (drag !== null && drag.id === category.id ? ' dragging' : '')
            + (drag !== null && drag.overId === category.id && drag.id !== category.id ? ' over' : ''),
        },
          h('span', {
            className: 'bt-catdrag',
            title: t('dragCategory'),
            onPointerDown: event => beginDrag(event, category.id),
          }, '≡'),
          h('input', {
            type: 'color',
            value: category.color,
            disabled: category.reserved === true,
            onChange: event => {
              apiOperate({ op: 'category.update', id: category.id, color: event.target.value })
                .then(result => board.merge({ revision: result.revision, tasks: result.tasks, categories: result.categories }))
                .catch(failure => props.fail(failure.message || String(failure)))
            },
          }),
          h('input', {
            type: 'text',
            defaultValue: category.name,
            disabled: category.reserved === true,
            onBlur: event => {
              const name = event.target.value.trim()
              if (name.length === 0 || name === category.name) return
              apiOperate({ op: 'category.update', id: category.id, name })
                .then(result => board.merge({ revision: result.revision, tasks: result.tasks, categories: result.categories }))
                .catch(failure => props.fail(failure.message || String(failure)))
            },
          }),
          category.reserved === true
            ? h('span', { className: 'bt-hint', style: { margin: 0 } }, t('reserved'))
            : h('button', {
              className: 'bt-del',
              title: t('delete'),
              onClick: () => {
                apiOperate({ op: 'category.delete', id: category.id })
                  .then(result => board.merge({ revision: result.revision, tasks: result.tasks, categories: result.categories }))
                  .catch(failure => props.fail(failure.message || String(failure)))
              },
            }, '✕'))),
        h('div', {
          key: 'add',
          className: 'bt-pop-i',
          onClick: () => {
            apiOperate({ op: 'category.create', name: '新分类', color: newColor })
              .then(result => board.merge({ revision: result.revision, tasks: result.tasks, categories: result.categories }))
              .catch(failure => props.fail(failure.message || String(failure)))
          },
        }, t('addCategory')),
      ]
    }

    /**
     * Date-time editor popover for one field.
     * @param {{ initial: string, isEnd: boolean, onCommit: (value: string) => void, onClear: (() => void) | null, onClose: () => void }} props - props.
     * @returns {any} element.
     */
    function TimeEditor(props) {
      const [value, setValue] = useState(props.initial)
      const [dayOnly, setDayOnly] = useState(props.dayOnly === true)
      const [dayValue, setDayValue] = useState(props.initialDay)
      return [
        h('div', { key: 'h', className: 'bt-pop-h' }, props.isEnd ? t('detailEnd') : t('detailStart')),
        h('div', { key: 'f', className: 'bt-pop-fields' },
          dayOnly && !props.isEnd
            ? h('input', {
              className: 'bt-input',
              type: 'date',
              value: dayValue,
              autoFocus: true,
              onChange: event => setDayValue(event.target.value),
              onKeyDown: event => { if (event.key === 'Enter') props.onDay(dayValue) },
            })
            : h('input', {
              className: 'bt-input',
              type: 'datetime-local',
              value,
              autoFocus: true,
              onChange: event => setValue(event.target.value),
              onKeyDown: event => { if (event.key === 'Enter') props.onCommit(value) },
            }),
          props.isEnd
            ? null
            : h('label', { className: 'bt-pop-check', style: { padding: '2px 0' } },
              h('input', { type: 'checkbox', checked: dayOnly, onChange: event => setDayOnly(event.target.checked) }),
              t('dayOnlyLabel')),
          h('div', { className: 'bt-pop-row' },
            h('button', {
              className: 'bt-btn primary',
              onClick: () => { if (dayOnly && !props.isEnd) props.onDay(dayValue); else props.onCommit(value) },
            }, t('confirm')),
            props.onClear === null ? null : h('button', { className: 'bt-btn', onClick: props.onClear }, t('clear')))),
      ]
    }

    /**
     * Sidebar entry icon.
     * @param {{ size?: number, active?: boolean }} props - slot props.
     * @returns {any} element.
     */
    function SidebarIcon(props) {
      const size = props.size || 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      },
      h('rect', { x: 2.2, y: 2.2, width: 11.6, height: 11.6, rx: 3, stroke: 'currentColor', strokeWidth: 1.3 }),
      h('path', { d: 'M5.2 6.4h5.6M5.2 9h3.4', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }))
    }

    /**
     * Root overlay showing start-time reminders while the page is open.
     * @returns {any} element or null.
     */
    function ReminderLayer() {
      const items = useSyncStore(reminderBus.subscribe, reminderBus.getSnapshot, reminderBus.getSnapshot)
      const current = items.length === 0 ? null : items[0]
      useEffect(() => {
        if (current === null) return undefined
        const timer = setTimeout(() => reminderBus.dismiss(current.key), 30000)
        return () => clearTimeout(timer)
      }, [current === null ? '' : current.key])
      if (current === null) return null
      const item = current
      return h('div', { className: 'bt-reminder', role: 'status' },
        h('div', { className: 'bt-r1' }, `${t('reminderTitle')} · ${item.title}`),
        h('div', { className: 'bt-r2' }, `${formatWhen(item.startAt, Date.now())}${item.endAt ? `–${formatClock(item.endAt)}` : ''}`),
        h('div', { className: 'bt-acts' },
          h('button', { className: 'main', onClick: () => { reminderBus.dismiss(item.key); openBoard() } }, t('reminderGo')),
          h('button', { onClick: () => reminderBus.dismiss(item.key) }, t('reminderOk'))))
    }

    /** Set by apply() so the overlay can switch the main panel. */
    let openBoard = () => {}
    /** @type {AudioContext | null} */
    let audioContext = null

    /**
     * Create/resume the audio context. Browsers only let audio start after a
     * user gesture, so this is called from pointer/key handlers.
     * @returns {AudioContext | null} the context, if audio is available.
     */
    function unlockAudio() {
      try {
        if (audioContext === null) {
          const Ctor = window.AudioContext || window.webkitAudioContext
          if (typeof Ctor !== 'function') return null
          audioContext = new Ctor()
        }
        if (audioContext.state === 'suspended') {
          const resumed = audioContext.resume()
          if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {})
        }
        return audioContext
      } catch {
        return null
      }
    }

    /**
     * A short two-note chime, synthesized so no asset is needed.
     * Silent unless the user enabled sound and a gesture has unlocked audio.
     * @returns {void}
     */
    function playChime() {
      try {
        if (readLocal(STORE_SOUND, true) !== true) return
        const context = audioContext
        if (context === null || context.state !== 'running') return
        const origin = context.currentTime
        for (const [frequency, offset] of [[880, 0], [1318.5, 0.14]]) {
          const oscillator = context.createOscillator()
          const gain = context.createGain()
          oscillator.type = 'sine'
          oscillator.frequency.value = frequency
          gain.gain.setValueAtTime(0.0001, origin + offset)
          gain.gain.exponentialRampToValueAtTime(0.2, origin + offset + 0.015)
          gain.gain.exponentialRampToValueAtTime(0.0001, origin + offset + 0.32)
          oscillator.connect(gain)
          gain.connect(context.destination)
          oscillator.start(origin + offset)
          oscillator.stop(origin + offset + 0.34)
        }
      } catch { /* sound is optional */ }
    }

    /**
     * Notice one task with the browser, when the page allowed it.
     * @param {Record<string, any>} task - the task.
     */
    function systemNotify(task) {
      try {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
        const when = formatClock(task.startAt)
        const note = new Notification(`${t('reminderTitle')} · ${task.title}`, {
          body: `${when}${task.endAt ? `–${formatClock(task.endAt)}` : ''}`,
          tag: `baton-${task.id}`,
        })
        note.onclick = () => {
          try { window.focus() } catch { /* ignore */ }
          openBoard()
          note.close()
        }
      } catch { /* notifications are optional */ }
    }

    /* ------------------------------------------------------------------ apply */

    return {
      inject: ['slots'],

      /**
       * Register the panel, its sidebar entry, the reminder overlay, and the
       * poller that feeds all three.
       * @param {any} ctx - client plugin context.
       * @returns {void}
       */
      apply(ctx) {
        openBoard = () => {
          try {
            const layout = ctx.get('layout')
            if (typeof layout?.selectPanel === 'function') layout.selectPanel(PANEL_ID)
          } catch { /* the panel may not be registered yet */ }
        }

        // Browsers only start audio after a gesture: try to unlock on any click/key.
        ctx.effect(() => {
          const unlock = () => { unlockAudio() }
          document.addEventListener('pointerdown', unlock, true)
          document.addEventListener('keydown', unlock, true)
          return () => {
            document.removeEventListener('pointerdown', unlock, true)
            document.removeEventListener('keydown', unlock, true)
          }
        }, 'baton: audio unlock')

        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-plugin', 'dsh-baton')
          style.textContent = CSS
          document.head.append(style)
          return () => { style.remove() }
        }, 'baton: styles')

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, Board))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => t('panel'),
        }, SidebarIcon))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'baton-reminder',
        }, ReminderLayer))

        ctx.effect(() => {
          let stopped = false
          let timer = null
          const notified = new Set()

          const tick = async () => {
            if (stopped) return
            try {
              const payload = await apiLoad()
              const current = board.getSnapshot()
              const changed = payload.revision !== current.revision
                || payload.tasks.length !== current.tasks.length
                || current.error !== null
                || !current.loaded
              if (changed) {
                board.merge({
                  loaded: true,
                  error: null,
                  revision: payload.revision,
                  tasks: payload.tasks,
                  categories: payload.categories,
                  workspaces: payload.workspaces,
                  hasSchedule: payload.hasSchedule !== false,
                })
              }
              raiseReminders(payload.tasks, notified)
              reminderBus.prune(new Set(payload.tasks
                .filter(task => task.status === 'pending' && task.execMode === 'notify')
                .map(task => `${task.id}:${task.startAt}`)))
            } catch (failure) {
              const current = board.getSnapshot()
              if (current.error === null) board.merge({ error: failure instanceof Error ? failure.message : String(failure) })
            }
            if (stopped) return
            timer = setTimeout(() => { void tick() }, document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS)
          }

          void tick()
          return () => {
            stopped = true
            if (timer !== null) clearTimeout(timer)
          }
        }, 'baton: poll')
      },
    }

    /**
     * Push a reminder for every reminder-mode task that just started.
     * @param {Record<string, any>[]} tasks - all tasks.
     * @param {Set<string>} notified - keys already raised in this page life.
     */
    function raiseReminders(tasks, notified) {
      const now = Date.now()
      for (const task of tasks) {
        if (task.execMode !== 'notify') continue
        if (task.status !== 'pending') continue
        const start = asDate(task.startAt).getTime()
        if (Number.isNaN(start)) continue
        if (start > now || now - start > REMINDER_WINDOW_MS) continue
        const key = `${task.id}:${task.startAt}`
        if (notified.has(key)) continue
        try {
          if (window.localStorage.getItem(`baton.notified.${key}`) === '1') { notified.add(key); continue }
          window.localStorage.setItem(`baton.notified.${key}`, '1')
        } catch { /* storage may be unavailable; the in-memory set still guards */ }
        notified.add(key)
        reminderBus.push({ id: task.id, title: task.title, startAt: task.startAt, endAt: task.endAt })
        playChime()
        systemNotify(task)
      }
    }
  },
})
