import { getMockRestrictions } from "../mockDataGenerator";

export function useRestrictions(taskId: string) {
  if (!taskId) return { data: [], isLoading: false };

  const data = getMockRestrictions(taskId);

  return {
    data: data,
    isLoading: false,
    error: null,
  };
}