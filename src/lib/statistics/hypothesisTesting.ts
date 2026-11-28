/**
 * Food Science AI - Hypothesis Testing, ANOVA & Post-Hoc Engine
 * One-Way ANOVA, Kruskal-Wallis non-parametric test,
 * Post-Hoc Tests (Tukey's HSD, Duncan's MRT, Fisher's LSD) with scientific letter grouping (a, b, ab, c).
 */

import { 
  StatisticalDataset, 
  AnovaAnalysisResult, 
  AnovaSourceRow, 
  PostHocResult, 
  PairwiseComparison,
  TreatmentGroup 
} from '../../types/statistics';
import { calculateDescriptiveStats } from './descriptiveStats';
import {
  fDistributionPValue,
  chiSquarePValue,
  studentizedRangeCriticalQ,
  studentizedRangePValue,
  criticalT,
  studentTPValue
} from './distributions';

export function calculateOneWayAnova(
  dataset: StatisticalDataset,
  postHocMethod: 'tukey_hsd' | 'duncan' | 'lsd' = 'tukey_hsd'
): AnovaAnalysisResult {
  const groups = dataset.groups;
  const k = groups.length; // Number of treatments

  // Extract valid numerical observations per group
  interface GroupValidData {
    group: TreatmentGroup;
    values: number[];
    n: number;
    sum: number;
    mean: number;
  }

  const groupData: GroupValidData[] = [];
  let grandTotalN = 0;
  let grandSum = 0;
  let sumOfAllSquares = 0;

  groups.forEach((g) => {
    const validVals = g.replicates
      .filter((r) => r.rawValue !== null && !isNaN(r.rawValue) && !r.isExcluded)
      .map((r) => r.rawValue as number);

    if (validVals.length > 0) {
      const n = validVals.length;
      const sum = validVals.reduce((acc, v) => acc + v, 0);
      const mean = sum / n;

      groupData.push({
        group: g,
        values: validVals,
        n,
        sum,
        mean
      });

      grandTotalN += n;
      grandSum += sum;
      validVals.forEach((v) => {
        sumOfAllSquares += v * v;
      });
    }
  });

  const validGroupCount = groupData.length;

  if (validGroupCount < 2 || grandTotalN <= validGroupCount) {
    // Insufficient data for ANOVA
    return {
      designType: dataset.designType,
      table: [],
      totalSS: 0,
      totalDf: 0,
      fValue: 0,
      pValue: 1.0,
      isSignificant: false,
      etaSquared: 0,
      omegaSquared: 0,
      postHoc: {
        method: postHocMethod,
        methodNameFa: 'آزمون توکی (Tukey HSD)',
        alpha: dataset.alphaLevel,
        isEligible: false,
        ineligibleReasonFa: 'حداقل دو گروه دارای داده‌های معتبر و درجات آزادی خطای مثبت الزامی است.',
        groupLetters: {},
        comparisons: []
      }
    };
  }

  const grandMean = grandSum / grandTotalN;

  // 1. Total Sum of Squares: SS_Total = sum(y_ij^2) - (GrandSum^2 / N)
  const correctionFactor = (grandSum * grandSum) / grandTotalN;
  const ssTotal = Math.max(0, sumOfAllSquares - correctionFactor);
  const dfTotal = grandTotalN - 1;

  // 2. Treatment (Between) Sum of Squares: SS_Treatment = sum(T_i^2 / n_i) - CF
  let ssBetweenRaw = 0;
  groupData.forEach((gd) => {
    ssBetweenRaw += (gd.sum * gd.sum) / gd.n;
  });
  const ssBetween = Math.max(0, ssBetweenRaw - correctionFactor);
  const dfBetween = validGroupCount - 1;

  // 3. Error (Within) Sum of Squares: SS_Error = SS_Total - SS_Treatment
  const ssError = Math.max(0, ssTotal - ssBetween);
  const dfError = grandTotalN - validGroupCount;

  // 4. Mean Squares
  const msBetween = dfBetween > 0 ? ssBetween / dfBetween : 0;
  const msError = dfError > 0 ? ssError / dfError : 0;

  // 5. F-statistic & p-value
  const fValue = msError > 0 ? msBetween / msError : 0;
  const pValue = dfBetween > 0 && dfError > 0 ? fDistributionPValue(fValue, dfBetween, dfError) : 1.0;
  const isSignificant = pValue < dataset.alphaLevel;

  // 6. Effect Size (Eta-squared & Omega-squared)
  const etaSquared = ssTotal > 0 ? ssBetween / ssTotal : 0;
  const omegaSquared = ssTotal + msError > 0 
    ? Math.max(0, (ssBetween - dfBetween * msError) / (ssTotal + msError)) 
    : 0;

  // Construct ANOVA Table
  const table: AnovaSourceRow[] = [
    {
      sourceFa: 'تیمارها (بین گروه‌ها)',
      sourceEn: 'Treatments (Between Groups)',
      ss: Number(ssBetween.toFixed(4)),
      df: dfBetween,
      ms: Number(msBetween.toFixed(4)),
      f: Number(fValue.toFixed(4)),
      pValue: Number(pValue.toFixed(4)),
      significant: isSignificant
    },
    {
      sourceFa: 'خطای تجربی (درون گروه‌ها)',
      sourceEn: 'Experimental Error (Within Groups)',
      ss: Number(ssError.toFixed(4)),
      df: dfError,
      ms: Number(msError.toFixed(4)),
      f: null,
      pValue: null,
      significant: false
    },
    {
      sourceFa: 'مجموع کل',
      sourceEn: 'Total',
      ss: Number(ssTotal.toFixed(4)),
      df: dfTotal,
      ms: dfTotal > 0 ? Number((ssTotal / dfTotal).toFixed(4)) : 0,
      f: null,
      pValue: null,
      significant: false
    }
  ];

  // 7. Post-Hoc Analysis Evaluation
  // Rule: ONLY eligible if k >= 3 AND omnibus ANOVA is statistically significant (p < alpha)
  let isPostHocEligible = true;
  let ineligibleReasonFa: string | undefined = undefined;

  if (validGroupCount < 3) {
    isPostHocEligible = false;
    ineligibleReasonFa = 'تعداد گروه‌ها کمتر از ۳ است. برای مقایسه ۲ گروه، آزمون t دو نمونه‌ای یا F کفایت می‌کند و آزمون تعقیبی (Post-hoc) نیاز نیست.';
  } else if (!isSignificant) {
    isPostHocEligible = false;
    ineligibleReasonFa = `اثر اصلی تیمار در تحلیل واریانس در سطح ${dataset.alphaLevel} معنادار نشده است (p = ${pValue.toFixed(4)} ≥ ${dataset.alphaLevel}). طبق اصول روش تحقیق، اجرای آزمون مقایسه میانگین‌ها (Post-hoc) مجاز نبوده و خطر افزایش خطای نوع اول (Type I error) را به همراه دارد.`;
  }

  // Calculate Post-Hoc (Tukey's HSD)
  const postHocResult = calculatePostHoc(
    groupData,
    msError,
    dfError,
    dataset.alphaLevel,
    isPostHocEligible,
    ineligibleReasonFa,
    postHocMethod
  );

  // 8. Non-Parametric Kruskal-Wallis Alternative
  const kruskalWallis = calculateKruskalWallis(groupData, grandTotalN);

  return {
    designType: dataset.designType,
    table,
    totalSS: Number(ssTotal.toFixed(4)),
    totalDf: dfTotal,
    fValue: Number(fValue.toFixed(4)),
    pValue: Number(pValue.toFixed(4)),
    isSignificant,
    etaSquared: Number(etaSquared.toFixed(4)),
    omegaSquared: Number(omegaSquared.toFixed(4)),
    postHoc: postHocResult,
    nonParametricKruskalWallis: kruskalWallis
  };
}

/**
 * Post-Hoc Tests: Tukey's HSD, Duncan's Multiple Range Test, Fisher's LSD
 * and Compact Letter Display (a, b, ab, c...)
 */
function calculatePostHoc(
  groups: Array<{ group: TreatmentGroup; values: number[]; n: number; sum: number; mean: number }>,
  msError: number,
  dfError: number,
  alpha: number,
  isEligible: boolean,
  ineligibleReasonFa?: string,
  method: 'tukey_hsd' | 'duncan' | 'lsd' = 'tukey_hsd'
): PostHocResult {
  const k = groups.length;
  const comparisons: PairwiseComparison[] = [];
  const groupLetters: Record<string, string> = {};

  const methodNameFa = 
    method === 'tukey_hsd' ? 'آزمون توکی (Tukey HSD)' :
    method === 'duncan' ? 'آزمون دانکن (Duncan MRT)' : 'آزمون حداقل تفاوت معنی‌دار (Fisher LSD)';

  if (!isEligible || k < 2 || msError <= 0 || dfError <= 0) {
    // If not eligible or 2 groups, just default letters or single letter
    groups.forEach((g) => {
      groupLetters[g.group.id] = isEligible ? 'a' : '-';
    });

    return {
      method,
      methodNameFa,
      alpha,
      isEligible,
      ineligibleReasonFa,
      groupLetters,
      comparisons
    };
  }

  // Sort groups descending by mean to support rank-span calculation (Duncan MRT) and CLD
  const sorted = [...groups].sort((a, b) => b.mean - a.mean);
  const rankIndexMap = new Map<string, number>();
  sorted.forEach((g, idx) => rankIndexMap.set(g.group.id, idx));

  // Critical Studentized Range Q for Tukey HSD
  const qCritTukey = studentizedRangeCriticalQ(k, dfError, alpha);
  const tCritLsd = criticalT(alpha, dfError);

  // Track pairwise significance by group id for exact CLD construction
  const sigPairs = new Set<string>();
  const pairKey = (id1: string, id2: string) => (id1 < id2 ? `${id1}__${id2}` : `${id2}__${id1}`);

  // Pairwise comparisons
  for (let i = 0; i < k; i++) {
    for (let j = i + 1; j < k; j++) {
      const gA = groups[i];
      const gB = groups[j];

      const diff = Math.abs(gA.mean - gB.mean);
      // SE of difference between two means: sqrt(MSE * (1/nA + 1/nB))
      const seDiff = Math.sqrt(msError * (1 / gA.n + 1 / gB.n));
      // Tukey-Kramer SE divisor sqrt(MSE/2 * (1/nA + 1/nB)) = seDiff / sqrt(2)
      const seTukey = seDiff * Math.SQRT1_2;
      const qStat = seTukey > 0 ? diff / seTukey : 0;
      const tStat = seDiff > 0 ? diff / seDiff : 0;

      let isSig = false;
      let pVal = 1.0;
      let margin = 0;
      let qOrTStat = qStat;

      if (method === 'tukey_hsd') {
        margin = qCritTukey * seTukey;
        isSig = diff >= margin;
        pVal = studentizedRangePValue(qStat, k, dfError);
        qOrTStat = qStat;
      } else if (method === 'lsd') {
        margin = tCritLsd * seDiff;
        isSig = diff >= margin;
        pVal = studentTPValue(tStat, dfError);
        qOrTStat = tStat;
      } else {
        // Duncan's Multiple Range Test (MRT): range p between means on sorted order
        const rankA = rankIndexMap.get(gA.group.id) ?? 0;
        const rankB = rankIndexMap.get(gB.group.id) ?? 0;
        const pSpan = Math.max(2, Math.abs(rankA - rankB) + 1);
        const alphaP = 1.0 - Math.pow(1.0 - alpha, pSpan - 1);
        const qDuncan = studentizedRangeCriticalQ(pSpan, dfError, alphaP);
        margin = qDuncan * seTukey;
        isSig = diff >= margin;
        const pRaw = studentizedRangePValue(qStat, pSpan, dfError);
        // Adjusted comparison-wise equivalent under Duncan protection level
        pVal = Math.min(1.0, Math.max(0.0, 1.0 - Math.pow(Math.max(0.0, 1.0 - pRaw), 1.0 / (pSpan - 1))));
        qOrTStat = qStat;
      }

      if (isSig) {
        sigPairs.add(pairKey(gA.group.id, gB.group.id));
      }

      comparisons.push({
        groupA: gA.group.name,
        groupB: gB.group.name,
        meanA: Number(gA.mean.toFixed(3)),
        meanB: Number(gB.mean.toFixed(3)),
        difference: Number(diff.toFixed(3)),
        seDiff: Number(seDiff.toFixed(3)),
        qOrTStat: Number(qOrTStat.toFixed(3)),
        pValue: Number(pVal.toFixed(4)),
        significant: isSig,
        ciLower: Number((diff - margin).toFixed(3)),
        ciUpper: Number((diff + margin).toFixed(3))
      });
    }
  }

  // Generate consistent Compact Letter Display (a, b, ab, c...) from pairwise significance matrix
  const nonSigCliques: Array<Set<string>> = [];
  for (let i = 0; i < sorted.length; i++) {
    const gIdI = sorted[i].group.id;
    // Start a clique containing gIdI and all subsequent groups not significantly different from ALL members of the clique
    const clique = new Set<string>([gIdI]);
    for (let j = i + 1; j < sorted.length; j++) {
      const gIdJ = sorted[j].group.id;
      const canJoin = Array.from(clique).every((memberId) => !sigPairs.has(pairKey(memberId, gIdJ)));
      if (canJoin) {
        clique.add(gIdJ);
      }
    }
    // Check if this clique is already a subset of an existing clique
    const isSubset = nonSigCliques.some((existing) =>
      Array.from(clique).every((id) => existing.has(id))
    );
    if (!isSubset) {
      nonSigCliques.push(clique);
    }
  }

  const letters = 'abcdefghijklmnopqrstuvwxyz'.split('');
  const assignedLetters: Record<string, string[]> = {};
  groups.forEach((g) => {
    assignedLetters[g.group.id] = [];
  });

  nonSigCliques.forEach((clique, idx) => {
    const letter = letters[idx] || `L${idx + 1}`;
    clique.forEach((id) => {
      assignedLetters[id].push(letter);
    });
  });

  groups.forEach((g) => {
    const list = assignedLetters[g.group.id];
    groupLetters[g.group.id] = list && list.length > 0 ? list.join('') : 'a';
  });

  return {
    method,
    methodNameFa,
    alpha,
    isEligible: true,
    groupLetters,
    comparisons
  };
}

/**
 * Kruskal-Wallis Non-Parametric ANOVA Alternative
 */
function calculateKruskalWallis(
  groups: Array<{ group: TreatmentGroup; values: number[]; n: number }>,
  grandTotalN: number
): {
  hStatistic: number;
  df: number;
  pValue: number;
  isSignificant: boolean;
  interpretationFa: string;
} {
  const k = groups.length;
  if (k < 2 || grandTotalN < 3) {
    return {
      hStatistic: 0,
      df: 1,
      pValue: 1.0,
      isSignificant: false,
      interpretationFa: 'داده‌های کافی برای آزمون ناپارامتریک کروسکال-والیس موجود نیست.'
    };
  }

  // Combine all observations with their group index
  interface RankedItem {
    value: number;
    groupId: string;
    rank?: number;
  }

  const allItems: RankedItem[] = [];
  groups.forEach((g) => {
    g.values.forEach((v) => {
      allItems.push({ value: v, groupId: g.group.id });
    });
  });

  // Sort ascending
  allItems.sort((a, b) => a.value - b.value);

  // Assign average ranks for ties & accumulate tie correction factor
  let i = 0;
  let sumTieCubedMinusT = 0;
  while (i < allItems.length) {
    let j = i;
    while (j < allItems.length && allItems[j].value === allItems[i].value) {
      j++;
    }
    const tieCount = j - i;
    if (tieCount > 1) {
      sumTieCubedMinusT += tieCount * tieCount * tieCount - tieCount;
    }
    const avgRank = (i + 1 + j) / 2; // average rank for ties
    for (let m = i; m < j; m++) {
      allItems[m].rank = avgRank;
    }
    i = j;
  }

  // Sum of ranks per group
  const rankSums: Record<string, number> = {};
  groups.forEach((g) => {
    rankSums[g.group.id] = 0;
  });

  allItems.forEach((item) => {
    rankSums[item.groupId] += item.rank || 0;
  });

  // H statistic with tie correction: H = H_uncorrected / (1 - sum(t^3 - t) / (N^3 - N))
  let sumRankSqOverN = 0;
  groups.forEach((g) => {
    const r = rankSums[g.group.id];
    sumRankSqOverN += (r * r) / g.n;
  });

  const term1 = 12 / (grandTotalN * (grandTotalN + 1));
  const hUncorrected = term1 * sumRankSqOverN - 3 * (grandTotalN + 1);
  const tieDenominator = grandTotalN * grandTotalN * grandTotalN - grandTotalN;
  const tieCorrection = tieDenominator > 0 ? 1.0 - sumTieCubedMinusT / tieDenominator : 1.0;
  const hStat = tieCorrection > 1e-12 ? hUncorrected / tieCorrection : hUncorrected;
  const df = k - 1;
  const pValue = chiSquarePValue(Math.max(0, hStat), df);
  const isSignificant = pValue < 0.05;

  return {
    hStatistic: Number(Math.max(0, hStat).toFixed(3)),
    df,
    pValue: Number(pValue.toFixed(4)),
    isSignificant,
    interpretationFa: isSignificant
      ? `آزمون ناپارامتریک کروسکال-والیس نشان‌دهنده تفاوت معنادار میان رتبه‌های تیمارها است (H = ${hStat.toFixed(2)}، df = ${df}، p = ${pValue.toFixed(3)} < 0.05).`
      : `آزمون ناپارامتریک کروسکال-والیس تفاوت معناداری بین گروه‌ها نشان نمی‌دهد (H = ${hStat.toFixed(2)}، df = ${df}، p = ${pValue.toFixed(3)} ≥ 0.05).`
  };
}
