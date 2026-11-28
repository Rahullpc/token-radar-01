// Token Radar — comps-calibrated launch valuation (Node 22, standard library only).
//
// The board ranks protocols that record no token, by what a token would be worth
// if the protocol's record stayed as it is. Nothing here is a prediction of whether
// or when a token is issued: "records no token" is what the snapshot says, never
// "has no token".
//
// The implied value is built only from the sealed snapshot's own figures, in four
// visible steps — every multiplier is shown on the dashboard next to the row it
// scored, so a reader can re-derive any number by hand:
//
//   1. SECTOR COMPS — the category's own market multiple. For the protocol's
//      category, take every tokenised peer (a protocol in the same category whose
//      token already trades, i.e. gecko_id present and mcap_usd present) and form
//      its market-cap / TVL ratio. The sector multiple is the MEDIAN of those
//      ratios, winsorised to [0.05, 1.50] so one outlier peer cannot set the price
//      (the raw ratios run from 0.006 to 18.98). A category with fewer than 3
//      priced peers falls back to the global median over all priced peers
//      (computed at build time from the snapshot). No protocol name is ever special-cased: the same
//      function prices every row, watchlist or not.
//   2. GROWTH — the 7-day TVL change, winsorised to [-50%, +100%], moves the
//      value by half its size: mult = 1 + clamp(change_7d) / 100 * 0.5.
//   3. SEASONING — how long the protocol has run with no token. A protocol that
//      has held TVL for years without issuing is a deeper, more durable franchise
//      than one listed last month: mult = 0.70 + 0.30 * min(age_days, 1095)/1095
//      (age unknown: 365 days). This is a durability weight, not a launch timer.
//   4. BREADTH — a protocol live on more chains reaches more farmers:
//      mult = 1 + 0.02 * min(chains - 1, 5), at most 1.10.
//
//   implied_value_usd = round(tvl_usd * sector_multiple * growth * seasoning * breadth)
//
// LAUNCH ODDS (shown beside the value, never folded into it, so the rank stays a
// pure value rank): the share of protocols in the same category that already
// record a token, shrunk toward the global tokenisation rate (2 pseudo-counts).
// A category where most large peers already trade is one where the remaining
// pre-token protocol is the odd one out. Expected value = implied * odds, shown
// as the "expected value" column so a farmer can sort by protocol-level expected
// value. That is not a per-farmer payout: a farmer's share depends on distribution
// size and eligibility, which the snapshot does not carry.
//
// CALIBRATION — the model is checked against the market it prices, by
// leave-one-out: for each of the 129 priced peers, predict its market cap from
// its TVL with the sector median computed WITHOUT that peer, and report the
// median absolute percentage error and the share predicted within 2x. The
// dashboard prints those two numbers next to the formula; they are computed by
// this file from the snapshot at build time, not typed in.
//
// COVERAGE — the board ranks every protocol that records no token and is not a
// wrapped, staked or bridged product of a token that trades: the snapshot's 40
// watchlist slugs plus every other rankable pre-token protocol below the floor
// (158 more), 198 rows in all. Excluded, exactly as the watchlist rule excludes
// them: CEX, Bridge / Canonical Bridge / Liquid Staking / Liquid Restaking /
// Restaked BTC categories, version-marked names ("... V2"), names carrying a
// whole word wrapped / staked / staking, and names beginning with an exchange's
// name. Tokenised protocols are never ranked; the 24 largest by market cap are
// carried separately as the Live-token comparison set, at the market's own
// values, never at a modelled one.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  sector_floor: number;
  sector_cap: number;
  min_peers: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  seasoning_floor: number;
  seasoning_range: number;
  seasoning_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max: number;
  odds_shrink: number;
}

export const MODEL: ModelConstants = {
  sector_floor: 0.05,
  sector_cap: 1.5,
  min_peers: 3,
  growth_weight: 0.5,
  growth_floor: -50,
  growth_cap: 100,
  seasoning_floor: 0.7,
  seasoning_range: 0.3,
  seasoning_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.02,
  breadth_max: 5,
  odds_shrink: 2,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-comps-2';

/** How many live-token protocols the Live-token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  model: {
    sector_multiple: number;
    sector_peers: number;
    sector_source: 'category' | 'global';
    growth_pct: number;
    growth_multiplier: number;
    seasoning_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  sector_multiple: number;
  sector_peers: number;
  sector_source: 'category' | 'global';
  growth_multiplier: number;
  seasoning_multiplier: number;
  breadth_multiplier: number;
  on_watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** A priced peer shown in a protocol's detail view. */
export interface CompPeer {
  slug: string;
  name: string;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** The leave-one-out calibration of the comps multiple against the market. */
export interface Calibration {
  priced_peers: number;
  global_median: number;
  loo_median_ape_pct: number;
  loo_within_2x_pct: number;
  categories_priced: number;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  calibration: Calibration;
  sector_table: { category: string; peers: number; median: number }[];
  rows: RadarRow[];
  live: LiveRow[];
  comps: Record<string, CompPeer[]>;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Median of a non-empty list (sorted copy; even count averages the middle two). */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a
 *  versioned pool, not a wrapped / staked / bridged product of a token that trades. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

/** A priced peer: its token trades and its market cap is recorded. */
function isPricedPeer(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** The sector multiple for a category: the median mcap/TVL of its priced peers,
 *  winsorised; falls back to the global median when the category has too few peers. */
export function sectorMultiple(
  category: string | null,
  peersByCategory: Map<string, SnapshotProtocol[]>,
  globalMedian: number,
  model: ModelConstants = MODEL,
): { multiple: number; peers: number; source: 'category' | 'global' } {
  const peers = category === null ? [] : (peersByCategory.get(category) ?? []);
  if (peers.length >= model.min_peers) {
    const ratios = peers.map((p) => p.mcap_usd! / p.tvl_usd);
    return { multiple: round4(clamp(median(ratios), model.sector_floor, model.sector_cap)), peers: peers.length, source: 'category' };
  }
  return { multiple: round4(clamp(globalMedian, model.sector_floor, model.sector_cap)), peers: peers.length, source: 'global' };
}

/** The four multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  sector: { multiple: number },
  model: ModelConstants = MODEL,
): { implied: number; growthPct: number; growthMult: number; seasoningMult: number; breadthMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = clamp(rawGrowth, model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const seasoningMult = model.seasoning_floor + (clamp(ageForModel, 0, model.seasoning_days) / model.seasoning_days) * model.seasoning_range;
  const breadthMult = 1 + model.breadth_step * Math.min(Math.max(protocol.chains.length - 1, 0), model.breadth_max);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * sector.multiple * growthMult * seasoningMult * breadthMult));
  return { implied, growthPct, growthMult, seasoningMult, breadthMult, age };
}

/** Launch odds for a category: the share of its protocols that already record a
 *  token, shrunk toward the global tokenisation rate with `odds_shrink` pseudo
 *  counts, so a one-protocol category does not claim 0% or 100%. */
export function launchOdds(
  category: string | null,
  countsByCategory: Map<string, { tokenised: number; total: number }>,
  globalRate: number,
  model: ModelConstants = MODEL,
): number {
  const c = category === null ? undefined : countsByCategory.get(category);
  if (c === undefined || c.total === 0) return round4(globalRate);
  const k = model.odds_shrink;
  return round4((c.tokenised + k * globalRate) / (c.total + k));
}

/** Leave-one-out calibration: predict each priced peer's market cap from its TVL
 *  with the sector median computed without that peer. Reports the median absolute
 *  percentage error and the share predicted within 2x — the two numbers the
 *  dashboard prints next to the formula. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const peers = snapshot.protocols.filter(isPricedPeer);
  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of peers) {
    const key = p.category ?? '';
    const list = byCat.get(key) ?? [];
    list.push(p);
    byCat.set(key, list);
  }
  const allRatios = peers.map((p) => p.mcap_usd! / p.tvl_usd);
  const globalMedian = median(allRatios);
  const apes: number[] = [];
  let within2x = 0;
  for (const p of peers) {
    const mates = (byCat.get(p.category ?? '') ?? []).filter((q) => q.slug !== p.slug);
    const mult = mates.length >= model.min_peers
      ? clamp(median(mates.map((q) => q.mcap_usd! / q.tvl_usd)), model.sector_floor, model.sector_cap)
      : clamp(globalMedian, model.sector_floor, model.sector_cap);
    const pred = p.tvl_usd * mult;
    const ape = Math.abs(pred - p.mcap_usd!) / p.mcap_usd!;
    apes.push(ape);
    if (pred >= p.mcap_usd! / 2 && pred <= p.mcap_usd! * 2) within2x++;
  }
  return {
    priced_peers: peers.length,
    global_median: round4(globalMedian),
    loo_median_ape_pct: round4(median(apes) * 100),
    loo_within_2x_pct: round4((within2x / Math.max(peers.length, 1)) * 100),
    categories_priced: byCat.size,
  };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 100_000_000) return 200;
  if (p.tvl_usd >= 10_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open; borrow a small amount against it once so both sides of the market are used.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open; route one swap through the pool each week.`;
  if (c.includes('yield aggregator') || c.includes('curator') || c.includes('allocator') || c.includes('risk curator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares; the vault's curator earns the yield while your deposit counts toward any future distribution.`;
  if (c.includes('yield') || c.includes('leveraged farm')) return `Deposit $${capital} into ${name}'s main yield position on ${chain} and keep it open; harvest and re-deposit the yield once a month.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position; close it after a week and repeat so volume is spread over time.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one small market position on ${name} each week, on markets you have actually read.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it; use it in one of the protocol's own integrations.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it for the full qualifying window.`;
  if (c.includes('restak') || c.includes('staking pool')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token for the full window.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active for the full window.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its own app, not just to pass through.`;
  if (c.includes('farm')) return `Deposit $${capital} into ${name}'s main farm on ${chain} and keep the position staked for the full window.`;
  if (c.includes('payment') || c.includes('card')) return `Fund $${capital} through ${name} on ${chain} and make one real payment or top-up each week.`;
  if (c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it for the full window.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open; use the protocol's main feature once a week.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan
 * is derived from the protocol's own record (category, chains, TVL, age), never from
 * a hand-written list of names. Effort is about 3 hours spread over the hold window
 * plus the capital, which stays yours in the position.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 200 ? 8 : 4;
  return [
    stepText('Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline, never in a screenshot or a form.', 'under $3 of gas for the first transaction', '5 minutes'),
    stepText(action, `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    stepText(`Make one qualifying action each week on ${chain}, such as a deposit, a borrow, a swap or a vote, and keep a note of the date.`, 'about $2 of gas a week', '10 minutes a week'),
    stepText(`Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, and do not withdraw early for a small gain.`, `the $${capital} stays in the position`, `${hold} days`),
    stepText(`Before you withdraw, open the protocol's own points or rewards page from the link it publishes itself and claim only there; never pay a fee to claim.`, 'no fee to check, and never pay to claim', '10 minutes'),
    stepText('Write the wallet, the dates and every transaction hash in a farm log, so you can repeat the position, prove the activity or unwind it cleanly.', 'nothing but the log', '5 minutes'),
  ];
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; calibration: Calibration; sectorTable: { category: string; peers: number; median: number }[]; comps: Record<string, CompPeer[]> } {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const priced = snapshot.protocols.filter(isPricedPeer);
  const peersByCategory = new Map<string, SnapshotProtocol[]>();
  for (const p of priced) {
    const key = p.category ?? '';
    const list = peersByCategory.get(key) ?? [];
    list.push(p);
    peersByCategory.set(key, list);
  }
  const globalMedian = median(priced.map((p) => p.mcap_usd! / p.tvl_usd));
  const countsByCategory = new Map<string, { tokenised: number; total: number }>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? '';
    const c = countsByCategory.get(key) ?? { tokenised: 0, total: 0 };
    c.total++;
    if (!isPreToken(p)) c.tokenised++;
    countsByCategory.set(key, c);
  }
  const tokenisedTotal = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const globalRate = tokenisedTotal / Math.max(snapshot.protocols.length, 1);

  // The watchlist is the floor: every slug, even one the snapshot no longer carries.
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, by TVL. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const sectorTable = [...peersByCategory.entries()]
    .filter(([, list]) => list.length >= model.min_peers)
    .map(([category, list]) => ({ category, peers: list.length, median: round4(clamp(median(list.map((p) => p.mcap_usd! / p.tvl_usd)), model.sector_floor, model.sector_cap)) }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));

  const comps: Record<string, CompPeer[]> = {};
  for (const [category, list] of peersByCategory) {
    if (list.length < 1) continue;
    comps[category] = [...list]
      .sort((a, b) => b.mcap_usd! - a.mcap_usd!)
      .slice(0, 5)
      .map((p) => ({ slug: p.slug, name: p.name, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, ratio: round4(p.mcap_usd! / p.tvl_usd) }));
  }

  const scored = [...chosen.values()].map((p) => {
    const sector = sectorMultiple(p.category, peersByCategory, globalMedian, model);
    const v = impliedValue(p, snapshot.as_of, sector, model);
    const odds = launchOdds(p.category, countsByCategory, globalRate, model);
    return { p, sector, v, odds };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    launch_odds: s.odds,
    expected_value_usd: Math.max(1, Math.round(s.v.implied * s.odds)),
    model: {
      sector_multiple: s.sector.multiple,
      sector_peers: s.sector.peers,
      sector_source: s.sector.source,
      growth_pct: s.v.growthPct,
      growth_multiplier: round4(s.v.growthMult),
      seasoning_multiplier: round4(s.v.seasoningMult),
      breadth_multiplier: round4(s.v.breadthMult),
      age_days: s.v.age,
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
  return { board, calibration: calibrate(snapshot, model), sectorTable, comps };
}

/** The live-token protocols, by market cap, for the dashboard's Live-token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, onWatchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    launch_odds: row.launch_odds,
    expected_value_usd: row.expected_value_usd,
    sector_multiple: row.model.sector_multiple,
    sector_peers: row.model.sector_peers,
    sector_source: row.model.sector_source,
    growth_multiplier: row.model.growth_multiplier,
    seasoning_multiplier: row.model.seasoning_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    on_watchlist: onWatchlist,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, calibration, sectorTable, comps } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const early = board.filter((r) => !watchlist.has(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    calibration,
    sector_table: sectorTable,
    rows: board.map((r) => radarRow(r, watchlist.has(r.slug))),
    live,
    comps,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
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
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
