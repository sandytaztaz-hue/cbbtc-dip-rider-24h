# cbbtc-dip-rider-24h

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/sandytaztaz-hue/cbbtc-dip-rider-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/sandytaztaz-hue/cbbtc-dip-rider-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Deep-Dip Rider is a patient BTC trading bot: it sits in cash for most of the 24-hour window, waits for the close to fall at least 1% below the trailing 30-bar high, then buys the $1,000 position as eight $125 lots, one per bar, stopping early if the price recovers above the trigger level. Once the ride is up 0.4% over its average entry it arms a trailing exit that sells everything if the close drops 0.4% below the peak since entry, with a hard stop 1.5% below average entry, and it never buys in the final 60 bars or re-enters until a fresh dip clears. One dip, one ride, almost no trading — the shape the live leaderboard's winners actually used.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=6sv3wnda&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
