"use client";

import { Fragment, Suspense } from "react";
import { CalendarDays, ChevronLeft, GitBranch, Loader2 } from "lucide-react";
import { useTimelineData } from "@/lib/hooks/useTimelineData";
import { useTimeChainageChart } from "@/lib/hooks/useTimeChainageChart";

function TimelineContent() {
  const {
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
      projectsLoading, filteredProjects, availableYears, periods, todayPercent,
      generalSections, specificSections, pathRows, selectedTaskRestrictions,
    },
    loaders: {
      scheduleLoading, selectedTaskRestrictionsLoading,
    },
    helpers: {
      getBarLayout, formatDate,
    }
  } = useTimelineData();

  useTimeChainageChart({ mainMode, pathRows, step: Number(progressiveStepInput) });

  return (
    <div className="timeline-layout">
      {/* HEADER ESTRUCTURAL */}
      <header className="timeline-header">
        <div className="header-titles">
          <h1>Cronograma {viewModePreset === 'general' ? 'General' : 'Específico'}</h1>
          <p>Panel interactivo Gantt. Presiona clic derecho en una tarea para ver sus restricciones.</p>
        </div>
        
        <div className="header-mode-toggles">
          <button onClick={() => setMainMode("schedule")} className={mainMode === "schedule" ? "active" : ""}>
            <CalendarDays size={14} /> Cronograma
          </button>
          <button onClick={() => setMainMode("path")} className={mainMode === "path" ? "active" : ""}>
            <GitBranch size={14} /> Tiempo-camino
          </button>
        </div>
      </header>

      {/* BARRA DE HERRAMIENTAS (TOOLBAR) */}
      <nav className="timeline-toolbar">
        
        {/* BUSCADOR Y CARRUSEL DE PROYECTOS */}
        <div className="project-selector-wrapper">
          <div className="project-selector-header">
            <label>Seleccionar Proyecto</label>
            <input 
              type="text" 
              placeholder="Buscar por código o nombre del proyecto..." 
              value={projectSearchQuery}
              onChange={(e) => setProjectSearchQuery(e.target.value)}
              className="project-search-input"
              disabled={projectsLoading}
            />
          </div>
          
          <div className="project-carousel">
            {projectsLoading ? (
              <p className="no-projects-msg">Cargando proyectos...</p>
            ) : filteredProjects.length === 0 ? (
              <p className="no-projects-msg">No se encontraron proyectos con "{projectSearchQuery}"</p>
            ) : (
              filteredProjects.map((p) => (
                <button 
                  key={p.id}
                  onClick={() => {
                    setSelectedProjectId(p.id);
                    setSelectedFrontId(null); // Resetear frente al cambiar de proyecto
                  }}
                  className={`project-card ${selectedProjectId === p.id ? "active" : ""}`}
                  title={p.name}
                >
                  <span className="project-card-code">{p.code}</span>
                  <span className="project-card-name">{p.name}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="toolbar-group">
          <label>Modo Cronograma</label>
          <div className="toolbar-controls">
            <button onClick={() => setViewModePreset("general")} className={viewModePreset === "general" ? "active" : ""}>General</button>
            <button onClick={() => setViewModePreset("especifico")} className={viewModePreset === "especifico" ? "active" : ""}>Específico</button>
          </div>
        </div>

        {viewModePreset === "especifico" && (
          <div className="toolbar-group">
            <label>Visibilidad</label>
            <div className="toolbar-controls checkbox-group">
              <label>
                <input type="checkbox" checked={showSectorsToggle} onChange={(e) => setShowSectorsToggle(e.target.checked)} />
                Sectores
              </label>
              <label>
                <input type="checkbox" checked={showTasksToggle} onChange={(e) => setShowTasksToggle(e.target.checked)} />
                Tareas
              </label>
            </div>
          </div>
        )}

        <div className="toolbar-group">
          <label>Año</label>
          <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))}>
            {availableYears.map((year) => <option key={year} value={year}>{year}</option>)}
          </select>
        </div>

        <div className="toolbar-group">
          <label>Día de corte</label>
          <input type="number" value={cutoffDayInput} onChange={(e) => setCutoffDayInput(e.target.value)} />
        </div>

        <div className="toolbar-group">
          <label>Nivel de Zoom</label>
          <div className="toolbar-controls">
            <select value={zoomLevel} onChange={(e) => setZoomLevel(e.target.value as any)}>
              <option value="anual">Anual</option>
              <option value="semestral">Semestral</option>
              <option value="trimestral">Trimestral</option>
              <option value="mensual">Mensual</option>
              <option value="semanal">Semanal</option>
              <option value="diaria">Diaria</option>
            </select>
          </div>
        </div>

        <div className="toolbar-actions">
          <button onClick={goToToday} className="btn-today">
            Ir a Hoy
          </button>
          {scheduleMode === "specific" && (
            <button onClick={() => {
              setSelectedFrontId(null);
              setViewModePreset("general");
            }} className="btn-back">
              <ChevronLeft size={14} /> Volver al General
            </button>
          )}
        </div>
      </nav>

      {/* CONTENEDOR PRINCIPAL */}
      <main className="timeline-main-content">
        {(projectsLoading || scheduleLoading) && (
          <div className="loading-state">
            <Loader2 size={24} className="spinner" /> Cargando datos...
          </div>
        )}

        {/* --- MODO CRONOGRAMA (GANTT) --- */}
        {!projectsLoading && !scheduleLoading && selectedProjectId && mainMode === "schedule" && (
          <section className="gantt-section">
            <header className="gantt-header-row">
              <div className="gantt-col-frente">Frente</div>
              <div className="gantt-col-info">
                <span>Descripción</span>
                <span>Inicio</span>
                <span>Fin</span>
                <span>Días</span>
                <span>%</span>
              </div>
              <div className="gantt-col-timeline">
                {periods.map((period) => (
                  <div key={period.key} className="timeline-period-header">{period.label}</div>
                ))}
              </div>
            </header>

            {todayPercent !== null && (
              <div className="gantt-today-line" style={{ left: `calc(var(--left-panel-width) + ((100% - var(--left-panel-width)) * ${todayPercent / 100}))` }}>
                <span className="gantt-today-label">HOY</span>
              </div>
            )}

            <div className="gantt-body">
              {scheduleMode === "specific" ? (
                // MODO ESPECÍFICO
                specificSections.length === 0 ? (
                  <p className="no-projects-msg" style={{textAlign: 'center', padding: '2rem'}}>No hay tareas para este proyecto.</p>
                ) : (
                  specificSections.map((front) => (
                    <article key={front.frontId} className="gantt-front-group">
                      <h2 className="front-title">Frente: {front.frontCode} - {front.frontName}</h2>
                      {showSectorsToggle && front.sectors.map((sector) => (
                        <div key={sector.sectorId} className="gantt-sector-group">
                          <h3 className="sector-title">Sector: {sector.sectorName}</h3>
                          {showTasksToggle && (
                            <div className="gantt-tasks-container">
                              {sector.rows.map((row) => {
                                const bar = getBarLayout(row.start, row.end);
                                const isSelected = selectedSpecificTask?.taskId === row.taskId;
                                return (
                                  <div key={row.key} className={`gantt-task-row ${isSelected ? 'selected' : ''}`}>
                                    <div 
                                      className="task-info-panel"
                                      onContextMenu={(e) => { e.preventDefault(); setSelectedSpecificTask(row); }}
                                    >
                                      <span className="task-name">{row.taskName}</span>
                                      <span>{formatDate(row.start)}</span>
                                      <span>{formatDate(row.end)}</span>
                                      <span>{row.durationDays}</span>
                                      <span className="text-center font-semibold text-emerald-600">
                                      {Math.round(selectedTaskRestrictions.reduce((acc, r) => acc + (Number(r.progress_percent) || 0), 0) / (selectedTaskRestrictions.length || 1))}%
                                    </span>
                                    </div>
  
                                    <div 
                                      className="task-timeline-panel"
                                      onContextMenu={(e) => { e.preventDefault(); setSelectedSpecificTask(row); }}
                                    >
                                      <div className="timeline-grid-lines">
                                        {periods.map(p => <div key={p.key} className="grid-line" />)}
                                      </div>
                                      {bar && (
                                        <div 
                                          className="task-bar" 
                                          style={{ left: `${bar.leftPct}%`, width: `${bar.widthPct}%`, backgroundColor: row.color }}
                                        >
                                          <span className="bar-label-start">{formatDate(row.start)}</span>
                                          <span className="bar-label-end">{formatDate(row.end)}</span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      ))}
                    </article>
                  ))
                )
              ) : (
                
                generalSections.length === 0 ? (
                  <p className="no-projects-msg" style={{textAlign: 'center', padding: '2rem'}}>No hay tareas generales para este proyecto.</p>
                ) : (
                  generalSections.map((front) => (
                    <article key={front.frontId} className="gantt-front-group">
                       <h2 className="front-title">Frente: {front.frontName}</h2>
                       <div className="gantt-tasks-container">
                        {front.rows.map((row) => {
                          const bar = getBarLayout(row.start, row.end);
                          return (
                            <div key={row.key} className="gantt-task-row cursor-pointer hover-bg" title="Clic para ver detalle específico">
                              <div 
                                className="task-info-panel"
                                onClick={() => {
                                  setSelectedFrontId(front.frontId);
                                  setViewModePreset("especifico");
                                }}
                              >
                                <span className="task-name text-blue-600 hover:underline">{row.taskName}</span>
                                <span>{formatDate(row.start)}</span>
                                <span>{formatDate(row.end)}</span>
                                <span>{row.durationDays}</span>
                                <span>0%</span>
                              </div>
  
                              <div 
                                className="task-timeline-panel"
                                onClick={() => {
                                  setSelectedFrontId(front.frontId);
                                  setViewModePreset("especifico");
                                }}
                              >
                                <div className="timeline-grid-lines">
                                  {periods.map(p => <div key={p.key} className="grid-line" />)}
                                </div>
                                {bar && (
                                  <div 
                                    className="task-bar" 
                                    style={{ left: `${bar.leftPct}%`, width: `${bar.widthPct}%`, background: `linear-gradient(90deg, ${row.color} 0%, #4f46e5 100%)` }}
                                  >
                                    <span className="bar-label-start">{formatDate(row.start)}</span>
                                    <span className="bar-label-end">{formatDate(row.end)}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </article>
                  ))
                )
              )}
            </div>
          </section>
        )}

        {/* --- MODO TIEMPO-CAMINO (PATH CHART) --- */}
        {!projectsLoading && !scheduleLoading && mainMode === "path" && (
          <section className="path-chart-section">
            <div className="path-chart-controls">
              <button id="resetPathZoom">Reiniciar zoom</button>
              <button id="copyPathImage">Copiar imágen</button>
              <label><input type="checkbox" id="toggleDualYAxis" defaultChecked /> Mostrar fechas en ambos lados</label>
              <label><input type="checkbox" id="togglePathLabels" defaultChecked /> Mostrar etiquetas</label>
            </div>
            <div className="canvas-container">
              <canvas id="timeChainageCanvas"></canvas>
            </div>
          </section>
        )}
      </main>

      
      {viewModePreset === "especifico" && (
        <aside className="restrictions-panel">
          <header className="restrictions-header">
            <h3>Restricciones de la tarea</h3>
            {selectedSpecificTask ? (
              <p>{selectedSpecificTask.frontName} / {selectedSpecificTask.sectorName} / {selectedSpecificTask.taskName}</p>
            ) : (
              <p>Haz clic derecho en una tarea para ver sus restricciones.</p>
            )}
          </header>
          
          <div className="restrictions-content">
            {selectedTaskRestrictionsLoading && <Loader2 className="spinner" />}
            {(!selectedTaskRestrictionsLoading && selectedTaskRestrictions.length === 0) && (
              <p className="empty-state">No hay restricciones registradas.</p>
            )}
            {selectedTaskRestrictions.length > 0 && (
              <table className="restrictions-table">
                <thead>
                  <tr>
                    <th>Proyecto</th>
                    <th>Restricción</th>
                    <th>Descripción</th>
                    <th>Miembros</th>
                    <th>Inicio</th>
                    <th>Fin</th>
                    <th>Prioridad</th>
                    <th>Avance</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedTaskRestrictions.map(restriction => (
                    <tr key={restriction.id}>
                      <td>{restriction.projectName}</td>
                      <td>{restriction.name}</td>
                      <td>{restriction.description}</td>
                      

                      <td className="border-b border-slate-100 py-3 pr-3 text-sm">
                        <div className="flex flex-col gap-1">
                          {restriction.members && restriction.members !== "Sin equipo asignado" ? (
                            restriction.members.split(',').map((member: string, idx: number) => (
                              <div 
                                key={idx} 
                                className="flex items-center gap-2 px-2 py-1 bg-white border border-slate-200 rounded-md shadow-sm"
                              >
                                {/* Un pequeño punto indicador */}
                                <div className="w-1.5 h-1.5 rounded-full bg-indigo-500"></div>
                                <span className="text-xs font-semibold text-slate-700 truncate">
                                  {member.trim()}
                                </span>
                              </div>
                            ))
                          ) : (
                            <span className="text-slate-400 text-xs italic">Sin equipo</span>
                          )}
                        </div>
                      </td>

                      <td>{restriction.planned_start_date}</td>
                      <td>{restriction.planned_end_date}</td>
                      <td><span className={`badge priority-${restriction.priority.toLowerCase()}`}>{restriction.priority}</span></td>
                      <td>
                        <progress value={restriction.progress_percent} max="100" />
                        <span>{restriction.progress_percent}%</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

export default function TimelinePage() {
  return (
    <Suspense fallback={<Loader2 className="spinner" />}>
      <TimelineContent />
    </Suspense>
  )
}