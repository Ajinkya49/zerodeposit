import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bot,
  Building2,
  ChevronDown,
  FileSignature,
  FileText,
  FolderCheck,
  HelpCircle,
  Home,
  IndianRupee,
  Landmark,
  Layers,
  LayoutDashboard,
  LineChart,
  LogIn,
  MapPin,
  Menu,
  PenTool,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Users,
  Wrench,
} from 'lucide-react';
import { ASSETS, FAQ_ITEMS, LeaseRecord } from '../data/leases';
import {
  DEPOSIT_OPTION_LABELS,
  formatInr,
  LISTING_TYPE_LABELS,
  type MarketplaceListing,
} from '../data/rentalOsCatalog';
import { apiRequest } from '../lib/apiClient';
import { AppDrawer, DrawerNavItem, SMOOTH_EASE } from './AppDrawer';
import { BrandLogo } from './BrandLogo';
import { ResilientImage } from './ResilientImage';

type PlatformTabKey = 'tenant' | 'landlord' | 'finance' | 'management' | 'services' | 'admin_ai';

interface LandingPageProps {
  leases: LeaseRecord[];
  isSignedIn?: boolean;
  onOpenLeaseDetail: (leaseId: string) => void;
  onOpenAuth: () => void;
  onOpenEligibility?: () => void;
  onQuickApplyUnit?: (unitId: string) => void;
}

const PLATFORM_TABS: {
  key: PlatformTabKey;
  label: string;
  breadcrumb: string;
  icon: typeof Home;
}[] = [
  { key: 'tenant', label: '1. Tenant App', breadcrumb: 'Portable Passport, Rent & Roommates', icon: Users },
  { key: 'landlord', label: '2. Landlord App', breadcrumb: 'Listings, Screening & Rent Collection', icon: Building2 },
  { key: 'finance', label: '3. Deposit Finance', breadcrumb: 'Zero-Deposit, Reduced & EMI Partners', icon: IndianRupee },
  { key: 'management', label: '4. Property Mgmt', breadcrumb: 'Digital Passport, Inventory & Renewals', icon: Layers },
  { key: 'services', label: '5. Home Services', breadcrumb: '11 Verified Move-In & Repair Services', icon: Wrench },
  { key: 'admin_ai', label: '6. Admin & AI', breadcrumb: 'Ops Console, Gemini Assistant & Intelligence', icon: Bot },
];

const HOME_SERVICE_HIGHLIGHTS = [
  { name: 'Packers & Movers', price: '₹6,500', sla: 'Next-day insured transit' },
  { name: 'Full-Home Deep Cleaning', price: '₹3,499', sla: 'Same-day 4-hr slot' },
  { name: 'Plumbing & Electrical', price: '₹549', sla: '90-min verified tech' },
  { name: 'Express Repainting', price: '₹8,900', sla: '2-day exit handover' },
  { name: 'Furniture & Appliances', price: '₹1,899/mo', sla: '48-hr zero-deposit setup' },
  { name: 'HDR Photography & Fiber', price: '₹999+', sla: 'Next-day Passport sync' },
];

export function LandingPage({
  leases,
  isSignedIn = false,
  onOpenLeaseDetail,
  onOpenAuth,
  onOpenEligibility,
  onQuickApplyUnit,
}: LandingPageProps) {
  const [activeTab, setActiveTab] = useState<PlatformTabKey>('tenant');
  const [activeTestimonial, setActiveTestimonial] = useState<number>(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Live Marketplace Search State
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [cityFilter, setCityFilter] = useState('All');
  const [typeFilter, setTypeFilter] = useState('all');
  const [depositFilter, setDepositFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const featuredLease = leases[0];
  const activeTabMeta = PLATFORM_TABS.find((t) => t.key === activeTab) ?? PLATFORM_TABS[0];

  useEffect(() => {
    let active = true;
    setListingsLoading(true);
    const params = new URLSearchParams();
    if (cityFilter !== 'All') params.set('city', cityFilter);
    if (typeFilter !== 'all') params.set('listingType', typeFilter);
    if (depositFilter !== 'all') params.set('depositOption', depositFilter);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());

    apiRequest<{ listings: MarketplaceListing[] }>(
      `/api/marketplace/listings${params.toString() ? `?${params.toString()}` : ''}`
    )
      .then((res) => {
        if (active) setListings(res.listings);
      })
      .catch(() => {
        if (active) setListings([]);
      })
      .finally(() => {
        if (active) setListingsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cityFilter, typeFilter, depositFilter, searchQuery]);

  const handleCarousel = (dir: -1 | 1) => {
    setActiveTestimonial((prev) => (prev + dir + 2) % 2);
  };

  const scrollToHash = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const drawerPrimaryItems: DrawerNavItem[] = [
    {
      id: 'drawer-top',
      label: 'Overview',
      description: 'All-in-one Indian rental operating system',
      icon: <Home className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('top'),
    },
    {
      id: 'drawer-listings',
      label: 'Property Search',
      description: 'Flats, apartments, PGs & shared homes',
      icon: <Search className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('listings'),
    },
    {
      id: 'drawer-platform',
      label: '6 Platform Modules',
      description: 'Tenant, Landlord, Finance, PM, Services & Ops',
      icon: <LayoutDashboard className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('platform'),
    },
    {
      id: 'drawer-advantages',
      label: 'Passports & AI Assistant',
      description: 'Digital Passports, Smart Agreements & Intelligence',
      icon: <Sparkles className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('advantages'),
    },
    {
      id: 'drawer-services',
      label: 'Home Services Marketplace',
      description: '11 curated relocation, cleaning & repair partners',
      icon: <Wrench className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('services'),
    },
    {
      id: 'drawer-faq',
      label: 'Compliance & FAQ',
      description: 'Regulated partners, DPDP 2023 & claims',
      icon: <HelpCircle className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('faq'),
    },
  ];

  const drawerQuickActions: DrawerNavItem[] = [
    {
      id: 'drawer-eligibility',
      label: '90-sec Eligibility Check',
      icon: <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />,
      onClick: () => (onOpenEligibility ? onOpenEligibility() : onOpenAuth()),
    },
    {
      id: 'drawer-sample',
      label: 'Inspect Sample Lease & PDF',
      icon: <FileText className="w-4 h-4 text-primary" aria-hidden="true" />,
      onClick: () => onOpenLeaseDetail(featuredLease.id),
    },
    {
      id: 'drawer-auth',
      label: isSignedIn ? 'Open Zero Deposit Workspace' : 'Sign in (Email / Google)',
      active: true,
      icon: <LogIn className="w-4 h-4" aria-hidden="true" />,
      onClick: onOpenAuth,
    },
  ];

  return (
    <div className="min-h-screen bg-background text-on-background">
      {/* 1. Solid Blue Announcement Bar */}
      <div className="bg-primary text-on-primary border-b border-primary-deep">
        <div className="grid-shell px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
          <span className="font-label text-xs font-semibold tracking-tight text-on-primary">
            Zero Deposit
          </span>
          <span className="text-primary-mid" aria-hidden="true">·</span>
          <p className="font-label text-xs text-on-primary">
            Complete rental operating system — Tenant Passport, Deposit Finance, Property Ops, Home Services &amp; AI Agreements.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="font-label text-xs font-medium text-on-primary underline underline-offset-2 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSignedIn ? 'Open workspace →' : 'Launch workspace →'}
          </button>
        </div>
      </div>

      {/* 2. Top Navigation Bar (3-Zone Contract) */}
      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur-xs border-b border-outline">
        <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation drawer"
              className="w-9 h-9 rounded border border-outline bg-surface flex items-center justify-center text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer shrink-0 interactive-press"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <a
              href="#top"
              className="flex items-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary rounded-sm whitespace-nowrap shrink-0"
              aria-label="Zero Deposit home"
            >
              <BrandLogo variant="lockup" size="md" />
            </a>
          </div>

          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            <a
              href="#listings"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Properties
            </a>
            <a
              href="#platform"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Platform
            </a>
            <a
              href="#advantages"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Passports &amp; AI
            </a>
            <a
              href="#services"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Home Services
            </a>
            <button
              type="button"
              onClick={() => onOpenLeaseDetail(featuredLease.id)}
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Sample Lease
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center justify-center h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
            >
              {isSignedIn ? 'Open Workspace' : 'Sign in'}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        <div className="grid-shell border-x border-outline bg-surface">
          {/* 3. Hero Section */}
          <section className="relative overflow-hidden border-b border-outline px-4 md:px-10 pt-14 pb-12 text-center">
            <div className="hero-dots absolute inset-0 pointer-events-none" aria-hidden="true" />

            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.34, ease: SMOOTH_EASE }}
              className="relative z-10 max-w-3xl mx-auto flex flex-col items-center gap-6"
            >
              <h1 className="font-display text-[32px] leading-[38px] md:text-[54px] md:leading-[60px] tracking-[-0.025em] font-semibold text-on-surface text-balance">
                India&apos;s operating system for{' '}
                <span className="inline-flex items-center justify-center w-10 h-10 md:w-12 md:h-12 rounded bg-surface border border-outline align-middle mx-1 shadow-xs">
                  <ShieldCheck className="w-5 h-5 md:w-6 md:h-6 text-primary" aria-hidden="true" />
                </span>{' '}
                <span className="dashed-keyword">deposit-free</span> renting &amp; property ops
              </h1>

              <p className="font-body text-[17px] leading-[26px] text-on-surface-muted max-w-2xl text-pretty">
                One unified platform for Tenants, Landlords, and Property Managers—combining Portable Rental Passports, regulated deposit finance, e-stamped agreements, inspections, home services, and AI intelligence.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
                >
                  <span>{isSignedIn ? 'Open Zero Deposit Workspace' : 'Get started (Email / Google)'}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => scrollToHash('listings')}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
                >
                  <Search className="w-4 h-4 text-primary" aria-hidden="true" />
                  <span>Browse verified homes</span>
                </button>

                {onOpenEligibility && (
                  <button
                    type="button"
                    onClick={onOpenEligibility}
                    className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded bg-surface text-primary border border-primary/30 font-label text-sm font-medium hover:bg-primary-soft transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
                  >
                    <span>90s Deposit Eligibility</span>
                  </button>
                )}
              </div>

              <p className="font-label text-xs text-on-surface-muted pt-1">
                6 Integrated Categories <span aria-hidden="true">·</span> Tenant &amp; Property Passports{' '}
                <span aria-hidden="true">·</span> DPDP Act 2023 Compliant
              </p>
            </motion.div>
          </section>

          {/* 4. Live Property Search Marketplace (Flats, Apartments, PGs, Shared) */}
          <section id="listings" className="border-b border-outline px-4 md:px-10 py-12 bg-surface">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-1">Property Search</p>
                <h2 className="font-headline text-[26px] leading-[32px] md:text-[32px] md:leading-[38px] font-semibold tracking-tight text-on-surface">
                  Search flats, apartments, PGs &amp; <span className="dashed-keyword">shared homes</span>
                </h2>
              </div>
              <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                {listings.length} verified listing{listings.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Search & Filter Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 border border-outline rounded-lg bg-surface-subtle mb-6">
              <div className="lg:col-span-2 relative">
                <Search className="w-4 h-4 text-on-surface-muted absolute left-3 top-3" aria-hidden="true" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Indiranagar, Bandra, 2BHK, Co-Living..."
                  aria-label="Search properties by locality, city, or BHK"
                  className="w-full h-10 pl-9 pr-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                aria-label="Filter by city"
                className="h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="All">All Cities</option>
                <option value="Bengaluru">Bengaluru</option>
                <option value="Mumbai">Mumbai</option>
                <option value="Delhi NCR">Delhi NCR</option>
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Filter by accommodation type"
                className="h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="all">All Types (Flat/PG/Shared)</option>
                <option value="apartment">Apartments</option>
                <option value="flat">Builder / Indep. Flats</option>
                <option value="pg">PG / Co-Living</option>
                <option value="shared">Shared Accommodation</option>
              </select>

              <select
                value={depositFilter}
                onChange={(e) => setDepositFilter(e.target.value)}
                aria-label="Filter by deposit alternative"
                className="h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="all">All Deposit Options</option>
                <option value="zero_deposit">Zero Deposit Guarantee</option>
                <option value="reduced_deposit">Reduced Deposit</option>
                <option value="installment">Deposit EMI</option>
              </select>
            </div>

            {listingsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((idx) => (
                  <div key={idx} className="h-72 border border-outline rounded-lg bg-surface-subtle animate-pulse" />
                ))}
              </div>
            ) : listings.length === 0 ? (
              <div className="p-8 border border-outline rounded-lg bg-surface-subtle text-center">
                <p className="font-title text-base font-semibold text-on-surface">
                  No homes match your current filters
                </p>
                <p className="font-body text-sm text-on-surface-muted mt-1">
                  Try clearing city or deposit filters to view all Bengaluru, Mumbai, and Delhi NCR listings.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {listings.map((item) => (
                  <article
                    key={item.unit_id}
                    className="border border-outline rounded-lg bg-surface overflow-hidden flex flex-col justify-between card-hover-lift"
                  >
                    <div>
                      <div className="relative h-44 bg-surface-subtle border-b border-outline">
                        <ResilientImage
                          src={item.image_url || ASSETS.testimonialBengaluru}
                          alt={item.title}
                          fallbackType="property"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-3 left-3 bg-surface/95 border border-outline px-2.5 py-1 rounded font-label text-[11px] font-semibold text-on-surface">
                          {LISTING_TYPE_LABELS[item.listing_type] || item.listing_type}
                        </div>
                        <div className="absolute top-3 right-3 bg-primary text-on-primary px-2.5 py-1 rounded font-label text-[11px] font-medium">
                          {DEPOSIT_OPTION_LABELS[item.deposit_option] || 'Verified'}
                        </div>
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-title text-base font-semibold text-on-surface leading-snug">
                            {item.title}
                          </h3>
                        </div>
                        <p className="font-label text-xs text-on-surface-muted flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                          <span>
                            {item.locality}, {item.city} · {item.furnishing}
                          </span>
                        </p>
                        <div className="pt-2 border-t border-outline grid grid-cols-2 gap-3 font-mono text-xs tabular-nums">
                          <div>
                            <span className="font-label text-[11px] text-on-surface-muted block">Monthly Rent</span>
                            <span className="text-base font-semibold text-on-surface">
                              {formatInr(item.monthly_rent_inr)}/mo
                            </span>
                          </div>
                          <div>
                            <span className="font-label text-[11px] text-on-surface-muted block">Cash Deposit Needed</span>
                            <span className="text-base font-semibold text-success">
                              {item.deposit_option === 'zero_deposit'
                                ? '₹0 Cash'
                                : item.deposit_option === 'reduced_deposit'
                                  ? `${formatInr(item.monthly_rent_inr)} (1 mo)`
                                  : `EMI ${formatInr(Math.round(item.standard_deposit_inr / 11))}/mo`}
                            </span>
                          </div>
                        </div>
                        <p className="font-label text-xs text-on-surface-muted pt-1">
                          {item.bhk_type} · {item.area_sqft} sq.ft · {item.available_from}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-outline bg-surface-subtle flex items-center justify-between gap-2">
                      <span className="font-label text-xs text-on-surface-muted">
                        Owner: <strong className="text-on-surface">{item.landlord_name || 'Verified'}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onQuickApplyUnit ? onQuickApplyUnit(item.unit_id) : onOpenAuth()
                        }
                        className="inline-flex items-center gap-1 h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Apply with Passport</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* 5. 6 Major Feature Categories Interactive Explorer */}
          <section id="platform" className="border-b border-outline">
            <div className="px-4 md:px-10 pt-10 pb-6 border-b border-outline flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-1">6 Integrated Modules</p>
                <h2 className="font-headline text-[26px] leading-[32px] md:text-[32px] md:leading-[38px] font-semibold tracking-tight text-on-surface">
                  Every rental workflow in <span className="dashed-keyword">one platform</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
              >
                <span>Explore live workspace</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div
              role="tablist"
              aria-label="Zero Deposit 6 core categories"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-outline border-b border-outline"
            >
              {PLATFORM_TABS.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    role="tab"
                    id={`platform-tab-${tab.key}`}
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative flex items-center justify-center gap-2 py-3.5 px-3 font-label text-xs md:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-surface text-on-surface'
                        : 'bg-surface-subtle text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${isSelected ? 'text-primary' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{tab.label}</span>
                    {isSelected && (
                      <motion.span
                        layoutId="landing-hero-tab-indicator"
                        transition={{ duration: 0.24, ease: SMOOTH_EASE }}
                        className="absolute bottom-0 inset-x-0 h-0.5 bg-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="relative bg-background px-4 md:px-14 py-8 md:py-10 overflow-hidden">
              <div className="hidden md:flex absolute inset-y-4 left-2 items-end gap-1 pointer-events-none opacity-80" aria-hidden="true">
                <div className="w-2.5 h-full bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-5/6 bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-2/3 bg-gradient-to-t from-primary-mid via-primary-soft to-transparent rounded-t-sm" />
              </div>
              <div className="hidden md:flex absolute inset-y-4 right-2 items-end gap-1 pointer-events-none opacity-80" aria-hidden="true">
                <div className="w-2.5 h-2/3 bg-gradient-to-t from-primary-mid via-primary-soft to-transparent rounded-t-sm" />
                <div className="w-2.5 h-5/6 bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-full bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
              </div>

              <div className="relative z-10 bg-surface border border-outline rounded-lg shadow-sm overflow-hidden">
                <div className="px-5 py-3 border-b border-outline flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-label text-sm">
                    <BrandLogo variant="icon" size="sm" />
                    <span className="text-on-surface-muted">Zero Deposit</span>
                    <span className="text-outline-strong">/</span>
                    <span className="text-on-surface font-medium">{activeTabMeta.breadcrumb}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenLeaseDetail(featuredLease.id)}
                    className="inline-flex items-center gap-1 h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                  >
                    <span>Inspect Sample Lease</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                    className="p-6"
                  >
                    {activeTab === 'tenant' && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Portable Rental Passport</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            DigiLocker eKYC + Document Vault
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Build a verified identity, employment, income &amp; landlord reference profile once and share via consent code.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Payments &amp; Roommates</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Rent Receipts + Expense Splits
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Pay rent via UPI AutoPay, receive due reminders, download GST/HRA receipts &amp; split shared flat expenses.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Move-In &amp; Settlement</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Condition Capture &amp; Support
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Log maintenance requests, upload move-in photos, dispute exit deductions, and track settlement refunds.
                          </p>
                        </div>
                      </div>
                    )}

                    {activeTab === 'landlord' && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Screening &amp; Approvals</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Consent-Gated Tenant Passports
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Shortlist applicants, verify Vault KYC documents, approve/reject applications &amp; auto-generate agreements.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Rent &amp; Overdue Alerts</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Automated Collection Ledger
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Track monthly collections across units, trigger instant overdue reminders, and review monthly income vs expenses.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Protection &amp; Repairs</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Offer Deposit Alternatives
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Fill vacancies faster with NBFC claim guarantees, approve repairs, and manage 11-month lease renewals.
                          </p>
                        </div>
                      </div>
                    )}

                    {activeTab === 'finance' && (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs font-semibold text-primary">Zero-Deposit Guarantee</p>
                            <p className="font-mono text-xl font-semibold text-on-surface mt-1 tabular-nums">₹0 Upfront Cash</p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              Authorized NBFC partner underwrites full 2–10 month landlord coverage (~0.69%/mo fee).
                            </p>
                          </div>
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs font-semibold text-primary">Reduced Deposit Option</p>
                            <p className="font-mono text-xl font-semibold text-on-surface mt-1 tabular-nums">80% Less Cash</p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              Pay 1-month refundable cash deposit while regulated surety partners cover the remaining 4–5 months.
                            </p>
                          </div>
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs font-semibold text-primary">Deposit EMI Installments</p>
                            <p className="font-mono text-xl font-semibold text-on-surface mt-1 tabular-nums">3–12 Monthly EMIs</p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              Split traditional deposits across scheduled EMIs via partner NBFC lenders with transparent terms.
                            </p>
                          </div>
                        </div>
                        <p className="font-body text-xs text-on-surface-muted border border-outline rounded p-3 bg-surface">
                          <strong>Regulatory Disclosure:</strong> Deposit guarantees, surety bonds, and EMI installment lines on Zero Deposit are issued and underwritten solely by authorised, regulated RBI/IRDAI partner financial institutions.
                        </p>
                      </div>
                    )}

                    {activeTab === 'management' && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Property Digital Passport</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Permanent Asset Health Record
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Track move-in/periodic/move-out inspections, appliance inventory, repair history, and past tenancies in one file.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Staff &amp; Manager RBAC</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Multi-Property Command Center
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Dedicated Property Manager access for portfolio managers tracking vacancies, renewals, and vendor dispatches.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Owner Statements</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Expenses &amp; Net Yield Reports
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Record society dues, taxes, and repairs alongside rent income and export automated monthly owner statements.
                          </p>
                        </div>
                      </div>
                    )}

                    {activeTab === 'services' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                        {HOME_SERVICE_HIGHLIGHTS.map((srv) => (
                          <div key={srv.name} className="p-3.5 border border-outline rounded bg-surface-subtle">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-title text-sm font-semibold text-on-surface">{srv.name}</span>
                              <span className="font-mono text-xs font-semibold text-primary tabular-nums">{srv.price}</span>
                            </div>
                            <p className="font-body text-xs text-on-surface-muted mt-1">{srv.sla}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {activeTab === 'admin_ai' && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Internal Business Ops</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            MRR, Fraud Alerts &amp; Support Desk
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Manage users, KYC verifications, partner approvals, disputes, service commissions, and immutable audit logs.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">AI Rental &amp; Smart Agreements</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Clause Highlighter &amp; Live Chat
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Draft Model Tenancy Act agreements, inspect lock-in/escalation clauses, and ask grounded workspace questions.
                          </p>
                        </div>
                        <div className="p-4 border border-outline rounded bg-surface-subtle">
                          <p className="font-label text-xs font-semibold text-primary">Rental Intelligence</p>
                          <p className="font-title text-base font-semibold text-on-surface mt-1">
                            Corridor Yield &amp; Void Analytics
                          </p>
                          <p className="font-body text-sm text-on-surface-muted mt-1">
                            Compare metro rent benchmarks, monitor lease expiry windows, and optimize net operating yield.
                          </p>
                        </div>
                      </div>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </section>

          {/* 6. 5 Competitive Advantages & Home Services Bento Grid */}
          <section id="advantages" className="border-b border-outline px-4 md:px-10 py-14">
            <div className="mb-8">
              <p className="font-label text-xs font-semibold text-primary mb-2">Competitive Edge</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface text-balance">
                Five capabilities that power <span className="dashed-keyword">Zero Deposit</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <BadgeCheck className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    1. Portable Rental Passport
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Reusable verified tenant credentials (DigiLocker KYC, AA income ratio, CIBIL band, and previous landlord rating) shared only with explicit consent.
                  </p>
                </div>
                <p className="font-mono text-xs text-primary mt-4">DPDP Act 2023 Consent Code</p>
              </div>

              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <Building2 className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    2. Property Digital Passport
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Permanent unit ledger logging move-in photos, periodic inspections, appliance serial inventory, repair costs, and past tenancies.
                  </p>
                </div>
                <p className="font-mono text-xs text-primary mt-4">Room-by-Room Handover Proof</p>
              </div>

              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <Bot className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    3. AI Rental Assistant
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Server-grounded Gemini assistant that answers lease, rent receipt, claim review, and deposit guarantee questions using your live account records.
                  </p>
                </div>
                <p className="font-mono text-xs text-primary mt-4">Role-Scoped Context Grounding</p>
              </div>

              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <FileSignature className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    4. Smart Agreement Assistant
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Generates state e-Stamp &amp; e-SBTR drafts, highlights risky lock-in/escalation clauses, exports signed PDFs, and schedules renewal alerts.
                  </p>
                </div>
                <p className="font-mono text-xs text-primary mt-4">e-Stamp &amp; PDF Certificate Export</p>
              </div>

              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <LineChart className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    5. Rental Intelligence
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Track occupancy, rent collection efficiency, corridor market rent benchmarks, maintenance spend ratio, and upcoming expiries.
                  </p>
                </div>
                <p className="font-mono text-xs text-primary mt-4">Portfolio Yield &amp; Corridors</p>
              </div>

              <div id="services" className="border border-outline rounded-md p-6 bg-surface-subtle flex flex-col justify-between card-hover-lift">
                <div>
                  <Wrench className="w-5 h-5 text-primary mb-3" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    Home Services Marketplace
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1.5">
                    Book Packers &amp; Movers, Deep Cleaning, Plumbing, Electrical, Repainting, Pest Control, Furniture/Appliance Rental, Fiber &amp; HDR Photography.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="mt-4 inline-flex items-center gap-1 font-label text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  <span>Book inside workspace</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>

          {/* 7. Halftone Corridors + Stats Strip */}
          <section className="border-b border-outline px-4 md:px-10 pt-12 pb-10">
            <div className="flex flex-col items-center text-center mb-8">
              <svg
                viewBox="0 0 420 180"
                className="w-full max-w-md h-44 mb-4"
                role="img"
                aria-label="Halftone dotted graphic representing Zero Deposit rental corridors"
              >
                <defs>
                  <pattern id="halftone-dots" x="0" y="0" width="10" height="10" patternUnits="userSpaceOnUse">
                    <circle cx="3" cy="3" r="1.6" fill="#245ED9" opacity="0.45" />
                  </pattern>
                  <linearGradient id="globe-fade" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#245ED9" stopOpacity="0.22" />
                    <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d="M 30 165 A 180 140 0 0 1 390 165 Z" fill="url(#halftone-dots)" />
                <path d="M 30 165 A 180 140 0 0 1 390 165 Z" fill="url(#globe-fade)" />
                <circle cx="155" cy="95" r="5" fill="#245ED9" />
                <text x="155" y="83" textAnchor="middle" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="11" fill="#0A0A0A" fontWeight="600">
                  Mumbai
                </text>
                <circle cx="215" cy="52" r="5" fill="#245ED9" />
                <text x="215" y="40" textAnchor="middle" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="11" fill="#0A0A0A" fontWeight="600">
                  Delhi NCR
                </text>
                <circle cx="205" cy="128" r="5" fill="#245ED9" />
                <text x="205" y="145" textAnchor="middle" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="11" fill="#0A0A0A" fontWeight="600">
                  Bengaluru
                </text>
              </svg>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline border border-outline rounded-md bg-surface">
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">₹0</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Cash deposit with partner guarantee</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">90 sec</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">DigiLocker &amp; AA eligibility check</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">11</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Home service categories integrated</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">100%</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Audit-logged RLS workspace isolation</p>
              </div>
            </div>
          </section>

          {/* 8. India Stack Financial Rails Section */}
          <section id="integrations" className="border-b border-outline dotted-surface px-4 md:px-10 py-14 text-center">
            <p className="font-label text-xs font-semibold text-primary mb-2">India Stack Native</p>
            <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-4 text-balance">
              Connected to India&apos;s <span className="dashed-keyword">financial rails</span>
            </h2>
            <p className="font-body text-[17px] leading-[26px] text-on-surface-muted max-w-2xl mx-auto mb-10">
              Built with UPI AutoPay, DigiLocker, Account Aggregator, State e-Stamping, and Aadhaar e-Sign.
            </p>

            <div className="relative max-w-xl mx-auto">
              <div
                className="hidden sm:flex absolute -left-8 top-4 w-12 h-12 rounded-full bg-surface border border-outline shadow-xs items-center justify-center"
                title="UPI"
              >
                <span className="font-mono text-xs font-semibold text-primary">UPI</span>
              </div>
              <div
                className="hidden sm:flex absolute -right-8 top-6 w-12 h-12 rounded-full bg-surface border border-outline shadow-xs items-center justify-center"
                title="DigiLocker"
              >
                <FolderCheck className="w-5 h-5 text-primary" aria-hidden="true" />
              </div>
              <div
                className="hidden sm:flex absolute -left-6 bottom-4 w-12 h-12 rounded-full bg-surface border border-outline shadow-xs items-center justify-center"
                title="e-Sign"
              >
                <PenTool className="w-5 h-5 text-primary" aria-hidden="true" />
              </div>
              <div
                className="hidden sm:flex absolute -right-6 bottom-4 w-12 h-12 rounded-full bg-surface border border-outline shadow-xs items-center justify-center"
                title="Account Aggregator"
              >
                <Landmark className="w-5 h-5 text-primary" aria-hidden="true" />
              </div>

              <div className="bg-dark-card text-on-dark-card rounded-lg border border-outline-strong p-6 text-left shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <span className="font-mono text-xs text-dark-card-muted">POST /api/tenant/passport/share</span>
                  <span className="font-mono text-xs text-primary-mid">DPDP-2023</span>
                </div>
                <pre className="font-mono text-[13px] leading-relaxed text-on-dark-card overflow-x-auto">
                  <code>{`{
  "share_code": "ROS-PSP-RK782",
  "deposit_option": "zero_deposit_guarantee",
  "partner_nbfc": "KredSafe NBFC Partners Ltd",
  "guarantee_limit_inr": 180000,
  "property_passport_linked": true
}`}</code>
                </pre>
              </div>
            </div>
          </section>

          {/* 9. Testimonials */}
          <section className="border-b border-outline px-4 md:px-10 py-14">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-2">Customer Stories · Sample</p>
                <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface">
                  Built for real <span className="dashed-keyword">Indian leases</span>
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCarousel(-1)}
                  aria-label="Previous testimonial"
                  className="w-10 h-10 rounded border border-outline bg-surface flex items-center justify-center hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleCarousel(1)}
                  aria-label="Next testimonial"
                  className="w-10 h-10 rounded border border-outline bg-surface flex items-center justify-center hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <article
                className={`relative rounded-lg overflow-hidden border border-outline min-h-72 flex flex-col justify-end p-6 text-on-dark-card transition-shadow ${
                  activeTestimonial === 0 ? 'ring-2 ring-primary' : ''
                }`}
              >
                <ResilientImage
                  src={ASSETS.testimonialBengaluru}
                  alt="Modern Bengaluru apartment interior"
                  fallbackType="property"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/65 to-black/30" />
                <div className="relative z-10 flex flex-col gap-3">
                  <span className="font-label text-xs font-semibold text-primary-mid">
                    Tenant Experience · Sample
                  </span>
                  <p className="font-headline text-[20px] leading-[28px] font-semibold text-on-dark-card">
                    “Sharing my Zero Deposit Passport unlocked a ₹1,80,000 NBFC guarantee instead of a cash deposit, and we manage rent splits and plumbing requests in the same app.”
                  </p>
                  <p className="font-label text-sm text-dark-card-muted">
                    Rohan K. <span aria-hidden="true">·</span> Indiranagar, Bengaluru
                  </p>
                </div>
              </article>

              <article
                className={`relative rounded-lg overflow-hidden border border-outline min-h-72 flex flex-col justify-end p-6 text-on-dark-card transition-shadow ${
                  activeTestimonial === 1 ? 'ring-2 ring-primary' : ''
                }`}
              >
                <ResilientImage
                  src={ASSETS.testimonialMumbai}
                  alt="Contemporary Mumbai apartment balcony at dusk"
                  fallbackType="property"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/65 to-black/30" />
                <div className="relative z-10 flex flex-col gap-3">
                  <span className="font-label text-xs font-semibold text-primary-mid">
                    Landlord &amp; Property Manager · Sample
                  </span>
                  <p className="font-headline text-[20px] leading-[28px] font-semibold text-on-dark-card">
                    “Between Property Digital Passports, automated overdue reminders, and e-stamped agreements, managing multi-city units takes a fraction of the effort.”
                  </p>
                  <p className="font-label text-sm text-dark-card-muted">
                    Vikram M. <span aria-hidden="true">·</span> Lower Parel, Mumbai
                  </p>
                </div>
              </article>
            </div>
          </section>

          {/* 10. FAQ Section */}
          <section id="faq" className="border-b border-outline px-4 md:px-10 py-14 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5">
              <p className="font-label text-xs font-semibold text-primary mb-2">FAQ</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-3">
                Common <span className="dashed-keyword">questions</span>
              </h2>
              <p className="font-body text-[15px] leading-[22px] text-on-surface-muted">
                Clear answers on regulated finance partners, Portable Passports, and DPDP data privacy.
              </p>
            </div>

            <div className="lg:col-span-7 border-t border-outline divide-y divide-outline">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.question} className="py-4">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? -1 : idx)}
                      className="w-full flex items-center justify-between gap-4 text-left font-title text-base font-semibold text-on-surface hover:text-primary transition-colors cursor-pointer"
                    >
                      <span>{item.question}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-on-surface-muted shrink-0 transition-transform duration-200 ${
                          isOpen ? 'rotate-180 text-primary' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                          className="overflow-hidden"
                        >
                          <p className="pt-3 pr-6 font-body text-[15px] leading-[22px] text-on-surface-muted">
                            {item.answer}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 11. Final Action Band */}
          <section className="bg-primary text-on-primary px-4 md:px-10 py-14 border-b border-outline grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 flex flex-col gap-4">
              <p className="font-label text-xs font-semibold text-primary-soft">Ready in 90 Seconds</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-primary text-balance">
                Start managing your rentals in Zero Deposit
              </h2>
              <p className="font-body text-[17px] leading-[26px] text-primary-soft">
                Sign in with Email or Google to manage Tenant, Landlord, Property Manager, and Admin Ops workflows.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center justify-center h-10 px-5 rounded bg-surface text-primary font-label text-sm font-medium hover:bg-primary-soft transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isSignedIn ? 'Open Workspace' : 'Sign in & launch'}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLeaseDetail(featuredLease.id)}
                  className="inline-flex items-center justify-center h-10 px-5 rounded border border-primary-mid text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Inspect Sample Lease &amp; PDF
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-surface text-on-surface rounded-lg border border-outline p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-outline pb-3 mb-3">
                <span className="font-title text-base font-semibold">5 Role Workspaces Included</span>
                <span className="font-mono text-xs text-primary">RLS Enforced</span>
              </div>
              <div className="space-y-2 font-body text-xs text-on-surface-muted">
                <p><strong className="text-on-surface">Tenant:</strong> Rental Passport, Rent &amp; Splits, Settlements &amp; Care</p>
                <p><strong className="text-on-surface">Landlord:</strong> Properties, Screening, Rent Ledger &amp; Yield Intelligence</p>
                <p><strong className="text-on-surface">Property Manager &amp; Broker:</strong> Digital Passports, Inspections &amp; Renewals</p>
                <p><strong className="text-on-surface">Ops Admin:</strong> Compliance Ledger, Fraud Alerts &amp; Support Queue</p>
              </div>
            </div>
          </section>

          {/* 12. Multi-Column Footer + Skyline SVG */}
          <footer className="bg-surface">
            <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y md:divide-y-0 divide-outline border-b border-outline">
              <div className="col-span-2 md:col-span-1 p-6 flex flex-col gap-3">
                <BrandLogo variant="lockup" size="sm" />
                <p className="font-body text-sm text-on-surface-muted">
                  All-in-one rental platform for India.
                </p>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Categories</p>
                <a href="#listings" className="text-on-surface-muted hover:text-on-surface">Property Search</a>
                <a href="#platform" className="text-on-surface-muted hover:text-on-surface">Tenant &amp; Landlord Apps</a>
                <a href="#services" className="text-on-surface-muted hover:text-on-surface">Home Services</a>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Compliance</p>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">Model Tenancy Act</a>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">DPDP Act 2023</a>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">Regulated NBFC Partners</a>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Bengaluru</p>
                <p className="font-body text-sm text-on-surface-muted">
                  100 Feet Road, Indiranagar, Bengaluru 560038
                </p>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Mumbai</p>
                <p className="font-body text-sm text-on-surface-muted">
                  G Block, Bandra Kurla Complex, Mumbai 400051
                </p>
              </div>
            </div>

            <div className="border-b border-outline px-6 pt-6 overflow-hidden">
              <svg
                viewBox="0 0 1100 110"
                className="w-full h-24 text-outline-strong"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                role="img"
                aria-label="Minimalist line-art skyline illustration of Indian metro cities"
              >
                <path d="M0 108 H1100" />
                <rect x="40" y="52" width="48" height="56" />
                <rect x="102" y="34" width="60" height="74" />
                <path d="M180 108 V46 L210 26 L240 46 V108" />
                <rect x="260" y="60" width="70" height="48" />
                <rect x="355" y="28" width="44" height="80" />
                <path d="M430 108 V62 C430 42 480 42 480 62 V108" />
                <rect x="515" y="40" width="66" height="68" />
                <rect x="610" y="22" width="52" height="86" />
                <rect x="690" y="54" width="76" height="54" />
                <path d="M795 108 V38 L825 18 L855 38 V108" />
                <rect x="885" y="48" width="64" height="60" />
                <rect x="975" y="32" width="58" height="76" />
              </svg>
            </div>

            <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 font-label text-xs text-on-surface-muted">
              <p>© 2026 Zero Deposit Technologies Pvt. Ltd. Guarantees &amp; lending arranged via regulated partners.</p>
              <button
                type="button"
                onClick={() => onOpenLeaseDetail(featuredLease.id)}
                className="font-medium text-primary hover:underline cursor-pointer"
              >
                View Sample Lease &amp; Guarantee Detail →
              </button>
            </div>
          </footer>
        </div>
      </main>

      <AppDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Zero Deposit"
        subtitle="Bengaluru · Mumbai · Delhi NCR"
        items={drawerPrimaryItems}
        secondaryItems={drawerQuickActions}
        footer={
          <p className="font-body text-xs text-on-surface-muted">
            Zero Deposit unifies tenants, landlords, property managers, regulated finance partners, and home services.
          </p>
        }
      />
    </div>
  );
}
