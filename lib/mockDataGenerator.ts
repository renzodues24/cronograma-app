// lib/mockDataGenerator.ts

// ==========================================
// 1. UTILIDADES BÁSICAS Y CATÁLOGOS GLOBALES
// ==========================================
const PRIORITIES = [
  { id: "p1", name: "Crítica" },
  { id: "p2", name: "Alta" },
  { id: "p3", name: "Media" },
  { id: "p4", name: "Baja" },
];

const COLORS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6", "#6366f1", "#a855f7", "#ec4899"];

// Generar 100 usuarios globales para armar los equipos
export const MOCK_USERS = Array.from({ length: 100 }, (_, i) => ({
  id: `usr-${i + 1}`,
  full_name: `Ingeniero ${['Pérez', 'Gómez', 'Rodríguez', 'López', 'Díaz', 'Martínez', 'García', 'Sánchez', 'Romero', 'Flores'][i % 10]} ${i + 1}`
}));

export const MOCK_PRIORITIES = PRIORITIES;

const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const randomItem = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const randomDate = (startYear: number, endYear: number) => {
  const start = new Date(startYear, 0, 1).getTime();
  const end = new Date(endYear, 11, 31).getTime();
  const date = new Date(start + Math.random() * (end - start));
  return date.toISOString().split('T')[0]; // YYYY-MM-DD
};
const randomProgressive = () => `${randomInt(0, 5)}+${String(randomInt(0, 999)).padStart(3, '0')}`;

// ==========================================
// 2. GENERADOR DE PROYECTOS (30 Proyectos)
// ==========================================
export const MOCK_PROJECTS = Array.from({ length: 30 }, (_, i) => ({
  id: `prj-${i + 1}`,
  code: `PRJ-${String(i + 1).padStart(3, '0')}`,
  name: `Proyecto de Infraestructura Vial ${i + 1} - ${['Norte', 'Sur', 'Este', 'Oeste', 'Centro'][i % 5]}`,
}));

// ==========================================
// 3. GENERADOR DE CRONOGRAMAS (GANTT)
// ==========================================
// Almacenamiento en memoria para las restricciones generadas dinámicamente
export const MOCK_RESTRICTIONS_DB: Record<string, any[]> = {};

export function generateScheduleForProject(projectId: string) {
  const numFronts = randomInt(2, 4); // 2 a 4 frentes por proyecto
  const general = [];
  const specific = [];

  for (let f = 1; f <= numFronts; f++) {
    const frontId = `${projectId}-f${f}`;
    const frontCode = `F${f}`;
    const frontName = `Frente Principal ${f}`;
    
    const numSectors = randomInt(2, 3);
    const sectors = [];
    const generalTasks = [];

    for (let s = 1; s <= numSectors; s++) {
      const sectorId = `${frontId}-s${s}`;
      const sectorName = `Sector ${s} (Km ${s*10} - Km ${s*10 + 5})`;
      
      const numTasks = randomInt(3, 6); // Asegura mínimo 5-6 tareas en total por proyecto
      const specificTasks = [];

      for (let t = 1; t <= numTasks; t++) {
        const taskId = `${sectorId}-t${t}`;
        const taskName = randomItem([
          "Movimiento de tierras", "Perfilado y compactado", "Colocación de base", 
          "Imprimación asfáltica", "Carpeta asfáltica", "Señalización", "Obras de arte", "Cunetas"
        ]) + ` - Fase ${t}`;
        
        // Fechas lógicas (año 2026 para que se vean hoy)
        const startDate = randomDate(2026, 2026);
        const endObj = new Date(startDate);
        endObj.setDate(endObj.getDate() + randomInt(5, 45)); // Duración entre 5 y 45 días
        const endDate = endObj.toISOString().split('T')[0];
        
        const color = randomItem(COLORS);

        // Tarea Específica
        const sTask = {
          task_id: taskId,
          task_code: `T-${String(t).padStart(3, '0')}`,
          task_name: taskName,
          planned_start_date: startDate,
          planned_end_date: endDate,
          timeline_color: color,
          start_progressive: randomProgressive(),
          end_progressive: randomProgressive(),
        };
        specificTasks.push(sTask);

        // Agrupar en Tarea General (Simulación: misma tarea pero a nivel frente)
        generalTasks.push({
          task_name: `General: ${taskName.split(' - ')[0]}`,
          planned_start_date: startDate,
          planned_end_date: endDate,
          timeline_color: color,
        });

        // ---------------------------------------------------------
        // 4. GENERAR RESTRICCIONES Y EQUIPOS PARA ESTA TAREA
        // ---------------------------------------------------------
        const numRestrictions = randomInt(1, 3);
        const restrictionsForTask = [];
        
        for (let r = 1; r <= numRestrictions; r++) {
          // Seleccionar entre 5 y 10 miembros únicos del pool global para este equipo
          const teamSize = randomInt(5, 10);
          const shuffledUsers = [...MOCK_USERS].sort(() => 0.5 - Math.random());
          const teamMembers = shuffledUsers.slice(0, teamSize).map(u => u.full_name).join(', ');

          restrictionsForTask.push({
            id: `rest-${taskId}-${r}`,
            name: `Restricción ${r}: ${randomItem(['Falta de material', 'Permiso municipal pendiente', 'Lluvias intensas', 'Falla de maquinaria', 'Retraso de proveedor'])}`,
            description: `Se requiere liberar esta restricción para continuar con la tarea ${taskName}.`,
            priority_id: randomItem(PRIORITIES).id,
            planned_start_date: startDate,
            planned_end_date: endDate,
            actual_end_date: null,
            progress_percent: randomInt(0, 100),
            // Simulamos el join de miembros como un string ya formateado para facilitar la tabla
            members: teamMembers 
          });
        }
        MOCK_RESTRICTIONS_DB[taskId] = restrictionsForTask;
      }

      sectors.push({
        sector_id: sectorId,
        sector_name: sectorName,
        tasks: specificTasks
      });
    }

    general.push({ front_id: frontId, front_code: frontCode, front_name: frontName, tasks: generalTasks });
    specific.push({ front_id: frontId, front_code: frontCode, front_name: frontName, sectors: sectors });
  }

  return { general, specific };
}

// Inicializar un caché para no regenerar el schedule cada vez que cambias de pestaña
const SCHEDULE_CACHE: Record<string, any> = {};

export function getMockSchedule(projectId: string) {
  if (!SCHEDULE_CACHE[projectId]) {
    SCHEDULE_CACHE[projectId] = generateScheduleForProject(projectId);
  }
  return SCHEDULE_CACHE[projectId];
}

export function getMockRestrictions(taskId: string) {
  return MOCK_RESTRICTIONS_DB[taskId] || [];
}