"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";

import { toUsd, type Currency } from "@/lib/currency";

export { USD_PRICES, toUsd, type Currency } from "@/lib/currency";

const STORAGE_KEY = "axion_currency";

const CurrencyContext = createContext<{ currency: Currency; setCurrency: (c: Currency) => void }>({
  currency: "CAD",
  setCurrency: () => {},
});

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, set] = useState<Currency>("CAD");
  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "USD") set("USD");
    } catch {}
  }, []);
  const setCurrency = useCallback((c: Currency) => {
    set(c);
    try {
      localStorage.setItem(STORAGE_KEY, c);
    } catch {}
  }, []);
  return <CurrencyContext.Provider value={{ currency, setCurrency }}>{children}</CurrencyContext.Provider>;
}

export const useCurrency = () => useContext(CurrencyContext);

export function formatMoney(cad: number, currency: Currency) {
  const n = currency === "USD" ? toUsd(cad) : cad;
  return `$${n.toLocaleString("en-US")}`;
}

/** A price in the visitor's currency, e.g. <Money cad={750} /> → "$750" or "$525". */
export function Money({ cad, className }: { cad: number; className?: string }) {
  const { currency } = useCurrency();
  return <span className={className}>{formatMoney(cad, currency)}</span>;
}

/** A range, e.g. <MoneyRange min={750} max={1500} /> → "$750 – $1,500". */
export function MoneyRange({ min, max, className }: { min: number; max: number; className?: string }) {
  const { currency } = useCurrency();
  return (
    <span className={className}>
      {formatMoney(min, currency)} – {formatMoney(max, currency)}
    </span>
  );
}

/** "CAD" or "USD" label. */
export function CurrencyCode({ className }: { className?: string }) {
  const { currency } = useCurrency();
  return <span className={className}>{currency}</span>;
}

/** The CAD / USD switch shown at the end of the Pricing and Services pages. */
export function CurrencySwitch() {
  const { currency, setCurrency } = useCurrency();
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[#D5E1E3] dark:border-[#22222C] bg-white/70 dark:bg-[#0D0D12]/70 px-6 py-5">
      <div>
        <p className="font-heading font-semibold">Prices shown in {currency === "CAD" ? "Canadian dollars (CAD)" : "US dollars (USD)"}</p>
        <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
          {currency === "CAD"
            ? "CAD is our default. Outside Canada? Switch to US dollars."
            : "USD prices are for clients outside Canada, rounded from our CAD rates."}{" "}
          Canadian clients pay GST.
        </p>
      </div>
      <div role="radiogroup" aria-label="Currency" className="inline-flex p-1 rounded-full border border-[#D5E1E3] dark:border-[#2A2A38] bg-white dark:bg-[#111116] shrink-0">
        {(["CAD", "USD"] as const).map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={currency === c}
            onClick={() => setCurrency(c)}
            className={`px-5 py-2 rounded-full text-sm font-semibold cursor-pointer transition-colors ${
              currency === c ? "bg-[#00E5D1] text-[#070709] shadow-[0_0_18px_rgba(0,229,209,0.4)]" : "text-slate-600 dark:text-zinc-300 hover:text-[#007A70] dark:hover:text-[#00E5D1]"
            }`}
          >
            <span translate="no">{c === "CAD" ? "🇨🇦 CAD" : "🇺🇸 USD"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
