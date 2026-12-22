export interface MarketplaceListing {
  property_id: string;
  title: string;
  address_line: string;
  locality: string;
  city: string;
  pincode: string;
  e_stamp_state: string;
  listing_type: 'apartment' | 'flat' | 'pg' | 'shared';
  deposit_option: 'zero_deposit' | 'reduced_deposit' | 'installment' | 'standard';
  furnishing: string;
  amenities: string[];
  image_url: string | null;
  landlord_id: string;
  landlord_name: string | null;
  unit_id: string;
  unit_label: string;
  bhk_type: string;
  monthly_rent_inr: number;
  coverage_months: number;
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  standard_deposit_inr: number;
  available_from: string;
  area_sqft: number;
  unit_status: string;
}

export interface HomeServiceCatalogItem {
  slug: string;
  name: string;
  category: string;
  providerName: string;
  basePriceInr: number;
  platformCommissionPct: number;
  turnaround: string;
  description: string;
}

export const DEPOSIT_OPTION_LABELS: Record<string, string> = {
  zero_deposit: 'Zero Deposit Guarantee',
  reduced_deposit: 'Reduced Deposit + Surety',
  installment: 'Deposit EMI Installments',
  standard: 'Standard Cash Deposit',
};

export const LISTING_TYPE_LABELS: Record<string, string> = {
  apartment: 'Apartment',
  flat: 'Builder / Independent Flat',
  pg: 'PG / Co-Living',
  shared: 'Shared Room / Floor',
};

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}
