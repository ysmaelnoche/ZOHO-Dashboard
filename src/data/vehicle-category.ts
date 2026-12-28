/**
 * Leads carry no category field, so the free-text Product name decides it.
 * To move or add a model, edit these lists. Names match as whole words anywhere in
 * the product text, so "King" also covers King Deluxe, King Deluxe+ and King Duramax+.
 */
const modelsByCategory = {
  'Private Mobility': ['iQube', 'iQubes', 'Max 4R', 'Raider', 'Ntorq', 'Apache', 'XL100', '2wheel', '2 wheel', '2 wheels'], // two-wheelers
  'Commercial Vehicles': ['King', 'Kings', 'Duramax', 'Kargo', '3 wheel', '3 wheels', 'Tri wheel'], // three-wheelers
} as const;

export const unclassifiedVehicle = 'Not classified';
export type VehicleCategory = keyof typeof modelsByCategory | typeof unclassifiedVehicle;
const categories = Object.keys(modelsByCategory) as (keyof typeof modelsByCategory)[];
export const vehicleCategories: readonly VehicleCategory[] = [...categories, unclassifiedVehicle];

const words = (value: string) => ' ' + value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';

/** A blank, unknown or mixed-category product stays unclassified so the categories always add up to all leads. */
export function vehicleCategory(product: string | null | undefined): VehicleCategory {
  const text = words(product ?? '');
  const matches = categories.filter(category => modelsByCategory[category].some(model => text.includes(words(model))));
  return matches.length === 1 ? matches[0] : unclassifiedVehicle;
}
