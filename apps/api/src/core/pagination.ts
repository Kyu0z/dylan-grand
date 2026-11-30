import { BadRequestException } from '@nestjs/common';

export type PageRequest = { page: number; pageSize: number };

export function readPagination(page?: string, pageSize?: string): PageRequest | undefined {
  if (page === undefined && pageSize === undefined) return undefined;
  const p = page === undefined ? 1 : Number(page);
  const size = pageSize === undefined ? 5 : Number(pageSize);
  if ((page !== undefined && (typeof page !== 'string' || !/^\d+$/.test(page))) || (pageSize !== undefined && (typeof pageSize !== 'string' || !/^\d+$/.test(pageSize))) || !Number.isSafeInteger(p) || p < 1 || ![5, 10, 20, 50].includes(size)) {
    throw new BadRequestException('Invalid pagination. Page must be positive; pageSize must be 5, 10, 20 or 50.');
  }
  return { page: p, pageSize: size };
}

export async function paginate<T>(request: PageRequest, count: () => Promise<number>, find: (skip: number, take: number) => Promise<T[]>) {
  const totalItems = await count();
  const totalPages = Math.ceil(totalItems / request.pageSize);
  const page = Math.max(1, Math.min(request.page, totalPages));
  const items = await find((page - 1) * request.pageSize, request.pageSize);
  return { items, pagination: { page, pageSize: request.pageSize, totalItems, totalPages } };
}
