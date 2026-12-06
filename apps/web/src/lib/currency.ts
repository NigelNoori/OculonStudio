/**
 * Prices are set in CAD (the default). Visitors outside Canada can switch to USD at the bottom
 * of the Pricing and Services pages; the choice is remembered in this browser.
 *
 * USD prices are fixed, rounded numbers — not live conversions — so a quote never changes
 * from day to day. Set at ~0.70 USD per CAD (Dec 2026). Edit USD_PRICES to change them.
 */
export type Currency = "CAD" | "USD";

export const USD_PRICES: Record<number, number> = {
  // websites
  750: 525,
  1500: 1050,
  3000: 2100,
  2500: 1750,
  4500: 3200,
  // care plan / follow-up monthly
  50: 35,
  100: 70,
  // AI agents: setup
  450: 325,
  500: 350,
  600: 425,
  900: 650,
  // AI agents: monthly
  60: 45,
  75: 55,
  80: 55,
  120: 85,
};

export const toUsd = (cad: number) => USD_PRICES[cad] ?? Math.round((cad * 0.7) / 5) * 5;
