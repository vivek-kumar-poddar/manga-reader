import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Dropdown from '../Dropdown';

type Pagination = {
  page: number;
  pageCount: number;
  size: number;
  sizes: readonly number[];
  setPage: (page: number) => void;
  setSize: (size: number) => void;
};

export function usePagination(
  count: number,
  sizes: readonly number[],
  initialSize = sizes[0],
): Pagination {
  const [size, changeSize] = useState(initialSize);
  const [current, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(count / size));
  return {
    page: Math.min(current, pageCount),
    pageCount,
    size,
    sizes,
    setPage,
    setSize(next) {
      changeSize(next);
      setPage(1);
    },
  };
}

export function pageRows<T>(rows: readonly T[], { page, size }: Pagination) {
  return rows.slice((page - 1) * size, page * size);
}

export function TableFooter({ pagination }: { pagination: Pagination }) {
  const { page, pageCount, size, sizes, setPage, setSize } = pagination;
  return (
    <div className="table-footer">
      <div className="table-pagination" role="group" aria-label="Pagination">
        <button
          type="button"
          className="btn icon"
          aria-label="Previous page"
          disabled={page === 1}
          onClick={() => setPage(page - 1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <span role="status">
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          className="btn icon"
          aria-label="Next page"
          disabled={page === pageCount}
          onClick={() => setPage(page + 1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <div className="table-page-size">
        Rows per page
        <Dropdown
          aria-label="Rows per page"
          value={size}
          onChange={(event) => setSize(Number(event.target.value))}
        >
          {sizes.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Dropdown>
      </div>
    </div>
  );
}
