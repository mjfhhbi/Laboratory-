/**
 * Food Science AI - Evidence Validation & Integrity Engine
 * Part 23 of 30 - Strict Grounding & Evidence Sufficiency Assessment
 * 
 * Rules:
 * AI must NOT assume a text is definitive truth simply because it exists in the Knowledge Base.
 * If evidence is insufficient:
 * 1. Announce lack of definitive source (اعلام کمبود منبع)
 * 2. Request additional information from user (درخواست اطلاعات بیشتر)
 * 3. Or provide a generalized answer clearly flagged as Unverified (ارائه پاسخ عمومی با برچسب Unverified)
 */

import { RagEvidenceValidationResult, RagRankedChunk, RagIntentResult, RagConfig } from './types';
import { normalizePersianText } from './intentDetector';

export function validateRagEvidence(
  userQuery: string,
  intent: RagIntentResult,
  chunks: RagRankedChunk[],
  config: RagConfig
): RagEvidenceValidationResult {
  const missingFactors: string[] = [];
  const versionAlerts: RagEvidenceValidationResult['versionAlerts'] = [];

  if (chunks.length === 0) {
    return {
      score: 0,
      level: 'insufficient',
      tier: 'UNVERIFIED',
      strategy: 'unverified_warning',
      missingFactors: [
        'هیچ سند مرتبطی در پایگاه دانش و مخزن PDF یافت نشد.',
        'عدم وجود استاندارد ملی یا بین‌المللی متصل به پرسش.',
        'عدم ثبت روش آزمون یا مشخصات محصول در پایگاه داده.'
      ],
      hasAuthoritativeStandard: false,
      hasNumericalLimits: false,
      hasExactTestMethod: false,
      hasHumanVerifiedSource: false,
      rationaleFa: 'عدم تطابق شواهد: هیچ قطعه مستندی در پایگاه دانش محلی یافت نشد.',
      warningNoticeFa: 'کمبود منبع قطعی: برای این پرسش، هیچ استاندارد ملی یا مرجع مستندی در سامانه یافت نشد. پاسخ ارائه‌شده صرفاً بر پایه اصول عمومی صنایع غذایی بوده و دارای برچسب [UNVERIFIED] است.',
      versionAlerts: []
    };
  }

  let evidencePoints = 0;

  const isOutdatedOrUnverifiedStatus = (status?: string) =>
    status === 'Withdrawn' || status === 'Superseded' || status === 'Unverified' || status === 'Under Review';

  // 1. Authoritative Standard Check (+35 pts) - Must NOT be Withdrawn/Superseded/Unverified/Under Review
  const authoritativeChunk = chunks.find(
    (c) =>
      ['inso_standard', 'iso_standard', 'aoac_method', 'codex_standard', 'official_regulatory'].includes(c.sourceType) &&
      c.sourceConfidence !== 'unverified' &&
      !isOutdatedOrUnverifiedStatus(c.standardStatus) &&
      c.finalRankScore > 0.25
  );

  const hasAuthoritativeStandard = Boolean(authoritativeChunk);
  if (hasAuthoritativeStandard) {
    evidencePoints += 35;
  } else {
    missingFactors.push('عدم وجود استاندارد ملی رسمی (INSO) یا مرجع بین‌المللی جاری و تأییدشده برای این فرآورده در اسناد');
  }

  // 2. Exact Numerical Limits & Specifications Check (+25 pts)
  // Require real numeric quantities paired with units/bounds (never count bare words without numbers)
  const combinedText = chunks.map((c) => c.text).join(' ');
  const hasNumbersOrLimits =
    /[\d٠-٩]+(?:\.[\d٠-٩]+)?\s*(?:درصد|%|میلی‌گرم|میلی گرم|گرم|g|mg|kg|ppm|ppb|cfu|°d|دورنیک|ph|دقیقه|ثانیه|درجه|سلسیوس|°c|°brix)/i.test(
      combinedText
    );

  if (hasNumbersOrLimits) {
    evidencePoints += 25;
  } else if (intent.type === 'standard_compliance' || intent.type === 'formulation_calculation') {
    missingFactors.push('عدم یافتن حدود عددی مشخص (عدد + واحد سنجش) در شواهد بازیابی‌شده');
  }

  // 3. Test Method / Protocol Verification (+20 pts)
  const hasTestMethod =
    combinedText.includes('روش آزمون') ||
    combinedText.includes('معرف') ||
    combinedText.includes('تیتراسیون') ||
    combinedText.includes('دستور کار') ||
    combinedText.includes('نمونه‌برداری') ||
    combinedText.includes('انکوباسیون');

  if (hasTestMethod) {
    evidencePoints += 20;
  } else if (intent.type === 'test_method') {
    missingFactors.push('پروتکل دقیق اجرایی یا شرح گام‌به‌گام روش آزمون در قطعات مستند یافت نشد');
  }

  // 4. Verification & Human Review Quality Check (+20 pts)
  // Outdated (Withdrawn / Superseded) or Unverified / Under Review standards CANNOT count as verified current evidence.
  const hasHumanVerified = chunks.some(
    (c) =>
      c.sourceConfidence === 'verified' &&
      (!c.isOcr || c.isVerified) &&
      !isOutdatedOrUnverifiedStatus(c.standardStatus)
  );
  const hasSourceBacked = chunks.some(
    (c) =>
      (c.sourceConfidence === 'verified' || c.sourceConfidence === 'source_backed') &&
      (!c.isOcr || c.isVerified) &&
      c.standardStatus !== 'Withdrawn'
  );

  if (hasHumanVerified) {
    evidencePoints += 20;
  } else if (hasSourceBacked) {
    evidencePoints += 12;
    missingFactors.push('منابع بازیابی‌شده در سطح Source-backed هستند یا تأییدیه رسمی استاندارد جاری (Current & Verified) ندارند');
  } else {
    missingFactors.push('اطلاعات منحصراً از متن OCR، منابع تاییدنشده (Unverified) یا استانداردهای منسوخ/جایگزین‌شده تشکیل شده است');
  }

  // 5. Version Awareness & Deprecated/Unverified Alert Check
  for (const chunk of chunks) {
    const outdatedStatus = isOutdatedOrUnverifiedStatus(chunk.standardStatus);
    if (chunk.versionNotice || outdatedStatus) {
      const replacementHint = chunk.replacedByStandard
        ? ` — جایگزین جاری: ${chunk.replacedByStandard}`
        : '';
      versionAlerts.push({
        standardNumber: chunk.standardNumber || 'نامشخص',
        status: chunk.standardStatus || 'نیازمند بررسی / جایگزین‌یافته',
        warningFa:
          chunk.versionNotice ||
          `وضعیت این مدرک «${chunk.standardStatus}» است${replacementHint}. استفاده به‌عنوان مبنای رسمی تاییدشده مجاز نیست.`
      });
      evidencePoints = Math.max(
        0,
        evidencePoints - (chunk.standardStatus === 'Withdrawn' ? 35 : 20)
      );
    }
    if (chunk.sourceConfidence === 'unverified' || chunk.standardStatus === 'Unverified') {
      missingFactors.push(`قطعه «${chunk.sourceTitle}» در وضعیت تاییدنشده (Unverified) است`);
    }
    if (chunk.evidenceLimitations) {
      missingFactors.push(chunk.evidenceLimitations);
    }
  }

  // 6. Intent-Specific Threshold Evaluation
  const finalScore = Math.min(100, Math.max(0, evidencePoints));
  const hasBlockingVersionAlert = versionAlerts.length > 0;
  const allUnverifiedOrWithdrawn = chunks.every(
    (c) =>
      c.sourceConfidence === 'unverified' ||
      c.standardStatus === 'Withdrawn' ||
      c.standardStatus === 'Unverified'
  );

  // Determine Level & Strategy
  let level: RagEvidenceValidationResult['level'] = 'insufficient';
  let tier: RagEvidenceValidationResult['tier'] = 'UNVERIFIED';
  let strategy: RagEvidenceValidationResult['strategy'] = 'unverified_warning';
  let rationaleFa = '';
  let warningNoticeFa: string | undefined;

  if (
    finalScore >= 65 &&
    hasAuthoritativeStandard &&
    hasHumanVerified &&
    !hasBlockingVersionAlert &&
    !allUnverifiedOrWithdrawn
  ) {
    level = 'sufficient';
    tier = 'VERIFIED';
    strategy = 'grounded_verified';
    rationaleFa = `شواهد کافی و موثق: استاندارد رسمی جاری ${authoritativeChunk?.standardNumber || authoritativeChunk?.sourceTitle}${authoritativeChunk?.editionOrVersion ? ` (${authoritativeChunk.editionOrVersion})` : ''} به همراه حدود و روش آزمون معتبر یافت شد.`;
  } else if (finalScore >= (config.minEvidenceScore || 35) && !allUnverifiedOrWithdrawn) {
    level = 'partial';
    tier = 'SUPPORTED';
    strategy = 'cautious_partial';
    rationaleFa = 'شواهد علمی جزئی: بخشی از مفاهیم در پایگاه دانش موجود است، اما استاندارد رسمی جاری/تأییدشده یا کلیه پارامترهای عددی/محدودیت‌های ماتریس پوشش داده نشده‌اند. تایید قطعی امکان‌پذیر نیست.';
    warningNoticeFa = `عدم امکان تایید قطعی (شواهد جزئی): ${missingFactors.slice(0, 3).join('؛ ')}. لطفاً متن کامل استاندارد رسمی جاری یا مشخصات ماتریس نمونه را بررسی نمایید.`;
  } else {
    level = 'insufficient';
    tier = 'UNVERIFIED';
    strategy = 'unverified_warning';
    rationaleFa = 'شواهد کافی یا استاندارد جاری و تاییدشده در پایگاه دانش وجود ندارد؛ پاسخ قطعی و تایید آزمایشگاهی صادر نمی‌شود.';
    warningNoticeFa = 'اعلام کمبود/نامعتبر بودن منبع رسمی: مدارک موجود در پایگاه دانش برای تایید قطعی آزمایشگاهی کافی نیست (یا منسوخ/تاییدنشده است). استناد قطعی متوقف شد و موارد زیر صرفاً جهت راهنمایی کلی با برچسب Unverified ارائه می‌شود.';
  }

  return {
    score: finalScore,
    level,
    tier,
    strategy,
    missingFactors,
    hasAuthoritativeStandard,
    hasNumericalLimits: hasNumbersOrLimits,
    hasExactTestMethod: hasTestMethod,
    hasHumanVerifiedSource: hasHumanVerified,
    rationaleFa,
    warningNoticeFa,
    versionAlerts
  };
}
