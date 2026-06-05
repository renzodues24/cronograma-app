"use client";

import { Fragment, Suspense, useEffect, useMemo, useState } from "react"
import { CalendarDays, ChevronLeft, GitBranch, Layers3, Loader2 } from "lucide-react"
import { useSearchParams } from "next/navigation"

import { useProjects } from "@/lib/hooks/useProjects"
import { usePriorities, useUsers } from "@/lib/hooks/useCatalogs"
import { useRestrictions } from "@/lib/hooks/useHierarchy"
import { api } from "@/lib/api"
import { type ScheduleTaskItem, useProjectSchedule } from "@/lib/hooks/useTasks"

const DAY_MS = 24 * 60 * 60 * 1000
const MONTH_SHORT = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"]
const CUTOFF_PRESETS = [1, 15, 26]
const DEFAULT_CUTOFF_DAY = 26
const MIN_CUTOFF_DAY = 1
const MAX_CUTOFF_DAY = 28
const DEFAULT_PROGRESSIVE_STEP = 500
const MIN_PROGRESSIVE_STEP = 50
const MAX_PROGRESSIVE_STEP = 5000
const PROGRESSIVE_STEP_PRESETS = [100, 250, 500, 1000]
const TASK_ROW_MIN_HEIGHT_CLASS = "min-h-[118px]"
const BAR_HEIGHT_PX = 32
const MIN_VERTICAL_FRONT_LABEL_HEIGHT_PX = 104

type MainMode = "schedule" | "path"

type GeneralTaskRow = {
  key: string
  frontId: string
  frontCode: string
  frontName: string
  taskName: string
  start: Date
  end: Date
  color: string
}

type SpecificTaskRow = {
  key: string
  taskId: string
  taskCode: string
  frontId: string
  frontCode: string
  frontName: string
  sectorId: string
  sectorName: string
  taskName: string
  start: Date
  end: Date
  color: string
  startProgressive: string
  endProgressive: string
}

type TimelinePeriod = {
  key: string
  label: string
  start: Date
  end: Date
}

type PathRow = {
  key: string
  taskCode: string
  taskName: string
  statusLabel: string
  startDate: Date
  endDate: Date
  startDay: number
  endDay: number
  startX: number
  endX: number
  color: string
}

type SelectedSpecificTask = {
  taskId: string
  taskName: string
  frontName: string
  sectorName: string
}

type RestrictionMemberLite = {
  id: string
  restriction_id: string
  user_id: string
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null
  const [year, month, day] = value.split("-").map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("es-PE", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
  }).format(value)
}

function formatOptionalDate(value?: string | null) {
  const parsed = parseDate(value)
  if (!parsed) return "-"
  return formatDate(parsed)
}

function getPriorityBadgeClass(priority: string) {
  const value = priority.toLowerCase()
  if (value.includes("crit")) return "bg-rose-100 text-rose-700 border-rose-200"
  if (value.includes("alt")) return "bg-amber-100 text-amber-700 border-amber-200"
  if (value.includes("med")) return "bg-sky-100 text-sky-700 border-sky-200"
  if (value.includes("baj")) return "bg-emerald-100 text-emerald-700 border-emerald-200"
  return "bg-slate-100 text-slate-700 border-slate-200"
}

function toUtcDayNumber(date: Date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS)
}

function fromUtcDayNumber(day: number) {
  return new Date(day * DAY_MS)
}

function formatDayNumber(day: number) {
  const date = fromUtcDayNumber(day)
  const dd = String(date.getUTCDate()).padStart(2, "0")
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0")
  const yy = String(date.getUTCFullYear()).slice(-2)
  return `${dd}/${mm}/${yy}`
}

function normalizeCutoffDay(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_CUTOFF_DAY
  return Math.min(MAX_CUTOFF_DAY, Math.max(MIN_CUTOFF_DAY, Math.round(value)))
}

function buildPeriods(year: number, cutoffDay: number): TimelinePeriod[] {
  const safeCutoffDay = normalizeCutoffDay(cutoffDay)
  const periods: TimelinePeriod[] = []
  for (let month = 0; month < 12; month += 1) {
    const start = new Date(year, month, safeCutoffDay)
    const end = new Date(year, month + 1, safeCutoffDay - 1)
    periods.push({
      key: `${year}-${month}`,
      label: `${MONTH_SHORT[month]}-${String(safeCutoffDay).padStart(2, "0")}`,
      start,
      end,
    })
  }
  return periods
}

function dateToTimelinePercent(date: Date, periods: TimelinePeriod[], inclusiveEnd = false) {
  if (!periods.length) return 0

  const probeDay = toUtcDayNumber(date) + (inclusiveEnd ? 1 : 0)
  const firstStart = toUtcDayNumber(periods[0].start)
  const lastEnd = toUtcDayNumber(periods[periods.length - 1].end)

  if (probeDay <= firstStart) return 0
  if (probeDay >= lastEnd + 1) return 100

  for (let i = 0; i < periods.length; i += 1) {
    const periodStart = toUtcDayNumber(periods[i].start)
    const periodEnd = toUtcDayNumber(periods[i].end)
    const periodLength = Math.max(periodEnd - periodStart + 1, 1)

    if (probeDay >= periodStart && probeDay <= periodEnd + 1) {
      const offset = clampNumber(probeDay - periodStart, 0, periodLength)
      const periodProgress = offset / periodLength
      return ((i + periodProgress) / periods.length) * 100
    }
  }

  return 100
}

function barLayout(taskStart: Date, taskEnd: Date, periods: TimelinePeriod[]) {
  if (!periods.length) return null

  const firstStart = periods[0].start
  const lastEnd = periods[periods.length - 1].end
  if (taskEnd.getTime() < firstStart.getTime() || taskStart.getTime() > lastEnd.getTime()) {
    return null
  }

  const safeStart = taskStart.getTime() < firstStart.getTime() ? firstStart : taskStart
  const safeEnd = taskEnd.getTime() > lastEnd.getTime() ? lastEnd : taskEnd

  const leftPct = dateToTimelinePercent(safeStart, periods, false)
  const rightPct = dateToTimelinePercent(safeEnd, periods, true)

  return {
    leftPct,
    widthPct: Math.max(rightPct - leftPct, 1.2),
  }
}

function parseProgressive(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return Number.NaN
  const normalized = trimmed.replace(/\s+/g, "")
  const plusMatch = normalized.match(/^(\d+)\+(\d+)$/)
  if (plusMatch) {
    return Number(plusMatch[1]) * 1000 + Number(plusMatch[2])
  }
  const numeric = Number(normalized.replace("+", ""))
  return Number.isFinite(numeric) ? numeric : Number.NaN
}

function formatProgressive(value: number) {
  const safe = Math.max(0, Math.round(value))
  const km = Math.floor(safe / 1000)
  const meters = String(safe % 1000).padStart(3, "0")
  return `${km}+${meters}`
}

function taskBarColor(color: string) {
  return color || "#0f4da8"
}

function floorToStep(value: number, step: number) {
  return Math.floor(value / step) * step
}

function ceilToStep(value: number, step: number) {
  return Math.ceil(value / step) * step
}

function sanitizeProgressiveStep(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_PROGRESSIVE_STEP
  const rounded = Math.round(value)
  return Math.min(MAX_PROGRESSIVE_STEP, Math.max(MIN_PROGRESSIVE_STEP, rounded))
}

function resolveDayTickStep(dayRange: number) {
  if (dayRange <= 12) return 1
  if (dayRange <= 24) return 2
  if (dayRange <= 45) return 5
  return Math.max(7, Math.ceil(dayRange / 8))
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value))
}

function compactLabel(value: string, maxChars = 42) {
  if (value.length <= maxChars) return value
  return `${value.slice(0, maxChars - 1)}…`
}

function getDateLabelPosition(bar: { leftPct: number; widthPct: number }) {
  const startPct = bar.leftPct
  const endPct = bar.leftPct + bar.widthPct

  // Hide labels when they collide with chart bounds.
  const hideStart = startPct < 4
  const hideEnd = endPct > 96

  return {
    start: {
      left: `${startPct}%`,
      top: "58%",
      transform: "translate(-100%, -50%)",
      display: hideStart ? "none" : "block",
    },
    end: {
      left: `${endPct}%`,
      top: "58%",
      transform: "translateY(-50%)",
      display: hideEnd ? "none" : "block",
    },
  }
}

function toGeneralRows(schedule: Awaited<ReturnType<typeof useProjectSchedule>>["data"]) {
  const fronts = schedule?.general ?? []
  return fronts.map((front) => {
    const groupedByTaskName = new Map<string, GeneralTaskRow>()
    front.tasks.forEach((task, index) => {
      const start = parseDate(task.planned_start_date)
      const end = parseDate(task.planned_end_date)
      if (!start || !end) return

      const normalizedName = task.task_name.trim().toLowerCase()
      const existing = groupedByTaskName.get(normalizedName)
      if (!existing) {
        groupedByTaskName.set(normalizedName, {
          key: `${front.front_id}-${task.task_name}-${index}`,
          frontId: front.front_id,
          frontCode: front.front_code,
          frontName: front.front_name,
          taskName: task.task_name,
          start,
          end,
          color: taskBarColor(task.timeline_color),
        })
        return
      }

      // Same task name in same front: keep earliest start and latest end.
      if (start.getTime() < existing.start.getTime()) existing.start = start
      if (end.getTime() > existing.end.getTime()) existing.end = end
    })

    const rows = Array.from(groupedByTaskName.values())

    return {
      frontId: front.front_id,
      frontCode: front.front_code,
      frontName: front.front_name,
      rows,
    }
  }).filter((section) => section.rows.length > 0)
}

function toSpecificRows(schedule: Awaited<ReturnType<typeof useProjectSchedule>>["data"]) {
  const fronts = schedule?.specific ?? []
  return fronts.map((front) => {
    const sectors = front.sectors.map((sector) => {
      const rows: SpecificTaskRow[] = []
      sector.tasks.forEach((task: ScheduleTaskItem, index) => {
        const start = parseDate(task.planned_start_date)
        const end = parseDate(task.planned_end_date)
        if (!start || !end || !task.task_id) return
        rows.push({
          key: `${front.front_id}-${sector.sector_id}-${task.task_id ?? index}`,
          taskId: task.task_id,
          taskCode: task.task_code || "",
          frontId: front.front_id,
          frontCode: front.front_code,
          frontName: front.front_name,
          sectorId: sector.sector_id,
          sectorName: sector.sector_name,
          taskName: task.task_name,
          start,
          end,
          color: taskBarColor(task.timeline_color ?? "#4f46e5"),
          startProgressive: task.start_progressive || "",
          endProgressive: task.end_progressive || "",
        })
      })
      return {
        sectorId: sector.sector_id,
        sectorName: sector.sector_name,
        rows,
      }
    }).filter((sector) => sector.rows.length > 0)

    return {
      frontId: front.front_id,
      frontCode: front.front_code,
      frontName: front.front_name,
      sectors,
    }
  }).filter((front) => front.sectors.length > 0)
}

function TimelineContent() {
  const searchParams = useSearchParams()
  const preferredProjectId = searchParams.get("project") || ""

  const { data: projects = [], isLoading: projectsLoading } = useProjects()
  const { data: users = [] } = useUsers()
  const { data: priorities = [] } = usePriorities()
  const [selectedProjectId, setSelectedProjectId] = useState<string>("")
  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null)
  const [selectedSpecificTask, setSelectedSpecificTask] = useState<SelectedSpecificTask | null>(null)
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [cutoffDayInput, setCutoffDayInput] = useState<string>(String(DEFAULT_CUTOFF_DAY))
  const [progressiveStepInput, setProgressiveStepInput] = useState<string>(String(DEFAULT_PROGRESSIVE_STEP))
  const [mainMode, setMainMode] = useState<MainMode>("schedule")

  useEffect(() => {
    if (!projects.length) {
      setSelectedProjectId("")
      return
    }

    if (preferredProjectId && projects.some((project) => project.id === preferredProjectId)) {
      setSelectedProjectId(preferredProjectId)
      return
    }

    if (!projects.some((project) => project.id === selectedProjectId)) {
      setSelectedProjectId(projects[0].id)
    }
  }, [preferredProjectId, projects, selectedProjectId])

  useEffect(() => {
    setSelectedFrontId(null)
    setSelectedSpecificTask(null)
  }, [selectedProjectId])

  const cutoffDay = useMemo(() => normalizeCutoffDay(Number(cutoffDayInput)), [cutoffDayInput])
  const progressiveStep = useMemo(
    () => sanitizeProgressiveStep(Number(progressiveStepInput)),
    [progressiveStepInput],
  )
  const periods = useMemo(() => buildPeriods(selectedYear, cutoffDay), [selectedYear, cutoffDay])

  const { data: schedule, isLoading: scheduleLoading } = useProjectSchedule(
    selectedProjectId,
    selectedFrontId ?? undefined,
  )

  const scheduleMode = selectedFrontId ? "specific" : "general"
  const generalSections = useMemo(() => toGeneralRows(schedule), [schedule])
  const specificSections = useMemo(() => toSpecificRows(schedule), [schedule])
  const { data: selectedTaskRestrictions = [], isLoading: selectedTaskRestrictionsLoading } = useRestrictions(
    selectedSpecificTask?.taskId || "",
  )

  const restrictionIds = useMemo(
    () => selectedTaskRestrictions.map((restriction) => restriction.id),
    [selectedTaskRestrictions],
  )

const restrictionMembersQueries: any[] = []

  const usersById = useMemo(() => {
    const map = new Map<string, { full_name: string }>()
    users.forEach((user) => {
      map.set(user.id, { full_name: user.full_name })
    })
    return map
  }, [users])

  const prioritiesById = useMemo(() => {
    const map = new Map<string, string>()
    priorities.forEach((priority) => {
      map.set(priority.id, priority.name)
    })
    return map
  }, [priorities])

const membersByRestrictionId = useMemo(() => {
  const map = new Map<string, string[]>()
  restrictionIds.forEach((restrictionId) => {
    const names = ["Equipo1"]
    map.set(restrictionId, names)
  })
  return map
}, [restrictionIds])

  const restrictionMembersLoading = restrictionMembersQueries.some((query) => query.isLoading || query.isFetching)

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  )

  useEffect(() => {
    if (!selectedFrontId) {
      setSelectedSpecificTask(null)
      return
    }

    if (!selectedSpecificTask?.taskId) return

    const taskStillExists = specificSections
      .flatMap((front) => front.sectors.flatMap((sector) => sector.rows))
      .some((row) => row.taskId === selectedSpecificTask.taskId)

    if (!taskStillExists) {
      setSelectedSpecificTask(null)
    }
  }, [selectedFrontId, selectedSpecificTask?.taskId, specificSections])

  const allTaskDates = useMemo(() => {
    const dates: Date[] = []
    generalSections.forEach((front) => front.rows.forEach((row) => {
      dates.push(row.start, row.end)
    }))
    specificSections.forEach((front) => front.sectors.forEach((sector) => sector.rows.forEach((row) => {
      dates.push(row.start, row.end)
    })))
    return dates
  }, [generalSections, specificSections])

  const availableYears = useMemo(() => {
    const values = new Set<number>()
    allTaskDates.forEach((date) => values.add(date.getFullYear()))
    if (values.size === 0) values.add(new Date().getFullYear())
    return Array.from(values).sort((a, b) => a - b)
  }, [allTaskDates])

  useEffect(() => {
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[availableYears.length - 1])
    }
  }, [availableYears, selectedYear])

  const pathRows = useMemo(() => {
    const rows: PathRow[] = []
    specificSections.forEach((front) => {
      front.sectors.forEach((sector) => {
        sector.rows.forEach((row) => {
          const startX = parseProgressive(row.startProgressive)
          const endX = parseProgressive(row.endProgressive)
          if (!Number.isFinite(startX) || !Number.isFinite(endX)) return
          const startDay = toUtcDayNumber(row.start)
          const endDay = toUtcDayNumber(row.end)
          rows.push({
            key: row.key,
            taskCode: row.taskCode,
            taskName: compactLabel(row.taskName),
            statusLabel: `${formatDate(row.start)} - ${formatDate(row.end)}`,
            startDate: row.start,
            endDate: row.end,
            startDay,
            endDay,
            startX,
            endX,
            color: row.color,
          })
        })
      })
    })
    return rows
  }, [specificSections])

  // Efecto para inicializar el gráfico Time-Chainage
  useEffect(() => {
    if (mainMode !== "path" || pathRows.length === 0) return;

    // Pequeño delay para asegurar que el DOM esté listo
    const timer = setTimeout(() => {
      initializeTimeChainageChart(pathRows, progressiveStep);
    }, 100);

    return () => clearTimeout(timer);
  }, [mainMode, pathRows, progressiveStep, selectedFrontId]);

  const selectedFrontName = useMemo(() => {
    if (!selectedFrontId) return ""
    return specificSections.find((front) => front.frontId === selectedFrontId)?.frontName || ""
  }, [selectedFrontId, specificSections])

  return (
    <div className="min-h-screen space-y-8 bg-[radial-gradient(circle_at_top_left,#dbeafe_0,#f8fafc_35%,#ffffff_100%)] p-8 text-slate-950">
      {/* Header */}
      <div className="relative overflow-hidden rounded-[34px] border border-slate-200 bg-white p-8 shadow-sm flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-4xl font-black tracking-tight text-slate-900">
            Cronograma General y Específico
          </h1>
          <p className="mt-2 text-sm font-medium text-slate-500">
            Día de corte configurable. Haz clic en un frente general para ver su desglose específico y el gráfico de tiempo-camino.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto rounded-2xl border border-slate-200 bg-slate-50 p-1.5 shadow-sm">
          <button
            type="button"
            onClick={() => setMainMode("schedule")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${mainMode === "schedule"
                ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-200/50"
              }`}
          >
            <CalendarDays size={14} />
            Cronograma
          </button>
          <button
            type="button"
            onClick={() => setMainMode("path")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${mainMode === "path"
                ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                : "text-slate-500 hover:text-slate-900 hover:bg-slate-200/50"
              }`}
          >
            <GitBranch size={14} />
            Tiempo-camino
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="rounded-[28px] border border-blue-100 bg-white/95 p-6 shadow-xl shadow-slate-300/60 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-6 items-center backdrop-blur">
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Proyecto</label>
          <select
            value={selectedProjectId}
            onChange={(event) => setSelectedProjectId(event.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-slate-400 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400 transition-all"
            disabled={projectsLoading || projects.length === 0}
          >
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.code} - {project.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Año</label>
          <select
            value={selectedYear}
            onChange={(event) => setSelectedYear(Number(event.target.value))}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 shadow-sm focus:border-slate-400 focus:outline-none transition-all"
          >
            {availableYears.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5 lg:col-span-1">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Día de corte</label>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            <div className="flex gap-1 pl-1">
              {CUTOFF_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCutoffDayInput(String(preset))}
                  className={`rounded-lg px-2 py-1 text-xs font-medium transition-all ${cutoffDay === preset ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={MIN_CUTOFF_DAY}
              max={MAX_CUTOFF_DAY}
              value={cutoffDayInput}
              onChange={(event) => setCutoffDayInput(event.target.value)}
              onBlur={() => setCutoffDayInput(String(cutoffDay))}
              className="w-14 rounded-lg bg-slate-50 border-0 px-2 py-1 text-center text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-400"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Modo de vista</label>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 h-[38px]">
            <Layers3 size={15} className="text-slate-400" />
            <span className="text-xs font-semibold text-slate-700">
              {scheduleMode === "general" ? "Vista General" : "Vista Específica"}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Salto progresiva (m)</label>
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            <div className="flex gap-1 pl-1">
              {PROGRESSIVE_STEP_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setProgressiveStepInput(String(preset))}
                  className={`rounded-lg px-2 py-1 text-xs font-medium transition-all ${progressiveStep === preset ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="number"
              min={MIN_PROGRESSIVE_STEP}
              max={MAX_PROGRESSIVE_STEP}
              value={progressiveStepInput}
              onChange={(event) => setProgressiveStepInput(event.target.value)}
              onBlur={() => setProgressiveStepInput(String(progressiveStep))}
              className="w-16 rounded-lg bg-slate-50 border-0 px-2 py-1 text-center text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-400"
            />
          </div>
        </div>

        <div className="flex h-full items-end justify-start sm:justify-end lg:pt-0 pt-2">
          {scheduleMode === "specific" && (
            <button
              type="button"
              onClick={() => setSelectedFrontId(null)}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 transition-all active:scale-95"
            >
              <ChevronLeft size={14} />
              Volver al General
            </button>
          )}
        </div>
      </div>

      {/* Main Container Card */}
      <div className="rounded-[34px] border border-blue-100 bg-white/95 p-8 shadow-2xl shadow-slate-300/60 overflow-hidden backdrop-blur">
        {(projectsLoading || scheduleLoading) && (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-sm font-medium text-slate-500">
            <Loader2 size={24} className="animate-spin text-slate-400" />
            <span>Cargando datos del cronograma...</span>
          </div>
        )}

        {!projectsLoading && !scheduleLoading && !selectedProjectId && (
          <div className="flex items-center justify-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
            <p className="text-sm font-medium text-slate-400">No hay ningún proyecto seleccionado.</p>
          </div>
        )}

        {!projectsLoading && !scheduleLoading && selectedProjectId && mainMode === "schedule" && (
          <div className="space-y-3">
            <div className="md:hidden space-y-3">
              {scheduleMode === "general" && generalSections.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-400">
                  No hay tareas del cronograma general para mostrar.
                </p>
              )}

              {scheduleMode === "general" && generalSections.map((front) => (
                <div key={front.frontId} className="rounded-xl border border-slate-200 bg-white p-3">
                  <button
                    type="button"
                    onClick={() => setSelectedFrontId(front.frontId)}
                    className="mb-2 block w-full rounded-lg bg-slate-100 px-3 py-2 text-left text-xs font-black uppercase tracking-wide text-slate-700"
                  >
                    {front.frontName}
                  </button>

                  <div className="space-y-2">
                    {front.rows.map((row) => {
                      const bar = barLayout(row.start, row.end, periods)
                      const dateLabelPos = bar ? getDateLabelPosition(bar) : null
                      return (
                        <div key={row.key} className="rounded-lg border border-slate-100 p-2">
                          <p className="mb-1 text-sm font-medium text-slate-800">{row.taskName}</p>
                          <div className="relative h-8">
                            <div className="absolute inset-x-0 top-1 bottom-1 rounded-lg bg-slate-50 border border-slate-100/50" />
                            {bar ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setSelectedFrontId(row.frontId)}
                                  className="absolute rounded-md shadow-sm"
                                  style={{
                                    top: "58%",
                                    transform: "translateY(-50%)",
                                    left: `${bar.leftPct}%`,
                                    width: `max(${bar.widthPct}%, 34px)`,
                                    height: `${BAR_HEIGHT_PX}px`,
                                    borderRadius: "999px",
                                    background: `linear-gradient(90deg,#0ea5e9 0%,#2563eb 35%,#7c3aed 100%)`,
                                    border: "1px solid rgba(255,255,255,0.55)",
                                    boxShadow: "0 8px 20px rgba(59,130,246,0.35)",
                                  }}
                                  title={`${formatDate(row.start)} - ${formatDate(row.end)}`}
                                />
                                <span className="pointer-events-none absolute whitespace-nowrap pr-1 text-[10px] font-semibold text-slate-700" style={dateLabelPos?.start}>
                                  {formatDate(row.start)}
                                </span>
                                <span className="pointer-events-none absolute whitespace-nowrap pl-1 text-[10px] font-semibold text-slate-700" style={dateLabelPos?.end}>
                                  {formatDate(row.end)}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}

              {scheduleMode === "specific" && specificSections.length === 0 && (
                <p className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-6 text-center text-sm text-slate-400">
                  No hay tareas del cronograma específico para mostrar.
                </p>
              )}

              {scheduleMode === "specific" && specificSections.map((front) => (
                <div key={front.frontId} className="rounded-xl border border-slate-200 bg-white p-3">
                  <div className="mb-2 rounded-lg bg-slate-800 px-3 py-2 text-xs font-black uppercase tracking-wide text-white">
                    Frente: {front.frontName}
                  </div>
                  {front.sectors.map((sector) => (
                    <div key={sector.sectorId} className="mb-2 rounded-lg border border-slate-100 p-2 last:mb-0">
                      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-600">Sector: {sector.sectorName}</p>
                      <div className="space-y-2">
                        {sector.rows.map((row) => {
                          const bar = barLayout(row.start, row.end, periods)
                          const dateLabelPos = bar ? getDateLabelPosition(bar) : null
                          const isSelectedTask = selectedSpecificTask?.taskId === row.taskId
                          return (
                            <button
                              key={row.key}
                              type="button"
                              onClick={() =>
                                setSelectedSpecificTask({
                                  taskId: row.taskId,
                                  taskName: row.taskName,
                                  frontName: row.frontName,
                                  sectorName: row.sectorName,
                                })
                              }
                              className={`w-full rounded-lg border p-2 text-left ${isSelectedTask ? "border-indigo-300 bg-indigo-50/40" : "border-slate-100"}`}
                            >
                              <p className="mb-1 text-sm font-medium text-slate-800">{row.taskName}</p>
                              <div className="relative h-8">
                                <div className="absolute inset-x-0 top-1 bottom-1 rounded-lg bg-slate-50 border border-slate-100/50" />
                                {bar ? (
                                  <>
                                    <div
                                      className="absolute rounded-md shadow-sm"
                                      style={{
                                        top: "58%",
                                        transform: "translateY(-50%)",
                                        left: `${bar.leftPct}%`,
                                        width: `max(${bar.widthPct}%, 34px)`,
                                        height: `${BAR_HEIGHT_PX}px`,
                                        background: `linear-gradient(90deg, ${row.color} 0%, ${row.color} 68%, #4f46e5 100%)`,
                                        border: "1px solid rgba(255,255,255,0.55)",
                                        boxShadow: "0 1px 2px rgba(15,23,42,0.22)",
                                      }}
                                      title={`${formatDate(row.start)} - ${formatDate(row.end)}`}
                                    />
                                    <span className="pointer-events-none absolute whitespace-nowrap pr-1 text-[10px] font-semibold text-slate-700" style={dateLabelPos?.start}>
                                      {formatDate(row.start)}
                                    </span>
                                    <span className="pointer-events-none absolute whitespace-nowrap pl-1 text-[10px] font-semibold text-slate-700" style={dateLabelPos?.end}>
                                      {formatDate(row.end)}
                                    </span>
                                  </>
                                ) : null}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto -mx-8 px-8">
              <div className="min-w-[1280px] pb-4">
                {/* Gantt Header Premium */}
                <div className="mb-5 grid grid-cols-[92px_360px_1fr] gap-4 items-center">
                  <div className="rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 py-3 text-center text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-blue-500/25">
                    Frente
                  </div>
                  <div className="rounded-2xl bg-slate-100 px-5 py-3 text-xs font-black uppercase tracking-widest text-slate-700 ring-1 ring-slate-200">
                    Descripción de tarea
                  </div>
                  <div className="grid grid-cols-12 overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-inner">
                    {periods.map((period) => (
                      <div key={period.key} className="border-r border-slate-200 py-3 text-center text-[11px] font-black text-slate-700 last:border-r-0 uppercase">
                        {period.label}
                      </div>
                    ))}
                  </div>
                </div>

                {/* General Schedule Mode */}
                {scheduleMode === "general" && generalSections.length === 0 && (
                  <p className="rounded-3xl border border-dashed border-blue-200 bg-blue-50/60 px-4 py-12 text-center text-sm font-semibold text-blue-400">
                    No hay tareas del cronograma general para mostrar.
                  </p>
                )}

                {scheduleMode === "general" && generalSections.map((front) => (
                  <div key={front.frontId} className="mb-6 overflow-hidden rounded-[28px] border border-blue-100 bg-white shadow-xl shadow-slate-200/70">
                    <div className="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 px-5 py-4 text-sm font-black uppercase tracking-wider text-white">
                      Frente: {front.frontCode} - {front.frontName}
                    </div>
                    <div
                      className="grid bg-white"
                      style={{
                        gridTemplateColumns: "92px 1fr",
                        minHeight: front.rows.length === 1 ? "170px" : undefined,
                      }}
                    >
                      <div className="relative border-r border-blue-100 bg-gradient-to-b from-blue-50 to-white">
                        <button
                          type="button"
                          onClick={() => setSelectedFrontId(front.frontId)}
                          className="absolute inset-0 flex items-center justify-center text-center font-black text-sm tracking-wider text-blue-700 uppercase transition hover:bg-blue-100/70"
                          style={{ writingMode: "vertical-rl", textOrientation: "mixed", transform: "rotate(180deg)" }}
                          title={front.frontName}
                        >
                          {front.frontName}
                        </button>
                      </div>

                      <div className="grid" style={{ gridTemplateColumns: "360px 1fr" }}>
                        {front.rows.map((row, idx) => {
                          const bar = barLayout(row.start, row.end, periods)
                          const dateLabelPos = bar ? getDateLabelPosition(bar) : null
                          return (
                            <Fragment key={row.key}>
                              <button
                                type="button"
                                onClick={() => setSelectedFrontId(row.frontId)}
                                className={`${TASK_ROW_MIN_HEIGHT_CLASS} group border-b border-slate-100 bg-gradient-to-r from-white to-slate-50 px-6 py-5 text-left transition hover:from-blue-50 hover:to-white ${idx !== front.rows.length - 1 ? "border-b" : ""}`}
                              >
                                <div className="flex items-start gap-3">
                                  <span className="mt-1 h-4 w-4 rounded-full bg-gradient-to-r from-sky-400 to-indigo-600 shadow-lg shadow-blue-400/40" />
                                  <div className="space-y-2">
                                    <p className="text-base font-black leading-tight text-slate-950 group-hover:text-blue-700">{row.taskName}</p>
                                    <div className="flex flex-wrap gap-2">
                                      <span className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{front.frontCode}</span>
                                      <span className="rounded-lg bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">{formatDate(row.start)} - {formatDate(row.end)}</span>
                                    </div>
                                  </div>
                                </div>
                              </button>

                              <div className={`${TASK_ROW_MIN_HEIGHT_CLASS} relative border-b border-slate-100 bg-white px-4 py-5 ${idx !== front.rows.length - 1 ? "border-b" : ""}`}>
                                <div className="absolute inset-0 grid grid-cols-12">
                                  {periods.map((period) => (
                                    <div key={period.key} className="border-r border-dashed border-slate-200/80 last:border-r-0" />
                                  ))}
                                </div>
                                <div className="absolute inset-x-4 top-1/2 h-12 -translate-y-1/2 rounded-2xl border border-slate-200 bg-slate-50/80 shadow-inner" />
                                {bar ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedFrontId(row.frontId)}
                                      className="absolute z-10 rounded-full text-[10px] font-bold text-white transition-transform hover:scale-105 active:scale-100"
                                      style={{
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        left: `${bar.leftPct}%`,
                                        width: `max(${bar.widthPct}%, 140px)`,
                                        height: `${BAR_HEIGHT_PX}px`,
                                        background: "linear-gradient(90deg,#0ea5e9 0%,#2563eb 45%,#9333ea 100%)",
                                        border: "2px solid rgba(255,255,255,0.9)",
                                        boxShadow: "0 12px 30px rgba(37,99,235,0.45)",
                                      }}
                                      title={`${formatDate(row.start)} - ${formatDate(row.end)} | Click para ver detalle`}
                                    />
                                    <span className="pointer-events-none absolute z-20 whitespace-nowrap pr-2 text-xs font-black text-slate-900" style={{ ...dateLabelPos?.start, top: "50%" }}>
                                      {formatDate(row.start)}
                                    </span>
                                    <span className="pointer-events-none absolute z-20 whitespace-nowrap pl-2 text-xs font-black text-slate-900" style={{ ...dateLabelPos?.end, top: "50%" }}>
                                      {formatDate(row.end)}
                                    </span>
                                  </>
                                ) : null}
                              </div>
                            </Fragment>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                ))}

                {/* Specific Schedule Mode */}
                {scheduleMode === "specific" && specificSections.length === 0 && (
                  <p className="rounded-3xl border border-dashed border-blue-200 bg-blue-50/60 px-4 py-12 text-center text-sm font-semibold text-blue-400">
                    No hay tareas del cronograma específico para mostrar.
                  </p>
                )}

                {scheduleMode === "specific" && specificSections.map((front) => (
                  <div key={front.frontId} className="mb-6 overflow-hidden rounded-[28px] border border-blue-100 bg-white shadow-xl shadow-slate-200/70">
                    <div className="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 px-5 py-4 text-sm font-black uppercase tracking-wider text-white">
                      Frente: {front.frontCode} - {front.frontName}
                      {selectedFrontName ? ` (${selectedFrontName})` : ""}
                    </div>

                    {front.sectors.map((sector) => (
                      <div key={sector.sectorId} className="border-b border-blue-100 last:border-b-0">
                        <div className="bg-blue-50/70 px-5 py-3 text-xs font-black uppercase tracking-wider text-blue-900">
                          Sector: <span className="text-slate-950">{sector.sectorName}</span>
                        </div>
                        <div className="grid bg-white" style={{ gridTemplateColumns: "360px 1fr" }}>
                          {sector.rows.map((row, idx) => {
                            const bar = barLayout(row.start, row.end, periods)
                            const dateLabelPos = bar ? getDateLabelPosition(bar) : null
                            const isSelectedTask = selectedSpecificTask?.taskId === row.taskId
                            return (
                              <Fragment key={row.key}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedSpecificTask({
                                      taskId: row.taskId,
                                      taskName: row.taskName,
                                      frontName: row.frontName,
                                      sectorName: row.sectorName,
                                    })
                                  }
                                  className={`${TASK_ROW_MIN_HEIGHT_CLASS} group border-b border-slate-100 px-6 py-5 text-left transition ${isSelectedTask ? "bg-blue-50" : "bg-gradient-to-r from-white to-slate-50 hover:from-blue-50 hover:to-white"}`}
                                >
                                  <div className="flex items-start gap-3">
                                    <span className="mt-1 h-4 w-4 rounded-full bg-gradient-to-r from-sky-400 to-indigo-600 shadow-lg shadow-blue-400/40" />
                                    <div className="space-y-2">
                                      <p className="text-base font-black leading-tight text-slate-950 group-hover:text-blue-700">{row.taskName}</p>
                                      <div className="flex flex-wrap gap-2">
                                        <span className="rounded-lg bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{row.taskCode || "SIN CÓDIGO"}</span>
                                        <span className="rounded-lg bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">{row.startProgressive || "0+000"} - {row.endProgressive || "0+000"}</span>
                                      </div>
                                    </div>
                                  </div>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedSpecificTask({
                                      taskId: row.taskId,
                                      taskName: row.taskName,
                                      frontName: row.frontName,
                                      sectorName: row.sectorName,
                                    })
                                  }
                                  className={`${TASK_ROW_MIN_HEIGHT_CLASS} relative border-b border-slate-100 bg-white px-4 py-5 text-left transition ${isSelectedTask ? "bg-blue-50/40" : ""}`}
                                >
                                  <div className="absolute inset-0 grid grid-cols-12">
                                    {periods.map((period) => (
                                      <div key={period.key} className="border-r border-dashed border-slate-200/80 last:border-r-0" />
                                    ))}
                                  </div>
                                  <div className="absolute inset-x-4 top-1/2 h-12 -translate-y-1/2 rounded-2xl border border-slate-200 bg-slate-50/80 shadow-inner" />
                                  {bar ? (
                                    <>
                                      <div
                                        className="absolute z-10 rounded-full text-[10px] font-bold text-white"
                                        style={{
                                          top: "50%",
                                          transform: "translateY(-50%)",
                                          left: `${bar.leftPct}%`,
                                          width: `max(${bar.widthPct}%, 140px)`,
                                          height: `${BAR_HEIGHT_PX}px`,
                                          background: "linear-gradient(90deg,#0ea5e9 0%,#2563eb 45%,#9333ea 100%)",
                                          border: "2px solid rgba(255,255,255,0.9)",
                                          boxShadow: "0 12px 30px rgba(37,99,235,0.45)",
                                        }}
                                        title={`${formatDate(row.start)} - ${formatDate(row.end)}`}
                                      />
                                      <span className="pointer-events-none absolute z-20 whitespace-nowrap pr-2 text-xs font-black text-slate-900" style={{ ...dateLabelPos?.start, top: "50%" }}>
                                        {formatDate(row.start)}
                                      </span>
                                      <span className="pointer-events-none absolute z-20 whitespace-nowrap pl-2 text-xs font-black text-slate-900" style={{ ...dateLabelPos?.end, top: "50%" }}>
                                        {formatDate(row.end)}
                                      </span>
                                    </>
                                  ) : null}
                                </button>
                              </Fragment>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {!projectsLoading &&
          !scheduleLoading &&
          selectedProjectId &&
          mainMode === "schedule" &&
          scheduleMode === "specific" && (
            <section className="mt-8 overflow-hidden rounded-[28px] border border-blue-100 bg-white shadow-xl shadow-slate-200/70">
              <div className="border-b border-blue-100 bg-gradient-to-r from-blue-50 to-white px-6 py-5">
                <h3 className="border-l-4 border-blue-600 pl-3 text-base font-black uppercase tracking-widest text-slate-900">Restricciones de la tarea</h3>
                {!selectedSpecificTask ? (
                  <p className="text-sm font-semibold text-slate-700">
                    Selecciona una tarea del cronograma específico para ver sus restricciones.
                  </p>
                ) : (
                  <p className="mt-1 text-sm font-medium text-slate-600">
                    {selectedSpecificTask.frontName} / {selectedSpecificTask.sectorName} / {selectedSpecificTask.taskName}
                  </p>
                )}
              </div>
              <div className="p-4">

                {selectedSpecificTask && selectedTaskRestrictionsLoading && (
                  <p className="text-sm text-slate-500">Cargando restricciones...</p>
                )}

                {selectedSpecificTask &&
                  !selectedTaskRestrictionsLoading &&
                  selectedTaskRestrictions.length === 0 && (
                    <p className="text-sm text-slate-500">Esta tarea no tiene restricciones registradas.</p>
                  )}

                {selectedSpecificTask &&
                  !selectedTaskRestrictionsLoading &&
                  selectedTaskRestrictions.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-left">
                        <thead>
                          <tr className="text-slate-500">
                            <th className="rounded-l-lg bg-slate-50 py-3 pl-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Proyecto</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Restricción</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Descripción</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Miembros</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Inicio</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Fin</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Fin Real</th>
                            <th className="py-3 pr-3 text-[10px] font-bold uppercase tracking-wider">Prioridad</th>
                            <th className="rounded-r-lg bg-slate-50 py-3 pr-3 text-[10px] font-bold uppercase tracking-wider text-right">Avance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedTaskRestrictions.map((restriction) => {
                            const members = membersByRestrictionId.get(restriction.id) ?? []
                            const memberList =
                              members.length > 0 ? members.join(", ") : restrictionMembersLoading ? "Cargando..." : "Sin miembros"
                            const priorityName = restriction.priority_id
                              ? prioritiesById.get(restriction.priority_id) || "Sin prioridad"
                              : "Sin prioridad"
                            const progress = Math.round(Number(restriction.progress_percent || 0))
                            return (
                              <tr key={restriction.id} className="align-top">
                                <td className="border-b border-slate-100 py-3 pl-3 pr-3 text-sm font-semibold tracking-wide">
                                  <div className="space-y-0.5">
                                    <p className="text-sm font-bold text-slate-800">{selectedProject?.code || "-"}</p>
                                    <p className="text-[11px] text-slate-500">{selectedProject?.name || "-"}</p>
                                  </div>
                                </td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold text-slate-900">{restriction.name}</td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">
                                  {restriction.description || <span className="text-slate-400">Sin descripción</span>}
                                </td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">{memberList}</td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">{formatOptionalDate(restriction.planned_start_date)}</td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">{formatOptionalDate(restriction.planned_end_date)}</td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">{formatOptionalDate(restriction.actual_end_date)}</td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-sm font-semibold tracking-wide">
                                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${getPriorityBadgeClass(priorityName)}`}>
                                    {priorityName}
                                  </span>
                                </td>
                                <td className="border-b border-slate-100 py-3 pr-3 text-right text-xs font-bold text-slate-800">
                                  <div className="inline-flex min-w-[74px] items-center justify-end gap-2">
                                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-100">
                                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
                                    </div>
                                    <span>{progress}%</span>
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
              </div>
            </section>
          )}

        {/* Time-Path Chart Mode - Nuevo diseño estilo Chart.js */}
        {!projectsLoading && !scheduleLoading && selectedProjectId && mainMode === "path" && (
          <div>
            {pathRows.length === 0 ? (
              <div className="flex items-center justify-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                <p className="text-sm font-medium text-slate-400">
                  No hay tareas con progresiva inicial/final válida para graficar tiempo-camino.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Controles del gráfico */}
                <div className="flex flex-wrap items-center justify-center gap-3 p-3 bg-slate-50/80 rounded-xl border border-slate-100">
                  <button
                    id="resetPathZoom"
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-700 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 transition-all"
                  >
                    Reiniciar zoom
                  </button>
                  <button
                    id="copyPathImage"
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-slate-700 transition-all"
                  >
                    Copiar imágen
                  </button>
                  <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm border border-slate-200">
                    <input type="checkbox" id="toggleDualYAxis" defaultChecked />
                    Mostrar fechas en ambos lados
                  </label>
                  <label className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm border border-slate-200">
                    <input type="checkbox" id="togglePathLabels" defaultChecked />
                    Mostrar etiquetas sobre las líneas
                  </label>
                  <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm border border-slate-200">
                    <span>Show:</span>
                    <select id="pathLabelType" className="border-0 bg-transparent text-xs font-semibold focus:outline-none">
                      <option value="name">Nombre</option>
                      <option value="both">C digo + Nombre</option>
                    </select>
                  </div>
                </div>

                {/* Canvas para el gráfico */}
                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white p-4">
                  <canvas id="timeChainageCanvas" width="1000" height="600" style={{ width: '100%', height: 'auto', maxHeight: '700px', cursor: 'grab' }}></canvas>
                </div>  
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

// Función para inicializar el gráfico Time-Chainage (estilo Chart.js)
function initializeTimeChainageChart(pathRowsData: PathRow[], step: number) {
  const canvas = document.getElementById('timeChainageCanvas') as HTMLCanvasElement;
  if (!canvas) return;

  // Destruir chart existente si hay
  if ((window as any).currentPathChart) {
    (window as any).currentPathChart.destroy();
  }

  // Transformar los datos de pathRows al formato esperado por Chart.js
  const tasks = pathRowsData.map((row) => {
  const taskCode = (row.taskCode || "").trim();
  return {
    name: row.taskName,
    code: taskCode,
    progress: 0, // Podr as calcular progreso si tienes los datos
    chainage_start: formatMetersToChainage(row.startX),
    chainage_end: formatMetersToChainage(row.endX),
    date_start: row.startDate.toISOString().split('T')[0],
    date_end: row.endDate.toISOString().split('T')[0],
    color: row.color,
    startX: row.startX,
    endX: row.endX,
    startDay: row.startDay,
    endDay: row.endDay,
  };
});

  // Función helper para convertir metros a formato chainage (ej: 500 -> 0+500)
  function formatMetersToChainage(meters: number): string {
    const absMeters = Math.abs(meters);
    const km = Math.floor(absMeters / 1000);
    const m = Math.floor(absMeters % 1000);
    const sign = meters < 0 ? '-' : '';
    return `${sign}${km}+${m.toString().padStart(3, '0')}`;
  }

  function chainageTextToMeters(chainageText: string): number {
    if (typeof chainageText === 'number') return chainageText;
    const match = chainageText.match(/^(-?)(\d+)\+(\d+)$/);
    if (!match) return 0;
    const sign = match[1] === '-' ? -1 : 1;
    const km = parseInt(match[2], 10);
    const m = parseInt(match[3], 10);
    return sign * (km * 1000 + m);
  }

  function formatChainage(meters: number): string {
    let km: number, m: number;
    const isNegative = meters < 0;
    const absMeters = Math.abs(meters);
    km = Math.floor(absMeters / 1000);
    m = Math.floor(absMeters % 1000);
    if (isNegative) {
      if (km === 0 && m === 0) return `0+000`;
      return `-${km}+${m.toString().padStart(3, '0')}`;
    }
    return `${km}+${m.toString().padStart(3, '0')}`;
  }

  function dateToTimestamp(dateStr: string): number {
    return new Date(dateStr).getTime();
  }

  function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function calculateDays(dateStart: string, dateEnd: string): number {
    const start = new Date(dateStart);
    const end = new Date(dateEnd);
    const diffTime = Math.abs(end.getTime() - start.getTime());
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }

  function calculateProgressPoint(task: any, progressPercent: number) {
    const chainageStart = chainageTextToMeters(task.chainage_start);
    const chainageEnd = chainageTextToMeters(task.chainage_end);
    const dateStart = dateToTimestamp(task.date_start);
    const dateEnd = dateToTimestamp(task.date_end);
    const progress = progressPercent / 100;
    const chainageProgress = chainageStart + (chainageEnd - chainageStart) * progress;
    const dateProgress = dateStart + (dateEnd - dateStart) * progress;
    return { x: chainageProgress, y: dateProgress };
  }

  function calculateLimitsWithOffset() {
    let minChainage = Infinity, maxChainage = -Infinity;
    let minDate = Infinity, maxDate = -Infinity;

    tasks.forEach(task => {
      const chainageStart = chainageTextToMeters(task.chainage_start);
      const chainageEnd = chainageTextToMeters(task.chainage_end);
      minChainage = Math.min(minChainage, chainageStart, chainageEnd);
      maxChainage = Math.max(maxChainage, chainageStart, chainageEnd);
      minDate = Math.min(minDate, dateToTimestamp(task.date_start), dateToTimestamp(task.date_end));
      maxDate = Math.max(maxDate, dateToTimestamp(task.date_start), dateToTimestamp(task.date_end));
    });

    const chainageRange = maxChainage - minChainage;
    const offsetChainage = Math.max(chainageRange * 0.1, 100);
    const dateRange = maxDate - minDate;
    const offsetDate = dateRange * 0.1;

    return {
      x: { min: minChainage - offsetChainage, max: maxChainage + offsetChainage },
      y: { min: minDate - offsetDate, max: maxDate + offsetDate }
    };
  }

  const limits = calculateLimitsWithOffset();
  const datasets: any[] = [];
  const defaultColors = ['#FF6384', '#36A2EB', '#FFCE56', '#4BC0C0', '#9966FF', '#FF9F40', '#E7E9ED', '#8E5EA2'];

  tasks.forEach((task, idx) => {
    const color = task.color || defaultColors[idx % defaultColors.length];
    const chainageStart = chainageTextToMeters(task.chainage_start);
    const chainageEnd = chainageTextToMeters(task.chainage_end);

    const startPoint = {
      x: chainageStart,
      y: dateToTimestamp(task.date_start),
      taskId: idx,
      type: 'start',
      name: task.name,
      code: task.code,
      date: task.date_start,
      chainage: chainageStart
    };
    const endPoint = {
      x: chainageEnd,
      y: dateToTimestamp(task.date_end),
      taskId: idx,
      type: 'end',
      name: task.name,
      code: task.code,
      date: task.date_end,
      chainage: chainageEnd
    };

    // Progreso simulado (podrías pasarlo como prop)
    const progressPercent = 0;
    const progressPoint = calculateProgressPoint(task, progressPercent);

    datasets.push({
      label: `${task.name} (${task.code})`,
      data: [startPoint, endPoint],
      type: 'line',
      borderColor: color,
      backgroundColor: 'transparent',
      borderWidth: 3,
      pointRadius: 5,
      pointHoverRadius: 8,
      pointBackgroundColor: color,
      pointBorderColor: '#fff',
      pointBorderWidth: 2,
      tension: 0,
      fill: false,
      showLine: true,
      taskId: idx,
      taskData: task
    });

    if (progressPercent > 0) {
      datasets.push({
        label: `_${task.code}_progress`,
        data: [{ x: progressPoint.x, y: progressPoint.y, taskId: idx, type: 'progress', name: task.name, code: task.code, progress: progressPercent, chainage: progressPoint.x, date: new Date(progressPoint.y).toISOString().split('T')[0] }],
        type: 'scatter',
        backgroundColor: color,
        borderColor: '#fff',
        borderWidth: 2,
        pointRadius: 8,
        pointHoverRadius: 12,
        pointStyle: 'rectRounded',
        showLine: false,
        taskId: idx
      });
    }
  });

  let showLabels = true;
  let labelType = 'name';
  let chart: any = null;
  let redrawTimeout: any = null;

  function getLabelText(task: any) {
  if (labelType === 'name') return task.name;
  if (!task.code) return task.name;
  return `${task.code} - ${task.name}`;
}

  function getLabelPosition(x1: number, y1: number, x2: number, y2: number) {
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const angle = Math.atan2(dy, dx);
    const offsetY = -28;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const offsetGlobalX = -offsetY * sin;
    const offsetGlobalY = offsetY * cos;
    return { x: midX + offsetGlobalX, y: midY + offsetGlobalY, angle };
  }

  function drawLabels() {
    if (!showLabels || !chart || !chart.scales || !chart.scales.x || !chart.scales.y) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const xAxis = chart.scales.x;
    const yAxis = chart.scales.y;

    tasks.forEach((task, idx) => {
      const x1 = xAxis.getPixelForValue(chainageTextToMeters(task.chainage_start));
      const y1 = yAxis.getPixelForValue(dateToTimestamp(task.date_start));
      const x2 = xAxis.getPixelForValue(chainageTextToMeters(task.chainage_end));
      const y2 = yAxis.getPixelForValue(dateToTimestamp(task.date_end));

      const { x: labelX, y: labelY, angle } = getLabelPosition(x1, y1, x2, y2);
      const text = getLabelText(task);

      ctx.save();
      ctx.translate(labelX, labelY);
      ctx.rotate(angle);
      ctx.font = '12px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(text);
      const padding = 6;
      const rectWidth = metrics.width + padding * 2;
      const rectHeight = 20;

      ctx.shadowColor = 'rgba(0,0,0,0.05)';
      ctx.shadowBlur = 2;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.fillRect(-rectWidth / 2, -rectHeight / 2, rectWidth, rectHeight);

      ctx.shadowColor = 'transparent';
      ctx.fillStyle = '#000000';
      ctx.fillText(text, 0, 0);
      ctx.restore();
    });
  }

  function redrawLabelsWithDelay() {
    if (redrawTimeout) clearTimeout(redrawTimeout);
    redrawTimeout = setTimeout(() => {
      drawLabels();
      redrawTimeout = null;
    }, 30);
  }

  // Inicializar Chart.js
  const script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js';
  script.onload = () => {
    // Cargar plugin de zoom
    const zoomScript = document.createElement('script');
    zoomScript.src = 'https://cdn.jsdelivr.net/npm/chartjs-plugin-zoom@2.0.1/dist/chartjs-plugin-zoom.min.js';
    zoomScript.onload = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // @ts-ignore
      chart = new Chart(ctx, {
        type: 'scatter',
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          interaction: { mode: 'nearest', axis: 'xy', intersect: true },
          plugins: {
            tooltip: {
              backgroundColor: 'rgba(0,0,0,0.85)',
              titleColor: '#fff',
              bodyColor: '#e0e0e0',
              borderColor: '#2196F3',
              borderWidth: 2,
              padding: 10,
              cornerRadius: 8,
              callbacks: {
                title: function (context: any) {
                  const raw = context[0].raw;
                  if (raw && raw.name) return `${raw.name} (${raw.code})`;
                  if (context[0].dataset.taskData) {
                    const t = context[0].dataset.taskData;
                    return `${t.name} (${t.code})`;
                  }
                  return 'Info';
                },
                label: function (context: any) {
                  const raw = context.raw;
                  const dataset = context.dataset;
                  let taskInfo = null;
                  if (raw && raw.taskId !== undefined && tasks[raw.taskId]) {
                    taskInfo = tasks[raw.taskId];
                  } else if (dataset.taskData) {
                    taskInfo = dataset.taskData;
                  }
                  if (taskInfo) {
                    const lines = [];
                    if (raw && raw.type === 'start') {
                      lines.push(` TASK START`);
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`);
                      lines.push(`Date: ${formatDate(raw.date)}`);
                    } else if (raw && raw.type === 'end') {
                      lines.push(` TASK END`);
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`);
                      lines.push(`Date: ${formatDate(raw.date)}`);
                    } else if (raw && raw.type === 'progress') {
                      lines.push(` CURRENT PROGRESS`);
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`);
                      lines.push(`Date: ${formatDate(raw.date)}`);
                      lines.push(`Completion: ${raw.progress}%`);
                    } else {
                      lines.push(` Start: ${formatDate(taskInfo.date_start)} @ ${taskInfo.chainage_start}`);
                      lines.push(` End: ${formatDate(taskInfo.date_end)} @ ${taskInfo.chainage_end}`);
                      lines.push(` Duration: ${calculateDays(taskInfo.date_start, taskInfo.date_end)} days`);
                      const length = chainageTextToMeters(taskInfo.chainage_end) - chainageTextToMeters(taskInfo.chainage_start);
                      lines.push(` Length: ${formatChainage(length)}`);
                      const rate = length / calculateDays(taskInfo.date_start, taskInfo.date_end);
                      lines.push(` Rate: ${rate.toFixed(1)} m/day`);
                    }
                    return lines;
                  }
                  return [`Chainage: ${formatChainage(raw?.x || 0)}`, `Date: ${new Date(raw?.y || 0).toLocaleDateString('en-US')}`];
                }
              }
            },
            legend: {
              position: 'top',
              labels: { font: { size: 11 }, boxWidth: 12, usePointStyle: true, pointStyle: 'circle', filter: (item: any) => !item.text.startsWith('_') }
            },
            zoom: {
              pan: { enabled: true, mode: 'xy', modifierKey: null, onPan: () => redrawLabelsWithDelay() },
              zoom: { wheel: { enabled: true, speed: 0.1 }, pinch: { enabled: true }, mode: 'xy', onZoom: () => redrawLabelsWithDelay() },
              limits: { x: { min: limits.x.min - 100, max: limits.x.max + 100 }, y: { min: limits.y.min - 86400000, max: limits.y.max + 86400000 } }
            }
          },
          scales: {
            x: {
              title: { display: true, text: 'Progresiva', font: { weight: 'bold', size: 14 } },
              ticks: { callback: (val: number) => formatChainage(val), stepSize: step, autoSkip: true, maxRotation: 45, minRotation: 30, precision: 0 },
              grid: { color: '#e2e8f0' },
              min: limits.x.min,
              max: limits.x.max
            },
            y: {
              position: 'left',
              title: { display: true, text: 'Fechas', font: { weight: 'bold', size: 14 } },
              type: 'linear',
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { color: '#e2e8f0' },
              reverse: false,
              min: limits.y.min,
              max: limits.y.max
            },
            y1: {
              position: 'right',
              title: { display: true, text: 'Fechas', font: { weight: 'bold', size: 14 } },
              type: 'linear',
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { drawOnChartArea: false },
              reverse: false,
              min: limits.y.min,
              max: limits.y.max
            }
          },
          elements: { line: { borderJoin: 'round', borderCap: 'round', hoverBorderWidth: 4 }, point: { hoverBorderWidth: 3 } },
          onHover: () => redrawLabelsWithDelay()
        }
      });

      (window as any).currentPathChart = chart;

      setTimeout(() => drawLabels(), 100);

      // Configurar controles
      const resetBtn = document.getElementById('resetPathZoom');
      const copyBtn = document.getElementById('copyPathImage');
      const toggleDual = document.getElementById('toggleDualYAxis') as HTMLInputElement;
      const toggleLabels = document.getElementById('togglePathLabels') as HTMLInputElement;
      const labelTypeSelect = document.getElementById('pathLabelType') as HTMLSelectElement;

      if (resetBtn) {
        resetBtn.onclick = () => {
          chart.resetZoom();
          const newLimits = calculateLimitsWithOffset();
          chart.options.scales.x.min = newLimits.x.min;
          chart.options.scales.x.max = newLimits.x.max;
          chart.options.scales.y.min = newLimits.y.min;
          chart.options.scales.y.max = newLimits.y.max;
          if (chart.options.scales.y1) {
            chart.options.scales.y1.min = newLimits.y.min;
            chart.options.scales.y1.max = newLimits.y.max;
          }
          chart.update();
          setTimeout(() => drawLabels(), 100);
          canvas.style.cursor = 'grab';
        };
      }

      if (copyBtn) {
        copyBtn.onclick = async () => {
          const wasShowing = showLabels;
          if (!showLabels) {
            showLabels = true;
            drawLabels();
            await new Promise(r => setTimeout(r, 100));
          }

          try {
            const dataURL = canvas.toDataURL('image/png');
            const link = document.createElement('a');
            link.download = 'time-chainage-diagram.png';
            link.href = dataURL;
            link.click();
          } catch (err) {
            console.error('Error copying:', err);
            alert('Error generating image');
          }

          if (!wasShowing) {
            showLabels = false;
            chart.update();
            setTimeout(() => {
              const ctxCanvas = canvas.getContext('2d');
              if (ctxCanvas) ctxCanvas.clearRect(0, 0, canvas.width, canvas.height);
              chart.update();
            }, 50);
          }
        };
      }

      if (toggleDual) {
        toggleDual.onchange = (e) => {
          const target = e.target as HTMLInputElement;
          if (target.checked) {
            chart.options.scales.y1 = {
              position: 'right',
              title: { display: true, text: 'Dates', font: { weight: 'bold', size: 14 } },
              type: 'linear',
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { drawOnChartArea: false },
              reverse: false,
              min: limits.y.min,
              max: limits.y.max
            };
          } else {
            delete chart.options.scales.y1;
          }
          chart.update();
          setTimeout(() => drawLabels(), 100);
        };
      }

      if (toggleLabels) {
        toggleLabels.onchange = (e) => {
          const target = e.target as HTMLInputElement;
          showLabels = target.checked;
          const ctxCanvas = canvas.getContext('2d');
          chart.update();
          if (showLabels) {
            setTimeout(() => drawLabels(), 50);
          } else if (ctxCanvas) {
            ctxCanvas.clearRect(0, 0, canvas.width, canvas.height);
            chart.update();
          }
        };
      }

      if (labelTypeSelect) {
        labelTypeSelect.onchange = (e) => {
          labelType = (e.target as HTMLSelectElement).value;
          if (showLabels) {
            const ctxCanvas = canvas.getContext('2d');
            chart.update();
            setTimeout(() => drawLabels(), 50);
          }
        };
      }

      canvas.addEventListener('mousedown', () => canvas.style.cursor = 'grabbing');
      window.addEventListener('mouseup', () => canvas.style.cursor = 'grab');

      let resizeTimeout: any;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
          if (showLabels) drawLabels();
        }, 200);
      });

      canvas.addEventListener('mousemove', () => redrawLabelsWithDelay());
      canvas.addEventListener('mouseleave', () => {
        if (showLabels) setTimeout(() => drawLabels(), 30);
      });
    };
    document.head.appendChild(zoomScript);
  };
  document.head.appendChild(script);
}

export default function TimelinePage() {
  return (
    <Suspense fallback={
      <div className="p-6 flex flex-col items-center justify-center gap-3 text-sm font-medium text-slate-500">
        <Loader2 size={24} className="animate-spin text-slate-400" />
        <span>Cargando interfaz de cronograma...</span>
      </div>
    }>
      <TimelineContent />
    </Suspense>
  )
}