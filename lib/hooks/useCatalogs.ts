import { MOCK_USERS, MOCK_PRIORITIES } from "../mockDataGenerator";

export function useUsers() {
  return { data: MOCK_USERS, isLoading: false };
}

export function usePriorities() {
  return { data: MOCK_PRIORITIES, isLoading: false };
}