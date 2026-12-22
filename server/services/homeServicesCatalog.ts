export interface HomeServiceItem {
  slug: string;
  name: string;
  category:
    | 'Relocation'
    | 'Cleaning'
    | 'Repairs'
    | 'Home Upgrade'
    | 'Rentals & Setup'
    | 'Listing Media';
  providerName: string;
  basePriceInr: number;
  platformCommissionPct: number;
  turnaround: string;
  description: string;
}

export const HOME_SERVICES_CATALOG: HomeServiceItem[] = [
  {
    slug: 'packers-movers',
    name: 'Packers & Movers (City Relocation)',
    category: 'Relocation',
    providerName: 'PorterMove Verified Fleet',
    basePriceInr: 6500,
    platformCommissionPct: 12,
    turnaround: 'Next-day slot · Insured transit',
    description: 'End-to-end 1BHK/2BHK packing, loading, furniture dismantling & reassembly.',
  },
  {
    slug: 'deep-cleaning',
    name: 'Full-Home Deep Cleaning',
    category: 'Cleaning',
    providerName: 'UrbanCare Pro Clean',
    basePriceInr: 3499,
    platformCommissionPct: 15,
    turnaround: 'Same-day / 4 hrs',
    description: 'Move-in & move-out sanitization covering kitchen degreasing, bathrooms & balconies.',
  },
  {
    slug: 'plumbing',
    name: 'Plumbing Diagnostics & Repair',
    category: 'Repairs',
    providerName: 'UrbanFix Plumbing Desk',
    basePriceInr: 599,
    platformCommissionPct: 18,
    turnaround: 'Within 90 mins',
    description: 'Leak detection, P-trap replacement, mixer taps, flush valves & pressure pumps.',
  },
  {
    slug: 'electrical',
    name: 'Electrical & Load Check',
    category: 'Repairs',
    providerName: 'VoltSafe Certified Techs',
    basePriceInr: 549,
    platformCommissionPct: 18,
    turnaround: 'Within 90 mins',
    description: 'MCB trips, chimney points, inverter wiring, modular switchboards & geyser load checks.',
  },
  {
    slug: 'painting',
    name: 'Move-Out Express Repainting',
    category: 'Home Upgrade',
    providerName: 'Asian Paints SafePaint Crew',
    basePriceInr: 8900,
    platformCommissionPct: 12,
    turnaround: '2-day completion',
    description: 'Washable emulsion touch-ups & full interior repainting with landlord sign-off report.',
  },
  {
    slug: 'pest-control',
    name: 'Odourless Gel Pest Control',
    category: 'Cleaning',
    providerName: 'HygieneShield India',
    basePriceInr: 1299,
    platformCommissionPct: 15,
    turnaround: 'Same-day 60 mins',
    description: 'WHO-approved herbal & gel treatment for kitchen, wardrobes & bath shafts (90-day warranty).',
  },
  {
    slug: 'furniture-rental',
    name: 'Curated Furniture Package (Monthly)',
    category: 'Rentals & Setup',
    providerName: 'Furlenco Partner Desk',
    basePriceInr: 2499,
    platformCommissionPct: 10,
    turnaround: '48-hr delivery & setup',
    description: 'Queen bed, mattress, 3-seater sofa, work desk & dining set with zero security deposit.',
  },
  {
    slug: 'appliance-rental',
    name: 'Appliance Combo (Fridge + Washer + AC)',
    category: 'Rentals & Setup',
    providerName: 'RentMojo Verified Appliances',
    basePriceInr: 1899,
    platformCommissionPct: 10,
    turnaround: '48-hr installation',
    description: '5-star inverter appliances with free preventive servicing during your tenancy.',
  },
  {
    slug: 'internet-install',
    name: 'High-Speed Fiber Broadband Setup',
    category: 'Rentals & Setup',
    providerName: 'ACT / Airtel Fiber Concierge',
    basePriceInr: 999,
    platformCommissionPct: 14,
    turnaround: '24-hr activation',
    description: 'Dual-band Wi-Fi 6 router setup with societies pre-cabled in Bengaluru, Mumbai & NCR.',
  },
  {
    slug: 'home-maintenance',
    name: 'Preventive Annual Home Maintenance',
    category: 'Home Upgrade',
    providerName: 'Zero Deposit Care Engineers',
    basePriceInr: 1799,
    platformCommissionPct: 15,
    turnaround: 'Scheduled 2-hr audit',
    description: 'Quarterly AC servicing, waterproofing inspection, hinges, locks & sealant tune-up.',
  },
  {
    slug: 'property-photography',
    name: 'HDR Property Photography & Walkthrough',
    category: 'Listing Media',
    providerName: 'LensCraft Spaces Studio',
    basePriceInr: 2499,
    platformCommissionPct: 15,
    turnaround: 'Next-day edited delivery',
    description: '20 HDR listing photos + baseline move-in video walkthrough for Property Digital Passport.',
  },
];

export function findHomeService(slug: string): HomeServiceItem | undefined {
  return HOME_SERVICES_CATALOG.find((item) => item.slug === slug);
}
