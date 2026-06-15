import { useEffect } from "react"
import type { MainMode, PathRow } from "./useTimelineData"

interface UseTimeChainageChartProps {
  mainMode: MainMode
  pathRows: PathRow[]
  step: number
}

export function useTimeChainageChart({ mainMode, pathRows, step }: UseTimeChainageChartProps) {
  useEffect(() => {
    // Solo inicializar si estamos en la vista correcta y hay datos
    if (mainMode !== "path" || pathRows.length === 0) return

    // Pequeño delay para asegurar que el canvas y los botones ya existen en el DOM
    const timer = setTimeout(() => {
      initializeTimeChainageChart(pathRows, step)
    }, 100)

    return () => clearTimeout(timer)
  }, [mainMode, pathRows, step])
}



function initializeTimeChainageChart(pathRowsData: PathRow[], step: number) {
  const canvas = document.getElementById("timeChainageCanvas") as HTMLCanvasElement
  if (!canvas) return

  // Destruir chart existente si hay para evitar duplicados al recargar
  if ((window as any).currentPathChart) {
    (window as any).currentPathChart.destroy()
  }

  // Transformar los datos de pathRows al formato esperado por la lógica interna
  const tasks = pathRowsData.map((row) => {
    const taskCode = (row.taskCode || "").trim()
    return {
      name: row.taskName,
      code: taskCode,
      progress: 0,
      chainage_start: formatMetersToChainage(row.startX),
      chainage_end: formatMetersToChainage(row.endX),
      date_start: row.startDate.toISOString().split("T")[0],
      date_end: row.endDate.toISOString().split("T")[0],
      color: row.color,
      startX: row.startX,
      endX: row.endX,
      startDay: row.startDay,
      endDay: row.endDay,
    }
  })

  // Funciones Utilitarias Internas del Gráfico
  function formatMetersToChainage(meters: number): string {
    const absMeters = Math.abs(meters)
    const km = Math.floor(absMeters / 1000)
    const m = Math.floor(absMeters % 1000)
    const sign = meters < 0 ? "-" : ""
    return `${sign}${km}+${m.toString().padStart(3, "0")}`
  }

  function chainageTextToMeters(chainageText: string): number {
    if (typeof chainageText === "number") return chainageText
    const match = chainageText.match(/^(-?)(\d+)\+(\d+)$/)
    if (!match) return 0
    const sign = match[1] === "-" ? -1 : 1
    const km = parseInt(match[2], 10)
    const m = parseInt(match[3], 10)
    return sign * (km * 1000 + m)
  }

  function formatChainage(meters: number): string {
    const isNegative = meters < 0
    const absMeters = Math.abs(meters)
    const km = Math.floor(absMeters / 1000)
    const m = Math.floor(absMeters % 1000)
    if (isNegative) {
      if (km === 0 && m === 0) return `0+000`
      return `-${km}+${m.toString().padStart(3, "0")}`
    }
    return `${km}+${m.toString().padStart(3, "0")}`
  }

  function dateToTimestamp(dateStr: string): number {
    return new Date(dateStr).getTime()
  }

  function formatDateStr(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
  }

  function calculateDays(dateStart: string, dateEnd: string): number {
    const start = new Date(dateStart)
    const end = new Date(dateEnd)
    const diffTime = Math.abs(end.getTime() - start.getTime())
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24))
  }

  function calculateProgressPoint(task: any, progressPercent: number) {
    const chainageStart = chainageTextToMeters(task.chainage_start)
    const chainageEnd = chainageTextToMeters(task.chainage_end)
    const dateStart = dateToTimestamp(task.date_start)
    const dateEnd = dateToTimestamp(task.date_end)
    const progress = progressPercent / 100
    const chainageProgress = chainageStart + (chainageEnd - chainageStart) * progress
    const dateProgress = dateStart + (dateEnd - dateStart) * progress
    return { x: chainageProgress, y: dateProgress }
  }

  function calculateLimitsWithOffset() {
    let minChainage = Infinity, maxChainage = -Infinity
    let minDate = Infinity, maxDate = -Infinity

    tasks.forEach((task) => {
      const chainageStart = chainageTextToMeters(task.chainage_start)
      const chainageEnd = chainageTextToMeters(task.chainage_end)
      minChainage = Math.min(minChainage, chainageStart, chainageEnd)
      maxChainage = Math.max(maxChainage, chainageStart, chainageEnd)
      minDate = Math.min(minDate, dateToTimestamp(task.date_start), dateToTimestamp(task.date_end))
      maxDate = Math.max(maxDate, dateToTimestamp(task.date_start), dateToTimestamp(task.date_end))
    })

    const chainageRange = maxChainage - minChainage
    const offsetChainage = Math.max(chainageRange * 0.1, 100)
    const dateRange = maxDate - minDate
    const offsetDate = dateRange * 0.1

    return {
      x: { min: minChainage - offsetChainage, max: maxChainage + offsetChainage },
      y: { min: minDate - offsetDate, max: maxDate + offsetDate },
    }
  }

  const limits = calculateLimitsWithOffset()
  const datasets: any[] = []
  const defaultColors = ["#FF6384", "#36A2EB", "#FFCE56", "#4BC0C0", "#9966FF", "#FF9F40", "#E7E9ED", "#8E5EA2"]

  tasks.forEach((task, idx) => {
    const color = task.color || defaultColors[idx % defaultColors.length]
    const chainageStart = chainageTextToMeters(task.chainage_start)
    const chainageEnd = chainageTextToMeters(task.chainage_end)

    const startPoint = {
      x: chainageStart, y: dateToTimestamp(task.date_start),
      taskId: idx, type: "start", name: task.name, code: task.code,
      date: task.date_start, chainage: chainageStart,
    }
    const endPoint = {
      x: chainageEnd, y: dateToTimestamp(task.date_end),
      taskId: idx, type: "end", name: task.name, code: task.code,
      date: task.date_end, chainage: chainageEnd,
    }

    const progressPercent = 0
    const progressPoint = calculateProgressPoint(task, progressPercent)

    datasets.push({
      label: `${task.name} (${task.code})`,
      data: [startPoint, endPoint],
      type: "line",
      borderColor: color,
      backgroundColor: "transparent",
      borderWidth: 3,
      pointRadius: 5,
      pointHoverRadius: 8,
      pointBackgroundColor: color,
      pointBorderColor: "#fff",
      pointBorderWidth: 2,
      tension: 0,
      fill: false,
      showLine: true,
      taskId: idx,
      taskData: task,
    })

    if (progressPercent > 0) {
      datasets.push({
        label: `_${task.code}_progress`,
        data: [{
          x: progressPoint.x, y: progressPoint.y, taskId: idx, type: "progress",
          name: task.name, code: task.code, progress: progressPercent,
          chainage: progressPoint.x, date: new Date(progressPoint.y).toISOString().split("T")[0],
        }],
        type: "scatter", backgroundColor: color, borderColor: "#fff", borderWidth: 2,
        pointRadius: 8, pointHoverRadius: 12, pointStyle: "rectRounded",
        showLine: false, taskId: idx,
      })
    }
  })

  let showLabels = true
  let labelType = "name"
  let chart: any = null
  let redrawTimeout: any = null

  function getLabelText(task: any) {
    if (labelType === "name") return task.name
    if (!task.code) return task.name
    return `${task.code} - ${task.name}`
  }

  function getLabelPosition(x1: number, y1: number, x2: number, y2: number) {
    const midX = (x1 + x2) / 2
    const midY = (y1 + y2) / 2
    const dx = x2 - x1
    const dy = y2 - y1
    const angle = Math.atan2(dy, dx)
    const offsetY = -28
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const offsetGlobalX = -offsetY * sin
    const offsetGlobalY = offsetY * cos
    return { x: midX + offsetGlobalX, y: midY + offsetGlobalY, angle }
  }

  function drawLabels() {
    if (!showLabels || !chart || !chart.scales || !chart.scales.x || !chart.scales.y) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const xAxis = chart.scales.x
    const yAxis = chart.scales.y

    tasks.forEach((task) => {
      const x1 = xAxis.getPixelForValue(chainageTextToMeters(task.chainage_start))
      const y1 = yAxis.getPixelForValue(dateToTimestamp(task.date_start))
      const x2 = xAxis.getPixelForValue(chainageTextToMeters(task.chainage_end))
      const y2 = yAxis.getPixelForValue(dateToTimestamp(task.date_end))

      const { x: labelX, y: labelY, angle } = getLabelPosition(x1, y1, x2, y2)
      const text = getLabelText(task)

      ctx.save()
      ctx.translate(labelX, labelY)
      ctx.rotate(angle)
      ctx.font = "12px Arial"
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"

      const metrics = ctx.measureText(text)
      const padding = 6
      const rectWidth = metrics.width + padding * 2
      const rectHeight = 20

      ctx.shadowColor = "rgba(0,0,0,0.05)"
      ctx.shadowBlur = 2
      ctx.fillStyle = "rgba(255, 255, 255, 0.9)"
      ctx.fillRect(-rectWidth / 2, -rectHeight / 2, rectWidth, rectHeight)

      ctx.shadowColor = "transparent"
      ctx.fillStyle = "#000000"
      ctx.fillText(text, 0, 0)
      ctx.restore()
    })
  }

  function redrawLabelsWithDelay() {
    if (redrawTimeout) clearTimeout(redrawTimeout)
    redrawTimeout = setTimeout(() => {
      drawLabels()
      redrawTimeout = null
    }, 30)
  }

  // ==========================================================================
  // INYECCIÓN DE LIBRERÍAS E INICIALIZACIÓN
  // ==========================================================================
  const loadScript = (src: string): Promise<void> => {
    return new Promise((resolve) => {
      if (document.querySelector(`script[src="${src}"]`)) {
        resolve()
        return
      }
      const script = document.createElement("script")
      script.src = src
      script.onload = () => resolve()
      document.head.appendChild(script)
    })
  }

  // Cargar Chart.js y luego el plugin de Zoom
  loadScript("https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js").then(() => {
    loadScript("https://cdn.jsdelivr.net/npm/chartjs-plugin-zoom@2.0.1/dist/chartjs-plugin-zoom.min.js").then(() => {
      const ctx = canvas.getContext("2d")
      if (!ctx) return

      // Evitar errores de TypeScript declarando la variable global Chart inyectada
      declare const Chart: any

      chart = new Chart(ctx, {
        type: "scatter",
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: true,
          interaction: { mode: "nearest", axis: "xy", intersect: true },
          plugins: {
            tooltip: {
              backgroundColor: "rgba(0,0,0,0.85)", titleColor: "#fff", bodyColor: "#e0e0e0",
              borderColor: "#2196F3", borderWidth: 2, padding: 10, cornerRadius: 8,
              callbacks: {
                title: function (context: any) {
                  const raw = context[0].raw
                  if (raw && raw.name) return `${raw.name} (${raw.code})`
                  if (context[0].dataset.taskData) {
                    const t = context[0].dataset.taskData
                    return `${t.name} (${t.code})`
                  }
                  return "Info"
                },
                label: function (context: any) {
                  const raw = context.raw
                  const dataset = context.dataset
                  let taskInfo = null
                  if (raw && raw.taskId !== undefined && tasks[raw.taskId]) {
                    taskInfo = tasks[raw.taskId]
                  } else if (dataset.taskData) {
                    taskInfo = dataset.taskData
                  }
                  if (taskInfo) {
                    const lines = []
                    if (raw && raw.type === "start") {
                      lines.push(` TASK START`)
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`)
                      lines.push(`Date: ${formatDateStr(raw.date)}`)
                    } else if (raw && raw.type === "end") {
                      lines.push(` TASK END`)
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`)
                      lines.push(`Date: ${formatDateStr(raw.date)}`)
                    } else if (raw && raw.type === "progress") {
                      lines.push(` CURRENT PROGRESS`)
                      lines.push(`Chainage: ${formatChainage(raw.chainage)}`)
                      lines.push(`Date: ${formatDateStr(raw.date)}`)
                      lines.push(`Completion: ${raw.progress}%`)
                    } else {
                      lines.push(` Start: ${formatDateStr(taskInfo.date_start)} @ ${taskInfo.chainage_start}`)
                      lines.push(` End: ${formatDateStr(taskInfo.date_end)} @ ${taskInfo.chainage_end}`)
                      lines.push(` Duration: ${calculateDays(taskInfo.date_start, taskInfo.date_end)} days`)
                      const length = chainageTextToMeters(taskInfo.chainage_end) - chainageTextToMeters(taskInfo.chainage_start)
                      lines.push(` Length: ${formatChainage(length)}`)
                      const rate = length / calculateDays(taskInfo.date_start, taskInfo.date_end)
                      lines.push(` Rate: ${rate.toFixed(1)} m/day`)
                    }
                    return lines
                  }
                  return [`Chainage: ${formatChainage(raw?.x || 0)}`, `Date: ${new Date(raw?.y || 0).toLocaleDateString("en-US")}`]
                },
              },
            },
            legend: {
              position: "top",
              labels: { font: { size: 11 }, boxWidth: 12, usePointStyle: true, pointStyle: "circle", filter: (item: any) => !item.text.startsWith("_") },
            },
            zoom: {
              pan: { enabled: true, mode: "xy", onPan: () => redrawLabelsWithDelay() },
              zoom: { wheel: { enabled: true, speed: 0.1 }, pinch: { enabled: true }, mode: "xy", onZoom: () => redrawLabelsWithDelay() },
              limits: { x: { min: limits.x.min - 100, max: limits.x.max + 100 }, y: { min: limits.y.min - 86400000, max: limits.y.max + 86400000 } },
            },
          },
          scales: {
            x: {
              title: { display: true, text: "Progresiva", font: { weight: "bold", size: 14 } },
              ticks: { callback: (val: number) => formatChainage(val), stepSize: step, autoSkip: true, maxRotation: 45, minRotation: 30, precision: 0 },
              grid: { color: "#e2e8f0" }, min: limits.x.min, max: limits.x.max,
            },
            y: {
              position: "left",
              title: { display: true, text: "Fechas", font: { weight: "bold", size: 14 } },
              type: "linear",
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { color: "#e2e8f0" }, reverse: false, min: limits.y.min, max: limits.y.max,
            },
            y1: {
              position: "right",
              title: { display: true, text: "Fechas", font: { weight: "bold", size: 14 } },
              type: "linear",
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { drawOnChartArea: false }, reverse: false, min: limits.y.min, max: limits.y.max,
            },
          },
          elements: { line: { borderJoin: "round", borderCap: "round", hoverBorderWidth: 4 }, point: { hoverBorderWidth: 3 } },
          onHover: () => redrawLabelsWithDelay(),
        },
      })

      ;(window as any).currentPathChart = chart
      setTimeout(() => drawLabels(), 100)

      // ======================================================================
      // VINCULACIÓN DE CONTROLES DEL DOM (Botones y Checkboxes)
      // ======================================================================
      const resetBtn = document.getElementById("resetPathZoom")
      const copyBtn = document.getElementById("copyPathImage")
      const toggleDual = document.getElementById("toggleDualYAxis") as HTMLInputElement
      const toggleLabels = document.getElementById("togglePathLabels") as HTMLInputElement
      const labelTypeSelect = document.getElementById("pathLabelType") as HTMLSelectElement

      if (resetBtn) {
        resetBtn.onclick = () => {
          chart.resetZoom()
          const newLimits = calculateLimitsWithOffset()
          chart.options.scales.x.min = newLimits.x.min
          chart.options.scales.x.max = newLimits.x.max
          chart.options.scales.y.min = newLimits.y.min
          chart.options.scales.y.max = newLimits.y.max
          if (chart.options.scales.y1) {
            chart.options.scales.y1.min = newLimits.y.min
            chart.options.scales.y1.max = newLimits.y.max
          }
          chart.update()
          setTimeout(() => drawLabels(), 100)
          canvas.style.cursor = "grab"
        }
      }

      if (copyBtn) {
        copyBtn.onclick = async () => {
          const wasShowing = showLabels
          if (!showLabels) {
            showLabels = true
            drawLabels()
            await new Promise((r) => setTimeout(r, 100))
          }

          try {
            const dataURL = canvas.toDataURL("image/png")
            const link = document.createElement("a")
            link.download = "time-chainage-diagram.png"
            link.href = dataURL
            link.click()
          } catch (err) {
            console.error("Error copying:", err)
            alert("Error generating image")
          }

          if (!wasShowing) {
            showLabels = false
            chart.update()
            setTimeout(() => {
              const ctxCanvas = canvas.getContext("2d")
              if (ctxCanvas) ctxCanvas.clearRect(0, 0, canvas.width, canvas.height)
              chart.update()
            }, 50)
          }
        }
      }

      if (toggleDual) {
        toggleDual.onchange = (e) => {
          const target = e.target as HTMLInputElement
          if (target.checked) {
            chart.options.scales.y1 = {
              position: "right",
              title: { display: true, text: "Dates", font: { weight: "bold", size: 14 } },
              type: "linear",
              ticks: { callback: (val: number) => new Date(val).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }), autoSkip: true, maxTicksLimit: 10, precision: 0 },
              grid: { drawOnChartArea: false }, reverse: false, min: limits.y.min, max: limits.y.max,
            }
          } else {
            delete chart.options.scales.y1
          }
          chart.update()
          setTimeout(() => drawLabels(), 100)
        }
      }

      if (toggleLabels) {
        toggleLabels.onchange = (e) => {
          const target = e.target as HTMLInputElement
          showLabels = target.checked
          const ctxCanvas = canvas.getContext("2d")
          chart.update()
          if (showLabels) {
            setTimeout(() => drawLabels(), 50)
          } else if (ctxCanvas) {
            ctxCanvas.clearRect(0, 0, canvas.width, canvas.height)
            chart.update()
          }
        }
      }

      if (labelTypeSelect) {
        labelTypeSelect.onchange = (e) => {
          labelType = (e.target as HTMLSelectElement).value
          if (showLabels) {
            const ctxCanvas = canvas.getContext("2d")
            chart.update()
            setTimeout(() => drawLabels(), 50)
          }
        }
      }

      // Eventos del Mouse sobre el Canvas
      canvas.addEventListener("mousedown", () => (canvas.style.cursor = "grabbing"))
      window.addEventListener("mouseup", () => (canvas.style.cursor = "grab"))
      canvas.addEventListener("mousemove", () => redrawLabelsWithDelay())
      canvas.addEventListener("mouseleave", () => {
        if (showLabels) setTimeout(() => drawLabels(), 30)
      })

      let resizeTimeout: any
      window.addEventListener("resize", () => {
        clearTimeout(resizeTimeout)
        resizeTimeout = setTimeout(() => {
          if (showLabels) drawLabels()
        }, 200)
      })
    })
  })
}