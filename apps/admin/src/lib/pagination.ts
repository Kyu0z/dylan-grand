export const PAGE_SIZES = [5, 10, 20, 50] as const;
export type Pagination = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
};
export type PageResult<T> = { items: T[]; pagination: Pagination };
export type PageControl = Pagination & {
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
};

export function pageMeta(totalItems: number, page: number, pageSize: number): Pagination {
  const totalPages = Math.ceil(totalItems / pageSize);
  return { totalItems, totalPages, pageSize, page: Math.max(1, Math.min(page, totalPages)) };
}

export function pageRange(meta: Pagination) {
  return {
    first: meta.totalItems ? (meta.page - 1) * meta.pageSize + 1 : 0,
    last: Math.min(meta.totalItems, meta.page * meta.pageSize),
  };
}
