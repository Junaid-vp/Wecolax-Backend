export interface ProfileCompletionResult {
  completionPercentage: number;
  missingFields: string[];
}

function computeCompletion(
  checks: Array<{ label: string; filled: boolean }>
): ProfileCompletionResult {
  const missingFields = checks.filter((c) => !c.filled).map((c) => c.label);
  const completedCount = checks.length - missingFields.length;
  const completionPercentage = Math.round((completedCount / checks.length) * 100);
  return { completionPercentage, missingFields };
}

function hasText(value: string | null | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}

export function getBusinessProfileCompletion(business: {
  businessName: string;
  logoUrl: string | null;
  tagline: string | null;
  about: string | null;
  businessType: string | null;
  category: string[];
  city: string;
  contentNeeded: string[];
  monthlyBudget: string | null;
  contactName: string | null;
}): ProfileCompletionResult {
  return computeCompletion([
    { label: "Business logo", filled: hasText(business.logoUrl) },
    { label: "Business name", filled: hasText(business.businessName) },
    { label: "Tagline", filled: hasText(business.tagline) },
    { label: "About business", filled: hasText(business.about) },
    { label: "Business type", filled: hasText(business.businessType) },
    { label: "Industry category", filled: business.category.length > 0 },
    { label: "Location", filled: hasText(business.city) },
    { label: "Services needed", filled: business.contentNeeded.length > 0 },
    { label: "Typical budget", filled: hasText(business.monthlyBudget) },
    { label: "Contact person", filled: hasText(business.contactName) },
  ]);
}

export function getCreatorProfileCompletion(
  creator: {
    fullName: string;
    profilePhotoUrl: string | null;
    headline: string | null;
    about: string | null;
    createsContent: string[];
    skills: string[];
    experienceLevel: string | null;
    startingPrice: string;
    city: string;
  },
  portfolioCount: number
): ProfileCompletionResult {
  return computeCompletion([
    { label: "Profile photo", filled: hasText(creator.profilePhotoUrl) },
    { label: "Full name", filled: hasText(creator.fullName) },
    { label: "Professional headline", filled: hasText(creator.headline) },
    { label: "About / bio", filled: hasText(creator.about) },
    { label: "Categories", filled: creator.createsContent.length > 0 },
    { label: "Skills", filled: creator.skills.length > 0 },
    { label: "Experience level", filled: hasText(creator.experienceLevel) },
    { label: "Starting price", filled: hasText(creator.startingPrice) },
    { label: "Location", filled: hasText(creator.city) },
    { label: "At least 1 portfolio project", filled: portfolioCount > 0 },
  ]);
}
