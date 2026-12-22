/**
 * Paginated list controller used by the list pages.
 * Search, filtering, sorting and pagination all happen IN MONGODB
 * (query params -> $match / $sort / $skip / $limit) - the browser only renders one page.
 *
 *   const list = createList({
 *     endpoint: '/players', container, paginationEl, filtersEl,
 *     sort: 'name', render: (rows, res, list) => { ... },
 *   });
 *   list.load();
 */
import { api } from './api.js';
import { $$, debounce, loadInto, renderPagination } from './ui.js';

/** Reads every [data-filter] control inside `root` into { name: value } */
export function readFilters(root) {
  const params = {};
  if (!root) return params;
  $$('[data-filter]', root).forEach((el) => {
    const value = el.type === 'checkbox' ? (el.checked ? 'true' : '') : el.value.trim();
    if (value) params[el.dataset.filter] = value;
  });
  return params;
}

export function createList({ endpoint, container, paginationEl, filtersEl, sort = '', limit = 10, extraParams = () => ({}), render }) {
  const state = { page: 1, sort, limit, lastResponse: null };

  async function load() {
    const ok = await loadInto(container, async () => {
      const params = { ...readFilters(filtersEl), ...extraParams(), page: state.page, limit: state.limit, sort: state.sort };
      const res = await api.get(typeof endpoint === 'function' ? endpoint() : endpoint, params);
      state.lastResponse = res;
      render(res.data, res, list);
      renderPagination(paginationEl, res.pagination, (page) => { state.page = page; load(); });
      return true;
    });
    if (!ok && paginationEl) paginationEl.classList.add('hidden');
  }

  const list = {
    state,
    load,
    reload: load,
    reset() { state.page = 1; return load(); },
    setSort(next) { state.sort = next; state.page = 1; return load(); },
  };

  if (filtersEl) {
    const onChange = () => list.reset();
    const onType = debounce(onChange, 350);
    $$('[data-filter]', filtersEl).forEach((el) => {
      el.addEventListener(el.tagName === 'INPUT' && el.type !== 'checkbox' ? 'input' : 'change', el.tagName === 'INPUT' && el.type !== 'checkbox' ? onType : onChange);
    });
  }
  return list;
}

/** Find a row of the last loaded page by id (for edit buttons) */
export function findRow(list, id) {
  return list.state.lastResponse?.data?.find((row) => String(row._id) === String(id));
}
