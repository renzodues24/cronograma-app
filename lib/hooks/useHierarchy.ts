export function useRestrictions(taskId?: string) {
  return {
    data: [
      {
        id: "1",
        name: "RESTRICCION 1",
        description: "",
        priority_id: "1",
        progress_percent: 0,
        planned_start_date: "2026-05-27",
        planned_end_date: "2026-05-30",
        actual_end_date: null,
      },
    ],
    isLoading: false,
  }
}