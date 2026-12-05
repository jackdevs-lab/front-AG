import { useMemo } from 'react';

/** One row of a multi-currency exposure breakdown. */
export interface CurrencyBucket {
    currency: string;
    amount: number;
}

export interface DiagnosticMetrics {
    isTeaser: boolean;
    healthScore: number;
    scoreLabel: string;
    scoreColor: string;
    totalIssues: number;
    critical: number;
    warning: number;
    totalEntities: number;
    /** Primary-currency total — kept for backward compat. Consumers that
     *  need to reconcile against the rules table must read currencyBreakdown. */
    totalExposure: number;
    /** Primary currency (largest non-zero bucket). Empty = unknown. */
    currency: string;
    /** Full map of exposure per currency — SOURCE OF TRUTH. */
    exposureByCurrency: Record<string, number>;
    /** Deterministic, sorted list of every non-zero currency bucket. */
    currencyBreakdown: CurrencyBucket[];
    /** True when currencyBreakdown.length > 1. */
    hasMixedCurrency: boolean;
    scoreBreakdown?: any;
}

const EMPTY_METRICS: DiagnosticMetrics = {
    isTeaser: false,
    healthScore: 100,
    scoreLabel: 'Ready',
    scoreColor: '#94a3b8',
    totalIssues: 0,
    critical: 0,
    warning: 0,
    totalEntities: 0,
    totalExposure: 0,
    currency: '',
    exposureByCurrency: {},
    currencyBreakdown: [],
    hasMixedCurrency: false,
};

/**
 * Largest bucket wins; ties broken alphabetically for determinism.
 * NOTE: IssuesTable.tsx MUST use the exact same rule so the header pick
 * and the table pick cannot diverge on a tie.
 */
function pickPrimaryCurrency(byCurrency: Record<string, number>): string {
    const entries = Object.entries(byCurrency).filter(([, v]) => v !== 0);
    if (entries.length === 0) return '';
    entries.sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]));
    return entries[0][0];
}

/**
 * Deterministic per-currency breakdown. Sorted by amount desc, then
 * currency code asc. This is what both the header card and the rules
 * table render — same shape, same order, same math.
 */
function buildCurrencyBreakdown(
    byCurrency: Record<string, number>,
): CurrencyBucket[] {
    return Object.entries(byCurrency)
        .filter(([, v]) => v !== 0)
        .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
        .map(([currency, amount]) => ({ currency, amount }));
}

function resolveCurrency(diagnostics: any, issues: any[], summary: any, meta: any): string {
    return (
        diagnostics?.currency ||
        summary?.currency ||
        meta?.currency ||
        issues?.find((i: any) => typeof i?.currency === 'string' && i.currency)?.currency ||
        ''
    );
}

export function useDiagnosticMetrics(diagnostics: any): DiagnosticMetrics {
    return useMemo<DiagnosticMetrics>(() => {
        if (!diagnostics) return EMPTY_METRICS;

        const isTeaser = diagnostics.locked === true || diagnostics.isTeaser === true;
        const summary = diagnostics.summary ?? null;
        const meta = diagnostics.meta ?? null;

        // ─────────────────────────────────────────────────────────────
        // Path 1: Pre-aggregated teaser/summary (locked runs)
        // ─────────────────────────────────────────────────────────────
        if (isTeaser && summary) {
            const totalExposure =
                summary.totalExposure ??
                meta?.totalExposure ??
                diagnostics.totalExposure ??
                0;
            const currency =
                summary.currency ||
                meta?.currency ||
                diagnostics.currency ||
                '';

            const exposureByCurrency: Record<string, number> =
                currency && totalExposure ? { [currency]: totalExposure } : {};
            const currencyBreakdown = buildCurrencyBreakdown(exposureByCurrency);

            return {
                isTeaser: true,
                healthScore: diagnostics.healthScore ?? 100,
                scoreLabel: diagnostics.scoreLabel ?? 'Fair',
                scoreColor: diagnostics.scoreColor ?? '#eab308',
                totalIssues: summary.totalIssues ?? diagnostics.totalIssues ?? 0,
                critical: summary.criticalCount ?? diagnostics.criticalCount ?? 0,
                warning: summary.warningCount ?? diagnostics.warningCount ?? 0,
                totalEntities:
                    summary.affectedEntitiesCount ??
                    diagnostics.affectedEntitiesCount ??
                    0,
                totalExposure,
                currency,
                exposureByCurrency,
                currencyBreakdown,
                hasMixedCurrency: currencyBreakdown.length > 1,
                scoreBreakdown: diagnostics.scoreBreakdown,
            };
        }

        // ─────────────────────────────────────────────────────────────
        // Path 2: Unlocked / subscribed — compute from diagnostics.issues
        // ─────────────────────────────────────────────────────────────
        const issues: any[] = Array.isArray(diagnostics.issues)
            ? diagnostics.issues
            : Array.isArray(diagnostics.findings)
                ? diagnostics.findings
                : [];

        let critical = 0;
        let warning = 0;
        let entitiesFromCount = 0;
        const uniqueEntities = new Set<string>();
        const exposureByCurrency: Record<string, number> = {};
        const defaultCurrency = resolveCurrency(diagnostics, issues, summary, meta);
        const serverBreakdown: Record<string, number> | undefined =
            diagnostics.currencyBreakdown && typeof diagnostics.currencyBreakdown === 'object'
                ? (diagnostics.currencyBreakdown as Record<string, number>)
                : undefined;

        const hasServerBreakdown =
            !!serverBreakdown && Object.keys(serverBreakdown).length > 0;
        issues.forEach((item: any) => {
            if (item?.severity === 'CRITICAL') critical++;
            if (item?.severity === 'WARNING') warning++;

            if (typeof item?.entityCount === 'number') {
                entitiesFromCount += item.entityCount;
            }
            if (Array.isArray(item?.entities)) {
                item.entities.forEach((e: any) => {
                    if (e?.id) uniqueEntities.add(String(e.id));
                });
            }
            if (Array.isArray(item?.entityIds)) {
                item.entityIds.forEach((id: any) => {
                    if (id) uniqueEntities.add(String(id));
                });
            }

            if (!hasServerBreakdown) {
                const amount = Number(item?.exposureAmount) || 0;
                if (amount !== 0) {
                    const cur = item?.currency || defaultCurrency || 'USD';
                    exposureByCurrency[cur] = (exposureByCurrency[cur] || 0) + amount;
                }
            }
        });
        if (hasServerBreakdown) {
            for (const [currency, amount] of Object.entries(serverBreakdown!)) {
                if (amount !== 0) exposureByCurrency[currency] = amount;
            }
        }

        const primaryCurrency = pickPrimaryCurrency(exposureByCurrency);
        const totalExposureFromIssues = primaryCurrency
            ? exposureByCurrency[primaryCurrency]
            : 0;

        const backendExposure =
            summary?.totalExposure ??
            meta?.totalExposure ??
            diagnostics.totalExposure ??
            0;

        const totalExposure = totalExposureFromIssues || backendExposure;

        const currency =
            primaryCurrency ||
            defaultCurrency ||
            summary?.currency ||
            meta?.currency ||
            '';

        // Seed a bucket if we fell back to the backend total with no
        // per-issue exposure — keeps the breakdown populated for display.
        if (!primaryCurrency && currency && totalExposure) {
            exposureByCurrency[currency] = totalExposure;
        }

        const currencyBreakdown = buildCurrencyBreakdown(exposureByCurrency);

        const totalEntities =
            uniqueEntities.size ||
            entitiesFromCount ||
            diagnostics.affectedEntitiesCount ||
            summary?.affectedEntitiesCount ||
            0;

        const totalIssues =
            issues.length > 0
                ? issues.length
                : diagnostics.totalIssues ?? summary?.totalIssues ?? 0;

        return {
            isTeaser,
            healthScore: diagnostics.healthScore ?? 100,
            scoreLabel: diagnostics.scoreLabel ?? 'Good',
            scoreColor: diagnostics.scoreColor ?? '#22c55e',
            totalIssues,
            critical: critical || (diagnostics.criticalCount ?? summary?.criticalCount ?? 0),
            warning: warning || (diagnostics.warningCount ?? summary?.warningCount ?? 0),
            totalEntities,
            totalExposure,
            currency,
            exposureByCurrency,
            currencyBreakdown,
            hasMixedCurrency: currencyBreakdown.length > 1,
            scoreBreakdown: diagnostics.scoreBreakdown,
        };
    }, [diagnostics]);
}