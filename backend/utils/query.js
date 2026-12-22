/**
 * Helpers that turn URL query strings into MongoDB queries, used by every list endpoint.
 *
 *   GET /api/players?page=2&limit=10&sort=-stats.wins&search=ali&sport=<id>
 *
 *   const { page, limit, skip } = paging(req.query);
 *   const sort = sorting(req.query.sort, ['name', 'stats.wins'], 'name');
 *   const result = await paginate(Player, filter, { page, limit, skip, sort, populate });
 *   res.json({ success: true, ...result });   // -> { data: [...], pagination: {...} }
 */
const mongoose = require('mongoose');
const ApiError = require('./ApiError');

/** page (default 1) and limit (default 10, max 100) -> skip */
function paging(query, defaultLimit = 10) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * "-stats.wins" -> { 'stats.wins': -1, _id: 1 }. Only fields in `allowed` can be sorted
 * (sorting on an unindexed or unknown field is refused silently and the default is used).
 * _id is added as a tie-breaker so pages never repeat or skip documents.
 */
function sorting(sortParam, allowed, fallback) {
  const wanted = typeof sortParam === 'string' && sortParam ? sortParam : fallback;
  const field = wanted.replace(/^-/, '');
  const chosen = allowed.includes(field) ? wanted : fallback;
  const key = chosen.replace(/^-/, '');
  return { [key]: chosen.startsWith('-') ? -1 : 1, _id: 1 };
}

/** Escapes user input before it is used inside a regular expression */
function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive "contains" match on several fields: { $or: [{ name: /ali/i }, ...] } */
function regexSearch(text, fields) {
  const re = new RegExp(escapeRegex(text.trim()), 'i');
  return { $or: fields.map((f) => ({ [f]: re })) };
}

/** Throws 400 if a query parameter is not a valid ObjectId; returns it as an ObjectId */
function toObjectId(value, label = 'id') {
  if (!mongoose.isValidObjectId(value)) throw new ApiError(400, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}

/** Copies simple equality filters from the query string (empty values are ignored) */
function pickFilters(query, fields) {
  const filter = {};
  for (const [param, spec] of Object.entries(fields)) {
    const value = query[param];
    if (value === undefined || value === '') continue;
    const opts = typeof spec === 'string' ? { field: spec } : spec;
    const field = opts.field || param;
    if (opts.objectId) filter[field] = toObjectId(value, param);
    else if (opts.enum && !opts.enum.includes(value)) throw new ApiError(400, `${param} must be one of: ${opts.enum.join(', ')}`);
    else if (opts.regex) filter[field] = new RegExp(`^${escapeRegex(value.trim())}$`, 'i');
    else filter[field] = value;
  }
  return filter;
}

/** Runs find() + countDocuments() in parallel and returns { data, pagination } */
async function paginate(Model, filter, { page, limit, skip, sort, populate = [], select, lean = true }) {
  let query = Model.find(filter).sort(sort).skip(skip).limit(limit);
  if (select) query = query.select(select);
  for (const p of [].concat(populate)) query = query.populate(p);
  if (lean) query = query.lean({ virtuals: false });
  const [data, total] = await Promise.all([query, Model.countDocuments(filter)]);
  return { data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

/**
 * Search box helper for collections that have a TEXT INDEX.
 * 1. tries a $text query (uses the text index, matches whole words: "ali" finds "Ali Khan")
 * 2. if that finds nothing (e.g. a half-typed word "al"), falls back to a regex "contains" match
 */
async function paginateWithSearch(Model, baseFilter, search, regexFields, options) {
  if (!search || !search.trim()) return paginate(Model, baseFilter, options);
  const textResult = await paginate(Model, { ...baseFilter, $text: { $search: search.trim() } }, options);
  if (textResult.pagination.total > 0) return textResult;
  return paginate(Model, { ...baseFilter, ...regexSearch(search, regexFields) }, options);
}

/** Keeps only the listed keys of an object (protects against mass-assignment) */
function pick(source, keys) {
  const out = {};
  keys.forEach((k) => { if (source[k] !== undefined) out[k] = source[k]; });
  return out;
}

module.exports = { paging, sorting, escapeRegex, regexSearch, toObjectId, pickFilters, paginate, paginateWithSearch, pick };
