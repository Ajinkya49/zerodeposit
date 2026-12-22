"use client";

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Camera,
  ChevronDown,
  FileText,
  FolderCheck,
  Gavel,
  HelpCircle,
  Home,
  Images,
  IndianRupee,
  Landmark,
  Layers,
  LayoutDashboard,
  Lock,
  LogIn,
  Menu,
  MessageSquare,
  PenTool,
  Receipt,
  Scale,
  Shield,
  ShieldCheck,
  Star,
  Upload,
  Verified,
  Wallet,
  Zap,
} from 'lucide-react';
import { ASSETS, FAQ_ITEMS, LeaseRecord, PARTNER_SLOTS } from '../data/leases';
import { AppDrawer, DrawerNavItem, SMOOTH_EASE } from './AppDrawer';
import { BrandLogo } from './BrandLogo';
import { ResilientImage } from './ResilientImage';
import { WaitlistModalMode } from './WaitlistModal';

type HeroTabKey = 'eligibility' | 'guarantee' | 'agreement' | 'movein' | 'claims';

interface LandingPageProps {
  leases: LeaseRecord[];
  isSignedIn?: boolean;
  onOpenWaitlist: (mode: WaitlistModalMode) => void;
  onOpenLeaseDetail: (leaseId: string) => void;
  onOpenAuth: () => void;
  onOpenEligibility?: () => void;
}

const TAB_CONFIG: {
  key: HeroTabKey;
  label: string;
  breadcrumb: string;
  icon: typeof ShieldCheck;
}[] = [
  {
    key: 'eligibility',
    label: 'Eligibility',
    breadcrumb: 'Indiranagar 2BHK · Eligibility Overview',
    icon: ShieldCheck,
  },
  {
    key: 'guarantee',
    label: 'Guarantee',
    breadcrumb: 'Indiranagar 2BHK · NBFC Guarantee Certificate',
    icon: Shield,
  },
  {
    key: 'agreement',
    label: 'Agreement',
    breadcrumb: 'Indiranagar 2BHK · e-Signed Agreement',
    icon: FileText,
  },
  {
    key: 'movein',
    label: 'Move-in/out',
    breadcrumb: 'Indiranagar 2BHK · Move-in/out Checklist',
    icon: Camera,
  },
  {
    key: 'claims',
    label: 'Claims',
    breadcrumb: 'Indiranagar 2BHK · Claim & Dispute Workflow',
    icon: Gavel,
  },
];

const CORRIDOR_ROWS = [
  {
    leaseId: 'blr-indiranagar',
    corridor: 'Bengaluru · Indiranagar',
    avgDeposit: '₹2,10,000',
    fee: '₹1,390/mo',
    cover: '₹2,10,000',
    savings: '+₹1,93,320 yr 1',
    feeHeat: 'bg-success-heat-low text-on-success-container',
    coverHeat: 'bg-success-heat-mid text-on-success-container',
    savingsTone: 'bg-success-container text-on-success-container',
  },
  {
    leaseId: 'mum-lower-parel',
    corridor: 'Mumbai · Lower Parel',
    avgDeposit: '₹3,00,000',
    fee: '₹1,950/mo',
    cover: '₹3,00,000',
    savings: '+₹2,76,600 yr 1',
    feeHeat: 'bg-success-heat-mid text-on-success-container',
    coverHeat: 'bg-success-heat-high text-on-success-container',
    savingsTone: 'bg-success-container text-on-success-container',
  },
  {
    leaseId: 'del-dlf-phase-4',
    corridor: 'Gurugram · DLF Phase 4',
    avgDeposit: '₹96,000',
    fee: '₹720/mo',
    cover: '₹96,000',
    savings: '-67% upfront',
    feeHeat: 'bg-success-heat-low text-on-success-container',
    coverHeat: 'bg-success-heat-low text-on-success-container',
    savingsTone: 'bg-error-container text-on-error-container',
  },
];

export function LandingPage({
  leases,
  isSignedIn = false,
  onOpenWaitlist,
  onOpenLeaseDetail,
  onOpenAuth,
  onOpenEligibility,
}: LandingPageProps) {
  const [activeTab, setActiveTab] = useState<HeroTabKey>('eligibility');
  const [activeTestimonial, setActiveTestimonial] = useState<number>(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number>(0);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const activeTabMeta = TAB_CONFIG.find((t) => t.key === activeTab) ?? TAB_CONFIG[0];
  const featuredLease = leases[0];

  const handleCarousel = (dir: -1 | 1) => {
    setActiveTestimonial((prev) => (prev + dir + 2) % 2);
  };

  const scrollToHash = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const drawerPrimaryItems: DrawerNavItem[] = [
    {
      id: 'drawer-top',
      label: 'Overview',
      description: 'Rent without locking cash',
      icon: <Home className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('top'),
    },
    {
      id: 'drawer-platform',
      label: 'Platform & Calculator',
      description: '5-step interactive walkthrough',
      icon: <LayoutDashboard className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('platform'),
    },
    {
      id: 'drawer-solutions',
      label: 'For Tenants & Landlords',
      description: 'e-Stamping, checklists & guarantees',
      icon: <Layers className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('solutions'),
    },
    {
      id: 'drawer-integrations',
      label: 'India Stack API Rails',
      description: 'UPI AutoPay, DigiLocker & AA',
      icon: <Landmark className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('integrations'),
    },
    {
      id: 'drawer-faq',
      label: 'Pricing & FAQ',
      description: 'Fees, DPDP privacy & claims',
      icon: <HelpCircle className="w-4 h-4" aria-hidden="true" />,
      onClick: () => scrollToHash('faq'),
    },
  ];

  const drawerQuickActions: DrawerNavItem[] = [
    {
      id: 'drawer-eligibility',
      label: '90-sec Eligibility Check',
      icon: <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />,
      onClick: () => (onOpenEligibility ? onOpenEligibility() : onOpenWaitlist('waitlist')),
    },
    {
      id: 'drawer-sample',
      label: 'Inspect Sample Lease',
      icon: <FileText className="w-4 h-4 text-primary" aria-hidden="true" />,
      onClick: () => onOpenLeaseDetail(featuredLease.id),
    },
    {
      id: 'drawer-auth',
      label: isSignedIn ? 'Open Workspace' : 'Sign in (OTP / Google)',
      icon: <LogIn className="w-4 h-4 text-primary" aria-hidden="true" />,
      onClick: onOpenAuth,
    },
    {
      id: 'drawer-talk',
      label: 'Talk to us',
      icon: <MessageSquare className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />,
      onClick: () => onOpenWaitlist('talk'),
    },
    {
      id: 'drawer-waitlist',
      label: 'Join waitlist',
      active: true,
      icon: <Zap className="w-4 h-4" aria-hidden="true" />,
      onClick: () => onOpenWaitlist('waitlist'),
    },
  ];

  return (
    <div className="min-h-screen bg-background text-on-background">
      {/* 1. Solid Blue Announcement Bar */}
      <div className="bg-primary text-on-primary border-b border-primary-deep">
        <div className="grid-shell px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
          <span className="font-label text-xs font-semibold tracking-tight text-on-primary">
            Early Access
          </span>
          <span className="text-primary-mid" aria-hidden="true">·</span>
          <p className="font-label text-xs text-on-primary">
            Launching across Bengaluru, Mumbai &amp; Delhi NCR — Replace 2–10 month cash deposits with a verified guarantee.
          </p>
          <button
            type="button"
            onClick={() => onOpenWaitlist('waitlist')}
            className="font-label text-xs font-medium text-on-primary underline underline-offset-2 hover:opacity-90 cursor-pointer whitespace-nowrap shrink-0"
          >
            Join waitlist →
          </button>
        </div>
      </div>

      {/* 2. Top Navigation Bar (3-zone contract + App Drawer toggle) */}
      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur-xs border-b border-outline">
        <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: App Drawer Button + Single-line Brand Wordmark */}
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
              aria-label="zerodeposit home"
            >
              <BrandLogo variant="lockup" size="md" />
            </a>
          </div>

          {/* Zone 2: Concise single-line text nav links */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            <a
              href="#platform"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Product
            </a>
            <a
              href="#solutions"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Solutions
            </a>
            <a
              href="#integrations"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Resources
            </a>
            <a
              href="#faq"
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <button
              type="button"
              onClick={() => onOpenLeaseDetail(featuredLease.id)}
              className="font-label text-sm font-medium text-on-surface-muted hover:text-on-surface hover:underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Sample Lease
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="font-label text-sm font-medium text-primary hover:text-primary-deep hover:underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSignedIn ? 'Workspace' : 'Sign in'}
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenAuth}
              className="md:hidden inline-flex items-center justify-center h-9 px-3 rounded border border-outline bg-surface text-on-surface font-label text-xs font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
            >
              {isSignedIn ? 'Workspace' : 'Sign in'}
            </button>
            <button
              type="button"
              onClick={() => onOpenWaitlist('waitlist')}
              className="inline-flex items-center justify-center h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
            >
              Join waitlist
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
              <h1 className="font-display text-[32px] leading-[38px] md:text-[56px] md:leading-[62px] tracking-[-0.025em] font-semibold text-on-surface text-balance">
                Rent homes without locking{' '}
                <span className="inline-flex items-center justify-center w-10 h-10 md:w-12 md:h-12 rounded bg-surface border border-outline align-middle mx-1 shadow-xs">
                  <ShieldCheck className="w-5 h-5 md:w-6 md:h-6 text-primary" aria-hidden="true" />
                </span>{' '}
                your savings in a <span className="dashed-keyword">cash deposit</span>
              </h1>

              <p className="font-body text-[17px] leading-[26px] text-on-surface-muted max-w-2xl text-pretty">
                Tenants skip the 2–10 month upfront security deposit for a small transparent fee. Landlords get an NBFC-backed guarantee for unpaid rent and move-out damage.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenWaitlist('talk')}
                  className="inline-flex items-center justify-center gap-2.5 h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium hover:bg-surface-subtle hover:border-outline-strong transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
                >
                  <span className="flex -space-x-2" aria-hidden="true">
                    <ResilientImage
                      src={ASSETS.avatarRohan}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover border border-surface"
                    />
                    <ResilientImage
                      src={ASSETS.avatarAnanya}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover border border-surface"
                    />
                    <ResilientImage
                      src={ASSETS.avatarVikram}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover border border-surface"
                    />
                  </span>
                  <span>Talk to us</span>
                </button>

                <button
                  type="button"
                  onClick={() => onOpenWaitlist('waitlist')}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
                >
                  <span>Join waitlist</span>
                </button>
              </div>

              <div className="inline-flex items-center gap-2 pt-1 text-on-surface-muted">
                <div className="flex items-center gap-0.5 text-primary" aria-hidden="true">
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  <Star className="w-4 h-4 fill-primary text-primary" />
                  <Star className="w-4 h-4 fill-primary/50 text-primary" />
                </div>
                <span className="font-label text-xs text-on-surface-muted">
                  4.8/5 pilot feedback <span aria-hidden="true">·</span> Sample
                </span>
              </div>
            </motion.div>
          </section>

          {/* 4. Full-Width 5-Tab Strip + 5. Large Framed Dashboard Mockup */}
          <section id="platform" className="border-b border-outline">
            <div
              role="tablist"
              aria-label="Zero Deposit platform workflows"
              className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-outline border-b border-outline"
            >
              {TAB_CONFIG.map((tab, index) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.key;
                const isLastOdd = index === TAB_CONFIG.length - 1;
                return (
                  <button
                    key={tab.key}
                    role="tab"
                    id={`hero-tab-${tab.key}`}
                    aria-selected={isSelected}
                    aria-controls={`hero-panel-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative flex items-center justify-center gap-2 py-3.5 px-3 font-label text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isLastOdd ? 'col-span-2 sm:col-span-1' : ''
                    } ${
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

            {/* 5. Framed Dashboard Mockup with Blue Pixel-Bar Gradients */}
            <div className="relative bg-background px-4 md:px-14 py-8 md:py-10 overflow-hidden">
              {/* Left Blue Pixel-Bar Gradient */}
              <div
                className="hidden md:flex absolute inset-y-4 left-2 items-end gap-1 pointer-events-none opacity-80"
                aria-hidden="true"
              >
                <div className="w-2.5 h-full bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-5/6 bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-2/3 bg-gradient-to-t from-primary-mid via-primary-soft to-transparent rounded-t-sm" />
                <div className="w-2.5 h-1/2 bg-gradient-to-t from-primary-soft to-transparent rounded-t-sm" />
              </div>
              {/* Right Blue Pixel-Bar Gradient */}
              <div
                className="hidden md:flex absolute inset-y-4 right-2 items-end gap-1 pointer-events-none opacity-80"
                aria-hidden="true"
              >
                <div className="w-2.5 h-1/2 bg-gradient-to-t from-primary-soft to-transparent rounded-t-sm" />
                <div className="w-2.5 h-2/3 bg-gradient-to-t from-primary-mid via-primary-soft to-transparent rounded-t-sm" />
                <div className="w-2.5 h-5/6 bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
                <div className="w-2.5 h-full bg-gradient-to-t from-primary via-primary-mid to-transparent rounded-t-sm" />
              </div>

              {/* Dashboard Window Shell */}
              <div className="relative z-10 bg-surface border border-outline rounded-lg shadow-sm overflow-hidden">
                <div className="flex min-h-96">
                  {/* Left Icon Sidebar */}
                  <aside
                    className="w-12 border-r border-outline bg-surface-subtle flex flex-col items-center py-4 gap-3 shrink-0"
                    aria-label="Dashboard workflow switcher"
                  >
                    <BrandLogo variant="icon" size="sm" className="mb-1" />
                    {[
                      { key: 'eligibility' as HeroTabKey, icon: LayoutDashboard, label: 'Eligibility overview' },
                      { key: 'guarantee' as HeroTabKey, icon: ShieldCheck, label: 'Guarantee certificate' },
                      { key: 'agreement' as HeroTabKey, icon: Receipt, label: 'e-Signed agreement' },
                      { key: 'movein' as HeroTabKey, icon: Images, label: 'Move-in checklist' },
                      { key: 'claims' as HeroTabKey, icon: Landmark, label: 'Claims workflow' },
                    ].map((item) => {
                      const SideIcon = item.icon;
                      const active = activeTab === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setActiveTab(item.key)}
                          title={item.label}
                          aria-label={item.label}
                          className={`p-1.5 rounded transition-colors cursor-pointer ${
                            active
                              ? 'text-primary bg-primary-soft'
                              : 'text-on-surface-muted hover:text-on-surface hover:bg-surface'
                          }`}
                        >
                          <SideIcon className="w-4 h-4" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </aside>

                  {/* Main Dashboard Content */}
                  <div className="flex-1 flex flex-col min-w-0">
                    {/* Breadcrumb Header */}
                    <div className="px-5 py-3 border-b border-outline flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 font-label text-sm min-w-0">
                        <span className="text-on-surface-muted shrink-0">Zero Deposit</span>
                        <span className="text-outline-strong shrink-0">/</span>
                        <span className="text-on-surface-muted shrink-0">Bengaluru</span>
                        <span className="text-outline-strong shrink-0">/</span>
                        <span className="text-on-surface font-medium truncate">
                          {activeTabMeta.breadcrumb}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-label text-xs text-success font-medium">
                          Sample Walkthrough
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenLeaseDetail(featuredLease.id)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <span>Open Lease Detail</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Animated Hero Tab Panels */}
                    <AnimatePresence mode="wait">
                    {activeTab === 'eligibility' && (
                      <motion.div
                        key="eligibility"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                        id="hero-panel-eligibility"
                        role="tabpanel"
                        aria-labelledby="hero-tab-eligibility"
                      >
                        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline border-b border-outline">
                          <div className="p-4 bg-surface">
                            <p className="font-label text-xs text-on-surface-muted mb-1">Guarantee limit</p>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                                ₹1,80,000
                              </span>
                              <span className="font-mono text-xs text-success font-medium">6 mo</span>
                            </div>
                          </div>
                          <div className="p-4 bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted mb-1">Monthly fee</p>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                                ₹1,250
                              </span>
                              <span className="font-mono text-xs text-primary font-medium">0.69%</span>
                            </div>
                          </div>
                          <div className="p-4 bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted mb-1">Rent status</p>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                                ₹30,000
                              </span>
                              <span className="font-label text-xs text-success font-medium">UPI Paid</span>
                            </div>
                          </div>
                          <div className="p-4 bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted mb-1">Deposit saved</p>
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-2xl font-semibold text-primary tabular-nums">
                                ₹1,80,000
                              </span>
                              <span className="font-mono text-xs text-success font-medium">+100%</span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-outline border-b border-outline">
                          <div className="lg:col-span-2 p-5">
                            <div className="flex items-center justify-between gap-2 mb-3">
                              <span className="font-title text-sm font-semibold text-on-surface">
                                Tenant cashflow preserved vs traditional deposit
                              </span>
                              <span className="font-label text-xs text-on-surface-muted shrink-0">
                                Illustrative 12-month lease
                              </span>
                            </div>
                            <svg
                              viewBox="0 0 560 140"
                              className="w-full h-36"
                              role="img"
                              aria-label="Line chart comparing liquid savings kept with Zero Deposit versus cash locked in traditional deposit"
                            >
                              <line x1="0" y1="30" x2="560" y2="30" stroke="#E8E8EA" strokeDasharray="4 4" />
                              <line x1="0" y1="70" x2="560" y2="70" stroke="#E8E8EA" strokeDasharray="4 4" />
                              <line x1="0" y1="110" x2="560" y2="110" stroke="#E8E8EA" strokeDasharray="4 4" />
                              <motion.path
                                d="M 10 110 C 110 95, 220 75, 330 58 C 430 42, 500 28, 550 20"
                                fill="none"
                                stroke="#245ED9"
                                strokeWidth="2.5"
                                initial={{ pathLength: 0.15, opacity: 0.4 }}
                                animate={{ pathLength: 1, opacity: 1 }}
                                transition={{ duration: 0.7, ease: SMOOTH_EASE }}
                              />
                              <path
                                d="M 10 118 L 550 114"
                                fill="none"
                                stroke="#9CA3AF"
                                strokeWidth="1.5"
                                strokeDasharray="5 5"
                              />
                              <circle cx="550" cy="20" r="4" fill="#245ED9" />
                            </svg>
                          </div>

                          <div className="p-5 flex flex-col justify-between gap-3">
                            <span className="font-title text-sm font-semibold text-on-surface">
                              Verification checks
                            </span>
                            <div className="flex flex-col gap-2.5 text-sm">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-on-surface-muted">DigiLocker eKYC</span>
                                <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                                  Verified
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-on-surface-muted">Account Aggregator</span>
                                <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                                  3.4x Rent
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-on-surface-muted">CIBIL Bureau</span>
                                <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-mono text-xs font-medium tabular-nums">
                                  782
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-on-surface-muted">UPI AutoPay Mandate</span>
                                <span className="px-2 py-0.5 rounded bg-primary-soft text-primary font-label text-xs font-medium">
                                  Active
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                                <th className="py-2.5 px-4 font-medium">City Corridor (Sample)</th>
                                <th className="py-2.5 px-4 font-medium">Avg Cash Deposit</th>
                                <th className="py-2.5 px-4 font-medium">Zero Deposit Fee</th>
                                <th className="py-2.5 px-4 font-medium">Guarantee Cover</th>
                                <th className="py-2.5 px-4 font-medium">Tenant Savings</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-outline font-mono text-[13px] tabular-nums">
                              {CORRIDOR_ROWS.map((row) => (
                                <tr
                                  key={row.leaseId}
                                  onClick={() => onOpenLeaseDetail(row.leaseId)}
                                  className="hover:bg-surface-subtle/60 transition-colors cursor-pointer"
                                  title="Click to inspect full lease and guarantee detail"
                                >
                                  <td className="py-2.5 px-4 font-body text-on-surface font-medium">
                                    {row.corridor}
                                  </td>
                                  <td className="py-2.5 px-4 text-on-surface-muted">{row.avgDeposit}</td>
                                  <td className={`py-2.5 px-4 ${row.feeHeat}`}>{row.fee}</td>
                                  <td className={`py-2.5 px-4 ${row.coverHeat}`}>{row.cover}</td>
                                  <td className="py-2.5 px-4">
                                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${row.savingsTone}`}>
                                      {row.savings}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </motion.div>
                    )}

                    {/* Tab Panel 2: Guarantee */}
                    {activeTab === 'guarantee' && (
                      <motion.div
                        key="guarantee"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                        id="hero-panel-guarantee"
                        role="tabpanel"
                        aria-labelledby="hero-tab-guarantee"
                        className="p-6"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted">Underwriting Partner</p>
                            <p className="font-title text-base font-semibold text-on-surface mt-1">
                              NBFC / Insurer Guarantee
                            </p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              Issued digitally at lease signing, compliant with RBI/IRDAI partner norms.
                            </p>
                          </div>
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted">Landlord Coverage</p>
                            <p className="font-mono text-2xl font-semibold text-primary mt-1 tabular-nums">
                              Up to ₹3,00,000
                            </p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              Covers unpaid rent arrears &amp; verified physical damage.
                            </p>
                          </div>
                          <div className="p-4 border border-outline rounded bg-surface-subtle">
                            <p className="font-label text-xs text-on-surface-muted">Tenant Liability</p>
                            <p className="font-title text-base font-semibold text-on-surface mt-1">
                              Pay only on valid claim
                            </p>
                            <p className="font-body text-sm text-on-surface-muted mt-1">
                              No idle cash locked for 11–36 months.
                            </p>
                          </div>
                        </div>
                        <div className="border border-outline rounded p-4 bg-surface flex flex-wrap items-center justify-between gap-3">
                          <span className="font-body text-sm text-on-surface">
                            Certificate #{featuredLease.certificateNo} <span aria-hidden="true">·</span> Active
                          </span>
                          <button
                            type="button"
                            onClick={() => onOpenLeaseDetail(featuredLease.id)}
                            className="px-3 py-1.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium hover:opacity-90 cursor-pointer interactive-press"
                          >
                            Landlord Protected · Inspect Certificate →
                          </button>
                        </div>
                      </motion.div>
                    )}

                    {/* Tab Panel 3: Agreement */}
                    {activeTab === 'agreement' && (
                      <motion.div
                        key="agreement"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                        id="hero-panel-agreement"
                        role="tabpanel"
                        aria-labelledby="hero-tab-agreement"
                        className="p-6"
                      >
                        <div className="border border-outline rounded p-5 bg-surface-subtle flex flex-col gap-4">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <span className="font-title text-base font-semibold text-on-surface">
                              Karnataka Leave &amp; License Agreement (11 Months)
                            </span>
                            <span className="px-2.5 py-1 rounded bg-primary-soft text-primary font-label text-xs font-medium">
                              e-Stamp ₹500 Attached
                            </span>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-body text-sm">
                            <div className="p-3 bg-surface border border-outline rounded">
                              Tenant Aadhaar e-Sign: <strong className="text-success">Signed</strong>
                            </div>
                            <div className="p-3 bg-surface border border-outline rounded">
                              Landlord Aadhaar e-Sign: <strong className="text-success">Signed</strong>
                            </div>
                            <div className="p-3 bg-surface border border-outline rounded">
                              Zero Deposit Clause: <strong className="text-primary">Embedded</strong>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {/* Tab Panel 4: Move-in/out */}
                    {activeTab === 'movein' && (
                      <motion.div
                        key="movein"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                        id="hero-panel-movein"
                        role="tabpanel"
                        aria-labelledby="hero-tab-movein"
                        className="p-6"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-4 border border-outline rounded bg-surface">
                            <p className="font-title text-base font-semibold text-on-surface">Living Room &amp; Balcony</p>
                            <p className="font-label text-xs text-on-surface-muted mt-1">
                              12 timestamped photos <span aria-hidden="true">·</span> Both parties signed off
                            </p>
                            <p className="mt-3 font-label text-xs font-medium text-success">Condition: Clean</p>
                          </div>
                          <div className="p-4 border border-outline rounded bg-surface">
                            <p className="font-title text-base font-semibold text-on-surface">Kitchen &amp; Appliances</p>
                            <p className="font-label text-xs text-on-surface-muted mt-1">
                              8 timestamped photos <span aria-hidden="true">·</span> Chimney &amp; hob noted
                            </p>
                            <p className="mt-3 font-label text-xs font-medium text-success">Condition: Verified</p>
                          </div>
                        </div>
                      </motion.div>
                    )}

                    {/* Tab Panel 5: Claims */}
                    {activeTab === 'claims' && (
                      <motion.div
                        key="claims"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                        id="hero-panel-claims"
                        role="tabpanel"
                        aria-labelledby="hero-tab-claims"
                        className="p-6"
                      >
                        <div className="border border-outline rounded p-5 bg-surface flex flex-col gap-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-title text-base font-semibold text-on-surface">
                              Move-out Claim #CLM-408 <span aria-hidden="true">·</span> Repainting &amp; Deep Clean
                            </span>
                            <span className="px-2.5 py-1 rounded bg-primary-soft text-primary font-mono text-xs font-medium tabular-nums">
                              ₹8,500 Claimed
                            </span>
                          </div>
                          <p className="font-body text-sm text-on-surface-muted">
                            Side-by-side move-in vs move-out photo diff attached. Tenant has 5 business days to accept or submit counter-evidence before escalation.
                          </p>
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => onOpenLeaseDetail(featuredLease.id)}
                              className="inline-flex items-center gap-1.5 font-label text-sm font-medium text-primary hover:underline cursor-pointer"
                            >
                              <span>Inspect claim &amp; file new claim</span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    )}
                    </AnimatePresence>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 6. Social Proof Block (Left Card + Right 5x3 Partner Grid) */}
          <section className="border-b border-outline grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-5 p-6 md:p-8 border-b lg:border-b-0 lg:border-r border-outline flex flex-col justify-between gap-6">
              <div className="flex flex-col gap-2">
                <h2 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                  Built with partners across banking, insurance and property
                </h2>
                <p className="font-body text-[15px] leading-[22px] text-on-surface-muted">
                  Structured with regulated Indian financial institutions so deposits stay compliant and claims settle fast.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a href="#tenants" className="inline-flex items-center gap-1.5 font-label text-sm font-medium text-primary hover:underline">
                  For tenants →
                </a>
                <a href="#landlords" className="inline-flex items-center gap-1.5 font-label text-sm font-medium text-primary hover:underline">
                  For landlords →
                </a>
                <button
                  type="button"
                  onClick={() => onOpenWaitlist('partner')}
                  className="ml-auto inline-flex items-center justify-center h-9 px-3.5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Partner with us
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 grid grid-cols-3 sm:grid-cols-5 divide-x divide-y divide-outline bg-surface">
              {PARTNER_SLOTS.map((slot) => (
                <div
                  key={slot.num}
                  className="h-20 flex flex-col items-center justify-center p-3 text-center font-label text-xs text-on-surface-muted"
                >
                  <span className="font-mono text-[11px] text-outline-strong">{slot.num}</span>
                  <span className="font-medium text-on-surface mt-0.5">{slot.name}</span>
                </div>
              ))}
            </div>
          </section>

          {/* 7. Halftone Dotted Globe / India Corridors + 4-Column Stats Strip */}
          <section className="border-b border-outline px-4 md:px-10 pt-12 pb-10">
            <div className="flex flex-col items-center text-center mb-8">
              <svg
                viewBox="0 0 420 180"
                className="w-full max-w-md h-44 mb-4"
                role="img"
                aria-label="Halftone dotted graphic representing Zero Deposit rental corridors across India"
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
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Cash deposit upfront (illustrative)</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">90 sec</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Target eligibility check (illustrative)</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">2–10 mo</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Rent typically locked in metro leases</p>
              </div>
              <div className="p-6">
                <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">100%</p>
                <p className="font-body text-[15px] text-on-surface-muted mt-1">Digital e-KYC &amp; state e-stamping</p>
              </div>
            </div>
          </section>

          {/* 8. Feature Sections */}
          {/* Feature 1: Instant Eligibility */}
          <section id="tenants" className="border-b border-outline px-4 md:px-10 py-14">
            <div className="max-w-2xl mb-8">
              <p className="font-label text-xs font-semibold text-primary mb-2">Instant Eligibility</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-4 text-balance">
                Verify rent readiness in <span className="dashed-keyword">90 seconds</span>
              </h2>
              <p className="font-body text-[17px] leading-[26px] text-on-surface-muted mb-6">
                Tenants connect{' '}
                <span className="inline-flex items-center gap-1 font-medium text-on-surface">
                  <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  DigiLocker
                </span>{' '}
                and{' '}
                <span className="inline-flex items-center gap-1 font-medium text-on-surface">
                  <Landmark className="w-4 h-4 text-primary" aria-hidden="true" />
                  Account Aggregator
                </span>{' '}
                to unlock a clear guarantee limit and monthly fee upfront.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => (onOpenEligibility ? onOpenEligibility() : onOpenWaitlist('waitlist'))}
                  className="inline-flex items-center justify-center h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Check eligibility
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLeaseDetail(featuredLease.id)}
                  className="inline-flex items-center justify-center h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  See sample offer
                </button>
              </div>
            </div>

            <div className="border border-outline rounded-lg bg-surface-subtle p-6 mb-8 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-surface border border-outline rounded p-4">
                <span className="font-label text-xs font-medium text-primary">01. Identity</span>
                <p className="font-title text-base font-semibold text-on-surface mt-1">Aadhaar &amp; PAN eKYC</p>
                <p className="font-body text-sm text-on-surface-muted mt-1">
                  Consent-based identity pull under DPDP Act 2023.
                </p>
              </div>
              <div className="bg-surface border border-outline rounded p-4">
                <span className="font-label text-xs font-medium text-primary">02. Cashflow</span>
                <p className="font-title text-base font-semibold text-on-surface mt-1">Income &amp; CIBIL Score</p>
                <p className="font-body text-sm text-on-surface-muted mt-1">
                  Bank cashflow + bureau check without hard inquiry.
                </p>
              </div>
              <div className="bg-surface border border-outline rounded p-4">
                <span className="font-label text-xs font-medium text-success">03. Approved</span>
                <p className="font-title text-base font-semibold text-on-surface mt-1">₹1,80,000 Limit Approved</p>
                <p className="font-body text-sm text-on-surface-muted mt-1">
                  Fee shown upfront: ₹1,250/mo (illustrative).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-outline divide-y sm:divide-y-0 sm:divide-x divide-outline rounded-md bg-surface">
              <div className="p-5">
                <Zap className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Zero hard credit hit</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Soft bureau pull keeps your CIBIL score intact.</p>
              </div>
              <div className="p-5">
                <IndianRupee className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Upfront fee clarity</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Know your exact monthly fee before signing.</p>
              </div>
              <div className="p-5">
                <Briefcase className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Salaried &amp; students</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Co-signer support for students and new migrants.</p>
              </div>
              <div className="p-5">
                <Lock className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">DPDP 2023 compliant</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Explicit purpose-bound data consent.</p>
              </div>
            </div>
          </section>

          {/* Feature 2: Landlord Guarantee & Claims */}
          <section id="landlords" className="border-b border-outline px-4 md:px-10 py-14">
            <div className="max-w-2xl mb-8">
              <p className="font-label text-xs font-semibold text-primary mb-2">Landlord Guarantee &amp; Claims</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-4 text-balance">
                Guaranteed payouts for <span className="dashed-keyword">valid claims</span>
              </h2>
              <p className="font-body text-[17px] leading-[26px] text-on-surface-muted mb-6">
                Landlords receive a regulated{' '}
                <span className="inline-flex items-center gap-1 font-medium text-on-surface">
                  <Shield className="w-4 h-4 text-primary" aria-hidden="true" />
                  NBFC/Insurer
                </span>{' '}
                guarantee covering unpaid rent and move-out damage, with a structured dispute escalation path.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onOpenWaitlist('waitlist')}
                  className="inline-flex items-center justify-center h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Onboard property
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLeaseDetail(featuredLease.id)}
                  className="inline-flex items-center justify-center h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  View claim workflow
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-outline divide-y sm:divide-y-0 sm:divide-x divide-outline rounded-md bg-surface">
              <div className="p-5">
                <Verified className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Verified tenants</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Income, KYC, and rent-history screened upfront.</p>
              </div>
              <div className="p-5">
                <Upload className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Evidence-first claims</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Invoices and move-out photos attached per item.</p>
              </div>
              <div className="p-5">
                <Scale className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Fair escalation</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Neutral review if a tenant disputes a deduction.</p>
              </div>
              <div className="p-5">
                <Wallet className="w-4 h-4 text-primary mb-2" aria-hidden="true" />
                <h3 className="font-title text-base font-semibold text-on-surface">Direct bank payout</h3>
                <p className="font-body text-sm text-on-surface-muted mt-1">Validated claims settle straight to landlord account.</p>
              </div>
            </div>
          </section>

          {/* Feature 3 & 4 Combined Compact Grid */}
          <section id="solutions" className="border-b border-outline grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-outline">
            <div className="p-6 md:p-10 flex flex-col justify-between gap-6">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-2">E-signed Agreements</p>
                <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-3 text-balance">
                  State-wise <span className="dashed-keyword">e-stamping</span>
                </h2>
                <p className="font-body text-[15px] leading-[22px] text-on-surface-muted mb-5">
                  Generate Model Tenancy Act-aligned Leave &amp; License or Rent Agreements with Aadhaar e-Sign and state stamp duty in minutes.
                </p>
              </div>
              <div className="border border-outline rounded bg-surface-subtle p-4 flex items-center justify-between gap-3">
                <span className="font-label text-sm font-medium text-on-surface">
                  Maharashtra <span aria-hidden="true">·</span> Karnataka <span aria-hidden="true">·</span> Delhi NCR
                </span>
                <span className="font-label text-xs font-medium text-success shrink-0">e-Sign Ready</span>
              </div>
            </div>

            <div className="p-6 md:p-10 flex flex-col justify-between gap-6">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-2">Photo Checklists</p>
                <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-3 text-balance">
                  Timestamped <span className="dashed-keyword">handover</span>
                </h2>
                <p className="font-body text-[15px] leading-[22px] text-on-surface-muted mb-5">
                  Room-by-room move-in and move-out photos lock in property condition on day one, eliminating deposit arguments at exit.
                </p>
              </div>
              <div className="border border-outline rounded bg-surface-subtle p-4 flex items-center justify-between gap-3">
                <span className="font-label text-sm font-medium text-on-surface">
                  24-photo inspection <span aria-hidden="true">·</span> Dual sign-off
                </span>
                <span className="font-label text-xs font-medium text-primary shrink-0">Timestamped</span>
              </div>
            </div>
          </section>

          {/* 9. Integrations Section */}
          <section id="integrations" className="border-b border-outline dotted-surface px-4 md:px-10 py-14 text-center">
            <p className="font-label text-xs font-semibold text-primary mb-2">India Stack Native</p>
            <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-4 text-balance">
              Connected to India&apos;s <span className="dashed-keyword">financial rails</span>
            </h2>
            <p className="font-body text-[17px] leading-[26px] text-on-surface-muted max-w-2xl mx-auto mb-10">
              Built for low-bandwidth mobile networks with UPI AutoPay, DigiLocker, Account Aggregator, and Aadhaar e-Sign.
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
                  <span className="font-mono text-xs text-dark-card-muted">POST /v1/guarantees/issue</span>
                  <span className="font-mono text-xs text-primary-mid">JSON</span>
                </div>
                <pre className="font-mono text-[13px] leading-relaxed text-on-dark-card overflow-x-auto">
                  <code>{`{
  "city": "Bengaluru",
  "monthly_rent_inr": 30000,
  "coverage_months": 6,
  "kyc_source": "digilocker",
  "mandate": "upi_autopay"
}
→ 200 OK · guarantee_limit: "₹1,80,000"`}</code>
                </pre>
              </div>
            </div>
          </section>

          {/* 10. Bento Grid of 6 Cards */}
          <section className="border-b border-outline px-4 md:px-10 py-14">
            <div className="mb-8">
              <p className="font-label text-xs font-semibold text-primary mb-2">Platform Overview</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface text-balance">
                Built for tenants, landlords &amp; <span className="dashed-keyword">brokers</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Card 1 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <p className="font-title text-base font-semibold text-on-surface">Rent-Readiness Score</p>
                  <p className="font-body text-sm text-on-surface-muted">CIBIL + AA bank cashflow</p>
                </div>
                <div className="my-4 flex flex-col items-center">
                  <span className="font-mono text-[32px] leading-[38px] font-semibold text-primary tabular-nums">
                    782
                  </span>
                  <span className="font-label text-xs font-medium text-success mt-1">
                    Prime Tier <span aria-hidden="true">·</span> Sample
                  </span>
                </div>
              </div>

              {/* Card 2 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <p className="font-label text-xs font-semibold text-primary">For Tenants</p>
                  <h3 className="font-title text-base font-semibold text-on-surface mt-2">
                    Move in without ₹1.8L cash
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1">
                    Ideal for young professionals, students, and relocating families.
                  </p>
                </div>
                <p className="font-mono text-[13px] font-medium text-success mt-4 tabular-nums">
                  ₹1,250/mo illustrative fee
                </p>
              </div>

              {/* Card 3 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <p className="font-label text-xs font-semibold text-primary">For Landlords</p>
                  <h3 className="font-title text-base font-semibold text-on-surface mt-2">
                    Higher yield, faster fill
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1">
                    Zero-deposit listings attract verified tenants faster with full claim protection.
                  </p>
                </div>
                <p className="font-mono text-[13px] font-medium text-on-surface mt-4">
                  NBFC-backed guarantee
                </p>
              </div>

              {/* Card 4 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <div>
                  <p className="font-label text-xs font-semibold text-primary">For Brokers</p>
                  <h3 className="font-title text-base font-semibold text-on-surface mt-2">
                    Close deals in 48 hours
                  </h3>
                  <p className="font-body text-sm text-on-surface-muted mt-1">
                    Stop losing deals when tenants hesitate on 6–10 month deposits.
                  </p>
                </div>
                <p className="font-mono text-[13px] font-medium text-primary mt-4">
                  Instant link sharing
                </p>
              </div>

              {/* Card 5 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between card-hover-lift">
                <p className="font-title text-base font-semibold text-on-surface">Deposit vs Annual Fee</p>
                <div className="flex items-end gap-4 h-24 pt-4">
                  <div className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full h-20 bg-outline-strong rounded-t-sm" />
                    <span className="font-mono text-xs text-on-surface-muted tabular-nums">₹1,80,000</span>
                  </div>
                  <div className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full h-4 bg-primary rounded-t-sm" />
                    <span className="font-mono text-xs text-primary tabular-nums">₹15,000/yr</span>
                  </div>
                </div>
              </div>

              {/* Card 6 */}
              <div className="border border-outline rounded-md p-6 bg-surface flex flex-col justify-between gap-3 card-hover-lift">
                <p className="font-title text-base font-semibold text-on-surface">Transparent Dispute Chat</p>
                <div className="bg-surface-subtle border border-outline rounded p-3 text-left">
                  <p className="font-label text-xs text-on-surface">Landlord uploaded 2 move-out photos</p>
                  <p className="font-label text-xs text-primary mt-1">
                    Zero Deposit Reviewer: Matched against move-in baseline → ₹4,200 approved.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 11. Testimonials (Dark Image Cards) */}
          <section className="border-b border-outline px-4 md:px-10 py-14">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-2">Early Stories · Sample</p>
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
                    Sample Tenant Story
                  </span>
                  <p className="font-headline text-[20px] leading-[28px] font-semibold text-on-dark-card">
                    “Instead of breaking my mutual fund SIP for a ₹2,10,000 Bengaluru deposit, I paid ₹1,390 a month and moved in the same weekend.”
                  </p>
                  <p className="font-label text-sm text-dark-card-muted">
                    Rohan K. <span aria-hidden="true">·</span> Software Engineer, Indiranagar (Sample)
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
                    Sample Landlord Story
                  </span>
                  <p className="font-headline text-[20px] leading-[28px] font-semibold text-on-dark-card">
                    “My Bandra flat rented in 4 days because tenants didn&apos;t need ₹3,00,000 upfront, and my claim protection is backed by a regulated partner.”
                  </p>
                  <p className="font-label text-sm text-dark-card-muted">
                    Vikram M. <span aria-hidden="true">·</span> Property Owner, Mumbai (Sample)
                  </p>
                </div>
              </article>
            </div>
          </section>

          {/* 12. FAQ Section */}
          <section id="faq" className="border-b border-outline px-4 md:px-10 py-14 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5">
              <p className="font-label text-xs font-semibold text-primary mb-2">FAQ</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface mb-3">
                Common <span className="dashed-keyword">questions</span>
              </h2>
              <p className="font-body text-[15px] leading-[22px] text-on-surface-muted">
                Clear answers on legality, damage claims, documentation, and DPDP data privacy.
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

          {/* 13. Final CTA Band */}
          <section className="bg-primary text-on-primary px-4 md:px-10 py-14 border-b border-outline grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 flex flex-col gap-4">
              <p className="font-label text-xs font-semibold text-primary-soft">Early Access</p>
              <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-primary text-balance">
                Rent smarter without the 6-month deposit
              </h2>
              <p className="font-body text-[17px] leading-[26px] text-primary-soft">
                Join the Zero Deposit waitlist for Bengaluru, Mumbai, and Delhi NCR.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenWaitlist('waitlist')}
                  className="inline-flex items-center justify-center h-10 px-5 rounded bg-surface text-primary font-label text-sm font-medium hover:bg-primary-soft transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Join waitlist
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWaitlist('talk')}
                  className="inline-flex items-center justify-center h-10 px-5 rounded border border-primary-mid text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Talk to us
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 bg-surface text-on-surface rounded-lg border border-outline p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-outline pb-3 mb-3">
                <span className="font-title text-base font-semibold">Zero Deposit Offer Preview</span>
                <button
                  type="button"
                  onClick={() => onOpenLeaseDetail(featuredLease.id)}
                  className="font-label text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  Inspect sample lease →
                </button>
              </div>
              <div className="grid grid-cols-2 gap-4 font-mono tabular-nums">
                <div className="p-3 bg-surface-subtle rounded border border-outline">
                  <p className="font-label text-xs text-on-surface-muted">Cash Deposit</p>
                  <p className="text-2xl font-semibold text-on-surface mt-1">₹0</p>
                </div>
                <div className="p-3 bg-surface-subtle rounded border border-outline">
                  <p className="font-label text-xs text-on-surface-muted">Guarantee Cover</p>
                  <p className="text-2xl font-semibold text-primary mt-1">₹1,80,000</p>
                </div>
              </div>
            </div>
          </section>

          {/* 14. Multi-Column Footer + Line-Art Skyline SVG + Legal Bar */}
          <footer className="bg-surface">
            <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y md:divide-y-0 divide-outline border-b border-outline">
              <div className="col-span-2 md:col-span-1 p-6 flex flex-col gap-3">
                <BrandLogo variant="lockup" size="sm" />
                <p className="font-body text-sm text-on-surface-muted">Deposit-free renting for India.</p>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Product</p>
                <a href="#tenants" className="text-on-surface-muted hover:text-on-surface">For Tenants</a>
                <a href="#landlords" className="text-on-surface-muted hover:text-on-surface">For Landlords</a>
                <a href="#platform" className="text-on-surface-muted hover:text-on-surface">Eligibility</a>
              </div>
              <div className="p-6 flex flex-col gap-2 font-label text-sm">
                <p className="text-on-surface font-medium mb-1">Compliance</p>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">Model Tenancy Act</a>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">DPDP Act 2023</a>
                <a href="#faq" className="text-on-surface-muted hover:text-on-surface">NBFC Partners</a>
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
              <p>© 2026 Zero Deposit Technologies Pvt. Ltd. All illustrative figures shown are for preview only.</p>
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
        title="Zero Deposit Menu"
        subtitle="Bengaluru · Mumbai · Delhi NCR"
        items={drawerPrimaryItems}
        secondaryItems={drawerQuickActions}
        footer={
          <p className="font-body text-xs text-on-surface-muted">
            Zero Deposit replaces 2–10 month cash deposits with regulated NBFC guarantees.
          </p>
        }
      />
    </div>
  );
}
