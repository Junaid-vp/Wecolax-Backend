import crypto from "crypto";

export const TERMS_VERSION = "v1.0-2026-12";

export interface TermsClause {
  heading: string;
  body: string;
}

export interface TermsDocument {
  version: string;
  role: "business" | "creator";
  title: string;
  subtitle: string;
  clauses: TermsClause[];
  hash: string;
}

const BRAND_CLAUSES: TermsClause[] = [
  {
    heading: "1. Permanent Chat, Agreement & Audit Record",
    body: "From this step onward, all chat messages, locked deliverables, revision instructions, timestamps, and Razorpay receipts are permanently stored in WeColax and cannot be edited or deleted. Both parties acknowledge this log serves as the binding audit trail in any dispute or legal review.",
  },
  {
    heading: "2. Upfront Payment Secured & Anti-Withholding Commitment",
    body: "You agree to fund the full agreed project amount via WeColax Payment Secured before the creator begins work. Once deliverables fulfill the locked brief and acceptance criteria, you agree not to withhold approval arbitrarily, attempt off-platform circumvention, or file bad-faith chargebacks.",
  },
  {
    heading: "3. Protection Against Creator Non-Delivery or Fraud",
    body: "If the creator fails to accept /work-start, misses the agreed deadline (without revision extensions), or delivers plagiarized/non-compliant work, WeColax freezes payout and provides dispute-backed refund eligibility from the secured amount.",
  },
  {
    heading: "4. Defined Revision Cap & Scope Integrity",
    body: "Included revisions are strictly capped at the agreed limit specified in this Agreement. Requests outside the original brief or beyond the revision count require a separate agreed add-on or mutual settlement.",
  },
  {
    heading: "5. Protected Vault Review & Commercial Rights",
    body: "Until you click Approve (/approve), submitted files and external links remain inside WeColax's expiring 48-hour watermarked review viewer. Upon explicit approval, original high-resolution files/links unlock immediately and commercial usage rights transfer per this Agreement.",
  },
];

const CREATOR_CLAUSES: TermsClause[] = [
  {
    heading: "1. Verified Payment Secured Before Kickoff",
    body: "By accepting /work-start, you confirm the agreed payment is already marked Payment Secured in WeColax. Funds remain locked until you submit deliverables via /submit and the Business approves (or a dispute decision releases payout).",
  },
  {
    heading: "2. Delivery Commitment & Anti-Cheat Rule",
    body: "You commit to delivering original work matching the exact deliverables, quality specifications, and agreed deadline. Ghosting after /work-start, submitting stolen/watermarked third-party assets as final, or revoking access after approval constitutes breach and triggers refund to the Business and account enforcement using stored audit & identity records.",
  },
  {
    heading: "3. Good-Faith Revisions & Deadline Protection",
    body: "You agree to fulfill up to the agreed number of revision rounds based on the original brief. Each requested revision automatically extends the delivery deadline by at least 48 hours from the request timestamp.",
  },
  {
    heading: "4. Protection Against Unfair Rejection or Ghosting",
    body: "Every submission creates an immutable delivery record and tracks when the Business opens your 48-hour review viewer. If the Business stays silent past the 5-day review window or unfairly rejects brief-compliant work after exhausting revisions, you may open /dispute for Admin audit of the full chat and submitted work.",
  },
  {
    heading: "5. 48-Hour Post-Approval Link Availability & On-Platform Rule",
    body: "Original external links unlocked at approval must remain accessible for Business download. Taking work or payments off-platform voids all WeColax Payment Secured and dispute protections.",
  },
];

export function hashTermsDocument(
  role: "business" | "creator",
  version: string,
  clauses: TermsClause[]
): string {
  const canonical = JSON.stringify({ role, version, clauses });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export const BRAND_TERMS_DOC: TermsDocument = {
  version: TERMS_VERSION,
  role: "business",
  title: "Business Project Agreement & Protection Terms",
  subtitle:
    "Review and accept these binding platform terms before locking the agreement and funding Payment Secured.",
  clauses: BRAND_CLAUSES,
  hash: hashTermsDocument("business", TERMS_VERSION, BRAND_CLAUSES),
};

export const CREATOR_TERMS_DOC: TermsDocument = {
  version: TERMS_VERSION,
  role: "creator",
  title: "Creator Kickoff Agreement & Delivery Terms",
  subtitle:
    "Payment is secured. Review and accept your delivery, deadline, and revision commitments to start work.",
  clauses: CREATOR_CLAUSES,
  hash: hashTermsDocument("creator", TERMS_VERSION, CREATOR_CLAUSES),
};

export function computeApprovalProofHash(input: {
  projectId: string;
  deliverableId: string;
  version: number;
  businessId: string;
  approvedAtIso: string;
}): string {
  const canonical = [
    input.projectId,
    input.deliverableId,
    String(input.version),
    input.businessId,
    input.approvedAtIso,
  ].join("|");
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function formatInrFromPaise(amountPaise: number): string {
  const rupees = amountPaise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
  }).format(rupees);
}
