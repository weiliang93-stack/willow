// Pure parsing for personalhub-money-sync. No network, no Deno APIs, so it
// runs under `node --experimental-strip-types --test`. Every function takes
// the grid a Sheets `values.get` returned (UNFORMATTED_VALUE) and finds its
// cells by label or date, never by a fixed address, because rows and
// columns shift when the sheets grow. A blank or non-numeric cell becomes
// null, never 0. Only Wei Liang's own rows are read: the ZHEN LING and
// JOINT ACCOUNT blocks, the TZL miles block and Anya's rows are never
// looked at, and nothing returned here carries a name other than his own
// miles issuers. The bucket list fund/monthly amounts come from the monthly
// tab; its breakdown rows come from the "Bucket List Fund" block on the
// Saving Goals tab (Wei Liang asked for the breakdown on the card, 9 Dec 2026).

export type Grid = unknown[][];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];


export function norm(v: unknown): string {
  return String(v ?? "").trim().toLowerCase().replace(/:$/, "");
}

export function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

function cell(grid: Grid, r: number, c: number): unknown {
  const row = grid[r];
  return row && c >= 0 ? row[c] : undefined;
}

export function serialToISO(n: number): string {
  const ms = Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function findCell(grid: Grid, label: string, opts: { afterRow?: number; col?: number } = {}): [number, number] | null {
  const want = norm(label);
  for (let r = (opts.afterRow ?? -1) + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    for (let c = 0; c < row.length; c++) {
      if (opts.col != null && c !== opts.col) continue;
      if (norm(row[c]) === want) return [r, c];
    }
  }
  return null;
}

// ---- money.savings: TeoLoh "Balances", WEI LIANG block ---------------------
const SAVINGS_LABELS: Record<string, string> = {
  savings: "savings",
  investments: "investments",
  "cpf oa": "cpfOa",
  "cpf sa": "cpfSa",
  "cpf ma": "cpfMa",
  total: "total",
};

export type Savings = { asOf: string; savings: number | null; investments: number | null; cpfOa: number | null; cpfSa: number | null; cpfMa: number | null; total: number | null };

export function parseSavings(grid: Grid): Savings {
  const start = grid.findIndex((row) => norm((row || [])[0]) === "wei liang");
  if (start < 0) throw new Error('no "WEI LIANG" block on the Balances tab');
  // The block runs until the next row whose column A holds another name.
  const rows: Record<string, number> = {};
  for (let r = start; r < grid.length && r < start + 12; r++) {
    if (r > start && norm(cell(grid, r, 0)) !== "") break;
    const key = SAVINGS_LABELS[norm(cell(grid, r, 1))];
    if (key && !(key in rows)) rows[key] = r;
  }
  const missing = Object.values(SAVINGS_LABELS).filter((k) => !(k in rows));
  if (missing.length) throw new Error(`WEI LIANG block is missing rows: ${missing.join(", ")}`);
  // Header row: the nearest "Updated On" above the block.
  let header = -1;
  for (let r = start - 1; r >= 0; r--) {
    if (norm(cell(grid, r, 1)) === "updated on") {
      header = r;
      break;
    }
  }
  if (header < 0) throw new Error('no "Updated On" header above the WEI LIANG block');
  // Latest dated column that has a number in every row of the block.
  let bestCol = -1;
  let bestDate = -1;
  const width = Math.max(...grid.map((row) => (row || []).length));
  for (let c = 2; c < width; c++) {
    const d = num(cell(grid, header, c));
    if (d == null) continue;
    if (!Object.values(rows).every((r) => num(cell(grid, r, c)) != null)) continue;
    if (d > bestDate) {
      bestDate = d;
      bestCol = c;
    }
  }
  if (bestCol < 0) throw new Error("no filled month column in the WEI LIANG block");
  const out: Record<string, number | null> = {};
  for (const [key, r] of Object.entries(rows)) out[key] = round2(num(cell(grid, r, bestCol)) as number);
  return { asOf: serialToISO(bestDate), ...(out as Omit<Savings, "asOf">) };
}

// ---- money.bucketList: fund amounts + Saving Goals breakdown ----------------
// Latest monthly tab of "LWL Income & Expenses & Savings" by its title.
export function latestMonthTab(titles: string[]): { title: string; ym: string } | null {
  let best: { title: string; ym: string; key: number } | null = null;
  for (const title of titles) {
    const m = /^\s*([A-Za-z]{3,9})\s+(\d{4})\s*$/.exec(title);
    if (!m) continue;
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi < 0) continue;
    const key = Number(m[2]) * 12 + mi;
    if (!best || key > best.key) best = { title, key, ym: `${m[2]}-${String(mi + 1).padStart(2, "0")}` };
  }
  return best ? { title: best.title, ym: best.ym } : null;
}

export type BucketFund = { fund: number | null; monthlyContribution: number | null; month: string };

export function parseBucketFund(grid: Grid, tabTitle: string): BucketFund {
  const annual = findCell(grid, "Annual Funds");
  const savings = findCell(grid, "Savings Breakdown");
  if (!annual) throw new Error('no "Annual Funds" block on the monthly tab');
  if (!savings) throw new Error('no "Savings Breakdown" block on the monthly tab');
  const fundCell = findCell(grid, "Bucket List", { afterRow: annual[0], col: annual[1] });
  const contribCell = findCell(grid, "Bucket List", { afterRow: savings[0], col: savings[1] });
  if (!fundCell) throw new Error('no "Bucket List" row under Annual Funds');
  if (!contribCell) throw new Error('no "Bucket List" row under Savings Breakdown');
  const a1 = num(cell(grid, 0, 0));
  const t = latestMonthTab([tabTitle]);
  const month = a1 != null ? serialToISO(a1).slice(0, 7) : t ? t.ym : "";
  const f = num(cell(grid, fundCell[0], fundCell[1] + 1));
  const c = num(cell(grid, contribCell[0], contribCell[1] + 1));
  return { fund: f == null ? null : round2(f), monthlyContribution: c == null ? null : round2(c), month };
}

// The "Bucket List Fund" block on the Saving Goals tab: a heading row, then
// label / amount / note rows, with amount-less subheadings (for example a
// year label) kept as heading rows. The block ends at the first blank label
// after it starts. Found by the heading label, never by fixed rows, because
// the tab grows above it.
export type BucketBreakdownRow = { label: string; amount: number | null; note: string | null };

export function parseBucketBreakdown(grid: Grid): BucketBreakdownRow[] {
  const head = findCell(grid, "Bucket List Fund");
  if (!head) throw new Error('no "Bucket List Fund" block on the Saving Goals tab');
  const [hr, hc] = head;
  const rows: BucketBreakdownRow[] = [];
  for (let r = hr + 1; r < grid.length && rows.length < 40; r++) {
    const label = String(cell(grid, r, hc) ?? "").trim();
    if (!label) break;
    const amount = num(cell(grid, r, hc + 1));
    const noteRaw = String(cell(grid, r, hc + 2) ?? "").trim();
    rows.push({ label, amount: amount == null ? null : round2(amount), note: noteRaw || null });
  }
  if (!rows.some((row) => row.amount != null)) throw new Error('"Bucket List Fund" block has no amount rows');
  return rows;
}

// ---- money.investments: LWL Portfolio Tracking "Summary" -------------------
export type Position = {
  ticker: string;
  qty: number | null;
  price: number | null;
  currency: string;
  valueSgd: number | null;
  portfolioPct: number | null;
  costSgd: number | null;
  gainLossPct: number | null;
  gainLossSgd: number | null;
};

export type Investments = {
  positions: Position[];
  totals: { valueSgd: number | null; costSgd: number | null; gainLossSgd: number | null; gainLossPct: number | null; xirr: number | null };
};

export function parseInvestments(grid: Grid): Investments {
  const headerRow = grid.findIndex((row) => norm((row || [])[0]) === "ticker");
  if (headerRow < 0) throw new Error('no "Ticker" header on the Summary tab');
  const positions: Position[] = [];
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const ticker = String(row[0] ?? "").trim();
    if (!ticker) break;
    positions.push({
      ticker,
      qty: num(row[1]),
      price: num(row[2]),
      currency: String(row[3] ?? "").trim(),
      valueSgd: num(row[5]),
      portfolioPct: num(row[6]),
      costSgd: num(row[10]),
      gainLossPct: num(row[12]),
      gainLossSgd: num(row[13]),
    });
  }
  if (!positions.length) throw new Error("no holdings under the Ticker header");
  const right = (label: string): number | null => {
    const at = findCell(grid, label);
    return at ? num(cell(grid, at[0], at[1] + 1)) : null;
  };
  const xirrAt = findCell(grid, "XIRR");
  const cost = right("Total Cost");
  return {
    positions,
    totals: {
      valueSgd: right("Total Value"),
      costSgd: cost == null ? null : Math.abs(cost),
      gainLossSgd: right("Gain/Loss"),
      gainLossPct: right("Gain/Loss %"),
      // The XIRR value sits directly under its label.
      xirr: xirrAt ? num(cell(grid, xirrAt[0] + 1, xirrAt[1])) : null,
    },
  };
}

// ---- money.miles: TeoLoh "Miles", LWL block only ---------------------------
export type MilesRow = { name: string; points: number | null; miles: number | null; expiry: string | null; expiring: number | string | null };
export type Miles = { rows: MilesRow[]; totalMiles: number | null };

function textOrNull(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
}

export function parseMiles(grid: Grid): Miles {
  const hdr = grid.findIndex((row) => norm((row || [])[0]) === "lwl");
  if (hdr < 0) throw new Error('no "LWL" block on the Miles tab');
  const rows: MilesRow[] = [];
  let totalMiles: number | null = null;
  for (let r = hdr + 1; r < grid.length; r++) {
    const row = grid[r] || [];
    const name = String(row[0] ?? "").trim();
    if (!name) break; // blank row ends the LWL block; the TZL block below is never read
    if (norm(name) === "total") {
      const t = num(row[2]);
      totalMiles = t == null ? null : Math.round(t);
      break;
    }
    const expiryRaw = row[3];
    const expiry = typeof expiryRaw === "number" ? serialToISO(expiryRaw) : textOrNull(expiryRaw);
    const expiringRaw = row[4];
    const expiring = typeof expiringRaw === "number" ? expiringRaw : textOrNull(expiringRaw);
    const miles = num(row[2]);
    rows.push({ name, points: num(row[1]), miles: miles == null ? null : Math.round(miles), expiry, expiring });
  }
  if (!rows.length) throw new Error("no rows in the LWL miles block");
  return { rows, totalMiles };
}
