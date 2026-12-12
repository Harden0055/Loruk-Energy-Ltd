/**
 * Shared product catalogue.
 *
 * Stored records keep their original product names (Diesel, Super (Premium),
 * …) so historical deliveries are never rewritten. New products and reports
 * use these standard names/categories, and `formatProductLabel` translates the
 * stored values into the PMS/AGO wording used by the business.
 */

export interface StandardProduct {
  name: string;
  category: string;
  sortOrder: number;
  namespace: 'fleet';
  system: 'main';
}

export const PRODUCT_CATEGORIES = [
  'White Oils',
  'LPG',
  'Lubricants',
  'Services',
  'Uniforms'
] as const;

export const STANDARD_PRODUCTS: StandardProduct[] = [
  { name: 'Diesel', category: 'White Oils', sortOrder: 1, namespace: 'fleet', system: 'main' },
  { name: 'Super (Premium)', category: 'White Oils', sortOrder: 2, namespace: 'fleet', system: 'main' },
  { name: 'LPG', category: 'LPG', sortOrder: 3, namespace: 'fleet', system: 'main' },
  { name: 'Engine Oil', category: 'Lubricants', sortOrder: 4, namespace: 'fleet', system: 'main' },
  { name: 'Brake Fluid', category: 'Lubricants', sortOrder: 5, namespace: 'fleet', system: 'main' },
  { name: 'Greasing', category: 'Services', sortOrder: 6, namespace: 'fleet', system: 'main' },
  { name: 'Uniforms', category: 'Uniforms', sortOrder: 7, namespace: 'fleet', system: 'main' }
];

export const PRODUCT_NAMES = STANDARD_PRODUCTS.map(product => product.name);

/**
 * Readable product label for reports and dropdowns. Never changes the stored
 * value: "Diesel" displays as AGO (Diesel), "Super (Premium)" as PMS (Super),
 * and a split delivery as PMS & AGO (Split).
 */
export function formatProductLabel(product?: string): string {
  const raw = (product || '').trim();
  if (!raw || raw === '-' || raw === '—') return '—';

  const value = raw.toLowerCase();
  if (value.includes('split')) return 'PMS & AGO (Split)';
  if (value.includes('diesel') || value.includes('ago')) return 'AGO (Diesel)';
  if (
    value.includes('super') ||
    value.includes('premium') ||
    value.includes('pms') ||
    value.includes('petrol')
  ) {
    return 'PMS (Super)';
  }
  if (value.includes('lpg')) return 'LPG';
  if (value.includes('engine')) return 'Engine Oil';
  if (value.includes('brake')) return 'Brake Fluid';
  if (value.includes('greas')) return 'Greasing';
  if (value.includes('uniform')) return 'Uniforms';
  return raw;
}
