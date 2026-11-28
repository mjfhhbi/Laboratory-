/**
 * Food Science AI - Central Evidence & Source Hub
 * Part 30 of 30 - Complete System Integration
 * 
 * Central communication structure:
 * User ↓ Chat / Laboratory / Research / Product ↓ Intent ↓ Knowledge Base ↓ Sources / Standards ↓ RAG ↓ AI ↓ Validation ↓ Answer / Calculation / Recommendation ↓ Source + Confidence
 * 
 * Universal 3-tier credibility standard:
 * - VERIFIED: اطلاعات مستقیماً توسط Source معتبر پشتیبانی می‌شود.
 * - SUPPORTED: اطلاعات از منابع موجود پشتیبانی می‌شود اما نیاز به بررسی بیشتر دارد.
 * - UNVERIFIED: منبع کافی وجود ندارد و نباید به‌عنوان حقیقت قطعی نمایش داده شود.
 * 
 * Strict Golden Rule:
 * AI هرگز نباید برای پر کردن جای خالی، شماره استاندارد، فرمول، عدد، دما، زمان، غلظت، حد پذیرش، Citation، DOI یا نتیجه آزمایش را جعل کند.
 */

import {
  UnifiedEvidenceTier,
  UnifiedEvidenceReport,
  CentralEvidenceEvaluationRequest,
  UnifiedCitation,
  NumericalClaimItem,
  AntiHallucinationAudit
} from './types';
import { getAllIranianStandards } from '../storage/iranianStandardsStorage';
import { getAllUnifiedSources } from '../storage/scientificSourcesStorage';
import { getAllKnowledgeRecords } from '../storage/knowledgeBase';

/**
 * Returns UI metadata for the 3 universal tiers
 */
export function getEvidenceTierMeta(tier: UnifiedEvidenceTier) {
  switch (tier) {
    case 'VERIFIED':
      return {
        tier: 'VERIFIED' as const,
        labelFa: 'تأییدشده رسمی و مستند (VERIFIED)',
        shortLabelFa: 'VERIFIED',
        descriptionFa: 'اطلاعات مستقیماً توسط Source معتبر (استاندارد ملی، ایزو، AOAC، کدکس یا مرجع رسمی) پشتیبانی می‌شود.',
        badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 dark:border-emerald-500/40',
        bgSubtle: 'bg-emerald-50 dark:bg-emerald-950/30',
        borderClass: 'border-emerald-300 dark:border-emerald-800',
        textClass: 'text-emerald-700 dark:text-emerald-300',
        iconName: 'CheckCircle2'
      };
    case 'SUPPORTED':
      return {
        tier: 'SUPPORTED' as const,
        labelFa: 'پشتیبانی‌شده با منابع موجود (SUPPORTED)',
        shortLabelFa: 'SUPPORTED',
        descriptionFa: 'اطلاعات از منابع و متون موجود پشتیبانی می‌شود اما نیاز به بررسی بیشتر و تطبیق شرایط دارد.',
        badgeClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30 dark:border-amber-500/40',
        bgSubtle: 'bg-amber-50 dark:bg-amber-950/30',
        borderClass: 'border-amber-300 dark:border-amber-800',
        textClass: 'text-amber-700 dark:text-amber-300',
        iconName: 'HelpCircle'
      };
    case 'UNVERIFIED':
    default:
      return {
        tier: 'UNVERIFIED' as const,
        labelFa: 'فاقد منبع قطعی (UNVERIFIED)',
        shortLabelFa: 'UNVERIFIED',
        descriptionFa: 'منبع کافی وجود ندارد و این اطلاعات نباید به‌عنوان حقیقت قطعی نمایش داده شود.',
        badgeClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30 dark:border-rose-500/40',
        bgSubtle: 'bg-rose-50 dark:bg-rose-950/30',
        borderClass: 'border-rose-300 dark:border-rose-800',
        textClass: 'text-rose-700 dark:text-rose-300',
        iconName: 'AlertTriangle'
      };
  }
}

/**
 * Normalizes text for robust matching
 */
function normalizePersianText(input: string): string {
  if (!input) return '';
  return input
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[ي]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase()
    .trim();
}

/**
 * Golden Rule Verification Engine
 * Strictly detects fabricated numbers, standards, or claims
 */
export function auditAntiHallucination(
  text: string,
  verifiedStandardNumbers: string[]
): AntiHallucinationAudit {
  const forgedEntities: string[] = [];
  const unsupportedClaims: string[] = [];

  const normalized = normalizePersianText(text);

  // 1. Detect standard numbers cited in text (INSO, ISIRI, ISO, AOAC, ASTM, Codex, IDF, AOCS)
  const stdRegex = /(?:(inso|isiri|استاندارد\s*ملی|iso|aoac|astm|codex|idf|aocs)\s*[-:]?\s*(\d+(?:\.\d+)?))/gi;
  let match: RegExpExecArray | null;

  const foundStandards: Array<{ org: string; num: string }> = [];
  while ((match = stdRegex.exec(text)) !== null) {
    if (match[1] && match[2]) {
      foundStandards.push({ org: match[1].toUpperCase(), num: match[2] });
    }
  }

  // Compare found standard numbers against known verified standard numbers
  const verifiedNormalized = verifiedStandardNumbers.map((s) => normalizePersianText(s));

  for (const found of foundStandards) {
    const cleanDigits = found.num.replace(/\D/g, '');
    const numInt = parseInt(cleanDigits, 10);
    if (numInt > 90000 || numInt === 0) {
      forgedEntities.push(`شماره استاندارد نامعتبر یا جعلی احتمالی: ${found.org} ${found.num}`);
    } else if (
      verifiedNormalized.length > 0 &&
      !verifiedNormalized.some((v) => v.includes(found.num.toLowerCase()) || v.replace(/\D/g, '') === cleanDigits)
    ) {
      unsupportedClaims.push(`شماره استاندارد ${found.org} ${found.num} در بانک استانداردهای محلی تأیید نشده است.`);
    }
  }

  // 2. Check for fake DOIs (e.g. 10.xxxx/fake)
  const doiRegex = /\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+\b/gi;
  const foundDois = text.match(doiRegex) || [];
  for (const doi of foundDois) {
    if (doi.toLowerCase().includes('example') || doi.toLowerCase().includes('fake') || doi.toLowerCase().includes('test')) {
      forgedEntities.push(`شناسه دیجیتال جعلی (DOI): ${doi}`);
    }
  }

  // 3. Check for absolute dogma without citation (e.g., "حتما باید")
  if (normalized.includes('حتما باید') && !normalized.includes('منبع') && !normalized.includes('استاندارد')) {
    unsupportedClaims.push('توصیه قاطعانه بدون ذکر مشخصات منبع رسمی یا استاندارد');
  }

  const passed = forgedEntities.length === 0;
  const goldenRuleCompliant = passed && unsupportedClaims.length === 0;

  let auditMessageFa = 'کلیه مشخصات استناد با پایگاه مراجع رسمی انطباق دارد.';
  if (!passed) {
    auditMessageFa = `نقض قانون طلایی: ${forgedEntities.join(' | ')}`;
  } else if (!goldenRuleCompliant) {
    auditMessageFa = `نیازمند اعتبارسنجی منبع: ${unsupportedClaims.join(' | ')}`;
  }

  return {
    passed,
    goldenRuleCompliant,
    forgedEntitiesDetected: forgedEntities,
    unsupportedClaimsDetected: unsupportedClaims,
    auditMessageFa
  };
}

/**
 * Universal Evidence Evaluator for ALL Food Science AI Modules
 */
export async function evaluateModuleEvidence(
  req: CentralEvidenceEvaluationRequest
): Promise<UnifiedEvidenceReport> {
  const timestamp = new Date().toISOString();
  const queryNormalized = normalizePersianText(req.queryOrTopic);
  const textNormalized = normalizePersianText(req.textPayload || req.queryOrTopic);

  // 1. Fetch Verified Sources from Repositories
  const [iranianStandards, unifiedSources, knowledgeRecords] = await Promise.all([
    getAllIranianStandards().catch(() => []),
    getAllUnifiedSources().catch(() => []),
    getAllKnowledgeRecords().catch(() => [])
  ]);

  const verifiedStandardNumbers = [
    ...iranianStandards.map((s) => s.standardNumber),
    ...unifiedSources.map((s) => s.standardNumber || '').filter(Boolean)
  ];
  const matchedCitations: UnifiedCitation[] = [];

  let evidencePoints = 0;
  const verifiedClaims: string[] = [];
  const supportedCaveats: string[] = [];
  const unverifiedWarnings: string[] = [];

  // A. Check Direct Standard Match
  if (req.targetStandardNumber) {
    const targetClean = normalizePersianText(req.targetStandardNumber);
    const standardMatch = iranianStandards.find(
      (s) => normalizePersianText(s.standardNumber).includes(targetClean) || targetClean.includes(normalizePersianText(s.standardNumber))
    );

    if (standardMatch) {
      const isObsoleteOrReview =
        standardMatch.status === 'obsolete' ||
        standardMatch.status === 'superseded' ||
        standardMatch.status === 'needs_review';

      if (isObsoleteOrReview) {
        evidencePoints += 15;
        supportedCaveats.push(
          `استاندارد ملی ${standardMatch.standardNumber} دارای وضعیت «${standardMatch.status}» است و نیازمند بازبینی نسخه جایگزین می‌باشد.`
        );
      } else {
        evidencePoints += 45;
        verifiedClaims.push(`استاندارد ملی رسمی ${standardMatch.standardNumber} در پایگاه داده اعتبارسنجی شد.`);
      }

      matchedCitations.push({
        id: standardMatch.id,
        title: standardMatch.titleFa,
        standardNumber: standardMatch.standardNumber,
        sourceType: 'inso_standard',
        authorOrOrg: 'سازمان ملی استاندارد ایران (INSO)',
        year: standardMatch.yearApproved,
        confidenceGrade: isObsoleteOrReview ? 'partially_supported' : 'verified',
        directEvidenceSnippet: `استاندارد ملی شماره ${standardMatch.standardNumber}: ${standardMatch.titleFa} (وضعیت: ${standardMatch.status})`,
        isOcr: false,
        isOcrVerified: !isObsoleteOrReview
      });
    }
  }

  // B. Search In Unified Sources (ISO, AOAC, Codex, Books, Papers)
  for (const src of unifiedSources) {
    const titleNorm = normalizePersianText(`${src.title} ${src.englishTitle || ''}`);
    const stdNumNorm = normalizePersianText(src.standardNumber || '');
    const titleTokens = titleNorm.split(/\s+/).filter((w) => w.length > 3);
    const matchingTokens = titleTokens.filter((w) => queryNormalized.includes(w) || textNormalized.includes(w));

    const isMatch =
      (stdNumNorm.length >= 3 && (queryNormalized.includes(stdNumNorm) || textNormalized.includes(stdNumNorm))) ||
      matchingTokens.length >= 2;

    if (isMatch && !matchedCitations.some((c) => c.id === src.id)) {
      const isStatusProblem =
        src.standardStatus === 'Withdrawn' ||
        src.standardStatus === 'Superseded' ||
        src.standardStatus === 'Unverified' ||
        src.standardStatus === 'Under Review';

      const effectiveConfidence = isStatusProblem && src.confidenceLevel === 'verified'
        ? 'partially_supported'
        : src.confidenceLevel;

      matchedCitations.push({
        id: src.id,
        title: src.title,
        standardNumber: src.standardNumber,
        sourceType: src.sourceType,
        authorOrOrg: src.authorOrOrganization,
        year: src.year,
        doiOrUrl: src.doi || src.url,
        confidenceGrade: effectiveConfidence,
        directEvidenceSnippet: src.notes || src.scopeFa || src.title,
        isOcr: Boolean(src.hasOcrExtracted),
        isOcrVerified: src.isOcrVerified
      });

      if (src.standardStatus === 'Withdrawn' || src.standardStatus === 'Superseded') {
        supportedCaveats.push(
          `مرجع ${src.standardNumber || src.title} در وضعیت ${src.standardStatus} قرار دارد${src.replacedByStandard ? ` (جایگزین: ${src.replacedByStandard})` : ''}.`
        );
        evidencePoints += 10;
      } else if (src.standardStatus === 'Unverified' || src.confidenceLevel === 'unverified') {
        supportedCaveats.push(`مرجع ${src.standardNumber || src.title} فاقد تأیید نهایی روی متن/بند اصلی است (Unverified).`);
        evidencePoints += 5;
      } else if (['inso_standard', 'iso_standard', 'aoac_method', 'codex_standard', 'official_regulatory'].includes(src.sourceType)) {
        evidencePoints += 30;
      } else {
        evidencePoints += 15;
      }
    }
  }

  // C. Search In Knowledge Records
  for (const rec of knowledgeRecords) {
    const titleNorm = normalizePersianText(rec.title);
    if (titleNorm.length > 5 && (queryNormalized.includes(titleNorm) || textNormalized.includes(titleNorm))) {
      const recConfidence = rec.verificationStatus === 'unverified_pending_review' ? 5 : 15;
      evidencePoints += recConfidence;
      if (rec.verificationStatus === 'unverified_pending_review') {
        supportedCaveats.push(`رکورد دانش «${rec.title}» در وضعیت نیازمند بازبینی انسانی است.`);
      } else {
        verifiedClaims.push(`مفهوم علمی ثبت‌شده: «${rec.title}» (${rec.category})`);
      }
      break;
    }
  }

  // D. Numerical Claim Audit (Never mark compliant without matching numerical limits & compatible unit)
  const numericalClaimsAudit: NumericalClaimItem[] = [];
  if (req.numericalData && req.numericalData.length > 0) {
    const matchingLimits = iranianStandards.flatMap((std) =>
      (std.linkedTests || []).map((lt) => ({ stdNum: std.standardNumber, test: lt }))
    );

    for (const num of req.numericalData) {
      const nameNorm = normalizePersianText(num.name);
      const unitNorm = normalizePersianText(num.unit);
      const foundTestLimit = matchingLimits.find(
        ({ test }) =>
          normalizePersianText(test.testNameFa).includes(nameNorm) ||
          nameNorm.includes(normalizePersianText(test.testNameFa))
      );

      let isCompliantWithSource = false;
      let standardLimitDesc = 'حد مجاز عددی منطبق در منابع محلی تأیید نشد — نیازمند بررسی کارشناس و متن استاندارد';

      if (foundTestLimit && foundTestLimit.test.acceptableLimit) {
        standardLimitDesc = `${foundTestLimit.test.acceptableLimit} (${foundTestLimit.stdNum})`;
        const limitUnitNorm = normalizePersianText(foundTestLimit.test.unit || '');
        const maxMatch = foundTestLimit.test.acceptableLimit.match(/حداکثر\s*([\d.]+)/);
        const minMatch = foundTestLimit.test.acceptableLimit.match(/حداقل\s*([\d.]+)/);
        const parsedNum = typeof num.value === 'number' ? num.value : parseFloat(String(num.value));
        if (!limitUnitNorm || !unitNorm || limitUnitNorm === unitNorm || limitUnitNorm.includes(unitNorm) || unitNorm.includes(limitUnitNorm)) {
          if (!isNaN(parsedNum) && isFinite(parsedNum)) {
            if (maxMatch) {
              isCompliantWithSource = parsedNum <= parseFloat(maxMatch[1]);
            } else if (minMatch) {
              isCompliantWithSource = parsedNum >= parseFloat(minMatch[1]);
            }
          }
        } else {
          standardLimitDesc += ` [عدم تطابق واحد: ${num.unit} ≠ ${foundTestLimit.test.unit}]`;
        }
      }

      numericalClaimsAudit.push({
        parameterName: num.name,
        claimedValue: num.value,
        unit: num.unit,
        isCompliantWithSource,
        standardLimit: standardLimitDesc
      });
    }
  }

  // E. Anti-Hallucination Audit (Golden Rule Enforcement)
  const antiHallucinationAudit = auditAntiHallucination(
    `${req.queryOrTopic} ${req.textPayload || ''}`,
    verifiedStandardNumbers
  );

  if (!antiHallucinationAudit.passed) {
    evidencePoints = 0; // Immediate disqualification to UNVERIFIED if forged entity found
    unverifiedWarnings.push(...antiHallucinationAudit.forgedEntitiesDetected);
  } else if (!antiHallucinationAudit.goldenRuleCompliant) {
    evidencePoints = Math.min(evidencePoints, 45); // Cap to SUPPORTED if unbacked claims exist
    supportedCaveats.push(...antiHallucinationAudit.unsupportedClaimsDetected);
  }

  // F. Calculate Final Tier (Strictly reserve VERIFIED for verified, non-obsolete, unflagged citations)
  const hasCurrentVerifiedCitation = matchedCitations.some((c) => c.confidenceGrade === 'verified');
  const hasBlockingCaveat = supportedCaveats.some(
    (c) => c.includes('Unverified') || c.includes('Withdrawn') || c.includes('Superseded') || c.includes('منسوخ')
  );
  const hasFailedNumericalAudit = numericalClaimsAudit.some((n) => !n.isCompliantWithSource);

  let finalScore = Math.min(100, Math.max(0, evidencePoints));
  let tier: UnifiedEvidenceTier = 'UNVERIFIED';

  if (
    finalScore >= 65 &&
    hasCurrentVerifiedCitation &&
    !hasBlockingCaveat &&
    !hasFailedNumericalAudit &&
    unverifiedWarnings.length === 0
  ) {
    tier = 'VERIFIED';
  } else if (finalScore >= 35 && matchedCitations.length > 0) {
    tier = 'SUPPORTED';
  } else {
    tier = 'UNVERIFIED';
  }

  // G. Synthesize Explanations & Next Steps
  const meta = getEvidenceTierMeta(tier);

  let recommendedActionFa = '';
  if (tier === 'VERIFIED') {
    recommendedActionFa = 'اطلاعات با استناد کامل به مراجع رسمی و استانداردهای مصوب قابل استفاده در گزارش‌ها و تصمیم‌گیری‌های صنعتی است.';
  } else if (tier === 'SUPPORTED') {
    recommendedActionFa = 'استفاده به عنوان راهنمای مهندسی اولیه مجاز است؛ پیش از تولید انبوه یا آزمون نهایی، انطباق با استاندارد ملی اختصاصی و متن کامل منبع را کنترل فرمایید.';
  } else {
    recommendedActionFa = 'کمبود منبع رسمی: این داده‌ها نباید به عنوان حقیقت قطعی یا استاندارد قانونی ملاک عمل قرار گیرند. لطفاً استاندارد مربوطه را بارگذاری نمایید.';
  }

  return {
    tier,
    tierLabelFa: meta.labelFa,
    tierDescriptionFa: meta.descriptionFa,
    credibilityScore: finalScore,
    module: req.module,
    queryOrContext: req.queryOrTopic,
    citations: matchedCitations,
    numericalClaimsAudit,
    verifiedClaims,
    supportedCaveats,
    unverifiedWarnings,
    antiHallucinationAudit,
    recommendedActionFa,
    timestamp
  };
}
