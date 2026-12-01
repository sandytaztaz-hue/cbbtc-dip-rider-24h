// Deep-Dip Rider — a BTC 24h race bot.
//
// Idea, in one line: the paid zone of a 24h race is won by buying the one deep
// dip and riding it, not by trading all day. So this bot sits in cash, waits
// for the close to fall at least 1% below the trailing 30-bar high, buys the
// $1,000 position as eight $125 lots (one per bar), then exits on a trailing
// stop once the ride is up, with a hard stop underneath. One cycle per window
// is the expected shape; it never chases pullbacks and never adds filler.
//
// Wire: agent-fun/bars-replay/v1, spoken through the kit's vendored shim.
// Deterministic: no clock, no environment, no unseeded randomness.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// --- tuning, all in basis points (10_000 bps = 100%) -----------------------
const LOOKBACK_BARS = 30; // trailing high window
const DIP_BPS = 100; // buy when close <= trailing high * (1 - 1%)
const LOTS = 8; // lots of $125 build the $1,000 position
const LOT_USDC = 125_000_000n; // $125 in quote units (USDC, 6 decimals)
const ARM_BPS = 40; // trail arms once up 0.4% over average entry
const TRAIL_BPS = 120; // exit when close falls 1.2% under the peak since entry
const STOP_BPS = 150; // hard stop: exit 1.5% under average entry
const NO_BUY_LAST_BARS = 60; // no new buys in the final 60 bars
const WINDOW_BARS = 1440; // the race window is 1,440 one-minute bars
const SLIPPAGE_BPS = 300; // headroom over the latest close for every order

// --- per-run state -----------------------------------------------------------
const closes: bigint[] = []; // closes seen so far, oldest first
let ladderLots = 0; // lots bought in the ladder now running (0 = no ladder)
let triggerPrice = 0n; // close * (1 - DIP) on the bar that started the ladder
let peakSinceEntry = 0n; // highest close seen while holding
let trailArmed = false; // true once the ride is up ARM_BPS over entry
let reentryArmed = true; // false after an exit until the dip clears

function trailingHigh(): bigint | null {
  if (closes.length < LOOKBACK_BARS) return null;
  let high = closes[closes.length - LOOKBACK_BARS];
  for (let i = closes.length - LOOKBACK_BARS + 1; i < closes.length; i++) {
    if (closes[i]! > high) high = closes[i]!;
  }
  return high;
}

// Average entry price (raw price units) from the position's cost and qty:
// cost = qty * price / 10^(qty_scale + price_scale - quote_scale).
function averageEntryPrice(state: BarsState): bigint | null {
  const pos = state.positions.get(SYMBOL);
  if (pos === undefined || pos.qty === 0n) return null;
  const sym = state.symbols.get(SYMBOL);
  if (sym === undefined) return null;
  const scale = BigInt(sym.qty_scale + sym.price_scale - state.hello.capital.quote_scale);
  return (pos.cost * 10n ** scale) / pos.qty;
}

function onBatch(state: BarsState, _batch: Batch): OrderInput[] {
  const bar = state.latest.get(SYMBOL);
  if (bar === undefined) return [];
  const close = BigInt(bar.c);
  const scoredBar = state.seq - state.warmupBars + 1; // 1-based, scored window only
  const holding = (state.positions.get(SYMBOL)?.qty ?? 0n) > 0n;

  // The dip test uses the high of the 30 closes BEFORE this bar.
  const high = trailingHigh();
  closes.push(close);

  if (state.warmingUp || high === null) return [];

  const inDip = (close * 10_000n) <= (high * BigInt(10_000 - DIP_BPS));

  // --- exit: trailing stop once armed, hard stop always ----------------------
  // While the ladder is still building, a lot is added here too: the first
  // lot fills a bar after it is decided, so by the next bar the bot is
  // already holding, and the ladder must keep going from inside this branch.
  if (holding) {
    if (close > peakSinceEntry) peakSinceEntry = close;
    const entry = averageEntryPrice(state);
    if (entry !== null) {
      if (!trailArmed && (close * 10_000n) >= (entry * BigInt(10_000 + ARM_BPS))) {
        trailArmed = true;
      }
      const underTrail = trailArmed && (close * 10_000n) <= (peakSinceEntry * BigInt(10_000 - TRAIL_BPS));
      const underStop = (close * 10_000n) <= (entry * BigInt(10_000 - STOP_BPS));
      if (underTrail || underStop) {
        const qty = state.positions.get(SYMBOL)!.qty;
        ladderLots = 0;
        trailArmed = false;
        reentryArmed = false; // a fresh dip must clear before any re-entry
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: SLIPPAGE_BPS }];
      }
    }
    if (ladderLots > 0 && ladderLots < LOTS && close <= triggerPrice) {
      ladderLots += 1;
      const spend = state.cash < LOT_USDC ? state.cash : LOT_USDC;
      if (spend < 1_000_000n) {
        ladderLots = 0;
        return [];
      }
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_BPS }];
    }
    if (ladderLots >= LOTS || (ladderLots > 0 && close > triggerPrice)) ladderLots = 0;
    return [];
  }

  // --- flat: track whether the dip has cleared, for the re-entry rule --------
  if (!inDip) reentryArmed = true;

  // --- entry: the ladder ------------------------------------------------------
  const nearEnd = scoredBar > WINDOW_BARS - NO_BUY_LAST_BARS;
  if (nearEnd || !reentryArmed) return [];

  if (ladderLots === 0) {
    // No ladder running: start one on a fresh dip.
    if (!inDip) return [];
    triggerPrice = (high * BigInt(10_000 - DIP_BPS)) / 10_000n;
    peakSinceEntry = close;
    ladderLots = 1;
    const spend = state.cash < LOT_USDC ? state.cash : LOT_USDC;
    if (spend < 1_000_000n) return [];
    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_BPS }];
  }

  // Ladder running: one more lot per bar, unless the price has recovered
  // above the trigger price — then stop adding and keep what was bought.
  if (close > triggerPrice) {
    ladderLots = 0;
    return [];
  }
  if (ladderLots >= LOTS) {
    ladderLots = 0;
    return [];
  }
  ladderLots += 1;
  const spend = state.cash < LOT_USDC ? state.cash : LOT_USDC;
  if (spend < 1_000_000n) {
    ladderLots = 0;
    return [];
  }
  return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_BPS }];
}

await runBars({ onBatch });
