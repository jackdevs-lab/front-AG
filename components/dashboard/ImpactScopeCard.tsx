'use client';

import React from 'react';
import { Users, TrendingDown, AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/**
 * One row of a multi-currency exposure breakdown.
 * Mirrors useDiagnosticMetrics.CurrencyBucket and IssuesTable.CurrencyBucket.
 */
interface CurrencyBucket {
    currency: string;
    amount: number;
}

interface Metrics {
    isTeaser: boolean;
    totalEntities: number;
    totalExposure?: string | number | null;
    currency?: string;
    /** Full map of exposure per currency — legacy shape, kept for compat. */
    exposureByCurrency?: Record<string, number>;
    /**
     * Deterministic sorted breakdown — SOURCE OF TRUTH for rendering.
     * When present, the card renders every bucket stacked, matching the
     * per-rule rows in IssuesTable.
     */
    currencyBreakdown?: CurrencyBucket[];
    /** True when currencyBreakdown.length > 1. */
    hasMixedCurrency?: boolean;
}

interface Props {
    metrics: Metrics | null;
    isLoading: boolean;
    error?: Error | string | null;
}

function formatCurrency(
    value: string | number | null | undefined,
    currency?: string
): string {
    if (value === null || value === undefined) return '—';

    if (typeof value === 'string' && /[^\d.,\s-]/.test(value)) {
        return value;
    }

    const numericValue = typeof value === 'string'
        ? Number(value.replace(/[^0-9.-]/g, ''))
        : value;

    if (Number.isNaN(numericValue)) return '—';

    const fallbackCode = currency === undefined ? 'USD' : currency;
    const code = (fallbackCode ?? '').trim().toUpperCase();
    const isIso = /^[A-Z]{3}$/.test(code);

    if (!isIso) {
        return new Intl.NumberFormat('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(numericValue);
    }

    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: code,
            minimumFractionDigits: 2,
        }).format(numericValue);
    } catch {
        return `${code} ${new Intl.NumberFormat('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(numericValue)}`;
    }
}

export function ImpactScopeCard({ metrics, isLoading, error }: Props) {
    const isError = !!error && !isLoading;
    const hasNoData = !metrics && !isLoading && !isError;

    /**
     * Prefer the deterministic breakdown. Fall back to the legacy
     * exposureByCurrency map (single-currency teaser path), and as a final
     * fallback synthesize one bucket from totalExposure + currency.
     */
    const currencyBreakdown: CurrencyBucket[] = (() => {
        if (Array.isArray(metrics?.currencyBreakdown) && metrics.currencyBreakdown.length > 0) {
            return metrics.currencyBreakdown;
        }
        if (metrics?.exposureByCurrency && Object.keys(metrics.exposureByCurrency).length > 0) {
            return Object.entries(metrics.exposureByCurrency)
                .filter(([, v]) => v !== 0)
                .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
                .map(([currency, amount]) => ({ currency, amount }));
        }
        if (typeof metrics?.totalExposure === 'number' && metrics.totalExposure !== 0) {
            return [{ currency: metrics.currency ?? 'USD', amount: metrics.totalExposure }];
        }
        return [];
    })();

    const isMixedCurrency = currencyBreakdown.length > 1;

    return (
        <article
            className={cn(
                "bg-white border rounded-xl p-6 shadow-sm flex flex-col justify-between min-h-[160px]",
                isLoading && "animate-pulse select-none pointer-events-none",
                isError ? "border-red-200" : "border-slate-200"
            )}
            aria-busy={isLoading}
            aria-label="Impact scope and exposure summary"
        >
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 text-slate-600">
                    {isError
                        ? <AlertTriangle className="h-4 w-4 text-red-500" />
                        : <Users className="h-4 w-4" />}
                    <h3 className="text-sm font-medium">Impact Scope</h3>
                </div>
            </div>

            <div className="space-y-4">
                <div className="flex flex-col">
                    {isLoading ? (
                        <div className="h-8 w-16 bg-slate-100 rounded mb-1" />
                    ) : (
                        <span className={cn(
                            "text-3xl font-semibold tracking-tight",
                            isError ? "text-red-600" : "text-slate-900"
                        )}>
                            {isError || hasNoData ? '—' : (metrics?.totalEntities ?? 0).toLocaleString()}
                        </span>
                    )}
                    <span className="text-xs text-slate-500">Affected Entities</span>
                </div>

                <div className="flex items-start justify-between pt-4 border-t border-slate-100 gap-3">
                    <div className="flex flex-col min-w-0">
                        <span className="text-xs text-slate-500 mb-0.5">
                            Estimated Exposure
                            {isMixedCurrency && !isLoading && !isError && !hasNoData && (
                                <span
                                    className="ml-1 text-slate-400 font-normal"
                                    title="Multi-currency — each currency is shown in full."
                                >
                                    (multi-currency)
                                </span>
                            )}
                        </span>
                        {isLoading ? (
                            <div className="h-5 w-24 bg-slate-100 rounded" />
                        ) : isError ? (
                            <span className="text-sm font-semibold text-red-600">Unavailable</span>
                        ) : hasNoData ? (
                            <span className="text-sm font-semibold text-slate-900">—</span>
                        ) : currencyBreakdown.length === 0 ? (
                            <span className="text-sm font-semibold text-slate-400">—</span>
                        ) : (
                            <div className="flex flex-col gap-0.5">
                                {currencyBreakdown.map(({ currency, amount }) => (
                                    <span
                                        key={currency}
                                        className="text-sm font-semibold text-slate-900 tabular-nums"
                                    >
                                        {formatCurrency(amount, currency)}
                                    </span>
                                ))}
                            </div>
                        )}
                    </div>
                    {!isError && !hasNoData && !isLoading && (
                        <TrendingDown className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
                    )}
                </div>
            </div>
        </article>
    );
}