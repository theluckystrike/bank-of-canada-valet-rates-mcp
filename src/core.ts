// Pure domain logic for Bank of Canada Valet API (https://www.bankofcanada.ca/valet/).
import type { FetchText } from './types.js';

export const REPO = 'bank-of-canada-valet-rates-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const VALET_BASE = 'https://www.bankofcanada.ca/valet';

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateDate(label: string, val?: string): string | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  if (!DATE_RE.test(trimmed)) {
    throw new InputError(`${label} must be formatted as YYYY-MM-DD (e.g. "2026-11-01").`);
  }
  return trimmed;
}

function buildRangeQuery(opts: { recent?: number; start_date?: string; end_date?: string }, defaultRecent = 5): URLSearchParams {
  const qs = new URLSearchParams();
  const start = validateDate('start_date', opts.start_date);
  const end = validateDate('end_date', opts.end_date);
  if (start) qs.set('start_date', start);
  if (end) qs.set('end_date', end);
  if (!start && !end) {
    const recent = opts.recent ?? defaultRecent;
    if (!Number.isInteger(recent) || recent < 1 || recent > 365) {
      throw new InputError('recent must be an integer between 1 and 365.');
    }
    qs.set('recent', String(recent));
  }
  return qs;
}

function normalizeFxSeries(currencies?: string): string[] {
  if (!currencies || !currencies.trim()) return ['FXUSDCAD'];
  const parts = currencies
    .split(/[\s,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 10) {
    throw new InputError('currencies must contain between 1 and 10 currency codes or FX series (e.g. "USD,EUR" or "FXUSDCAD").');
  }
  return parts.map((p) => {
    if (/^FX[A-Z]{3}CAD$/.test(p)) return p;
    if (/^[A-Z]{3}$/.test(p)) return `FX${p}CAD`;
    throw new InputError(`Invalid FX currency or series "${p}". Expected 3-letter ISO code (e.g. "USD") or Valet series (e.g. "FXUSDCAD").`);
  });
}

function parseSeriesList(series: string): string[] {
  const parts = series
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > 10) {
    throw new InputError('series must contain between 1 and 10 Bank of Canada Valet series codes.');
  }
  for (const p of parts) {
    if (!/^[A-Za-z0-9._-]+$/.test(p)) {
      throw new InputError(`Invalid Valet series code "${p}".`);
    }
  }
  return parts;
}

function formatObservations(rawObs: any[]): Array<{ date: string; values: Record<string, number | string> }> {
  if (!Array.isArray(rawObs)) return [];
  return rawObs.map((row) => {
    const date = String(row?.d ?? '');
    const values: Record<string, number | string> = {};
    for (const [k, v] of Object.entries(row ?? {})) {
      if (k === 'd') continue;
      const rawVal = (v as any)?.v ?? v;
      const num = typeof rawVal === 'string' && rawVal !== '' && !Number.isNaN(Number(rawVal)) ? Number(rawVal) : rawVal;
      values[k] = num;
    }
    return { date, values };
  });
}

function formatSeriesMeta(detail: Record<string, any> | undefined) {
  if (!detail || typeof detail !== 'object') return {};
  const out: Record<string, { label: string; description: string }> = {};
  for (const [k, v] of Object.entries(detail)) {
    out[k] = {
      label: String(v?.label ?? k),
      description: String(v?.description ?? ''),
    };
  }
  return out;
}

export async function getFxRatesCad(
  fetchText: FetchText,
  args: { currencies?: string; recent?: number; start_date?: string; end_date?: string }
) {
  const series = normalizeFxSeries(args.currencies);
  const qs = buildRangeQuery(args, 5);
  const url = `${VALET_BASE}/observations/${series.join(',')}/json?${qs.toString()}`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const observations = formatObservations(data?.observations);
  const latest = observations[observations.length - 1] ?? null;
  const seriesDetail = formatSeriesMeta(data?.seriesDetail);
  const latestSummary = latest
    ? `${latest.date}: ${Object.entries(latest.values)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}`
    : 'no observations returned';
  return {
    series,
    count: observations.length,
    latest,
    series_detail: seriesDetail,
    observations,
    source_url: url,
    summary: `Bank of Canada CAD FX rates (${series.join(', ')}): ${observations.length} observation(s). Latest ${latestSummary}.`,
  };
}

export async function getSeriesObservations(
  fetchText: FetchText,
  args: { series: string; recent?: number; start_date?: string; end_date?: string }
) {
  const codes = parseSeriesList(args.series);
  const qs = buildRangeQuery(args, 10);
  const url = `${VALET_BASE}/observations/${codes.join(',')}/json?${qs.toString()}`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const observations = formatObservations(data?.observations);
  const latest = observations[observations.length - 1] ?? null;
  const seriesDetail = formatSeriesMeta(data?.seriesDetail);
  return {
    series: codes,
    count: observations.length,
    latest,
    series_detail: seriesDetail,
    observations,
    source_url: url,
    summary: `Retrieved ${observations.length} observation(s) for Bank of Canada series ${codes.join(', ')}.`,
  };
}

export async function getBondYields(
  fetchText: FetchText,
  args: { recent?: number; start_date?: string; end_date?: string }
) {
  const qs = buildRangeQuery(args, 3);
  const url = `${VALET_BASE}/observations/group/bond_yields_benchmark/json?${qs.toString()}`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const observations = formatObservations(data?.observations);
  const latest = observations[observations.length - 1] ?? null;
  const groupLabel = String(data?.groupDetail?.label ?? 'Selected benchmark bond yields');
  const seriesDetail = formatSeriesMeta(data?.seriesDetail);
  return {
    group: 'bond_yields_benchmark',
    label: groupLabel,
    count: observations.length,
    latest,
    series_detail: seriesDetail,
    observations,
    source_url: url,
    summary: `${groupLabel}: ${observations.length} observation date(s).${latest ? ` Latest date ${latest.date} (${Object.keys(latest.values).length} benchmark tenors).` : ''}`,
  };
}

export async function getPolicyInterestRate(
  fetchText: FetchText,
  args: { recent?: number; start_date?: string; end_date?: string }
) {
  const qs = buildRangeQuery(args, 10);
  const url = `${VALET_BASE}/observations/V39079/json?${qs.toString()}`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 300 }));
  const observations = formatObservations(data?.observations);
  const latest = observations[observations.length - 1] ?? null;
  const latestRate = latest?.values?.V39079 ?? null;
  return {
    series: 'V39079',
    label: String(data?.seriesDetail?.V39079?.label ?? 'Target for the overnight rate (business daily)'),
    count: observations.length,
    latest_date: latest?.date ?? null,
    latest_rate_percent: latestRate,
    observations: observations.map((o) => ({ date: o.date, rate_percent: o.values.V39079 ?? null })),
    source_url: url,
    summary: `Bank of Canada policy interest rate (V39079): ${latestRate !== null ? `${latestRate}% as of ${latest?.date}` : 'no observations returned'} (${observations.length} observation(s)).`,
  };
}

export async function listValetGroups(
  fetchText: FetchText,
  args: { query?: string; limit?: number }
) {
  const limit = args.limit ?? 25;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new InputError('limit must be an integer between 1 and 100.');
  }
  const url = `${VALET_BASE}/lists/groups/json`;
  const data = JSON.parse(await fetchText(url, { cacheTtl: 3600 }));
  const rawGroups = data?.groups && typeof data.groups === 'object' ? data.groups : {};
  const q = args.query?.trim().toLowerCase() ?? '';
  const matched = Object.entries(rawGroups)
    .map(([id, g]: [string, any]) => ({
      id,
      label: String(g?.label ?? ''),
      description: String(g?.description ?? ''),
      link: String(g?.link ?? ''),
    }))
    .filter((g) => !q || g.id.toLowerCase().includes(q) || g.label.toLowerCase().includes(q) || g.description.toLowerCase().includes(q));
  const groups = matched.slice(0, limit);
  return {
    query: args.query ?? null,
    total_matched: matched.length,
    returned: groups.length,
    groups,
    source_url: url,
    summary: `Matched ${matched.length} Bank of Canada Valet group(s)${q ? ` for "${args.query}"` : ''}, returning ${groups.length}.`,
  };
}
