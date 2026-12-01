export const ADMIN_MATCHES_PAGE_SIZE: number;
export const ADMIN_MATCH_SEARCH_MAX_LENGTH: number;

export function sanitizeAdminMatchSearch(value: string | null | undefined): string;
export function clampAdminMatchPageSize(value: number | string | null | undefined): number;
export function clampAdminMatchPage(value: number | string | null | undefined): number;
export function adminMatchTotalPages(total: number, pageSize?: number): number;
