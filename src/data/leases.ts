export interface LeaseChecklistRoom {
  id: string;
  name: string;
  icon: 'sofa' | 'kitchen' | 'bed';
  photoCount: number;
  summary: string;
  condition: string;
  notes: string[];
}

export interface LeaseLedgerEntry {
  date: string;
  item: string;
  amount: string;
  status: string;
}

export interface LeaseClaim {
  id: string;
  title: string;
  category: string;
  amount: number;
  notes: string;
  submittedAt: string;
  status: string;
}

export interface LeaseRecord {
  id: string;
  certificateNo: string;
  city: string;
  corridor: string;
  propertyTitle: string;
  guaranteeLimit: string;
  guaranteeLimitNumeric: number;
  coverageMonths: string;
  monthlyFee: string;
  feeRate: string;
  monthlyRent: string;
  leaseTerm: string;
  leaseEnds: string;
  eStampState: string;
  eStampAmount: string;
  cibilScore: number;
  aaRatio: string;
  tenantName: string;
  tenantAvatar: string;
  landlordName: string;
  landlordAvatar: string;
  photoSignoffDate: string;
  totalPhotos: number;
  checklistRooms: LeaseChecklistRoom[];
  ledger: LeaseLedgerEntry[];
  claims: LeaseClaim[];
}

export const ASSETS = {
  avatarRohan: '/src/assets/images/avatar_rohan_1796455457225.jpg',
  avatarAnanya: '/src/assets/images/avatar_ananya_1796455457921.jpg',
  avatarVikram: '/src/assets/images/avatar_vikram_1796455458524.jpg',
  testimonialBengaluru: '/src/assets/images/testimonial_bengaluru_1796455458825.jpg',
  testimonialMumbai: '/src/assets/images/testimonial_mumbai_1796455459337.jpg',
};

export const SAMPLE_LEASES: LeaseRecord[] = [
  {
    id: 'blr-indiranagar',
    certificateNo: 'ZD-BLR-2026-0194',
    city: 'Bengaluru',
    corridor: 'Bengaluru · Indiranagar',
    propertyTitle: 'Indiranagar 2BHK · 100 Feet Road',
    guaranteeLimit: '₹1,80,000',
    guaranteeLimitNumeric: 180000,
    coverageMonths: '6 mo',
    monthlyFee: '₹1,250',
    feeRate: '0.69%',
    monthlyRent: '₹30,000',
    leaseTerm: '11 mo',
    leaseEnds: 'Ends Nov 2026',
    eStampState: 'Karnataka e-Stamp',
    eStampAmount: '₹500 stamp + dual e-Sign',
    cibilScore: 782,
    aaRatio: '3.4x rent-to-income ratio',
    tenantName: 'Rohan Kulkarni',
    tenantAvatar: ASSETS.avatarRohan,
    landlordName: 'Vikram Mehta',
    landlordAvatar: ASSETS.avatarVikram,
    photoSignoffDate: '15 Dec 2025',
    totalPhotos: 24,
    checklistRooms: [
      {
        id: 'living',
        name: 'Living Room & Balcony',
        icon: 'sofa',
        photoCount: 8,
        summary: '8 photos · Freshly painted walls, sliding door intact',
        condition: 'Clean',
        notes: [
          'Asian Paints Royale Ivory finish across all 4 walls — zero scuff marks',
          'UPVC balcony sliding glass track and lock mechanism tested',
          'Ceiling fan (Atomberg BLDC) and 4 recessed LED downlights working',
        ],
      },
      {
        id: 'kitchen',
        name: 'Modular Kitchen & Chimney',
        icon: 'kitchen',
        photoCount: 6,
        summary: '6 photos · Hob & chimney tested working',
        condition: 'Verified',
        notes: [
          'Elica 60cm auto-clean chimney suction & LED lamp verified',
          '3-burner glass gas hob ignition checked without leaks',
          'Granite countertop and SS sink trap sealed with zero seepage',
        ],
      },
      {
        id: 'bedrooms',
        name: 'Master & Guest Bedrooms',
        icon: 'bed',
        photoCount: 10,
        summary: '10 photos · Wardrobes & AC remotes logged',
        condition: 'Clean',
        notes: [
          'Two Daikin 1.5T split ACs cooling at 18°C; 2 original remotes handed over',
          'Laminate sliding wardrobes with working locks and 4 keys',
          'Attached bathroom geysers (Racold 25L) and Jaquar fittings intact',
        ],
      },
    ],
    ledger: [
      {
        date: '05 Dec 2026',
        item: 'Monthly Rent (UPI)',
        amount: '₹30,000',
        status: 'Settled',
      },
      {
        date: '05 Dec 2026',
        item: 'Zero Deposit Guarantee Fee',
        amount: '₹1,250',
        status: 'Paid',
      },
      {
        date: '05 Nov 2026',
        item: 'Monthly Rent (UPI)',
        amount: '₹30,000',
        status: 'Settled',
      },
    ],
    claims: [
      {
        id: 'CLM-408',
        title: 'Repainting & Deep Clean',
        category: 'Physical damage beyond wear & tear',
        amount: 8500,
        notes: 'Side-by-side move-in vs move-out photo diff attached. Tenant has 5 business days to accept or submit counter-evidence before escalation.',
        submittedAt: '02 Dec 2026',
        status: 'Under 5-Day Tenant Review',
      },
    ],
  },
  {
    id: 'mum-lower-parel',
    certificateNo: 'ZD-MUM-2026-0412',
    city: 'Mumbai',
    corridor: 'Mumbai · Lower Parel',
    propertyTitle: 'Lower Parel 2BHK · Senapati Bapat Marg',
    guaranteeLimit: '₹3,00,000',
    guaranteeLimitNumeric: 300000,
    coverageMonths: '5 mo',
    monthlyFee: '₹1,950',
    feeRate: '0.65%',
    monthlyRent: '₹60,000',
    leaseTerm: '11 mo',
    leaseEnds: 'Ends Jan 2027',
    eStampState: 'Maharashtra e-SBTR',
    eStampAmount: '₹1,100 stamp + Aadhaar e-Sign',
    cibilScore: 794,
    aaRatio: '3.8x rent-to-income ratio',
    tenantName: 'Ananya Deshmukh',
    tenantAvatar: ASSETS.avatarAnanya,
    landlordName: 'Vikram Mehta',
    landlordAvatar: ASSETS.avatarVikram,
    photoSignoffDate: '01 Feb 2026',
    totalPhotos: 28,
    checklistRooms: [
      {
        id: 'living',
        name: 'Living Room & Sea-View Deck',
        icon: 'sofa',
        photoCount: 10,
        summary: '10 photos · Toughened glass railing & teak floor intact',
        condition: 'Clean',
        notes: [
          'Full-height acoustic French windows sealed cleanly',
          'Deck drainage outlet cleared and tested',
        ],
      },
      {
        id: 'kitchen',
        name: 'Modular Kitchen & Utility',
        icon: 'kitchen',
        photoCount: 8,
        summary: '8 photos · Piped PNG meter & hob verified',
        condition: 'Verified',
        notes: [
          'Mahanagar Gas meter reading logged at 0418.2 units',
          'Dishwasher & RO purifier inlet valves tested',
        ],
      },
      {
        id: 'bedrooms',
        name: 'Master Suite & Study',
        icon: 'bed',
        photoCount: 10,
        summary: '10 photos · Built-in wardrobes & blinds logged',
        condition: 'Clean',
        notes: [
          'Motorized roller blinds working in master bedroom',
          'Intercom handset and biometric main door lock verified',
        ],
      },
    ],
    ledger: [
      {
        date: '05 Dec 2026',
        item: 'Monthly Rent (UPI)',
        amount: '₹60,000',
        status: 'Settled',
      },
      {
        date: '05 Dec 2026',
        item: 'Zero Deposit Guarantee Fee',
        amount: '₹1,950',
        status: 'Paid',
      },
      {
        date: '05 Nov 2026',
        item: 'Monthly Rent (UPI)',
        amount: '₹60,000',
        status: 'Settled',
      },
    ],
    claims: [],
  },
  {
    id: 'del-dlf-phase-4',
    certificateNo: 'ZD-NCR-2026-0289',
    city: 'Delhi NCR',
    corridor: 'Gurugram · DLF Phase 4',
    propertyTitle: 'DLF Phase 4 Builder Floor · Galleria Road',
    guaranteeLimit: '₹96,000',
    guaranteeLimitNumeric: 96000,
    coverageMonths: '2 mo',
    monthlyFee: '₹720',
    feeRate: '0.75%',
    monthlyRent: '₹48,000',
    leaseTerm: '11 mo',
    leaseEnds: 'Ends Oct 2026',
    eStampState: 'Haryana e-Stamp',
    eStampAmount: '₹500 stamp + dual e-Sign',
    cibilScore: 765,
    aaRatio: '3.1x rent-to-income ratio',
    tenantName: 'Rohan Kulkarni',
    tenantAvatar: ASSETS.avatarRohan,
    landlordName: 'Vikram Mehta',
    landlordAvatar: ASSETS.avatarVikram,
    photoSignoffDate: '10 Nov 2025',
    totalPhotos: 22,
    checklistRooms: [
      {
        id: 'living',
        name: 'Drawing Room & Front Balcony',
        icon: 'sofa',
        photoCount: 8,
        summary: '8 photos · Italian marble flooring & chandelier intact',
        condition: 'Clean',
        notes: [
          'Zero hairline cracks on living area marble tiles',
          'Power backup inverter switchover tested',
        ],
      },
      {
        id: 'kitchen',
        name: 'Kitchen & Hob Unit',
        icon: 'kitchen',
        photoCount: 6,
        summary: '6 photos · Exhaust & chimney operational',
        condition: 'Verified',
        notes: [
          'Under-sink RO system and soft-close drawers verified',
        ],
      },
      {
        id: 'bedrooms',
        name: '3 Bedrooms & Wardrobes',
        icon: 'bed',
        photoCount: 8,
        summary: '8 photos · Split ACs and curtain rods logged',
        condition: 'Clean',
        notes: [
          '3 split ACs tested and service sticker dated Nov 2025',
        ],
      },
    ],
    ledger: [
      {
        date: '05 Dec 2026',
        item: 'Monthly Rent (UPI)',
        amount: '₹48,000',
        status: 'Settled',
      },
      {
        date: '05 Dec 2026',
        item: 'Zero Deposit Guarantee Fee',
        amount: '₹720',
        status: 'Paid',
      },
    ],
    claims: [],
  },
];

export const PARTNER_SLOTS = [
  { num: '01', name: 'NBFC' },
  { num: '02', name: 'Insurer' },
  { num: '03', name: 'AA Gateway' },
  { num: '04', name: 'e-Sign ESP' },
  { num: '05', name: 'e-Stamp' },
  { num: '06', name: 'UPI AutoPay' },
  { num: '07', name: 'Credit Bureau' },
  { num: '08', name: 'Property Tech' },
  { num: '09', name: 'Broker Network' },
  { num: '10', name: 'Co-living' },
  { num: '11', name: 'DigiLocker' },
  { num: '12', name: 'NACH Bank' },
  { num: '13', name: 'PMS Partner' },
  { num: '14', name: 'RWA Portal' },
  { num: '15', name: 'Legal Tech' },
];

export const FAQ_ITEMS = [
  {
    question: 'Is deposit-free renting legal in India?',
    answer:
      'Yes. Zero Deposit structures guarantees through licensed NBFC/insurance partners alongside state-compliant e-stamped Leave & License or Rent Agreements.',
  },
  {
    question: 'Who pays for damage at move-out?',
    answer:
      'The landlord submits evidence against the timestamped move-in photo checklist. Validated claims are paid to the landlord, and the tenant repays only the verified claim amount.',
  },
  {
    question: 'What documents do tenants need?',
    answer:
      'Aadhaar eKYC via DigiLocker, PAN, and consent-based bank statement verification via RBI-licensed Account Aggregator.',
  },
  {
    question: 'How is the monthly fee set?',
    answer:
      'Fees are priced transparently based on your guarantee limit and rent-readiness score—typically a small fraction of the deposit you keep in your bank.',
  },
  {
    question: 'Is my personal and financial data safe?',
    answer:
      'Yes. All KYC and bank data is encrypted, fetched only with explicit DPDP Act 2023 consent, and never sold to third parties.',
  },
];
