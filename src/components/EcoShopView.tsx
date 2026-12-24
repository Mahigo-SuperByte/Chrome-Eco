import { useState } from 'react';
import { Leaf, Search, ShoppingCart, X } from 'lucide-react';
import { ECO_STORES } from '../data/ecoData';
import type { EcoImpactState, EcoStore } from '../types';
import { formatCurrency, formatNumber } from '../utils/ecoEngine';

interface EcoShopViewProps {
  impact: EcoImpactState;
  onLogPurchase: (store: EcoStore, amountUsd: number) => void;
  onOpenStoreTab: (store: EcoStore) => void;
}

const CATEGORIES = ['All', 'Apparel', 'Home & Kitchen', 'Tech', 'Groceries', 'Travel'] as const;

export function EcoShopView({ impact, onLogPurchase, onOpenStoreTab }: EcoShopViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [query, setQuery] = useState('');
  const [checkoutStore, setCheckoutStore] = useState<EcoStore | null>(null);
  const [purchaseAmount, setPurchaseAmount] = useState('75');
  const [amountError, setAmountError] = useState('');

  const filteredStores = ECO_STORES.filter((store) => {
    const matchesCat = selectedCategory === 'All' || store.category === selectedCategory;
    const q = query.trim().toLowerCase();
    const matchesQuery =
      !q ||
      store.name.toLowerCase().includes(q) ||
      store.description.toLowerCase().includes(q) ||
      store.certification.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  const handleOpenCheckout = (store: EcoStore) => {
    setCheckoutStore(store);
    setPurchaseAmount(String(store.samplePriceUsd));
    setAmountError('');
  };

  const handleConfirmPurchase = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutStore) return;
    const parsed = Number(purchaseAmount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) {
      setAmountError('Enter a valid order amount between $1 and $10,000.');
      return;
    }
    onLogPurchase(checkoutStore, parsed);
    setCheckoutStore(null);
  };

  const previewAmount = Number(purchaseAmount);
  const previewTrees =
    checkoutStore && Number.isFinite(previewAmount) && previewAmount > 0
      ? Math.max(1, Math.round((previewAmount / 100) * checkoutStore.treesPerHundredUsd))
      : 0;

  return (
    <main className="w-full max-w-[1040px] mx-auto px-5 sm:px-8 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b" style={{ borderColor: 'var(--border)' }}>
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">
            EcoShop Tree-Back Partners
          </h1>
          <p className="mt-1 text-[14.5px]" style={{ color: 'var(--ink-secondary)' }}>
            Everyday stores that share a commission to plant trees and remove ocean plastic at zero extra cost to you.
          </p>
        </div>

        <div className="flex items-center gap-6 text-[13px] shrink-0 tabular-nums">
          <div>
            <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>Trees from shopping</div>
            <div className="font-semibold font-mono" style={{ color: 'var(--accent-ink)' }}>
              {formatNumber(impact.treesFromShopping)}
            </div>
          </div>
          <div>
            <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>Ocean plastic removed</div>
            <div className="font-semibold font-mono">
              {impact.oceanPlasticKgRemoved.toFixed(1)} kg
            </div>
          </div>
          <div>
            <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>Orders tracked</div>
            <div className="font-semibold font-mono">
              {impact.ecoShopOrdersCount}
            </div>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="mt-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-lg w-fit"
          style={{ backgroundColor: 'var(--surface-muted)' }}
          role="group"
          aria-label="Filter stores by category"
        >
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--ink)' : 'var(--ink-secondary)',
                }}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div
          className="flex items-center gap-2 h-[38px] px-3 rounded-lg border w-full lg:w-[260px]"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search EcoShop partner stores"
            placeholder="Filter partner stores..."
            className="w-full min-w-0 bg-transparent text-[13px] outline-none"
          />
        </div>
      </div>

      {/* Stores grid */}
      {filteredStores.length === 0 ? (
        <div
          className="mt-8 rounded-xl border p-10 text-center"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
          }}
        >
          <p className="text-sm" style={{ color: 'var(--ink-secondary)' }}>
            No verified partner stores match your search.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSelectedCategory('All');
            }}
            className="mt-3 px-4 py-2 rounded-lg text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <section className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredStores.map((store) => (
            <article
              key={store.id}
              className="rounded-xl border p-5 flex flex-col justify-between transition-shadow hover:shadow-sm"
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--border)',
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[17px] font-bold" style={{ color: 'var(--ink)' }}>
                      {store.name}
                    </h2>
                    <div
                      className="mt-0.5 flex items-center gap-1.5 text-[12px]"
                      style={{ color: 'var(--accent-ink)' }}
                    >
                      <Leaf className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{store.certification}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[13px] font-mono font-semibold" style={{ color: 'var(--accent)' }}>
                      {store.treeBackRate}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                      +{store.plasticGramsPerPurchase}g plastic
                    </div>
                  </div>
                </div>

                <p className="mt-3 text-[13.5px] leading-[1.55]" style={{ color: 'var(--ink-secondary)' }}>
                  {store.description}
                </p>

                <div className="mt-3 text-[12px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                  {store.domain} · {store.category} · {store.commissionRatePercent}% partner commission
                </div>
              </div>

              <div className="mt-4 pt-3 border-t flex items-center gap-2.5" style={{ borderColor: 'var(--border)' }}>
                <button
                  type="button"
                  onClick={() => handleOpenCheckout(store)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-[13px] font-semibold text-white transition-colors"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                  Log Tree-Back order
                </button>
                <button
                  type="button"
                  onClick={() => onOpenStoreTab(store)}
                  className="py-2 px-3 rounded-lg text-[13px] font-medium border transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--border-strong)', color: 'var(--ink)' }}
                >
                  Visit site
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Order Simulation Modal */}
      {checkoutStore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ecoshop-modal-title"
          onClick={() => setCheckoutStore(null)}
        >
          <div
            className="w-full max-w-[440px] rounded-2xl border p-6 shadow-xl animate-gentle-rise"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[12px]" style={{ color: 'var(--accent-ink)' }}>
                  Tree-Back Active · {checkoutStore.treeBackRate}
                </div>
                <h3 id="ecoshop-modal-title" className="mt-1 text-[20px] font-bold">
                  {checkoutStore.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCheckoutStore(null)}
                aria-label="Close purchase modal"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--surface-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-2 text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
              Example item: {checkoutStore.sampleItem} ({formatCurrency(checkoutStore.samplePriceUsd)}).
            </p>

            <form onSubmit={handleConfirmPurchase} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="ecoshop-order-amount"
                  className="block text-[12.5px] font-semibold mb-1.5"
                >
                  Order subtotal (USD)
                </label>
                <input
                  id="ecoshop-order-amount"
                  type="number"
                  min="1"
                  step="0.01"
                  value={purchaseAmount}
                  onChange={(e) => {
                    setPurchaseAmount(e.target.value);
                    setAmountError('');
                  }}
                  className="w-full h-[40px] px-3 rounded-lg border font-mono text-sm outline-none focus:border-[var(--accent)]"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: amountError ? '#b91c1c' : 'var(--border-strong)',
                  }}
                />
                {amountError && (
                  <p className="mt-1 text-xs text-red-700">{amountError}</p>
                )}
              </div>

              <div
                className="rounded-lg p-3.5 text-[13px] space-y-1.5 tabular-nums"
                style={{ backgroundColor: 'var(--surface-subtle)' }}
              >
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ink-secondary)' }}>Extra cost to you</span>
                  <span className="font-mono font-semibold">$0.00</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ink-secondary)' }}>Estimated trees funded</span>
                  <span className="font-mono font-semibold" style={{ color: 'var(--accent-ink)' }}>
                    +{previewTrees} trees
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--ink-secondary)' }}>Ocean plastic removed</span>
                  <span className="font-mono font-semibold">
                    +{checkoutStore.plasticGramsPerPurchase} g
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCheckoutStore(null)}
                  className="flex-1 py-2.5 rounded-lg text-sm font-medium border hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white"
                  style={{ backgroundColor: 'var(--accent)' }}
                >
                  Confirm order
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
