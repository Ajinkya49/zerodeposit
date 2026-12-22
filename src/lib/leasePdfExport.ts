import { jsPDF } from 'jspdf';
import type { LeaseRecord } from '../data/leases';

export interface LeasePdfExportOptions {
  autopayActive?: boolean;
  exportedAt?: string;
}

/**
 * Standard built-in Helvetica in jsPDF uses WinAnsiEncoding, which lacks U+20B9 (₹) and middot glyphs.
 * Normalize symbols to clean ASCII/Latin-1 so every exported line renders crisply.
 */
export function normalizePdfText(value: string | number | null | undefined): string {
  return String(value ?? '')
    .replace(/₹\s*/g, 'Rs. ')
    .replace(/\s*·\s*/g, ' | ')
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildLeasePdfFilename(lease: LeaseRecord): string {
  const safeCert = lease.certificateNo.replace(/[^A-Za-z0-9_-]/g, '-');
  return `ZeroDeposit-Agreement-eStamp-${safeCert}.pdf`;
}

export function buildLeaseAgreementAndStampPdf(
  lease: LeaseRecord,
  options: LeasePdfExportOptions = {}
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  const exportedDate =
    options.exportedAt ||
    new Date().toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  const autopayLabel = options.autopayActive === false ? 'Mandate Paused' : 'UPI AutoPay Active (5th)';

  const COLORS = {
    primary: [36, 94, 217] as const,
    primarySoft: [239, 244, 255] as const,
    ink: [17, 24, 39] as const,
    muted: [100, 116, 139] as const,
    subtle: [248, 250, 252] as const,
    border: [226, 232, 240] as const,
    success: [5, 150, 105] as const,
    successBg: [236, 253, 245] as const,
    white: [255, 255, 255] as const,
  };

  let y = 16;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 20) {
      doc.addPage();
      y = 20;
      doc.setFillColor(...COLORS.primary);
      doc.rect(0, 0, pageWidth, 2.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.muted);
      doc.text(
        normalizePdfText(`ZERO DEPOSIT | FINALIZED RENTAL AGREEMENT & E-STAMP | CERT #${lease.certificateNo}`),
        margin,
        12
      );
      doc.setDrawColor(...COLORS.border);
      doc.line(margin, 15, pageWidth - margin, 15);
    }
  };

  // Top cobalt accent stripe
  doc.setFillColor(...COLORS.primary);
  doc.rect(0, 0, pageWidth, 3, 'F');

  // Header Lockup
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...COLORS.ink);
  doc.text('ZERO DEPOSIT', margin, y + 4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.muted);
  doc.text('NBFC-BACKED RENTAL GUARANTEE & DIGITAL AGREEMENT VAULT', margin, y + 9.5);

  // Right Certificate Badge
  doc.setFillColor(...COLORS.primarySoft);
  doc.setDrawColor(...COLORS.primary);
  doc.roundedRect(pageWidth - margin - 62, y - 1, 62, 13, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.primary);
  doc.text('CERTIFICATE SERIAL NO.', pageWidth - margin - 59, y + 4);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(normalizePdfText(`#${lease.certificateNo}`), pageWidth - margin - 59, y + 9.5);

  y += 18;
  doc.setDrawColor(...COLORS.border);
  doc.line(margin, y, pageWidth - margin, y);
  y += 7;

  // Document Main Heading
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...COLORS.ink);
  doc.text('FINALIZED E-STAMPING CERTIFICATE & RENTAL GUARANTEE', margin, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.muted);
  doc.text(
    normalizePdfText(`Property: ${lease.propertyTitle} (${lease.corridor}) | Generated: ${exportedDate}`),
    margin,
    y
  );
  y += 8;

  // Section 1: State e-Stamping Certificate Box
  const stampSerial = `IN-ESTP-${lease.certificateNo.replace(/[^A-Za-z0-9]/g, '').toUpperCase()}`;
  doc.setFillColor(...COLORS.subtle);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(margin, y, contentWidth, 38, 1.5, 1.5, 'FD');

  doc.setFillColor(...COLORS.ink);
  doc.roundedRect(margin, y, contentWidth, 8, 1.5, 1.5, 'F');
  doc.rect(margin, y + 4, contentWidth, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.white);
  doc.text('INDIA NON-JUDICIAL DIGITAL E-STAMPING CERTIFICATE', margin + 4, y + 5.5);

  doc.setFillColor(...COLORS.successBg);
  doc.roundedRect(pageWidth - margin - 26, y + 1.5, 23, 5, 1, 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(...COLORS.success);
  doc.text('EXECUTED', pageWidth - margin - 21.5, y + 5);

  const stampCol1 = margin + 4;
  const stampCol2 = margin + contentWidth / 2 + 2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.muted);
  doc.text('Certificate Reference (GRN / URN)', stampCol1, y + 14);
  doc.text('Issuing Jurisdiction / Instrument', stampCol2, y + 14);
  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(stampSerial, stampCol1, y + 19);
  doc.setFont('helvetica', 'bold');
  doc.text(normalizePdfText(lease.eStampState), stampCol2, y + 19);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.muted);
  doc.text('Stamp Duty & Aadhaar e-Sign', stampCol1, y + 26.5);
  doc.text('Document Consideration (Guarantee Limit)', stampCol2, y + 26.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(normalizePdfText(lease.eStampAmount), stampCol1, y + 31.5);
  doc.setTextColor(...COLORS.primary);
  doc.text(
    normalizePdfText(`${lease.guaranteeLimit} (${lease.coverageMonths} Zero Deposit Bond)`),
    stampCol2,
    y + 31.5
  );

  y += 45;

  // Section 2: 4-Column Financial & Guarantee Coverage Strip
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.ink);
  doc.text('GUARANTEE COVERAGE & PAYMENT SCHEDULE', margin, y);
  y += 3.5;

  const boxWidth = contentWidth / 4;
  const metrics = [
    { label: 'GUARANTEE LIMIT', value: lease.guaranteeLimit, sub: `${lease.coverageMonths} coverage` },
    { label: 'MONTHLY RENT', value: lease.monthlyRent, sub: autopayLabel },
    { label: 'GUARANTEE FEE', value: `${lease.monthlyFee}/mo`, sub: `Rate ${lease.feeRate} (Tenant)` },
    { label: 'LEASE TERM', value: lease.leaseTerm, sub: lease.leaseEnds },
  ];

  metrics.forEach((m, idx) => {
    const x = margin + idx * boxWidth;
    doc.setFillColor(...COLORS.white);
    doc.setDrawColor(...COLORS.border);
    doc.rect(x, y, boxWidth, 21, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(...COLORS.muted);
    doc.text(m.label, x + 3, y + 5.5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(10.5);
    const valueColor = idx === 0 ? COLORS.primary : COLORS.ink;
    doc.setTextColor(valueColor[0], valueColor[1], valueColor[2]);
    doc.text(normalizePdfText(m.value), x + 3, y + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(normalizePdfText(m.sub), x + 3, y + 17.5);
  });

  y += 28;

  // Section 3: Parties & Underwriting Verification
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.ink);
  doc.text('VERIFIED PARTIES & UNDERWRITING STATUS', margin, y);
  y += 3.5;

  const halfW = (contentWidth - 4) / 2;

  // Tenant Box
  doc.setFillColor(...COLORS.subtle);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(margin, y, halfW, 31, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.primary);
  doc.text('FIRST PARTY · TENANT (APPLICANT)', margin + 4, y + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(normalizePdfText(lease.tenantName), margin + 4, y + 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.muted);
  doc.text(normalizePdfText(`DigiLocker Aadhaar + PAN: Verified`), margin + 4, y + 18);
  doc.text(normalizePdfText(`Bureau Score: ${lease.cibilScore} | ${lease.aaRatio}`), margin + 4, y + 23);
  doc.setFont('courier', 'bold');
  doc.setTextColor(...COLORS.success);
  doc.text('Aadhaar e-Sign Ref #UID-9941 (Signed)', margin + 4, y + 28);

  // Landlord Box
  const rightX = margin + halfW + 4;
  doc.setFillColor(...COLORS.subtle);
  doc.setDrawColor(...COLORS.border);
  doc.roundedRect(rightX, y, halfW, 31, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...COLORS.primary);
  doc.text('SECOND PARTY · LANDLORD (BENEFICIARY)', rightX + 4, y + 6);
  doc.setFontSize(10.5);
  doc.setTextColor(...COLORS.ink);
  doc.text(normalizePdfText(lease.landlordName), rightX + 4, y + 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...COLORS.muted);
  doc.text(normalizePdfText(`Ownership & Bank Mandate: Verified`), rightX + 4, y + 18);
  doc.text(normalizePdfText(`Protected Up To: ${lease.guaranteeLimit} (Zero Cash Deposit)`), rightX + 4, y + 23);
  doc.setFont('courier', 'bold');
  doc.setTextColor(...COLORS.success);
  doc.text('Aadhaar e-Sign Ref #UID-9948 (Signed)', rightX + 4, y + 28);

  y += 38;

  // Section 4: NBFC Guarantee Bond Endorsement
  doc.setFillColor(...COLORS.primarySoft);
  doc.setDrawColor(...COLORS.primary);
  doc.roundedRect(margin, y, contentWidth, 24, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...COLORS.primary);
  doc.text('CLAUSE 8.2 - ZERO DEPOSIT SUBSTITUTION & NBFC GUARANTEE BOND', margin + 4, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(...COLORS.ink);
  const clauseText = normalizePdfText(
    `In lieu of collecting an upfront cash security deposit, Landlord (${lease.landlordName}) accepts Zero Deposit Guarantee Certificate #${lease.certificateNo} up to ${lease.guaranteeLimit} (${lease.coverageMonths}), covering verified rent arrears and physical damage beyond normal wear and tear documented against the baseline move-in inspection.`
  );
  const clauseLines = doc.splitTextToSize(clauseText, contentWidth - 8);
  doc.text(clauseLines, margin + 4, y + 12);

  // Page 2: Finalized Rental Agreement Terms & Baseline Move-In Checklist
  doc.addPage();
  y = 20;
  doc.setFillColor(...COLORS.primary);
  doc.rect(0, 0, pageWidth, 2.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.muted);
  doc.text(
    normalizePdfText(`ZERO DEPOSIT | FINALIZED LEAVE & LICENSE AGREEMENT | CERT #${lease.certificateNo}`),
    margin,
    12
  );
  doc.setDrawColor(...COLORS.border);
  doc.line(margin, 15, pageWidth - margin, 15);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(...COLORS.ink);
  doc.text('FINALIZED LEAVE & LICENSE RENTAL AGREEMENT', margin, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...COLORS.muted);
  doc.text(
    normalizePdfText(`Executed under ${lease.eStampState} | Serial ${stampSerial} | Model Tenancy Act Aligned`),
    margin,
    y
  );
  y += 8;

  const clauses = [
    {
      title: '1. Licensed Premises & Term',
      body: `The Landlord (${lease.landlordName}) grants license to the Tenant (${lease.tenantName}) to occupy residential premises at ${lease.propertyTitle} (${lease.corridor}) for a fixed term of ${lease.leaseTerm} (${lease.leaseEnds}).`,
    },
    {
      title: '2. Monthly Rent & Zero Deposit Guarantee Fee',
      body: `The Tenant agrees to pay monthly license fee/rent of ${lease.monthlyRent} on the 5th of each calendar month (${autopayLabel}), together with the monthly Zero Deposit guarantee fee of ${lease.monthlyFee} (${lease.feeRate}). No lump-sum cash security deposit is held by the Landlord.`,
    },
    {
      title: '3. Move-In Condition Baseline & Claim Mediation',
      body: `Both parties executed a timestamped move-in inspection checklist on ${lease.photoSignoffDate} comprising ${lease.totalPhotos} baseline photographs. Any move-out claim filed by the Landlord (up to ${lease.guaranteeLimit}) provides the Tenant a mandatory 5-business-day review and counter-evidence window prior to NBFC settlement.`,
    },
    {
      title: '4. DPDP Act 2023 Consent & Audit Trail',
      body: `Identity verification (DigiLocker Aadhaar/PAN), cashflow underwriting (Account Aggregator), and bureau soft pull were performed strictly under explicit purpose-bound DPDP Act 2023 consent recorded in the Zero Deposit consent ledger.`,
    },
  ];

  for (const clause of clauses) {
    const wrapped = doc.splitTextToSize(normalizePdfText(clause.body), contentWidth - 4);
    const blockHeight = 7 + wrapped.length * 4.2;
    ensureSpace(blockHeight + 4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...COLORS.ink);
    doc.text(normalizePdfText(clause.title), margin, y);
    y += 4.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(wrapped, margin + 2, y);
    y += wrapped.length * 4.2 + 4;
  }

  // Move-In Checklist Section
  ensureSpace(26);
  y += 2;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...COLORS.ink);
  doc.text(
    normalizePdfText(`TIMESTAMPED MOVE-IN CHECKLIST (${lease.totalPhotos} PHOTOS · SIGNED ${lease.photoSignoffDate})`),
    margin,
    y
  );
  y += 4;

  for (const room of lease.checklistRooms) {
    const notesJoined = room.notes.map((n) => `- ${normalizePdfText(n)}`).join('\n');
    const noteLines = doc.splitTextToSize(notesJoined, contentWidth - 8);
    const cardHeight = 11 + noteLines.length * 3.8;
    ensureSpace(cardHeight + 4);

    doc.setFillColor(...COLORS.subtle);
    doc.setDrawColor(...COLORS.border);
    doc.roundedRect(margin, y, contentWidth, cardHeight, 1.2, 1.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...COLORS.ink);
    doc.text(normalizePdfText(room.name), margin + 4, y + 5.5);

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...COLORS.success);
    const badge = normalizePdfText(`${room.photoCount} photos | ${room.condition}`);
    doc.text(badge, pageWidth - margin - 4, y + 5.5, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...COLORS.muted);
    doc.text(noteLines, margin + 4, y + 10);

    y += cardHeight + 3;
  }

  // Claims & Recent Ledger Summary
  if (lease.claims.length > 0) {
    ensureSpace(28);
    y += 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...COLORS.ink);
    doc.text(`LOGGED MOVE-OUT CLAIMS (${lease.claims.length})`, margin, y);
    y += 4;

    for (const claim of lease.claims) {
      const claimBody = doc.splitTextToSize(
        normalizePdfText(`${claim.category} - ${claim.notes}`),
        contentWidth - 8
      );
      const claimHeight = 11 + claimBody.length * 3.8;
      ensureSpace(claimHeight + 4);

      doc.setFillColor(...COLORS.white);
      doc.setDrawColor(...COLORS.border);
      doc.roundedRect(margin, y, contentWidth, claimHeight, 1.2, 1.2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...COLORS.ink);
      doc.text(normalizePdfText(`#${claim.id} | ${claim.title}`), margin + 4, y + 5.5);

      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...COLORS.primary);
      doc.text(
        normalizePdfText(`Rs. ${claim.amount.toLocaleString('en-IN')} | ${claim.status}`),
        pageWidth - margin - 4,
        y + 5.5,
        { align: 'right' }
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...COLORS.muted);
      doc.text(claimBody, margin + 4, y + 10);
      y += claimHeight + 3;
    }
  }

  // Page Footers across all pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...COLORS.border);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLORS.muted);
    doc.text(
      normalizePdfText(
        `Zero Deposit Digital Rental Guarantee | Certificate #${lease.certificateNo} | ${stampSerial}`
      ),
      margin,
      pageHeight - 9
    );
    doc.setFont('courier', 'normal');
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 9, { align: 'right' });
  }

  return doc;
}

export function downloadLeaseAgreementAndStampPdf(
  lease: LeaseRecord,
  options: LeasePdfExportOptions = {}
): string {
  const filename = buildLeasePdfFilename(lease);
  const doc = buildLeaseAgreementAndStampPdf(lease, options);
  doc.save(filename);
  return filename;
}
