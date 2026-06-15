import { useState, useEffect, useMemo, useCallback } from "react"
import { useSearchParams } from "next/navigation"

import { useProjects } from "@/lib/hooks/useProjects"
import { usePriorities, useUsers } from "@/lib/hooks/useCatalogs"
import { useRestrictions } from "@/lib/hooks/useHierarchy"
import { type ScheduleTaskItem, useProjectSchedule } from "@/lib/hooks/useTasks"

// ============================================================================
// CONSTANTES
// ============================================================================
const DAY_MS = 24 * 60 * 60 * 1000
const MONTH_SHORT = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"]
const DEFAULT_CUTOFF_DAY = 26
const MIN_CUTOFF_DAY = 1
const MAX_CUTOFF_DAY = 28
const DEFAULT_PROGRESSIVE_STEP = 500
const MIN_PROGRESSIVE_STEP = 50
const MAX_PROGRESSIVE_STEP = 5000

// ============================================================================
// TIPOS
// ============================================================================
export type MainMode = "schedule" | "path"
export type ZoomLevel = "anual" | "semestral" | "trimestral" | "mensual" | "semanal" | "diaria"

export type GeneralTaskRow = {
  key: string; frontId: string; frontCode: string; frontName: string; taskName: string; start: Date; end: Date; color: string; durationDays: number;
}
export type SpecificTaskRow = {
  key: string; taskId: string; taskCode: string; frontId: string; frontCode: string; frontName: string; sectorId: string; sectorName: string; taskName: string; start: Date; end: Date; color: string; startProgressive: string; endProgressive: string; durationDays: number;
}
export type TimelinePeriod = { key: string; label: string; start: Date; end: Date; }
export type PathRow = { key: string; taskCode: string; taskName: string; statusLabel: string; startDate: Date; endDate: Date; startDay: number; endDay: number; startX: number; endX: number; color: string; }
export type SelectedSpecificTask = { taskId: string; taskName: string; frontName: string; sectorName: string; }

// ============================================================================
// FUNCIONES UTILITARIAS (PURAS)
// ============================================================================
function parseDate(value?: string | null): Date | null {
  if (!value) return null
  const [year, month, day] = value.split("-").map(Number)
  if (!year || !month || !day) return null
  return new Date(year, month - 1, day)
}
function formatDate(value: Date) { return new Intl.DateTimeFormat("es-PE", { day: "2-digit", month: "2-digit", year: "2-digit" }).format(value) }
function formatOptionalDate(value?: string | null) {
  const parsed = parseDate(value)
  if (!parsed) return "-"
  return formatDate(parsed)
}
function toUtcDayNumber(date: Date) { return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS) }
function normalizeCutoffDay(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_CUTOFF_DAY
  return Math.min(MAX_CUTOFF_DAY, Math.max(MIN_CUTOFF_DAY, Math.round(value)))
}
function clampNumber(value: number, min: number, max: number) { return Math.max(min, Math.min(max, value)) }
function buildPeriods(year: number, cutoffDay: number): TimelinePeriod[] {
  const safeCutoffDay = normalizeCutoffDay(cutoffDay)
  const periods: TimelinePeriod[] = []
  for (let month = 0; month < 12; month += 1) {
    const start = new Date(year, month, safeCutoffDay)
    const end = new Date(year, month + 1, safeCutoffDay - 1)
    periods.push({ key: `${year}-${month}`, label: `${MONTH_SHORT[month]}-${String(safeCutoffDay).padStart(2, "0")}`, start, end })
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
function parseProgressive(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return Number.NaN
  const normalized = trimmed.replace(/\s+/g, "")
  const plusMatch = normalized.match(/^(\d+)\+(\d+)$/)
  if (plusMatch) return Number(plusMatch[1]) * 1000 + Number(plusMatch[2])
  const numeric = Number(normalized.replace("+", ""))
  return Number.isFinite(numeric) ? numeric : Number.NaN
}
function compactLabel(value: string, maxChars = 42) {
  if (value.length <= maxChars) return value
  return `${value.slice(0, maxChars - 1)}…`
}

// ============================================================================
// HOOK PRINCIPAL
// ============================================================================
export function useTimelineData() {
  const searchParams = useSearchParams()
  const preferredProjectId = searchParams.get("project") || ""

  const { data: projects = [], isLoading: projectsLoading } = useProjects()
  const { data: priorities = [] } = usePriorities()

  const [selectedProjectId, setSelectedProjectId] = useState<string>("")
  const [selectedFrontId, setSelectedFrontId] = useState<string | null>(null)
  const [selectedSpecificTask, setSelectedSpecificTask] = useState<SelectedSpecificTask | null>(null)
  
  // Nuevo estado para el Buscador de Proyectos
  const [projectSearchQuery, setProjectSearchQuery] = useState<string>("")

  const [mainMode, setMainMode] = useState<MainMode>("schedule")
  const [viewModePreset, setViewModePreset] = useState<"general" | "especifico">("general")
  const [showSectorsToggle, setShowSectorsToggle] = useState(true)
  const [showTasksToggle, setShowTasksToggle] = useState(true)
  const [zoomLevel, setZoomLevel] = useState<ZoomLevel>("mensual")
  
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear())
  const [cutoffDayInput, setCutoffDayInput] = useState<string>(String(DEFAULT_CUTOFF_DAY))
  const [progressiveStepInput, setProgressiveStepInput] = useState<string>(String(DEFAULT_PROGRESSIVE_STEP))

  // Sincronización de Proyecto Seleccionado
  useEffect(() => {
    if (!projects.length) { setSelectedProjectId(""); return }
    if (preferredProjectId && projects.some(p => p.id === preferredProjectId)) {
      setSelectedProjectId(preferredProjectId)
      return
    }
    if (!projects.some(p => p.id === selectedProjectId)) {
      setSelectedProjectId(projects[0].id)
    }
  }, [preferredProjectId, projects, selectedProjectId])

  useEffect(() => {
    setSelectedFrontId(null)
    setSelectedSpecificTask(null)
  }, [selectedProjectId])

  // Lógica de Filtrado del Carrusel de Proyectos
  const filteredProjects = useMemo(() => {
    if (!projectSearchQuery) return projects;
    const lowerQuery = projectSearchQuery.toLowerCase();
    return projects.filter((p) => 
      (p.name && p.name.toLowerCase().includes(lowerQuery)) || 
      (p.code && p.code.toLowerCase().includes(lowerQuery))
    );
  }, [projects, projectSearchQuery]);

  const cutoffDay = useMemo(() => normalizeCutoffDay(Number(cutoffDayInput)), [cutoffDayInput])
  const periods = useMemo(() => buildPeriods(selectedYear, cutoffDay), [selectedYear, cutoffDay])
  const scheduleMode = viewModePreset === "especifico" ? "specific" : "general"
  const selectedProject = useMemo(() => projects.find(p => p.id === selectedProjectId) ?? null, [projects, selectedProjectId])

  const { data: schedule, isLoading: scheduleLoading } = useProjectSchedule(selectedProjectId, selectedFrontId ?? undefined)

  const generalSections = useMemo(() => {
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
            frontId: front.front_id, frontCode: front.front_code, frontName: front.front_name,
            taskName: task.task_name, start, end,
            color: task.timeline_color || "#0f4da8",
            durationDays: Math.ceil((end.getTime() - start.getTime()) / DAY_MS)
          })
          return
        }
        if (start.getTime() < existing.start.getTime()) existing.start = start
        if (end.getTime() > existing.end.getTime()) existing.end = end
        existing.durationDays = Math.ceil((existing.end.getTime() - existing.start.getTime()) / DAY_MS)
      })
      return { frontId: front.front_id, frontCode: front.front_code, frontName: front.front_name, rows: Array.from(groupedByTaskName.values()) }
    }).filter((section) => section.rows.length > 0)
  }, [schedule])

  const specificSections = useMemo(() => {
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
            taskId: task.task_id, taskCode: task.task_code || "",
            frontId: front.front_id, frontCode: front.front_code, frontName: front.front_name,
            sectorId: sector.sector_id, sectorName: sector.sector_name,
            taskName: task.task_name, start, end,
            color: task.timeline_color || "#4f46e5",
            startProgressive: task.start_progressive || "", endProgressive: task.end_progressive || "",
            durationDays: Math.ceil((end.getTime() - start.getTime()) / DAY_MS)
          })
        })
        return { sectorId: sector.sector_id, sectorName: sector.sector_name, rows }
      }).filter((sector) => sector.rows.length > 0)
      return { frontId: front.front_id, frontCode: front.front_code, frontName: front.front_name, sectors }
    }).filter((front) => front.sectors.length > 0)
  }, [schedule])

  const availableYears = useMemo(() => {
    const values = new Set<number>()
    generalSections.forEach(f => f.rows.forEach(r => { values.add(r.start.getFullYear()); values.add(r.end.getFullYear()) }))
    specificSections.forEach(f => f.sectors.forEach(s => s.rows.forEach(r => { values.add(r.start.getFullYear()); values.add(r.end.getFullYear()) })))
    if (values.size === 0) values.add(new Date().getFullYear())
    return Array.from(values).sort((a, b) => a - b)
  }, [generalSections, specificSections])

  useEffect(() => {
    if (!availableYears.includes(selectedYear)) {
      setSelectedYear(availableYears[availableYears.length - 1])
    }
  }, [availableYears, selectedYear])

  const { data: rawTaskRestrictions = [], isLoading: selectedTaskRestrictionsLoading } = useRestrictions(selectedSpecificTask?.taskId || "")
  
  const prioritiesById = useMemo(() => {
    const map = new Map<string, string>()
    priorities.forEach(p => map.set(p.id, p.name))
    return map
  }, [priorities])

  const selectedTaskRestrictions = useMemo(() => {
  return rawTaskRestrictions.map(res => ({
    ...res,
    projectName: selectedProject?.code || "-",
    // CORRECCIÓN AQUÍ: Tomamos el campo 'members' que ya viene del generador
    members: res.members || "Sin equipo asignado", 
    planned_start_date: formatOptionalDate(res.planned_start_date),
    planned_end_date: formatOptionalDate(res.planned_end_date),
    priority: res.priority_id ? prioritiesById.get(res.priority_id) || "Sin prioridad" : "Sin prioridad",
    progress_percent: Number(res.progress_percent || 0) 
  }))
  }, [rawTaskRestrictions, selectedProject, prioritiesById])

  const todayPercent = useMemo(() => {
    if (!periods.length) return null;
    const today = new Date();
    if (today < periods[0].start || today > periods[periods.length - 1].end) return null;
    return dateToTimelinePercent(today, periods);
  }, [periods]);

  const pathRows = useMemo(() => {
    const rows: PathRow[] = []
    specificSections.forEach((front) => {
      front.sectors.forEach((sector) => {
        sector.rows.forEach((row) => {
          const startX = parseProgressive(row.startProgressive)
          const endX = parseProgressive(row.endProgressive)
          if (!Number.isFinite(startX) || !Number.isFinite(endX)) return
          rows.push({
            key: row.key, taskCode: row.taskCode, taskName: compactLabel(row.taskName),
            statusLabel: `${formatDate(row.start)} - ${formatDate(row.end)}`,
            startDate: row.start, endDate: row.end,
            startDay: toUtcDayNumber(row.start), endDay: toUtcDayNumber(row.end),
            startX, endX, color: row.color,
          })
        })
      })
    })
    return rows
  }, [specificSections])

  const getBarLayout = useCallback((taskStart: Date, taskEnd: Date) => {
    if (!periods.length) return null
    const firstStart = periods[0].start
    const lastEnd = periods[periods.length - 1].end
    if (taskEnd.getTime() < firstStart.getTime() || taskStart.getTime() > lastEnd.getTime()) return null
    
    const safeStart = taskStart.getTime() < firstStart.getTime() ? firstStart : taskStart
    const safeEnd = taskEnd.getTime() > lastEnd.getTime() ? lastEnd : taskEnd
    
    const leftPct = dateToTimelinePercent(safeStart, periods, false)
    const rightPct = dateToTimelinePercent(safeEnd, periods, true)
    
    return { leftPct, widthPct: Math.max(rightPct - leftPct, 1.2) }
  }, [periods])

  const goToToday = () => setSelectedYear(new Date().getFullYear())

  return {
    state: {
      mainMode, viewModePreset, showSectorsToggle, showTasksToggle, scheduleMode,
      selectedProjectId, selectedYear, cutoffDayInput, progressiveStepInput, zoomLevel,
      selectedSpecificTask, projectSearchQuery,
    },
    actions: {
      setMainMode, setViewModePreset, setShowSectorsToggle, setShowTasksToggle,
      setSelectedProjectId, setSelectedYear, setCutoffDayInput, setProgressiveStepInput,
      setZoomLevel, setSelectedFrontId, setSelectedSpecificTask, goToToday, setProjectSearchQuery,
    },
    data: {
      projects, filteredProjects, availableYears, periods, todayPercent,
      generalSections, specificSections, pathRows, selectedTaskRestrictions,
    },
    loaders: {
      projectsLoading, scheduleLoading, selectedTaskRestrictionsLoading,
    },
    helpers: { getBarLayout, formatDate }
  }
}