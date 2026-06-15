import { getMockSchedule } from "../mockDataGenerator";

export type ScheduleTaskItem = any; // Ajusta a tus tipos reales si los tienes

export function useProjectSchedule(projectId: string, frontId?: string) {
  if (!projectId) return { data: null, isLoading: false };

  const data = getMockSchedule(projectId);

  return {
    data: data,
    isLoading: false,
    error: null,
  };
}