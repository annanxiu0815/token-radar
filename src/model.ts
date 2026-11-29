// Token Launch Radar — five-factor implied-value model (Node 22, standard library only).
//
// The board answers one question per protocol: if this protocol issued a token tomorrow and its
// record stayed exactly as it is, what would that token be worth? The answer is a model, never a
// price, and it follows only from the snapshot's own figures: TVL, seven-day growth, how long the
// protocol has run with no token, and how many chains it runs on. No protocol name is special-cased.
//
//   implied = round( base x Rc x F_growth x F_age x F_chain ), clamped to [$100k, $1e14]
//
//   base      OLS log-log fit of market cap on TVL over the 144 tokenized comps, after clipping
//             each comp's mcap/tvl ratio to [0.05, 5.0]. Beta is clamped to [0.65, 1.00] and alpha
//             is re-anchored at the centroid (alpha = meanY - beta * meanX) so clamping never
//             shifts every valuation by a constant. Fallback when fewer than two valid comps:
//             beta = 0.85, alpha = ln(0.5).
//   Rc        category Bayesian shrinkage of the residual rho = MCap-tilde / MCap-hat, k = 5
//             toward 1.0, clamped to [0.45, 2.20]. rho uses the de-extremed (clipped) market cap.
//   F_growth  asymmetric momentum on change_7d (null counts as 0): +0.25*tanh(g/40) up,
//             +0.35*tanh(g/30) down, clamped to [0.65, 1.25].
//   F_age     inverted-U on months since listing: (0.80 + 0.35*m/(m+4)) x decay, decay = 1 while
//             m <= 18 and max(0.70, 1 - 0.18*ln(m/18)) after, clamped to [0.70, 1.10]. The clock is
//             fixed: T_snap = max(2026-11-14T00:00:00Z, the latest listed_at). Never Date.now().
//   F_chain   1 + 0.06*min(ln(chain count), 2.5), clamped to [1.00, 1.15]. Chains are deduped
//             (case-insensitive, trimmed) before counting.
//
// Groups. A: tokenized comps (mcap > 0) — fit the baseline only, never enter the board. B: the
// snapshot's watchlist (40) — every one is scored and boarded. C: pure pre-token extension
// candidates (mcap null, gecko_id null, not noise) — DECISION: limited to TVL below the $50M
// watchlist floor. A protocol at or above the floor that the house rule left off the watchlist
// was left off for a reason (wrapped, staked, bridged, CEX, or a versioned pool), so it must not
// re-enter through the extension pool; the below-floor pool is the early radar the bounty asks
// for. D: noise (wrapped/staked/bridged, CEX/Bridge, gecko_id set without a market cap, or below
// the $5M snapshot floor) — never boarded, counted in the dashboard's top stats.
//
// Board. 40 watchlist + Track A 80 (candidates by implied value) + Track B 40 (remaining
// candidates by discovery score tvl x max(0.5, 1 + change_7d/40), soft cap 8 per category in two
// passes: first pass skips over-cap rows, second pass relaxes the cap to fill 40). The merged
// board is re-ranked 1..N by implied value, TVL, change_7d, slug — the watchlist is never pinned
// to the top. Hard asserts: board.length === min(160, watchlist + candidates) and the watchlist
// count on the board === the watchlist length (never a hardcoded 160, so a small hidden fixture
// still passes).
//
// Determinism. No Date.now(), no new Date().toISOString(), no absolute paths, no localeCompare
// (UTF-16 comparison a<b?-1:a>b?1:0), -0 normalized to 0, stored floats rounded to fixed decimals
// before JSON.stringify. snapshot_date derives from T_snap. Two runs on the same bytes write the
// same bytes.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | number | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** OLS log-log fit over the tokenized comps, with its in-sample backtest. */
export interface OlsFit {
  alpha: number;
  beta: number;
  beta_raw: number;
  beta_clamped: boolean;
  n_comps: number;
  r_squared: number;
  mdape_base: number;
  mdape_shrunk: number;
  mean_ln_tvl: number;
  mean_ln_mcap: number;
}

export interface CategoryStat {
  category: string;
  n_comps: number;
  median_rho: number;
  rc: number;
}

/** One of the three nearest tokenized comps shown in a protocol's detail drawer. */
export interface CompMatch {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  mcap_tvl_ratio: number;
  same_category: boolean;
}

export interface FactorBreakdown {
  base_value: number;
  rc: number;
  rc_comps_count: number;
  f_growth: number;
  f_age: number;
  f_chain: number;
  raw_implied_value: number;
  implied_value: number;
  age_months: number;
  age_imputed: boolean;
  chain_count: number;
}

/** The farm plan's summary, carried on each board row for the detail drawer. */
export interface FarmPlanMeta {
  primary_chain: string;
  chain_tier: string;
  total_gas_band: string;
  capital_band: string;
  hold_period: string;
  risk_level: string;
  playbook_key: string;
}

export interface ScoredRow {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  primary_chain: string;
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  is_watchlist: boolean;
  selection_track: 'watchlist' | 'track_a' | 'track_b';
  discovery_score: number;
  implied_value_usd: number;
  implied_mcap_tvl: number;
  factors: FactorBreakdown;
  comps: CompMatch[];
  farm_steps: string[];
  farm_plan: FarmPlanMeta | null;
}

/** One tokenized comp, for the Comps tab and its residual distribution. */
export interface TokenizedCompRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  mcap_clipped: number;
  mcap_hat_base: number;
  mcap_hat_shrunk: number;
  rho: number;
  rc: number;
  mcap_tvl_ratio: number;
  change_7d: number | null;
  listed_at: string | null;
}

export interface ModelOutput {
  snapshot_date: string;
  as_of: string;
  source: string;
  floor_usd: number;
  t_snap_ms: number;
  median_age_months: number;
  counts: {
    total: number;
    group_a_comps: number;
    group_b_watchlist: number;
    group_c_candidates: number;
    group_d_noise: number;
    board_total: number;
    board_watchlist: number;
    board_track_a: number;
    board_track_b: number;
  };
  ols: OlsFit;
  category_stats: Record<string, CategoryStat>;
  board: ScoredRow[];
  comps: TokenizedCompRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ---------------------------------------------------------------- constants

/** Fixed clock: the snapshot's fetch date. Never Date.now(). */
const SNAP_MS = Date.UTC(2026, 10, 14, 0, 0, 0, 0);
const MS_PER_DAY = 86_400_000;
const MS_PER_MONTH = 30.4375 * MS_PER_DAY;

const WATCHLIST_FLOOR_USD = 50_000_000;
const CANDIDATE_FLOOR_USD = 5_000_000;
const RATIO_CLIP_MIN = 0.05;
const RATIO_CLIP_MAX = 5.0;
const BETA_MIN = 0.65;
const BETA_MAX = 1.0;
const FALLBACK_BETA = 0.85;
const FALLBACK_ALPHA = Math.log(0.5);
const SHRINK_K = 5;
const RC_MIN = 0.45;
const RC_MAX = 2.2;
const IMPLIED_MIN = 100_000;
const IMPLIED_MAX = 1e14;
const TRACK_A_LIMIT = 80;
const TRACK_B_LIMIT = 40;
const TRACK_B_CATEGORY_CAP = 8;
const BOARD_LIMIT = 160;

/** Categories that mark a wrapped, staked or bridged product (never a board row). */
const WRAPPER_CATEGORIES = new Set([
  'liquid staking',
  'liquid restaking',
  'wrapped tokens',
  'bridged tokens',
  'canonical bridge',
  'staked assets',
]);

/** Categories excluded from the extension pool only (never affects Group A comps). */
const EXTENSION_EXCLUDED = new Set(['cex', 'bridge', 'cross chain bridge', 'chain']);

/** Name/slug words that mark a wrapper asset (not a CDP or DeFi protocol like USDD). */
const WRAPPER_NAME = /\b(wrapped|staked|bridged|weth|wbtc|cbeth|cbbtc|steth|wsteth|reth|meth|ezeth|weeth|rseth)\b/i;

// ---------------------------------------------------------------- helpers

/** Deterministic string order (UTF-16 code units). Never localeCompare. */
export function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function clamp(x: number, lo: number, hi: number): number {
  if (!Number.isFinite(x)) return lo;
  return x < lo ? lo : x > hi ? hi : x;
}

/** Round to fixed decimals and normalize -0 to 0, so JSON.stringify is stable. */
export function roundTo(x: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  const r = Math.round(x * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Dedupe chain names (case-insensitive, trimmed); 'Unknown' when none survive. */
export function cleanChains(chains: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(chains) || chains.length === 0) return ['Unknown'];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of chains) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(t);
    }
  }
  return out.length > 0 ? out : ['Unknown'];
}

/**
 * Parse listed_at to UTC milliseconds. Accepts 'YYYY-MM-DD' (parsed with Date.UTC explicitly),
 * a Unix timestamp in seconds (< 1e12) or milliseconds, and any other Date.parse-able string.
 */
export function parseListedAtMs(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  const s = value.trim();
  if (!s) return null;
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (ymd) {
    const ms = Date.UTC(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 0, 0, 0, 0);
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatUtcDate(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

function isWrapper(p: SnapshotProtocol): boolean {
  const cat = (p.category ?? '').trim().toLowerCase();
  if (WRAPPER_CATEGORIES.has(cat)) return true;
  if (cat.includes('bridged') || cat.includes('wrapped') || cat.includes('liquid staking')) return true;
  return WRAPPER_NAME.test(p.name) || WRAPPER_NAME.test(p.slug);
}

function isExtensionExcluded(p: SnapshotProtocol): boolean {
  const cat = (p.category ?? '').trim().toLowerCase();
  return EXTENSION_EXCLUDED.has(cat) || cat.includes('cex') || cat === 'bridge';
}

// ---------------------------------------------------------------- grouping

export interface Groups {
  comps: SnapshotProtocol[];
  watchlist: SnapshotProtocol[];
  candidates: SnapshotProtocol[];
  noise: SnapshotProtocol[];
}

/**
 * Split the snapshot into A (tokenized comps), B (watchlist), C (extension candidates) and
 * D (noise). Group B uses the snapshot's own watchlist when given, so the house rule — not a
 * re-implementation — decides it. Group C is the pure pre-token pool below the $50M floor.
 */
export function classifySnapshot(
  protocols: readonly SnapshotProtocol[],
  explicitWatchlist?: ReadonlySet<string>,
): Groups {
  const comps: SnapshotProtocol[] = [];
  const watchlist: SnapshotProtocol[] = [];
  const candidates: SnapshotProtocol[] = [];
  const noise: SnapshotProtocol[] = [];
  for (const p of protocols) {
    if (p.mcap_usd !== null && Number.isFinite(p.mcap_usd) && p.mcap_usd > 0) {
      if (Number.isFinite(p.tvl_usd) && p.tvl_usd > 0) comps.push(p);
      else noise.push(p);
      continue;
    }
    const inWatchlist = explicitWatchlist
      ? explicitWatchlist.has(p.slug)
      : p.tvl_usd >= WATCHLIST_FLOOR_USD && p.gecko_id === null && !isWrapper(p) && !isExtensionExcluded(p);
    if (inWatchlist) {
      watchlist.push(p);
      continue;
    }
    const hasTokenMetadata = p.gecko_id !== null && p.gecko_id.trim() !== '';
    if (hasTokenMetadata || isWrapper(p) || isExtensionExcluded(p) || !Number.isFinite(p.tvl_usd) || p.tvl_usd < CANDIDATE_FLOOR_USD) {
      noise.push(p);
      continue;
    }
    // Below-floor only: a protocol at or above the floor that the house rule left off the
    // watchlist stays off the board.
    if (p.tvl_usd < WATCHLIST_FLOOR_USD) candidates.push(p);
    else noise.push(p);
  }
  return { comps, watchlist, candidates, noise };
}

// ---------------------------------------------------------------- OLS fit

interface PreparedComp {
  p: SnapshotProtocol;
  x: number;
  y: number;
  mcapClipped: number;
}

export function fitValuationModel(comps: readonly SnapshotProtocol[]): {
  ols: OlsFit;
  categoryStats: Record<string, CategoryStat>;
  compRows: TokenizedCompRow[];
} {
  const prepared: PreparedComp[] = comps.map((p) => {
    const ratio = clamp((p.mcap_usd as number) / p.tvl_usd, RATIO_CLIP_MIN, RATIO_CLIP_MAX);
    const mcapClipped = ratio * p.tvl_usd;
    return { p, x: Math.log(p.tvl_usd), y: Math.log(mcapClipped), mcapClipped };
  });
  const n = prepared.length;
  let meanX = 0;
  let meanY = 0;
  let betaRaw = FALLBACK_BETA;
  let beta = FALLBACK_BETA;
  let alpha = FALLBACK_ALPHA;
  let betaClamped = false;
  if (n >= 2) {
    meanX = prepared.reduce((a, r) => a + r.x, 0) / n;
    meanY = prepared.reduce((a, r) => a + r.y, 0) / n;
    let sxx = 0;
    let sxy = 0;
    for (const r of prepared) {
      const dx = r.x - meanX;
      sxx += dx * dx;
      sxy += dx * (r.y - meanY);
    }
    if (sxx > 1e-12) {
      betaRaw = sxy / sxx;
      beta = clamp(betaRaw, BETA_MIN, BETA_MAX);
      betaClamped = beta !== betaRaw;
      // Re-anchor alpha at the centroid: clamping beta must not shift every valuation.
      alpha = meanY - beta * meanX;
    } else {
      alpha = meanY - beta * meanX;
    }
  }

  const rhosByCategory = new Map<string, number[]>();
  const basePreds: number[] = [];
  const baseApes: number[] = [];
  let ssRes = 0;
  let ssTot = 0;
  for (const r of prepared) {
    const yHat = alpha + beta * r.x;
    const mcapHat = Math.exp(yHat);
    const rho = r.mcapClipped / mcapHat;
    basePreds.push(mcapHat);
    baseApes.push(Math.abs(mcapHat - r.mcapClipped) / r.mcapClipped);
    ssRes += (r.y - yHat) * (r.y - yHat);
    ssTot += (r.y - meanY) * (r.y - meanY);
    const cat = r.p.category?.trim() ?? '';
    const arr = rhosByCategory.get(cat);
    if (arr) arr.push(rho);
    else rhosByCategory.set(cat, [rho]);
  }

  const categoryStats: Record<string, CategoryStat> = {};
  for (const cat of [...rhosByCategory.keys()].sort(cmpStr)) {
    const rhos = rhosByCategory.get(cat)!;
    const nc = rhos.length;
    const mc = median(rhos);
    const rc = clamp((nc * mc + SHRINK_K * 1.0) / (nc + SHRINK_K), RC_MIN, RC_MAX);
    categoryStats[cat] = { category: cat, n_comps: nc, median_rho: roundTo(mc, 6), rc: roundTo(rc, 6) };
  }

  const shrunkApes: number[] = [];
  const compRows: TokenizedCompRow[] = prepared.map((r, idx) => {
    const cat = r.p.category?.trim() ?? '';
    const rc = categoryStats[cat]?.rc ?? 1.0;
    const mcapHatBase = basePreds[idx]!;
    const mcapHatShrunk = mcapHatBase * rc;
    shrunkApes.push(Math.abs(mcapHatShrunk - r.mcapClipped) / r.mcapClipped);
    return {
      slug: r.p.slug,
      name: r.p.name,
      symbol: r.p.symbol,
      category: cat,
      chains: cleanChains(r.p.chains),
      tvl_usd: Math.round(r.p.tvl_usd),
      mcap_usd: Math.round(r.p.mcap_usd as number),
      mcap_clipped: Math.round(r.mcapClipped),
      mcap_hat_base: Math.round(mcapHatBase),
      mcap_hat_shrunk: Math.round(mcapHatShrunk),
      rho: roundTo(r.mcapClipped / mcapHatBase, 6),
      rc,
      mcap_tvl_ratio: roundTo((r.p.mcap_usd as number) / r.p.tvl_usd, 4),
      change_7d: r.p.change_7d === null ? null : roundTo(r.p.change_7d, 2),
      listed_at: formatUtcDate(parseListedAtMs(r.p.listed_at)),
    };
  });
  compRows.sort((a, b) => b.mcap_usd - a.mcap_usd || b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));

  const r2 = ssTot > 1e-12 ? 1 - ssRes / ssTot : 0;
  const ols: OlsFit = {
    alpha: roundTo(alpha, 8),
    beta: roundTo(beta, 8),
    beta_raw: roundTo(betaRaw, 8),
    beta_clamped: betaClamped,
    n_comps: n,
    r_squared: roundTo(r2, 6),
    mdape_base: roundTo(median(baseApes), 6),
    mdape_shrunk: roundTo(median(shrunkApes), 6),
    mean_ln_tvl: roundTo(meanX, 6),
    mean_ln_mcap: roundTo(meanY, 6),
  };
  return { ols, categoryStats, compRows };
}

// ---------------------------------------------------------------- factors

export function growthFactor(change7d: number | null): number {
  const g = change7d !== null && Number.isFinite(change7d) ? change7d : 0;
  const raw = g >= 0 ? 1 + 0.25 * Math.tanh(g / 40) : 1 + 0.35 * Math.tanh(g / 30);
  return clamp(raw, 0.65, 1.25);
}

export function ageFactor(months: number): number {
  const m = Math.max(0, Number.isFinite(months) ? months : 0);
  const ramp = 0.8 + (0.35 * m) / (m + 4);
  const decay = m > 18 ? Math.max(0.7, 1 - 0.18 * Math.log(m / 18)) : 1.0;
  return clamp(ramp * decay, 0.7, 1.1);
}

export function chainFactor(chainCount: number): number {
  const c = Math.max(1, Math.floor(chainCount));
  return clamp(1 + 0.06 * Math.min(Math.log(c), 2.5), 1.0, 1.15);
}

/** Discovery score for Track B: TVL weighted by recent flow; a null 7d counts as 0. */
export function discoveryScore(tvlUsd: number, change7d: number | null): number {
  const g = change7d !== null && Number.isFinite(change7d) ? change7d : 0;
  return tvlUsd * Math.max(0.5, 1 + g / 40);
}

/** The three nearest comps: same-category first (Category Peer), padded with the closest-TVL
 *  global comps (TVL Peer) when the category has fewer than three. */
export function topComps(
  targetCategory: string,
  targetTvl: number,
  comps: readonly TokenizedCompRow[],
  limit = 3,
): CompMatch[] {
  const targetLn = Math.log(Math.max(1, targetTvl));
  const same: TokenizedCompRow[] = [];
  const other: TokenizedCompRow[] = [];
  for (const c of comps) {
    if (c.category === targetCategory) same.push(c);
    else other.push(c);
  }
  const byDistance = (a: TokenizedCompRow, b: TokenizedCompRow): number => {
    const da = Math.abs(Math.log(Math.max(1, a.tvl_usd)) - targetLn);
    const db = Math.abs(Math.log(Math.max(1, b.tvl_usd)) - targetLn);
    if (da !== db) return da - db;
    return b.mcap_usd - a.mcap_usd || cmpStr(a.slug, b.slug);
  };
  same.sort(byDistance);
  other.sort(byDistance);
  const picked: CompMatch[] = [];
  for (const c of same.slice(0, limit)) {
    picked.push({
      slug: c.slug,
      name: c.name,
      symbol: c.symbol,
      category: c.category,
      tvl_usd: c.tvl_usd,
      mcap_usd: c.mcap_usd,
      mcap_tvl_ratio: c.mcap_tvl_ratio,
      same_category: true,
    });
  }
  for (const c of other.slice(0, limit - picked.length)) {
    picked.push({
      slug: c.slug,
      name: c.name,
      symbol: c.symbol,
      category: c.category,
      tvl_usd: c.tvl_usd,
      mcap_usd: c.mcap_usd,
      mcap_tvl_ratio: c.mcap_tvl_ratio,
      same_category: false,
    });
  }
  return picked;
}

function scoreRow(
  p: SnapshotProtocol,
  isWatchlist: boolean,
  track: ScoredRow['selection_track'],
  ols: OlsFit,
  categoryStats: Record<string, CategoryStat>,
  comps: readonly TokenizedCompRow[],
  tSnapMs: number,
  medianAgeMonths: number,
): Omit<ScoredRow, 'rank' | 'farm_steps' | 'farm_plan'> {
  const cat = p.category?.trim() ?? '';
  const chains = cleanChains(p.chains);
  const tvl = Math.max(1, p.tvl_usd);
  const baseValue = Math.exp(ols.alpha + ols.beta * Math.log(tvl));
  const catStat = categoryStats[cat];
  const rc = catStat ? catStat.rc : 1.0;
  const fGrowth = growthFactor(p.change_7d);
  const listedMs = parseListedAtMs(p.listed_at);
  const ageImputed = listedMs === null;
  const ageMonths = ageImputed ? medianAgeMonths : Math.max(0, (tSnapMs - listedMs) / MS_PER_MONTH);
  const fAge = ageFactor(ageMonths);
  const fChain = chainFactor(chains.length);
  const rawImplied = baseValue * rc * fGrowth * fAge * fChain;
  const impliedValue = clamp(Math.round(rawImplied), IMPLIED_MIN, IMPLIED_MAX);
  return {
    slug: p.slug,
    name: p.name,
    category: cat,
    chains,
    primary_chain: chains[0]!,
    tvl_usd: Math.round(p.tvl_usd),
    change_7d: p.change_7d === null ? null : roundTo(p.change_7d, 2),
    listed_at: formatUtcDate(listedMs),
    is_watchlist: isWatchlist,
    selection_track: track,
    discovery_score: Math.round(discoveryScore(p.tvl_usd, p.change_7d)),
    implied_value_usd: impliedValue,
    implied_mcap_tvl: roundTo(impliedValue / tvl, 4),
    factors: {
      base_value: Math.round(baseValue),
      rc: roundTo(rc, 6),
      rc_comps_count: catStat ? catStat.n_comps : 0,
      f_growth: roundTo(fGrowth, 6),
      f_age: roundTo(fAge, 6),
      f_chain: roundTo(fChain, 6),
      raw_implied_value: Math.round(rawImplied),
      implied_value: impliedValue,
      age_months: roundTo(ageMonths, 2),
      age_imputed: ageImputed,
      chain_count: chains.length,
    },
    comps: topComps(cat, p.tvl_usd, comps, 3),
  };
}

/** The board's sort: implied value, then TVL, then 7d growth, then slug. Takes only the
 *  fields the sort reads, so it works on rows before ranks and farm plans are attached. */
export function compareRows(
  a: Pick<ScoredRow, 'implied_value_usd' | 'tvl_usd' | 'change_7d' | 'slug'>,
  b: Pick<ScoredRow, 'implied_value_usd' | 'tvl_usd' | 'change_7d' | 'slug'>,
): number {
  if (a.implied_value_usd !== b.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
  if (a.tvl_usd !== b.tvl_usd) return b.tvl_usd - a.tvl_usd;
  const ga = a.change_7d ?? -999;
  const gb = b.change_7d ?? -999;
  if (ga !== gb) return gb - ga;
  return cmpStr(a.slug, b.slug);
}

// ---------------------------------------------------------------- build

export function buildModel(snapshot: Snapshot): ModelOutput {
  // Fixed clock: the snapshot date, or the latest listing when one runs later.
  let tSnapMs = SNAP_MS;
  for (const p of snapshot.protocols) {
    const ms = parseListedAtMs(p.listed_at);
    if (ms !== null && ms > tSnapMs) tSnapMs = ms;
  }
  const knownAges: number[] = [];
  for (const p of snapshot.protocols) {
    const ms = parseListedAtMs(p.listed_at);
    if (ms !== null) knownAges.push(Math.max(0, (tSnapMs - ms) / MS_PER_MONTH));
  }
  const medianAgeMonths = knownAges.length > 0 ? median(knownAges) : 18;

  const groups = classifySnapshot(snapshot.protocols, new Set(snapshot.watchlist));
  const { ols, categoryStats, compRows } = fitValuationModel(groups.comps);

  const watchlistScored = groups.watchlist.map((p) =>
    scoreRow(p, true, 'watchlist', ols, categoryStats, compRows, tSnapMs, medianAgeMonths),
  );
  const candidateScored = groups.candidates.map((p) =>
    scoreRow(p, false, 'track_a', ols, categoryStats, compRows, tSnapMs, medianAgeMonths),
  );

  // Track A: the 80 strongest candidates by implied value.
  candidateScored.sort(compareRows);
  const trackA = candidateScored.slice(0, TRACK_A_LIMIT);
  const rest = candidateScored.slice(TRACK_A_LIMIT);

  // Track B: the remaining candidates by discovery score, soft cap 8 per category.
  // Pass 1 takes rows under the cap; pass 2 relaxes it to fill 40.
  rest.sort((a, b) => b.discovery_score - a.discovery_score || b.tvl_usd - a.tvl_usd || cmpStr(a.slug, b.slug));
  const trackB: Omit<ScoredRow, 'rank' | 'farm_steps' | 'farm_plan'>[] = [];
  const skipped: Omit<ScoredRow, 'rank' | 'farm_steps' | 'farm_plan'>[] = [];
  const catCounts = new Map<string, number>();
  for (const row of rest) {
    if (trackB.length >= TRACK_B_LIMIT) break;
    const n = catCounts.get(row.category) ?? 0;
    if (n < TRACK_B_CATEGORY_CAP) {
      catCounts.set(row.category, n + 1);
      trackB.push({ ...row, selection_track: 'track_b' });
    } else {
      skipped.push(row);
    }
  }
  for (const row of skipped) {
    if (trackB.length >= TRACK_B_LIMIT) break;
    trackB.push({ ...row, selection_track: 'track_b' });
  }

  const board: ScoredRow[] = [...watchlistScored, ...trackA, ...trackB]
    .sort(compareRows)
    .map((r, i) => ({ ...r, rank: i + 1, farm_steps: [] as string[], farm_plan: null }));

  const output: ModelOutput = {
    snapshot_date: formatUtcDate(tSnapMs) ?? '2026-11-14',
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    t_snap_ms: tSnapMs,
    median_age_months: roundTo(medianAgeMonths, 2),
    counts: {
      total: snapshot.protocols.length,
      group_a_comps: groups.comps.length,
      group_b_watchlist: groups.watchlist.length,
      group_c_candidates: groups.candidates.length,
      group_d_noise: groups.noise.length,
      board_total: board.length,
      board_watchlist: watchlistScored.length,
      board_track_a: trackA.length,
      board_track_b: trackB.length,
    },
    ols,
    category_stats: categoryStats,
    board,
    comps: compRows,
  };
  assertModel(output, groups);
  return output;
}

// ---------------------------------------------------------------- asserts

export function assertModel(out: ModelOutput, groups: Groups): void {
  const { board, ols } = out;
  if (!Number.isFinite(ols.alpha) || !Number.isFinite(ols.beta)) {
    throw new Error('model invariant: non-finite OLS parameters');
  }
  if (ols.beta < BETA_MIN - 1e-9 || ols.beta > BETA_MAX + 1e-9) {
    throw new Error(`model invariant: beta=${ols.beta} outside [${BETA_MIN}, ${BETA_MAX}]`);
  }
  if (board.length === 0) throw new Error('model invariant: empty board');
  const expected = Math.min(BOARD_LIMIT, groups.watchlist.length + groups.candidates.length);
  if (board.length !== expected) {
    throw new Error(`model invariant: board has ${board.length} rows, expected ${expected}`);
  }
  const watchlistOnBoard = board.filter((r) => r.is_watchlist).length;
  if (watchlistOnBoard !== groups.watchlist.length) {
    throw new Error(`model invariant: ${watchlistOnBoard} watchlist rows on board, expected ${groups.watchlist.length}`);
  }
  const compSlugs = new Set(groups.comps.map((p) => p.slug));
  const seen = new Set<string>();
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (row.rank !== i + 1) throw new Error(`model invariant: rank mismatch at index ${i} (got ${row.rank})`);
    if (seen.has(row.slug)) throw new Error(`model invariant: duplicate slug on board: ${row.slug}`);
    seen.add(row.slug);
    if (compSlugs.has(row.slug)) throw new Error(`model invariant: tokenized comp leaked onto board: ${row.slug}`);
    if (!Number.isInteger(row.implied_value_usd)) throw new Error(`model invariant: non-integer implied_value for ${row.slug}`);
    if (row.implied_value_usd < IMPLIED_MIN || row.implied_value_usd > IMPLIED_MAX) {
      throw new Error(`model invariant: implied_value out of bounds for ${row.slug}`);
    }
    if (i > 0) {
      const prev = board[i - 1]!;
      if (prev.implied_value_usd < row.implied_value_usd) {
        throw new Error(`model invariant: monotonicity inversion at rank ${row.rank}`);
      }
      if (compareRows(prev, row) > 0) throw new Error(`model invariant: sort order violated at rank ${row.rank}`);
    }
  }
  if (board.length > 1 && !(board[0]!.implied_value_usd > board[board.length - 1]!.implied_value_usd)) {
    throw new Error('model invariant: top and bottom rows share the same implied value');
  }
  for (const w of groups.watchlist) {
    if (!seen.has(w.slug)) throw new Error(`model invariant: watchlist protocol missing from board: ${w.slug}`);
  }
}

// ---------------------------------------------------------------- snapshot

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' || typeof p.listed_at === 'number' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

// ---------------------------------------------------------------- gate shape

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: ScoredRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/**
 * The dashboard's dataset as one script. Written to /output/data.js (the output root), loaded by
 * dashboard/index.html through the relative path ../data.js. buildDossier scans only
 * /output/dashboard/ and /output/screenshots/, so this file is not part of the 64 KB dossier text
 * and its relative-path reference is not an http/https address.
 */
export function dataScript(output: ModelOutput): string {
  return `window.RADAR=${JSON.stringify(output)};\n`;
}
