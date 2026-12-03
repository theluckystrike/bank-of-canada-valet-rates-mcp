// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  getBondYields,
  getFxRatesCad,
  getPolicyInterestRate,
  getSeriesObservations,
  InputError,
  listValetGroups,
  REPO,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'bank-of-canada-valet-rates',
  metaDescription:
    'Live Bank of Canada Valet CAD exchange rates, benchmark bond yields, overnight policy interest rates, and economic time series over MCP.',
  intro:
    'Live Bank of Canada Valet CAD exchange rates, Canadian benchmark bond yields, overnight policy interest rates, and economic time series.',
};

export const TOOL_INFO = [
  {
    name: 'get_fx_rates_cad',
    blurb: 'Fetch daily Bank of Canada exchange rates against CAD for USD, EUR, GBP, JPY, and other major currencies.',
  },
  {
    name: 'get_series_observations',
    blurb: 'Retrieve time-series observations and metadata for any Bank of Canada Valet series code.',
  },
  {
    name: 'get_bond_yields',
    blurb: 'Pull daily Canadian benchmark government bond yields across 2-year through long-term maturities.',
  },
  {
    name: 'get_policy_interest_rate',
    blurb: 'Get the Bank of Canada target for the overnight policy interest rate (series V39079).',
  },
  {
    name: 'list_valet_groups',
    blurb: 'Browse and filter Bank of Canada Valet series groups by keyword.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream Bank of Canada Valet API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'get_fx_rates_cad',
    {
      title: 'Get Bank of Canada CAD FX rates',
      description:
        'Fetch daily average foreign exchange rates against the Canadian dollar (CAD) from Bank of Canada Valet for one or more ISO currency codes (e.g. "USD,EUR,GBP") or Valet FX series codes (e.g. "FXUSDCAD").',
      inputSchema: {
        currencies: z.string().optional().describe('Comma-separated 3-letter ISO currency codes (e.g. "USD,EUR") or Valet codes (e.g. "FXUSDCAD"). Defaults to "FXUSDCAD".'),
        recent: z.number().int().min(1).max(365).optional().describe('Number of recent business-day observations to return (1-365, default 5).'),
        start_date: z.string().optional().describe('Optional start date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional end date in YYYY-MM-DD format.'),
      },
      annotations: { title: 'Get Bank of Canada CAD FX rates', ...RO },
    },
    wrap((a: any) => getFxRatesCad(fetchText, a))
  );

  server.registerTool(
    'get_series_observations',
    {
      title: 'Get Bank of Canada Valet series observations',
      description:
        'Fetch time-series observations and series metadata for any Bank of Canada Valet series code (such as FXUSDCAD, V39079, BD.CDN.10YR.DQ.YLD, or CPI_TRIM).',
      inputSchema: {
        series: z.string().min(1).describe('Comma-separated Valet series codes (e.g. "FXUSDCAD,V39079").'),
        recent: z.number().int().min(1).max(365).optional().describe('Number of recent observations to return (1-365, default 10).'),
        start_date: z.string().optional().describe('Optional start date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional end date in YYYY-MM-DD format.'),
      },
      annotations: { title: 'Get Bank of Canada Valet series observations', ...RO },
    },
    wrap((a: any) => getSeriesObservations(fetchText, a))
  );

  server.registerTool(
    'get_bond_yields',
    {
      title: 'Get Canadian benchmark government bond yields',
      description:
        'Retrieve daily Canadian benchmark government bond yields across 2-year, 3-year, 5-year, 7-year, 10-year, and long-term maturities from Bank of Canada Valet.',
      inputSchema: {
        recent: z.number().int().min(1).max(365).optional().describe('Number of recent business-day observations (1-365, default 3).'),
        start_date: z.string().optional().describe('Optional start date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional end date in YYYY-MM-DD format.'),
      },
      annotations: { title: 'Get Canadian benchmark government bond yields', ...RO },
    },
    wrap((a: any) => getBondYields(fetchText, a))
  );

  server.registerTool(
    'get_policy_interest_rate',
    {
      title: 'Get Bank of Canada policy interest rate',
      description:
        'Fetch the official Bank of Canada target for the overnight interest rate (series V39079) with recent business-day history or a custom date range.',
      inputSchema: {
        recent: z.number().int().min(1).max(365).optional().describe('Number of recent observations (1-365, default 10).'),
        start_date: z.string().optional().describe('Optional start date in YYYY-MM-DD format.'),
        end_date: z.string().optional().describe('Optional end date in YYYY-MM-DD format.'),
      },
      annotations: { title: 'Get Bank of Canada policy interest rate', ...RO },
    },
    wrap((a: any) => getPolicyInterestRate(fetchText, a))
  );

  server.registerTool(
    'list_valet_groups',
    {
      title: 'List Bank of Canada Valet series groups',
      description:
        'List and filter official Bank of Canada Valet dataset groups (FX, bond yields, CPI, money supply, chartered bank statistics) by keyword.',
      inputSchema: {
        query: z.string().optional().describe('Optional keyword filter matched against group ID, label, and description (e.g. "bond", "FX", "CPI").'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum number of groups to return (1-100, default 25).'),
      },
      annotations: { title: 'List Bank of Canada Valet series groups', ...RO },
    },
    wrap((a: any) => listValetGroups(fetchText, a))
  );

  return server;
}
