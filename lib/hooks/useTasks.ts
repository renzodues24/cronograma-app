export type ScheduleTaskItem = {
  task_id?: string
  task_code?: string
  task_name: string
  planned_start_date: string
  planned_end_date: string
  start_progressive?: string
  end_progressive?: string
  timeline_color?: string
}

const scheduleData = {
  project_id: "uuid",
  selected_front_id: "uuid-opcional",
  general: [
    {
      front_id: "uuid",
      front_code: "F01",
      front_name: "Frente 1",
      front_display_order: 1,
      tasks: [
        {
          task_id: "uuid-opcional",
          task_code: "T-001",
          task_name: "Excavación",
          task_sort_order: 1,
          planned_start_date: "2026-05-01",
          planned_end_date: "2026-05-10",
          start_progressive: "0+000",
          end_progressive: "0+500",
          timeline_color: "#0f4da8",
        },
      ],
    },
  ],
  specific: [
    {
      front_id: "uuid",
      front_code: "F01",
      front_name: "Frente 1",
      front_display_order: 1,
      sectors: [
        {
          sector_id: "uuid",
          sector_code: "S01",
          sector_name: "Sector A",
          sector_display_order: 1,
          tasks: [
            {
              task_id: "uuid-opcional",
              task_code: "T-001",
              task_name: "Excavación",
              task_sort_order: 1,
              planned_start_date: "2026-05-01",
              planned_end_date: "2026-05-10",
              start_progressive: "0+000",
              end_progressive: "0+500",
              timeline_color: "#0f4da8",
            },
          ],
        },
      ],
    },
  ],
}

export function useProjectSchedule(projectId?: string, frontId?: string) {
  return {
    data: scheduleData,
    isLoading: false,
  }
}