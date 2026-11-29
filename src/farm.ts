// Token Launch Radar — three-layer farm playbook engine (Node 22, standard library only).
//
// Every board row carries a farm plan: concrete steps with what they cost and how long they take.
// The plan is derived from the protocol's own record (category, chains, TVL, age, seven-day
// growth), never from a hand-written list of names. Three layers, all deterministic:
//
//   Layer 1  chain cost table (chains[0], the primary chain): gas per transaction, minimum
//            capital, total gas band and a setup note.
//   Layer 2  snapshot-feature branches (5-8 steps): TVL, growth, age and chain count insert
//            conditional steps — a safety probe when TVL is falling, a liquidity guard when the
//            pool is thin, a slippage check on a surge, an anti-whale threshold on a mega pool,
//            a dual-chain split, a staggered entry for a young protocol, a low-frequency hold
//            for a veteran one.
//   Layer 3  category playbooks: 11 playbooks, each with three core steps (entry, core activity,
//            maintenance) in three phrasing variants. The variant is hash(slug) % 3 (FNV-1a),
//            so the same protocol always gets the same wording and two runs are byte-identical.
//
// Assembly: 1 chain-setup step + 3 playbook steps = 4 baseline; triggered feature branches (by
// risk priority) add up to 4 more; when no branch triggers, one epoch-tracking step is appended,
// so a plan is always 5-8 steps. Every step is one string: action + Cost + Time, 20-600 chars.

import type { ScoredRow } from './model.ts';

export interface ChainCostProfile {
  tier: 'Ethereum L1' | 'L2 / High-Speed EVM' | 'Alt-L1 (Non-EVM)' | 'Specialized';
  gas_per_tx: string;
  min_capital: string;
  capital: number;
  total_gas_band: string;
  setup_note: string;
}

export interface FarmStep {
  step_no: number;
  layer: 'chain' | 'feature' | 'playbook';
  action: string;
  cost: string;
  time: string;
  text: string;
}

export interface FarmPlan {
  primary_chain: string;
  chain_tier: ChainCostProfile['tier'];
  total_gas_band: string;
  capital_band: string;
  hold_period: string;
  risk_level: 'Low' | 'Moderate' | 'Elevated' | 'High';
  playbook_key: PlaybookKey;
  variant_index: 0 | 1 | 2;
  steps: FarmStep[];
}

export type PlaybookKey =
  | 'risk_curators'
  | 'rwa'
  | 'lending'
  | 'dexs'
  | 'yield'
  | 'derivatives'
  | 'cdp_stablecoin'
  | 'restaking'
  | 'ai_subnet'
  | 'cross_chain'
  | 'generic_defi';

// ---------------------------------------------------------------- FNV-1a

/** Deterministic FNV-1a 32-bit hash of a slug, reduced to a phrasing variant 0, 1 or 2. */
export function hashSlugMod3(slug: string): 0 | 1 | 2 {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 3) as 0 | 1 | 2;
}

// ---------------------------------------------------------------- layer 1

const CHAIN_PROFILES: Record<string, ChainCostProfile> = {
  ethereum: {
    tier: 'Ethereum L1',
    gas_per_tx: '$8-$22/tx',
    min_capital: '$1,200-$2,500',
    capital: 1500,
    total_gas_band: '$35-$95',
    setup_note: 'Batch approvals off-peak (under 12 gwei) on Ethereum mainnet',
  },
  l2: {
    tier: 'L2 / High-Speed EVM',
    gas_per_tx: '$0.05-$0.60/tx',
    min_capital: '$300-$800',
    capital: 500,
    total_gas_band: '$1-$5',
    setup_note: 'Fund the native gas token through the canonical or a low-fee bridge first',
  },
  alt_l1: {
    tier: 'Alt-L1 (Non-EVM)',
    gas_per_tx: '<$0.05/tx',
    min_capital: '$200-$500',
    capital: 300,
    total_gas_band: '<$1',
    setup_note: 'Keep a 0.15-0.30 native token buffer for rent, storage and claim transactions',
  },
  bittensor: {
    tier: 'Specialized',
    gas_per_tx: '0.0001-0.002 TAO + subnet slippage',
    min_capital: '$400-$1,000',
    capital: 700,
    total_gas_band: '$2-$12',
    setup_note: 'Check subnet alpha slippage and delegate-stake registration fees',
  },
  bitcoin: {
    tier: 'Specialized',
    gas_per_tx: '$3-$18 UTXO fee + bridge wrap spread',
    min_capital: '$1,000-$2,500',
    capital: 1500,
    total_gas_band: '$15-$60',
    setup_note: 'Consolidate UTXOs at low mempool sat/vB before locking BTC collateral',
  },
  tron: {
    tier: 'Specialized',
    gas_per_tx: '65k-130k Energy (about $1-$4 of TRX burn or staked Energy)',
    min_capital: '$300-$800',
    capital: 500,
    total_gas_band: '$4-$16',
    setup_note: 'Rent or stake TRX for Energy to avoid high TRC-20 contract burn fees',
  },
};

const L2_CHAINS = new Set([
  'arbitrum', 'base', 'optimism', 'polygon', 'binance', 'bsc', 'sonic', 'berachain',
  'hyperliquid', 'hyperliquid l1', 'avalanche', 'monad', 'linea', 'plasma', 'mantle',
  'fantom', 'zksync', 'scroll', 'blast', 'mode', 'fraxtal', 'soneium', 'abstract',
  'robinhood chain', 'ink', 'unichain', 'world chain', 'sei', 'movement',
]);

const ALT_L1_CHAINS = new Set([
  'solana', 'sui', 'aptos', 'ripple', 'xrp', 'near', 'algorand', 'hedera', 'cardano',
  'ton', 'mina', 'celestia', 'dydx', 'osmosis', 'cosmos', 'injective', 'kava',
]);

/** Resolve a primary chain name to its cost profile. Unknown chains default to the L2 profile:
 *  most non-Ethereum chains charge well under a dollar a transaction. */
export function chainProfile(chain: string): ChainCostProfile {
  const key = chain.trim().toLowerCase();
  if (key === 'ethereum' || key === 'eth') return CHAIN_PROFILES.ethereum!;
  if (key === 'bittensor' || key === 'tao') return CHAIN_PROFILES.bittensor!;
  if (key === 'bitcoin' || key === 'btc') return CHAIN_PROFILES.bitcoin!;
  if (key === 'tron' || key === 'trx') return CHAIN_PROFILES.tron!;
  if (ALT_L1_CHAINS.has(key)) return CHAIN_PROFILES.alt_l1!;
  if (L2_CHAINS.has(key)) return CHAIN_PROFILES.l2!;
  return CHAIN_PROFILES.l2!;
}

// ---------------------------------------------------------------- templates

/** One step template: three phrasing variants, a cost and a time. {name}, {chain} and
 *  {capital} are replaced when the plan is built. */
interface StepTemplate {
  action: [string, string, string];
  cost: string;
  time: string;
}

function fill(template: string, ctx: { name: string; chain: string; capital: number }): string {
  return template
    .replaceAll('{name}', ctx.name)
    .replaceAll('{chain}', ctx.chain)
    .replaceAll('{capital}', String(ctx.capital));
}

function buildStep(
  tpl: StepTemplate,
  variant: 0 | 1 | 2,
  ctx: { name: string; chain: string; capital: number },
  layer: FarmStep['layer'],
  stepNo: number,
): FarmStep {
  const action = fill(tpl.action[variant], ctx);
  const cost = fill(tpl.cost, ctx);
  const time = fill(tpl.time, ctx);
  let text = `${action} Cost: ${cost}. Time: ${time}.`;
  if (text.length > 600) text = `${text.slice(0, 596)}...`;
  if (text.length < 20) text = `${text} Hold the position and check the protocol's own page.`;
  return { step_no: stepNo, layer, action, cost, time, text };
}

// ---------------------------------------------------------------- layer 3

/** The 11 category playbooks: entry, core activity, maintenance. */
const PLAYBOOKS: Record<PlaybookKey, [StepTemplate, StepTemplate, StepTemplate]> = {
  risk_curators: [
    {
      action: [
        'Deposit ${capital} of USDC into a {name} curated vault on {chain} and keep the vault shares.',
        'Choose one {name} vault on {chain} whose curator and fee tier you checked, then deposit ${capital} of USDC.',
        'Open a {name} vault position on {chain} with ${capital} of USDC and record the curator, the vault address and the fee.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Each week, compare the vault utilization and the curator fee against the two nearest {name} vaults and move only when the gap is over 0.5%.',
        'Track the vault utilization weekly and rebalance only if the curator fee or the utilization drifts more than 0.5% from the peer vaults.',
        'Review the curator allocation and the vault utilization once a week; leave the position alone unless the fee tier changes.',
      ],
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every deposit, withdrawal and vault change in a farm log, and check the protocol points page before any claim.',
        'Keep a farm log of dates, vaults and transactions, and claim rewards only from the link the protocol itself publishes.',
        'Write the wallet, the vault and every transaction in a farm log so the position can be repeated or unwound later.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  rwa: [
    {
      action: [
        'Complete the allowlist or KYC step {name} requires, then mint ${capital} of its yield asset on {chain}.',
        'Pass {name} onboarding on {chain} and mint ${capital} of the protocol yield asset, keeping the receipt.',
        'Mint ${capital} of the {name} yield asset on {chain} after the allowlist check, and hold it in the farming wallet.',
      ],
      cost: '${capital} of capital and about $6 of gas',
      time: '30 minutes to onboard',
    },
    {
      action: [
        'Hold the yield asset through one full accrual cycle and check the underlying asset attestation before adding more.',
        'Leave the position through the next yield accrual, then verify the reserve attestation and top up only if it matches.',
        'Keep the {name} position for a full accrual period and confirm the backing attestation is current before compounding.',
      ],
      cost: 'the ${capital} stays in the position',
      time: 'one accrual cycle',
    },
    {
      action: [
        'Each month, check the attestation and the secondary-market price; sell only into the protocol own redemption route.',
        'Monthly, verify the attestation and the redemption price, and use only the protocol own exit when you unwind.',
        'Once a month, confirm the attestation is fresh and the redemption route is open before moving any of the position.',
      ],
      cost: 'about $3 of gas a month',
      time: '15 minutes a month',
    },
  ],
  lending: [
    {
      action: [
        'Supply ${capital} of USDC to {name} on {chain} and keep the position open.',
        'Deposit ${capital} of USDC as supply on {name} ({chain}) and leave it earning.',
        'Open a supply position of ${capital} USDC on {name} on {chain} and record the market and the rate.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '15 minutes to set up',
    },
    {
      action: [
        'If you borrow, keep the health factor above 1.6 and check the utilization rate before every new borrow.',
        'Borrow only with a health factor of at least 1.6, and re-check utilization each week before topping up.',
        'Watch the borrow rate and the health factor weekly; repay or add collateral the moment the factor nears 1.6.',
      ],
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every supply, borrow and repayment, and check the protocol points page before any claim.',
        'Keep a farm log of supplies, borrows and repayments, and claim only from the link {name} itself publishes.',
        'Write the wallet, the markets and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  dexs: [
    {
      action: [
        'Provide ${capital} of liquidity to {name} main pool on {chain} and keep the position open.',
        'Add ${capital} of liquidity to the main {name} pool on {chain} in a concentrated range around the current price.',
        'Open a ${capital} liquidity position in the busiest {name} pool on {chain} and note the range and the fee tier.',
      ],
      cost: '${capital} of capital and about $5 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Make at least two organic swaps a week across two pairs so the activity reads as a user, not a script.',
        'Swap a small amount twice a week on two different {name} pairs and compound the fees monthly.',
        'Run two swaps a week on {name} across different pairs, and collect and re-add the earned fees each month.',
      ],
      cost: 'about $3 of gas a week',
      time: '15 minutes a week',
    },
    {
      action: [
        'Rebalance the range when the price leaves it, and log every add, remove and swap in a farm log.',
        'Check the range weekly, rebalance only when the price exits it, and record each change in the farm log.',
        'Keep a farm log of ranges, adds and removes, and rebalance the {name} position only when it goes out of range.',
      ],
      cost: 'about $3 of gas a week',
      time: '10 minutes a week',
    },
  ],
  yield: [
    {
      action: [
        'Deposit ${capital} of USDC into a {name} auto-compounding vault on {chain} and keep the shares.',
        'Allocate ${capital} to a {name} vault on {chain} that auto-compounds, and record the strategy and the fee.',
        'Open a ${capital} position in the main {name} vault on {chain} and leave the compounding on.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '15 minutes to set up',
    },
    {
      action: [
        'Roll the position at each maturity and check the new rate before re-entering, never auto-rolling blind.',
        'At each maturity, compare the new rate with two peers and roll only when {name} stays competitive.',
        'Review the vault rate at every rollover and move only if a peer beats it by more than 0.5% a year.',
      ],
      cost: 'about $2 of gas a rollover',
      time: '15 minutes a rollover',
    },
    {
      action: [
        'Log every deposit, rollover and withdrawal, and check the protocol points page before any claim.',
        'Keep a farm log of deposits and rollovers, and claim only from the link {name} itself publishes.',
        'Write the wallet, the vaults and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  derivatives: [
    {
      action: [
        'Deposit ${capital} of USDC as margin on {name} and open one small hedge.',
        'Fund a {name} margin account on {chain} with ${capital} of USDC and open a single small position.',
        'Open a {name} account on {chain}, deposit ${capital} of USDC as margin, and place one modest trade.',
      ],
      cost: '${capital} of capital and about $5 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Keep maker volume steady each week and watch open interest; close the hedge before funding turns against you.',
        'Trade a small maker order weekly, monitor funding and open interest, and exit when funding flips negative.',
        'Maintain one small position a week and check funding rates daily; unwind the moment the rate turns against the trade.',
      ],
      cost: 'about $3 of gas a week',
      time: '15 minutes a week',
    },
    {
      action: [
        'Log every trade, fee and funding payment, and check the protocol points page before any claim.',
        'Keep a farm log of trades and funding, and claim only from the link {name} itself publishes.',
        'Write the wallet, the positions and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  cdp_stablecoin: [
    {
      action: [
        'Lock ${capital} of collateral in {name} on {chain} and mint the stable asset at a collateral ratio of at least 180%.',
        'Deposit ${capital} of collateral into {name} on {chain}, mint stablecoins at 180% collateral or more, and keep the receipt.',
        'Open a {name} vault on {chain} with ${capital} of collateral and mint stablecoins well above the liquidation ratio.',
      ],
      cost: '${capital} of capital and about $6 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Deploy the minted stablecoins into the stability pool or a pegged liquidity pair and watch the peg weekly.',
        'Put the minted stablecoins in the stability pool or a curve peg pair, and check the peg against $1.00 every week.',
        'Use the minted stablecoins in the stability pool, and top up collateral the moment the ratio nears 150%.',
      ],
      cost: 'about $3 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every mint, repayment and collateral change, and check the protocol points page before any claim.',
        'Keep a farm log of mints and repayments, and claim only from the link {name} itself publishes.',
        'Write the wallet, the vault and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  restaking: [
    {
      action: [
        'Stake ${capital} of the chain staking asset through {name} and keep the liquid restaking receipt.',
        'Delegate ${capital} of the staking asset to {name} on {chain} and hold the receipt token.',
        'Restake ${capital} through {name} on {chain} and record the operator and the receipt token.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Spread the stake across at least two operators and check the withdrawal queue before adding more.',
        'Diversify across two AVS operators, and verify the withdrawal queue length before each top-up.',
        'Keep the stake split across operators and confirm the exit queue is short before increasing the position.',
      ],
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every stake, unstake and reward claim, and check the protocol points page before any claim.',
        'Keep a farm log of stakes and claims, and claim only from the link {name} itself publishes.',
        'Write the wallet, the operators and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  ai_subnet: [
    {
      action: [
        'Stake ${capital} into a {name} subnet on {chain} and check the validator emission APY first.',
        'Delegate ${capital} to a {name} subnet validator on {chain} after comparing its emission APY with two peers.',
        'Open a ${capital} subnet stake on {name} on {chain} and record the subnet id and the validator.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Check the subnet emission and the compute-credit usage weekly, and move the stake when the APY drops below peers.',
        'Monitor the subnet APY and the compute credits weekly; re-delegate only when a peer beats it by more than 1%.',
        'Review emissions weekly and shift the stake to a better subnet only when the gap is clear and lasting.',
      ],
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every stake, move and reward claim, and check the protocol points page before any claim.',
        'Keep a farm log of subnet stakes and claims, and claim only from the link {name} itself publishes.',
        'Write the wallet, the subnets and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  cross_chain: [
    {
      action: [
        'Bridge ${capital} of USDC to {chain} through {name} and use the bridged funds in its app.',
        'Send ${capital} of USDC across {name} to {chain} in a non-dust transfer and keep the receipt.',
        'Move ${capital} of USDC through {name} to {chain} and use the funds in the destination app the same week.',
      ],
      cost: '${capital} of capital and about $5 of gas',
      time: '20 minutes to set up',
    },
    {
      action: [
        'Bridge in both directions at least twice a month and vary the destination chain each time.',
        'Run a return bridge monthly and rotate the destination chain so the volume reads as real usage.',
        'Send funds both ways twice a month, changing the destination chain each time to build destination diversity.',
      ],
      cost: 'about $4 of gas a month',
      time: '15 minutes a month',
    },
    {
      action: [
        'Log every bridge, route and fee, and check the protocol points page before any claim.',
        'Keep a farm log of bridges and fees, and claim only from the link {name} itself publishes.',
        'Write the wallet, the routes and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
  generic_defi: [
    {
      action: [
        'Deposit ${capital} of USDC into {name} on {chain} and keep the position open.',
        'Open a ${capital} position in the main {name} contract on {chain} and record the contract address.',
        'Put ${capital} of USDC into {name} on {chain} and hold the position through the next epoch.',
      ],
      cost: '${capital} of capital and about $4 of gas',
      time: '15 minutes to set up',
    },
    {
      action: [
        'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.',
        'Interact once a week with {name} on {chain} — a deposit, a swap, a vote or a claim — and vary the action.',
        'Use {name} weekly with a different action each time so the activity covers more than one snapshot.',
      ],
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      action: [
        'Log every action and check the protocol points page before any claim.',
        'Keep a farm log of dates and transactions, and claim only from the link {name} itself publishes.',
        'Write the wallet, the dates and every transaction in a farm log so the position can be repeated or unwound.',
      ],
      cost: 'nothing but the log',
      time: '5 minutes a week',
    },
  ],
};

/** Map a snapshot category to its playbook. Specific matches win over generic ones. */
export function playbookFor(category: string): PlaybookKey {
  const c = (category ?? '').toLowerCase();
  if (c.includes('risk curator') || c.includes('curator') || c.includes('allocator')) return 'risk_curators';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('cdp') || c.includes('algo-stab') || c.includes('stablecoin')) return 'cdp_stablecoin';
  if (c.includes('lend') || c.includes('collateral') || c.includes('uncollateralized')) return 'lending';
  if (c.includes('restak') || c.includes('staking pool')) return 'restaking';
  if (c.includes('dex') || c.includes('liquidity manager') || c.includes('leveraged farm') || c === 'farm') return 'dexs';
  if (c.includes('yield') || c.includes('basis trading')) return 'yield';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('synthetic') || c.includes('interest rate')) return 'derivatives';
  if (c.includes('ai agent') || c.includes('decentralized ai')) return 'ai_subnet';
  if (c.includes('bridge') || c.includes('cross chain')) return 'cross_chain';
  return 'generic_defi';
}

// ---------------------------------------------------------------- layer 2

interface FeatureInput {
  tvl_usd: number;
  change_7d: number | null;
  age_days: number;
  chain_count: number;
}

interface Branch {
  id: string;
  priority: number;
  matches: (f: FeatureInput) => boolean;
  template: StepTemplate;
}

const FEATURE_BRANCHES: Branch[] = [
  {
    id: 'outflow',
    priority: 1,
    matches: (f) => (f.change_7d ?? 0) <= -10,
    template: {
      action: [
        'Before committing the full ${capital}, deposit $50-$100, withdraw it, and confirm the redemption settles within 72 hours.',
        'Test the exit first: put in $50-$100, pull it back out, and only scale to ${capital} once the redemption lands inside 72 hours.',
        'Run a $50-$100 deposit and withdrawal probe and wait 72 hours to confirm redemptions still settle before the full ${capital}.',
      ],
      cost: '$50-$100 of test capital',
      time: '72 hours to verify',
    },
  },
  {
    id: 'thin',
    priority: 2,
    matches: (f) => f.tvl_usd < 20_000_000,
    template: {
      action: [
        'Keep the position under 3% of the pool TVL and check the exit route can absorb a full withdrawal without more than 1% slippage.',
        'Cap the size at 3% of pool TVL and verify the exit depth covers a full withdrawal at under 1% slippage.',
        'Size the position to at most 3% of the pool and test the exit liquidity before committing the full ${capital}.',
      ],
      cost: 'no extra capital',
      time: '15 minutes to check',
    },
  },
  {
    id: 'surge',
    priority: 3,
    matches: (f) => (f.change_7d ?? 0) >= 20,
    template: {
      action: [
        'Check the pool deposit cap and quota before entry and set a 0.3% slippage guard on every swap.',
        'Confirm the pool cap and quota are open, then set slippage to 0.3% or less on each entry swap.',
        'Verify the pool has room under its cap and guard every swap at 0.3% slippage before entering with ${capital}.',
      ],
      cost: 'no extra capital',
      time: '10 minutes',
    },
  },
  {
    id: 'mega',
    priority: 4,
    matches: (f) => f.tvl_usd >= 500_000_000,
    template: {
      action: [
        'Confirm the position clears the protocol minimum point tier, or route it into a boosted vault so whale deposits do not dilute the rewards.',
        'Check the minimum point tier for {name} and use a boosted vault if a plain deposit would be diluted by whales.',
        'Meet the minimum tier threshold or pick a boosted vault so the ${capital} position is not diluted by whale deposits.',
      ],
      cost: 'no extra capital',
      time: '15 minutes',
    },
  },
  {
    id: 'multichain',
    priority: 5,
    matches: (f) => f.chain_count >= 3,
    template: {
      action: [
        'Split the allocation 70% on {chain} and 30% on the second chain to capture cross-chain multipliers.',
        'Put 70% of the ${capital} on {chain} and 30% on the second chain to pick up the cross-chain multiplier.',
        'Divide the position 70/30 between {chain} and the second chain so both sides count toward cross-chain rewards.',
      ],
      cost: '${capital} split across two chains',
      time: '20 minutes',
    },
  },
  {
    id: 'early',
    priority: 6,
    matches: (f) => f.age_days < 180,
    template: {
      action: [
        'Enter in three weekly slices over 2-3 weeks while watching audits and TVL retention.',
        'Tranche the ${capital} in three weekly slices over 2-3 weeks and pause if TVL drops or no audit appears.',
        'Stagger entry across 2-3 weeks in three slices, monitoring the audit status and TVL retention between slices.',
      ],
      cost: '${capital} in three tranches',
      time: '2-3 weeks',
    },
  },
  {
    id: 'veteran',
    priority: 7,
    matches: (f) => f.age_days > 730,
    template: {
      action: [
        'Use a set-and-hold cadence with a monthly rebalance to preserve gas efficiency over a long horizon.',
        'Hold with a monthly rebalance only, keeping gas low across the long wait for a token.',
        'Set the position and rebalance monthly, not weekly, so gas stays low over a multi-year horizon.',
      ],
      cost: 'no extra capital',
      time: '30 minutes a month',
    },
  },
];

/** The epoch-tracking step appended when no feature branch triggers, so a plan is never thin. */
const TRACKING_STEP: StepTemplate = {
  action: [
    'At each epoch, check the {name} points page and log the snapshot date, the position size and the earned points.',
    'Each epoch, record the {name} snapshot date and the position size in the farm log, and confirm the points page still lists the wallet.',
    'Log the {name} epoch snapshot and the position size every cycle, and verify the wallet still appears on the points page.',
  ],
  cost: 'nothing but the log',
  time: '10 minutes an epoch',
};

// ---------------------------------------------------------------- assembly

/** The chain-setup step for layer 1, in the chain tier's own words. */
function chainSetupStep(profile: ChainCostProfile, variant: 0 | 1 | 2, ctx: { name: string; chain: string; capital: number }): StepTemplate {
  const perTier: Record<ChainCostProfile['tier'], [string, string, string]> = {
    'Ethereum L1': [
      'Bridge ${capital} of USDC to Ethereum mainnet and approve the protocol contracts in one batched transaction during off-peak hours.',
      'Fund a fresh wallet with ${capital} of USDC on Ethereum and set token approvals before the first deposit.',
      'Move ${capital} of USDC into a dedicated farming wallet on Ethereum and keep gas for at least three transactions.',
    ],
    'L2 / High-Speed EVM': [
      'Bridge ${capital} of USDC to {chain} through the canonical bridge and fund the wallet with native gas.',
      'Fund the farming wallet with ${capital} of USDC on {chain} and top up native gas before interacting.',
      'Move ${capital} of USDC to {chain} and keep a small native gas balance so claims never stall.',
    ],
    'Alt-L1 (Non-EVM)': [
      'Fund a {chain} wallet with ${capital} of USDC and keep a small native-token buffer for rent and claim transactions.',
      'Move ${capital} of USDC to {chain} and hold 0.15-0.30 native tokens aside for rent and claims.',
      'Set up a {chain} wallet with ${capital} of USDC and a native-token buffer for transaction fees.',
    ],
    Specialized: [
      'Set up the {chain} position with ${capital} of capital, following the chain setup note: check fees and registration costs first.',
      'Prepare ${capital} on {chain} and confirm the chain-specific fees and registration costs before the first transaction.',
      'Fund the {chain} wallet with ${capital} and verify the chain fee schedule before interacting.',
    ],
  };
  return {
    action: perTier[profile.tier],
    cost: `${profile.min_capital} of capital, gas ${profile.gas_per_tx}`,
    time: '20 minutes to set up',
  };
}

function riskLevel(tvlUsd: number, change7d: number | null, ageDays: number): FarmPlan['risk_level'] {
  const g = change7d ?? 0;
  if ((g <= -10 && tvlUsd < 20_000_000) || (tvlUsd < 20_000_000 && ageDays < 180)) return 'High';
  if (tvlUsd < 20_000_000 || g <= -10 || ageDays < 180) return 'Elevated';
  if (tvlUsd >= 500_000_000 && ageDays >= 365 && g > -5) return 'Low';
  return 'Moderate';
}

function holdPeriod(ageMonths: number): string {
  if (ageMonths < 6) return '30-60 days';
  if (ageMonths <= 24) return '60-120 days';
  return '90-180 days or more';
}

/** Build one protocol's farm plan. Deterministic: same input, same steps, same words. */
export function assembleFarmPlan(row: ScoredRow): FarmPlan {
  const variant = hashSlugMod3(row.slug);
  const profile = chainProfile(row.primary_chain);
  const capital = profile.capital;
  const ctx = { name: row.name, chain: row.primary_chain, capital };
  const ageDays = Math.round(row.factors.age_months * 30.4375);
  const features: FeatureInput = {
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: ageDays,
    chain_count: row.factors.chain_count,
  };

  const steps: FarmStep[] = [];
  let no = 1;
  steps.push(buildStep(chainSetupStep(profile, variant, ctx), variant, ctx, 'chain', no++));
  const playbookKey = playbookFor(row.category);
  for (const tpl of PLAYBOOKS[playbookKey]) {
    steps.push(buildStep(tpl, variant, ctx, 'playbook', no++));
  }
  const triggered = FEATURE_BRANCHES.filter((b) => b.matches(features)).sort((a, b) => a.priority - b.priority);
  const added = triggered.slice(0, 4);
  for (const b of added) {
    steps.push(buildStep(b.template, variant, ctx, 'feature', no++));
  }
  if (added.length === 0) {
    steps.push(buildStep(TRACKING_STEP, variant, ctx, 'feature', no++));
  }
  const finalSteps = steps.slice(0, 8);
  for (let i = 0; i < finalSteps.length; i++) finalSteps[i]!.step_no = i + 1;
  if (finalSteps.length < 5 || finalSteps.length > 8) {
    throw new Error(`farm plan for ${row.slug} has ${finalSteps.length} steps`);
  }
  for (const s of finalSteps) {
    if (!s.action || !s.cost || !s.time) throw new Error(`farm plan for ${row.slug} has an empty step`);
  }
  return {
    primary_chain: row.primary_chain,
    chain_tier: profile.tier,
    total_gas_band: profile.total_gas_band,
    capital_band: profile.min_capital,
    hold_period: holdPeriod(row.factors.age_months),
    risk_level: riskLevel(row.tvl_usd, row.change_7d, ageDays),
    playbook_key: playbookKey,
    variant_index: variant,
    steps: finalSteps,
  };
}

/** The plan's steps as the single strings board.json carries. */
export function farmStepStrings(plan: FarmPlan): string[] {
  return plan.steps.map((s) => s.text);
}
