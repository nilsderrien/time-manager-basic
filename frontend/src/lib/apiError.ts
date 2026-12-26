import { isAxiosError } from 'axios';

/** The message of the API error body, or `fallback` when there is none. */
export function apiErrorMessage(error: unknown, fallback: string): string {
  return (
    (isAxiosError(error) && error.response?.data?.error?.message) || fallback
  );
}
