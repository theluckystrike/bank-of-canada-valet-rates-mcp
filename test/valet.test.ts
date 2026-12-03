import { describe, expect, it } from 'vitest';
import {
  getBondYields,
  getFxRatesCad,
  getPolicyInterestRate,
  getSeriesObservations,
  InputError,
  listValetGroups,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const FX_JSON = JSON.stringify({
  seriesDetail: {
    FXUSDCAD: { label: 'USD/CAD', description: 'Daily average exchange rate of the US dollar in Canadian dollars.' },
  },
  observations: [
    { d: '2026-12-01', FXUSDCAD: { v: '1.4210' } },
    { d: '2026-12-02', FXUSDCAD: { v: '1.4235' } },
  ],
});

const POLICY_JSON = JSON.stringify({
  seriesDetail: {
    V39079: { label: 'Target for the overnight rate (business daily)', description: 'Policy interest rate.' },
  },
  observations: [
    { d: '2026-12-02', V39079: { v: '3.25' } },
  ],
});

const BONDS_JSON = JSON.stringify({
  groupDetail: { label: 'Selected benchmark bond yields' },
  seriesDetail: {
    'BD.CDN.2YR.DQ.YLD': { label: '2 year', description: '2-year benchmark bond yield' },
    'BD.CDN.10YR.DQ.YLD': { label: '10 year', description: '10-year benchmark bond yield' },
  },
  observations: [
    { d: '2026-12-02', 'BD.CDN.2YR.DQ.YLD': { v: '2.95' }, 'BD.CDN.10YR.DQ.YLD': { v: '3.22' } },
  ],
});

const GROUPS_JSON = JSON.stringify({
  groups: {
    FX_RATES_DAILY: { label: 'Daily exchange rates', description: 'Daily CAD FX rates', link: 'https://www.bankofcanada.ca/valet/groups/FX_RATES_DAILY' },
    bond_yields_benchmark: { label: 'Selected benchmark bond yields', description: 'Canadian benchmark bonds', link: 'https://www.bankofcanada.ca/valet/groups/bond_yields_benchmark' },
    CPI_MONTHLY: { label: 'Consumer Price Index', description: 'Monthly inflation measures', link: 'https://www.bankofcanada.ca/valet/groups/CPI_MONTHLY' },
  },
});

const mockFetch: FetchText = async (url) => {
  if (url.includes('/observations/group/bond_yields_benchmark/json')) return BONDS_JSON;
  if (url.includes('/observations/V39079/json')) return POLICY_JSON;
  if (url.includes('/observations/FX')) return FX_JSON;
  if (url.includes('/lists/groups/json')) return GROUPS_JSON;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('bank-of-canada-valet-rates-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'get_fx_rates_cad',
      'get_series_observations',
      'get_bond_yields',
      'get_policy_interest_rate',
      'list_valet_groups',
    ]);
  });

  it('getFxRatesCad normalizes 3-letter ISO currency codes and parses numeric values', async () => {
    const res = await getFxRatesCad(mockFetch, { currencies: 'usd', recent: 2 });
    expect(res.series).toEqual(['FXUSDCAD']);
    expect(res.count).toBe(2);
    expect(res.latest?.values.FXUSDCAD).toBe(1.4235);
    expect(res.source_url).toContain('observations/FXUSDCAD/json?recent=2');
  });

  it('getFxRatesCad accepts explicit Valet FX series codes', async () => {
    const res = await getFxRatesCad(mockFetch, { currencies: 'FXUSDCAD', start_date: '2026-12-01', end_date: '2026-12-02' });
    expect(res.source_url).toContain('start_date=2026-12-01');
    expect(res.source_url).toContain('end_date=2026-12-02');
  });

  it('getFxRatesCad rejects invalid currency code', async () => {
    await expect(getFxRatesCad(mockFetch, { currencies: 'BADCODE123' })).rejects.toThrow(InputError);
  });

  it('getSeriesObservations retrieves arbitrary Valet series with metadata', async () => {
    const res = await getSeriesObservations(mockFetch, { series: 'FXUSDCAD', recent: 2 });
    expect(res.count).toBe(2);
    expect(res.series_detail.FXUSDCAD.label).toBe('USD/CAD');
  });

  it('getSeriesObservations rejects malformed date input', async () => {
    await expect(getSeriesObservations(mockFetch, { series: 'FXUSDCAD', start_date: '12/01/2026' })).rejects.toThrow(InputError);
  });

  it('getBondYields returns benchmark tenors and latest date', async () => {
    const res = await getBondYields(mockFetch, { recent: 1 });
    expect(res.count).toBe(1);
    expect(res.latest?.values['BD.CDN.10YR.DQ.YLD']).toBe(3.22);
    expect(res.summary).toContain('2026-12-02');
  });

  it('getPolicyInterestRate returns V39079 overnight target rate', async () => {
    const res = await getPolicyInterestRate(mockFetch, { recent: 1 });
    expect(res.series).toBe('V39079');
    expect(res.latest_rate_percent).toBe(3.25);
    expect(res.latest_date).toBe('2026-12-02');
  });

  it('listValetGroups filters groups by keyword', async () => {
    const res = await listValetGroups(mockFetch, { query: 'bond', limit: 10 });
    expect(res.total_matched).toBe(1);
    expect(res.groups[0].id).toBe('bond_yields_benchmark');
  });

  it('listValetGroups rejects out-of-range limit', async () => {
    await expect(listValetGroups(mockFetch, { limit: 0 })).rejects.toThrow(InputError);
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
