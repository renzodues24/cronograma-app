import { MOCK_PROJECTS } from "../mockDataGenerator";

export function useProjects() {
  
  return {
    data: MOCK_PROJECTS,
    isLoading: false,
    error: null,
  };
}