/** Products that are machine fuels (diesel, premium/super, PMS/AGO, kerosene). */
export const isWhiteOilProduct = (product?: string) => {
  const value = (product || '').toLowerCase();
  return ['diesel', 'premium', 'super', 'petrol', 'pms', 'ago', 'kerosene'].some(token =>
    value.includes(token)
  );
};

/**
 * Product badge styling. Diesel is green, premium/super is violet, and the
 * remaining products use neighbouring greens, teals, cyans and violets so the
 * whole palette stays close to those two anchor colours.
 */
export const PRODUCT_BADGE_STYLES: Record<string, string> = {
  diesel: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
  premium: 'bg-violet-500/15 text-violet-300 border-violet-400/40',
  'super (premium)': 'bg-violet-500/15 text-violet-300 border-violet-400/40',
  super: 'bg-violet-500/15 text-violet-300 border-violet-400/40',
  pms: 'bg-violet-500/15 text-violet-300 border-violet-400/40',
  'super/diesel': 'bg-teal-500/15 text-teal-300 border-teal-400/40',
  lubricants: 'bg-teal-500/15 text-teal-300 border-teal-400/40',
  lpg: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/40',
  'engine oil': 'bg-lime-500/15 text-lime-300 border-lime-400/40',
  'brake fluid': 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/40',
  greasing: 'bg-teal-500/15 text-teal-300 border-teal-400/40',
  kerosene: 'bg-green-500/15 text-green-300 border-green-400/40'
};

export const PRODUCT_FALLBACK_STYLES = [
  'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
  'bg-teal-500/15 text-teal-300 border-teal-400/40',
  'bg-lime-500/15 text-lime-300 border-lime-400/40',
  'bg-green-500/15 text-green-300 border-green-400/40',
  'bg-cyan-500/15 text-cyan-300 border-cyan-400/40',
  'bg-indigo-500/15 text-indigo-300 border-indigo-400/40',
  'bg-violet-500/15 text-violet-300 border-violet-400/40',
  'bg-purple-500/15 text-purple-300 border-purple-400/40',
  'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-400/40'
];

/** Stable badge class for a product name (green diesel, violet premium, etc.). */
export const productBadgeClass = (product?: string) => {
  const key = (product || '').trim().toLowerCase();
  if (!key || key === '—') return 'bg-white/[0.05] text-theme-text-muted border-theme-border';

  const direct = PRODUCT_BADGE_STYLES[key];
  if (direct) return direct;
  if (key.includes('diesel')) return PRODUCT_BADGE_STYLES.diesel;
  if (key.includes('premium') || key.includes('super')) return PRODUCT_BADGE_STYLES.premium;
  if (key.includes('lubric')) return PRODUCT_BADGE_STYLES.lubricants;
  if (key.includes('engine')) return PRODUCT_BADGE_STYLES['engine oil'];
  if (key.includes('brake')) return PRODUCT_BADGE_STYLES['brake fluid'];
  if (key.includes('greas')) return PRODUCT_BADGE_STYLES.greasing;
  if (key.includes('lpg')) return PRODUCT_BADGE_STYLES.lpg;
  if (key.includes('kerosene')) return PRODUCT_BADGE_STYLES.kerosene;

  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return PRODUCT_FALLBACK_STYLES[hash % PRODUCT_FALLBACK_STYLES.length];
};
