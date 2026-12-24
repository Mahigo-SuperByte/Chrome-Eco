import { useState } from 'react';
import { Download, FileText, X } from 'lucide-react';
import { MONTHLY_RECEIPTS } from '../data/ecoData';
import type { EcoImpactState, ReceiptLineItem } from '../types';
import { formatCurrency, formatNumber, generateReceiptCsv } from '../utils/ecoEngine';

interface ReceiptsViewProps {
  impact: EcoImpactState;
}

export function ReceiptsView({ impact }: ReceiptsViewProps) {
  const [selectedMonthId, setSelectedMonthId] = useState(MONTHLY_RECEIPTS[0].id);
  const [activeLineItem, setActiveLineItem] = useState<ReceiptLineItem | null>(null);

  const receipt =
    MONTHLY_RECEIPTS.find((r) => r.id === selectedMonthId) ?? MONTHLY_RECEIPTS[0];

  const totalRevenue = receipt.adRevenueUsd + receipt.ecoShopCommissionUsd;
  const liveAdjustedTrees =
    selectedMonthId === MONTHLY_RECEIPTS[0].id
      ? receipt.totalTreesFunded + impact.treesFromShopping
      : receipt.totalTreesFunded;

  const netClimateRatio = Math.round((receipt.netClimateFundingUsd / totalRevenue) * 100);

  const handleDownloadCsv = () => {
    const csv = generateReceiptCsv(receipt);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `chrome-eco-receipts-${receipt.monthKey}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <main className="w-full max-w-[1040px] mx-auto px-5 sm:px-8 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b" style={{ borderColor: 'var(--border)' }}>
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em]">
            Monthly Financial Receipts
          </h1>
          <p className="mt-1 text-[14.5px]" style={{ color: 'var(--ink-secondary)' }}>
            Audited ad revenue, EcoShop commissions, operating expenses, and exact tree-planting disbursement receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg"
            style={{ backgroundColor: 'var(--surface-muted)' }}
            role="group"
            aria-label="Select reporting month"
          >
            {MONTHLY_RECEIPTS.map((m) => {
              const active = m.id === receipt.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMonthId(m.id)}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--surface)' : 'transparent',
                    color: active ? 'var(--ink)' : 'var(--ink-secondary)',
                  }}
                >
                  {m.monthLabel.replace(' 2026', '')}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors hover:bg-[var(--surface-subtle)] whitespace-nowrap"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border-strong)',
              color: 'var(--ink)',
            }}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download CSV
          </button>
        </div>
      </div>

      {/* 4-column summary KPIs */}
      <section className="mt-6 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Total revenue collected',
            value: formatCurrency(totalRevenue),
            sub: `${formatCurrency(receipt.adRevenueUsd)} ads · ${formatCurrency(receipt.ecoShopCommissionUsd)} EcoShop`,
          },
          {
            label: 'Net climate funding',
            value: formatCurrency(receipt.netClimateFundingUsd),
            sub: `${netClimateRatio}% of total revenue`,
          },
          {
            label: 'Trees funded this month',
            value: formatNumber(liveAdjustedTrees),
            sub: `Audited by ${receipt.auditFirm}`,
          },
          {
            label: 'Ocean plastic removed',
            value: `${formatNumber(receipt.oceanPlasticKgRemoved)} kg`,
            sub: `Published ${receipt.publishedDate}`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border p-4"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
            }}
          >
            <div className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
              {kpi.label}
            </div>
            <div className="mt-1 text-[24px] font-bold font-mono tabular-nums tracking-[-0.02em]" style={{ color: 'var(--ink)' }}>
              {kpi.value}
            </div>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--ink-secondary)' }}>
              {kpi.sub}
            </div>
          </div>
        ))}
      </section>

      {/* Revenue allocation horizontal bar */}
      <section
        className="mt-6 rounded-xl border p-5"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <h2 className="text-[15px] font-semibold">Where every dollar went in {receipt.monthLabel}</h2>
        <div className="mt-3 h-3 w-full rounded-full overflow-hidden flex" style={{ backgroundColor: 'var(--surface-muted)' }}>
          <div
            style={{
              width: `${(receipt.netClimateFundingUsd / totalRevenue) * 100}%`,
              backgroundColor: 'var(--accent)',
            }}
            title={`Net Climate Funding: ${formatCurrency(receipt.netClimateFundingUsd)}`}
          />
          <div
            style={{
              width: `${(receipt.operatingCostsUsd / totalRevenue) * 100}%`,
              backgroundColor: '#98b492',
            }}
            title={`Browser & Infrastructure: ${formatCurrency(receipt.operatingCostsUsd)}`}
          />
          <div
            style={{
              width: `${(receipt.climateReserveUsd / totalRevenue) * 100}%`,
              backgroundColor: '#c7d8c2',
            }}
            title={`Multi-Year Monitoring Reserve: ${formatCurrency(receipt.climateReserveUsd)}`}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px]" style={{ color: 'var(--ink-secondary)' }}>
          <span className="inline-flex items-center gap-2 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: 'var(--accent)' }} />
            Direct tree & ocean funding: {formatCurrency(receipt.netClimateFundingUsd)}
          </span>
          <span className="inline-flex items-center gap-2 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#98b492]" />
            Green hosting & operations: {formatCurrency(receipt.operatingCostsUsd)}
          </span>
          <span className="inline-flex items-center gap-2 tabular-nums">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#c7d8c2]" />
            5-year sapling monitoring reserve: {formatCurrency(receipt.climateReserveUsd)}
          </span>
        </div>
      </section>

      {/* Itemized receipts table */}
      <section
        className="mt-6 rounded-xl border overflow-hidden"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
        }}
      >
        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <h2 className="text-[15px] font-semibold">Verified Disbursement Receipts</h2>
          <span className="text-[12px]" style={{ color: 'var(--ink-muted)' }}>
            Select any row to inspect receipt details
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[13px]">
            <thead>
              <tr
                className="border-b text-[12px]"
                style={{
                  borderColor: 'var(--border)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="py-2.5 px-5 font-medium">Receipt</th>
                <th className="py-2.5 px-4 font-medium">Project</th>
                <th className="py-2.5 px-4 font-medium">Verifier</th>
                <th className="py-2.5 px-4 font-medium text-right">Trees</th>
                <th className="py-2.5 px-4 font-medium text-right">Cost / Tree</th>
                <th className="py-2.5 px-5 font-medium text-right">Disbursed</th>
              </tr>
            </thead>
            <tbody>
              {receipt.lineItems.map((item, idx) => (
                <tr
                  key={item.id}
                  className={`hover:bg-[var(--surface-subtle)]/70 transition-colors cursor-pointer ${idx > 0 ? 'border-t' : ''}`}
                  style={idx > 0 ? { borderColor: 'var(--border)' } : undefined}
                  onClick={() => setActiveLineItem(item)}
                >
                  <td className="py-3 px-5 font-mono text-[12px] whitespace-nowrap" style={{ color: 'var(--accent-ink)' }}>
                    {item.receiptCode}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{item.projectName}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--ink-muted)' }}>
                      {item.country} · {item.partner}
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
                    {item.verifier}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatNumber(item.treesFunded)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                    ${item.unitCostUsd.toFixed(2)}
                  </td>
                  <td className="py-3 px-5 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                    {formatCurrency(item.totalUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Receipt detail modal */}
      {activeLineItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
          onClick={() => setActiveLineItem(null)}
        >
          <div
            className="w-full max-w-[460px] rounded-2xl border p-6 shadow-xl animate-gentle-rise"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--border)',
              color: 'var(--ink)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4" style={{ color: 'var(--accent)' }} aria-hidden="true" />
                <span className="font-mono text-xs font-semibold" style={{ color: 'var(--accent-ink)' }}>
                  {activeLineItem.receiptCode}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveLineItem(null)}
                aria-label="Close receipt details"
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--surface-subtle)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <h3 id="receipt-modal-title" className="mt-2 text-[20px] font-bold">
              {activeLineItem.projectName}
            </h3>
            <p className="text-[13px]" style={{ color: 'var(--ink-secondary)' }}>
              {activeLineItem.partner} · {activeLineItem.country}
            </p>
            <dl className="mt-5 divide-y text-[13.5px]" style={{ borderColor: 'var(--border)' }}>
              {[
                ['Date transferred', activeLineItem.date],
                ['Registry verification', activeLineItem.verifier],
                ['Trees funded', formatNumber(activeLineItem.treesFunded)],
                ['Unit cost per tree', `$${activeLineItem.unitCostUsd.toFixed(2)}`],
                ['Total disbursed', formatCurrency(activeLineItem.totalUsd)],
                ['Audit assurance', receipt.auditFirm],
              ].map(([k, v]) => (
                <div key={k} className="py-2.5 flex items-center justify-between gap-4">
                  <dt style={{ color: 'var(--ink-muted)' }}>{k}</dt>
                  <dd className="font-mono font-medium tabular-nums text-right">{v}</dd>
                </div>
              ))}
            </dl>
            <button
              type="button"
              onClick={() => setActiveLineItem(null)}
              className="mt-5 w-full py-2.5 rounded-lg text-sm font-semibold text-white"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Close receipt
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
