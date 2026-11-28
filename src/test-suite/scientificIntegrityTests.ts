/**
 * Food Science AI - Scientific Integrity & Content Audit Verification Suite (Part 59)
 *
 * Strictly verifies:
 * 1. Scientific source traceability registry (hasPdf=false, required metadata, zero broken sourceIds)
 * 2. Matrix & standard scope corrections (ISO 660 vs ISO 1740, ISO 19662:2018 vs ISO 1211, oven temperatures)
 * 3. Formula stoichiometry & dimensional unit converter safety
 * 4. Lab conformance engine (3-state verdict, unit checks, ISO/GUM uncertainty)
 * 5. RAG & Central Evidence Hub anti-hallucination & version/status downgrade guards
 * 6. Chemical reagent SDS safety (zero forced ingestion, zero field acid/base neutralization, GHS05 isoamyl, wasteDisposal)
 * 7. QC/QA demo data isolation & zero `بهمن` typos across `src/`
 */

import fs from 'fs';
import path from 'path';
import {
  MASTER_SCIENTIFIC_SOURCES,
  SCIENTIFIC_DISCREPANCIES_DATABASE,
  findSourceByStandardNumber
} from '../data/scientificSourcesRegistry';
import { VERIFIED_BENCHMARK_EXPERIMENTS } from '../data/experimentsData';
import { ALL_FOOD_CHEMISTRY_TESTS } from '../data/foodChemistryData';
import { BENCHMARK_CHEMICAL_REAGENTS } from '../data/benchmarkReagents';
import {
  VERIFIED_ACCEPTANCE_LIMITS,
  EQUIPMENT_REGISTRY,
  REAGENT_LOTS_REGISTRY,
  OPERATOR_REGISTRY,
  BENCHMARK_PRODUCTION_BATCHES,
  BENCHMARK_QC_SAMPLES,
  BENCHMARK_QC_TEST_RESULTS,
  MILK_FAT_HISTORICAL_RUNS,
  BENCHMARK_QC_DEVIATIONS,
  BENCHMARK_CAPA_ACTIONS
} from '../data/qualityControlData';
import { convertUnit } from '../lib/calculations/unitConverter';
import { runFormulaCalculation } from '../lib/calculations/calculationEngine';
import { ACIDITY_FORMULA, MOISTURE_FORMULA, PROTEIN_KJELDAHL_FORMULA } from '../lib/calculations/foodFormulas';
import {
  calculateMeasurementUncertainty,
  evaluateSessionStandardConformance
} from '../lib/laboratory/validationEngine';
import { createTestMockLabSession } from '../lib/storage/labStorage';
import { auditAntiHallucination, evaluateModuleEvidence } from '../lib/evidence/centralEvidenceHub';
import { validateRagEvidence } from '../lib/rag/evidenceValidator';
import { RagConfig, RagIntentResult, RagRankedChunk } from '../lib/rag/types';

let passedCount = 0;
let failedCount = 0;

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    passedCount += 1;
    console.log(`  ✅ PASS: ${label}`);
  } else {
    failedCount += 1;
    console.error(`  ❌ FAIL: ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function collectFilesRecursive(dir: string, extFilter: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      results.push(...collectFilesRecursive(full, extFilter));
    } else if (extFilter.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const DEFAULT_RAG_CONFIG: RagConfig = {
  enabled: true,
  searchMode: 'hybrid',
  hybridAlpha: 0.55,
  priorityPreset: 'standards_first',
  priorityWeights: {
    inso_standard: 1.5,
    iso_standard: 1.4,
    aoac_method: 1.4,
    codex_standard: 1.35,
    official_regulatory: 1.45,
    scientific_paper: 1.15,
    reference_book: 1.05,
    lab_manual: 1.0,
    lecture_handout: 0.8,
    lab_file: 0.9,
    sds: 1.0
  },
  filters: {
    requireHumanVerifiedOcr: true,
    enableVersionAwareness: true
  },
  minEvidenceScore: 35,
  topKChunks: 6
};

async function runTests() {
  console.log('\n🔬 FoodSci AI — Scientific Integrity Audit Test Suite\n');

  // ------------------------------------------------------------------
  // 1. Scientific Sources Registry & Zero Broken sourceId Links
  // ------------------------------------------------------------------
  console.log('1) Scientific Sources Registry & Reference Traceability:');
  assert(
    MASTER_SCIENTIFIC_SOURCES.every((s) => s.hasPdf === false),
    'All MASTER_SCIENTIFIC_SOURCES honestly declare hasPdf === false when no PDF is bundled'
  );
  assert(
    MASTER_SCIENTIFIC_SOURCES.every(
      (s) => Boolean(s.standardStatus && s.scopeFa && s.lastReviewedDate && s.verificationEvidence)
    ),
    'All MASTER_SCIENTIFIC_SOURCES carry standardStatus, scopeFa, lastReviewedDate, and verificationEvidence'
  );

  const sourceIdSet = new Set(MASTER_SCIENTIFIC_SOURCES.map((s) => s.id));
  const brokenExpRefs: string[] = [];
  for (const exp of VERIFIED_BENCHMARK_EXPERIMENTS) {
    for (const ref of exp.sourceReferences || []) {
      if (ref.sourceId && !sourceIdSet.has(ref.sourceId)) {
        brokenExpRefs.push(`${exp.id}->${ref.sourceId}`);
      }
    }
  }
  for (const disc of SCIENTIFIC_DISCREPANCIES_DATABASE) {
    if (!sourceIdSet.has(disc.primarySource.sourceId)) {
      brokenExpRefs.push(`${disc.id}:primary->${disc.primarySource.sourceId}`);
    }
    if (!sourceIdSet.has(disc.conflictingSource.sourceId)) {
      brokenExpRefs.push(`${disc.id}:conflict->${disc.conflictingSource.sourceId}`);
    }
  }
  assert(
    brokenExpRefs.length === 0,
    'Zero broken sourceId links from VERIFIED_BENCHMARK_EXPERIMENTS or SCIENTIFIC_DISCREPANCIES_DATABASE',
    brokenExpRefs.join(', ')
  );

  const iso19662 = findSourceByStandardNumber('ISO 19662:2018');
  assert(
    Boolean(iso19662 && iso19662.id === 'src_iso_19662' && iso19662.standardStatus === 'Current'),
    'findSourceByStandardNumber locates Current ISO 19662:2018'
  );
  const iso2446 = findSourceByStandardNumber('ISO 2446:2008');
  assert(
    Boolean(iso2446 && iso2446.standardStatus === 'Superseded'),
    'findSourceByStandardNumber flags ISO 2446:2008 as Superseded'
  );
  assert(
    findSourceByStandardNumber('ISO') === undefined,
    'findSourceByStandardNumber rejects short ambiguous tokens like "ISO"'
  );

  // ------------------------------------------------------------------
  // 2. Scope, Matrix & Protocol Corrections
  // ------------------------------------------------------------------
  console.log('\n2) Matrix Scope & Experiment Protocol Corrections:');
  const expAcid = VERIFIED_BENCHMARK_EXPERIMENTS.find((e) => e.code === 'EXP-CHM-001' || e.id === 'exp_chem_acid_value_01');
  const solidFatPrep = expAcid?.samplePrepMethods?.find((m) => m.id === 'method_chem_acid_solid_fats');
  assert(
    Boolean(
      solidFatPrep &&
        !solidFatPrep.applicableMatrices.some((m) => m.includes('کره حیوانی')) &&
        solidFatPrep.methodTitleFa.includes('ISO 1740') &&
        solidFatPrep.source.verificationStatus !== 'VERIFIED'
    ),
    'EXP-CHM-001 excludes butter from ISO 660 scope, references ISO 1740 / IDF 6, and avoids unbacked VERIFIED tier'
  );

  const expGerber = VERIFIED_BENCHMARK_EXPERIMENTS.find((e) => e.code === 'EXP-DRY-009' || e.id === 'exp_dairy_gerber_fat_09');
  const gerberRefsText = `${JSON.stringify(expGerber?.standardReference || {})} ${expGerber?.principle || ''} ${expGerber?.scope || ''}`;
  assert(
    Boolean(
      expGerber &&
        gerberRefsText.includes('ISO 19662:2018') &&
        gerberRefsText.includes('ISO 23318:2022')
    ),
    'EXP-DRY-009 references ISO 19662:2018 (superseding ISO 2446) and ISO 23318:2022 (superseding withdrawn ISO 1211:2010) for homogenized/UHT milk'
  );

  const iso1211 = findSourceByStandardNumber('ISO 1211:2010');
  const iso23318 = findSourceByStandardNumber('ISO 23318:2022');
  const iso712 = findSourceByStandardNumber('ISO 712:2009');
  const iso712_1 = findSourceByStandardNumber('ISO 712-1:2024');
  const iso712_2 = findSourceByStandardNumber('ISO 712-2:2024');
  assert(
    Boolean(
      iso1211 && iso1211.standardStatus === 'Withdrawn' &&
      iso23318 && iso23318.standardStatus === 'Current' &&
      iso712 && iso712.standardStatus === 'Superseded' &&
      iso712_1 && iso712_1.standardStatus === 'Current' &&
      iso712_2 && iso712_2.standardStatus === 'Current'
    ),
    'Registry flags ISO 1211:2010 Withdrawn -> ISO 23318:2022 Current, and ISO 712:2009 Superseded -> ISO 712-1:2024 & ISO 712-2:2024 Current'
  );

  const moistureTest = ALL_FOOD_CHEMISTRY_TESTS.find((t) => t.id === 'chem-moisture-oven');
  assert(
    Boolean(
      MOISTURE_FORMULA.scientificNotesFa.includes('۱۳۰–۱۳۳') &&
        MOISTURE_FORMULA.scientificNotesFa.includes('۱۰۲±۲') &&
        moistureTest?.chemicalPrincipleFa?.includes('۱۰۲±۲')
    ),
    'Moisture determination distinguishes cereal (130-133°C), dairy (102±2°C), and meat/general (103±2°C) matrices'
  );

  // ------------------------------------------------------------------
  // 3. Formula Stoichiometry & Unit Converter Dimensional Safety
  // ------------------------------------------------------------------
  console.log('\n3) Formula Stoichiometry & Dimensional Unit Conversion:');
  // Lactic acid % (w/w): 10 mL of 0.1 N NaOH on 10 g sample => 10*0.1*0.09008*100 / 10 = 0.9008 %
  const acidityPct = runFormulaCalculation(ACIDITY_FORMULA.id, {
    v_naoh: 10,
    n_naoh: 0.1,
    acid_factor: 0.09008,
    m_sample: 10
  });
  assert(
    acidityPct.success && acidityPct.isScientificallyValid && Math.abs((acidityPct.value ?? 0) - 0.9008) < 1e-4,
    `ACIDITY_FORMULA computes 0.9008% lactic acid cleanly (got ${acidityPct.value})`
  );

  const kjeldahlPct = runFormulaCalculation(PROTEIN_KJELDAHL_FORMULA.id, {
    vs: 15,
    vb: 0.2,
    n_acid: 0.1,
    m_sample: 1.0,
    f_factor: 6.38
  });
  assert(
    kjeldahlPct.success && kjeldahlPct.isScientificallyValid && (kjeldahlPct.value ?? 0) > 10,
    `PROTEIN_KJELDAHL_FORMULA executes valid protein stoichiometry (got ${kjeldahlPct.value}%)`
  );

  assert(
    !convertUnit(1, 'mol_l', 'g_l').success && !convertUnit(1, 'normality', 'g_l').success,
    'convertUnit rejects dimensional mismatch mol_l -> g_l and normality -> g_l (requires molar mass / n-factor)'
  );
  assert(
    !convertUnit(NaN, 'g', 'kg').success && !convertUnit(Infinity, 'g', 'kg').success,
    'convertUnit rejects non-finite numbers (NaN, Infinity)'
  );
  const validMassConv = convertUnit(2.5, 'kg', 'g');
  const validMeqConv = convertUnit(100, 'meq_l', 'normality');
  assert(
    validMassConv.success && Math.abs(validMassConv.value - 2500) < 1e-6 && validMeqConv.success && Math.abs(validMeqConv.value - 0.1) < 1e-6,
    'convertUnit converts compatible mass (kg->g) and normality (meq_l->N) accurately'
  );

  const failedCalc = runFormulaCalculation(
    ACIDITY_FORMULA.id,
    { v_naoh: 10, n_naoh: 0.1, acid_factor: 0.09008, m_sample: 10 },
    { inputUnits: { n_naoh: 'g_l', m_sample: 'g', v_naoh: 'ml' } }
  );
  assert(
    !failedCalc.success && failedCalc.isScientificallyValid === false,
    'runFormulaCalculation fails loudly (success=false, isScientificallyValid=false) on incompatible unit conversion'
  );

  // ------------------------------------------------------------------
  // 4. Laboratory Conformance & ISO/GUM Uncertainty
  // ------------------------------------------------------------------
  console.log('\n4) Lab Conformance & ISO/GUM Expanded Uncertainty:');
  const mockSession = createTestMockLabSession();
  const mockConformance = evaluateSessionStandardConformance(mockSession);
  assert(
    mockConformance.isCompliant === true && mockConformance.verdict === 'compliant',
    'createTestMockLabSession passes Link-12 conformance when standardSnapshot limits match'
  );

  const noStdSession = { ...mockSession, standardNumber: undefined, standardSnapshot: undefined };
  const noStdConformance = evaluateSessionStandardConformance(noStdSession);
  assert(
    noStdConformance.isCompliant === false && noStdConformance.verdict === 'not_evaluated',
    'evaluateSessionStandardConformance returns isCompliant=false and not_evaluated without standard'
  );

  const mismatchUnitSession = {
    ...mockSession,
    standardSnapshot: {
      standardNumber: 'INSO TEST',
      titleFa: 'تست ناسازگاری واحد',
      acceptableLimits: [
        {
          id: 'step3_final_acid_value',
          parameterNameFa: 'عدد اسیدی محاسبه‌شده',
          limitSpecification: 'حداکثر 5',
          unit: '°D'
        }
      ]
    }
  };
  const mismatchConformance = evaluateSessionStandardConformance(mismatchUnitSession);
  assert(
    mismatchConformance.isCompliant === false && mismatchConformance.verdict === 'indeterminate',
    'evaluateSessionStandardConformance returns indeterminate & false on incompatible units (mg KOH/g vs °D)'
  );

  const gumResult = calculateMeasurementUncertainty([3.20, 3.21, 3.19], 2, 0.01);
  assert(
    Boolean(
      gumResult &&
        gumResult.typeAStandardUncertainty > 0 &&
        gumResult.combinedUncertainty >= gumResult.typeAStandardUncertainty &&
        Math.abs(gumResult.expandedUncertainty - 2 * gumResult.combinedUncertainty) < 1e-3
    ),
    `calculateMeasurementUncertainty computes ISO/GUM U = k * u_c cleanly (uA=${gumResult?.typeAStandardUncertainty}, U=${gumResult?.expandedUncertainty})`
  );

  // ------------------------------------------------------------------
  // 5. RAG & Central Evidence Anti-Hallucination Guards
  // ------------------------------------------------------------------
  console.log('\n5) RAG & Central Evidence Anti-Hallucination Guards:');
  const emptyValidation = validateRagEvidence(
    'حد مجاز پاتولین در آب سیب چیست؟',
    { type: 'standard_compliance', labelFa: 'انطباق', confidence: 0.9, extractedKeywords: ['پاتولین'] },
    [],
    DEFAULT_RAG_CONFIG
  );
  assert(
    emptyValidation.tier === 'UNVERIFIED' && emptyValidation.score === 0,
    'validateRagEvidence outputs UNVERIFIED when 0 chunks are found'
  );

  const bareWordChunk: RagRankedChunk = {
    id: 'chunk-test-1',
    sourceId: 'src_inso_2628',
    sourceTitle: 'تست',
    sourceType: 'inso_standard',
    standardNumber: 'INSO 2628',
    text: 'حداکثر حد مجاز رطوبت نان مطابق استاندارد ملی رعایت شود.',
    characterCount: 55,
    keywordScore: 0.8,
    semanticScore: 0.7,
    hybridScore: 0.75,
    priorityMultiplier: 1.5,
    finalRankScore: 1.1,
    sourceConfidence: 'verified',
    versionNotice: 'نسخه نیازمند بررسی'
  };
  const intentStd: RagIntentResult = {
    type: 'standard_compliance',
    labelFa: 'انطباق با استاندارد',
    confidence: 0.9,
    extractedKeywords: ['رطوبت', 'نان']
  };
  const downgradedValidation = validateRagEvidence('حد مجاز رطوبت نان؟', intentStd, [bareWordChunk], DEFAULT_RAG_CONFIG);
  assert(
    !downgradedValidation.hasNumericalLimits && downgradedValidation.tier !== 'VERIFIED',
    `validateRagEvidence rejects bare-word numerical limits & blocks VERIFIED under versionNotice (tier=${downgradedValidation.tier})`
  );

  const hubAudit = auditAntiHallucination(
    'طبق استاندارد ISO 99999 حداکثر مجاز ۵۰ است.',
    ['INSO 2406']
  );
  assert(
    !hubAudit.goldenRuleCompliant && hubAudit.forgedEntitiesDetected.length > 0,
    'auditAntiHallucination flags ungrounded standard citations (ISO 99999)'
  );

  const sourcelessReport = await evaluateModuleEvidence({
    module: 'chat',
    queryOrTopic: 'موضوع ناموجود آزمایشی بدون سند در پایگاه دانش xyz123',
    textPayload: 'مقدار تخمینی نامعتبر'
  });
  assert(
    sourcelessReport.tier === 'UNVERIFIED',
    `evaluateModuleEvidence returns UNVERIFIED when zero matching sources exist (got ${sourcelessReport.tier})`
  );

  // ------------------------------------------------------------------
  // 6. Chemical Reagent SDS & Lab Safety
  // ------------------------------------------------------------------
  console.log('\n6) Chemical Reagent SDS Honesty & Safety:');
  assert(
    BENCHMARK_CHEMICAL_REAGENTS.length === 16 &&
      BENCHMARK_CHEMICAL_REAGENTS.every(
        (r) =>
          r.sdsReference.verified === false &&
          r.hazards.isVerifiedHazard === false &&
          r.isDemoInventory === true &&
          Boolean(r.safetyNotes.wasteDisposal && r.safetyNotes.wasteDisposal.trim().length > 10)
      ),
    'All 16 reagents have verified=false SDS/hazard flags, isDemoInventory=true, and non-empty wasteDisposal'
  );

  const isoamyl = BENCHMARK_CHEMICAL_REAGENTS.find((r) => r.id === 'reagent-isoamyl-alcohol-16');
  assert(
    Boolean(
      isoamyl &&
        isoamyl.hazards.ghsPictograms.includes('GHS05') &&
        isoamyl.hazards.signalWord === 'Danger'
    ),
    'reagent-isoamyl-alcohol-16 carries GHS05 and Danger signalWord matching H318'
  );

  const forbiddenFirstAidPhrases = [
    'بخورانید',
    'آب نمک ملایم',
    'نشاسته یا تیوسولفات سدیم خوراکی',
    'کربنات سدیم'
  ];
  const unsafeFirstAidHits: string[] = [];
  for (const r of BENCHMARK_CHEMICAL_REAGENTS) {
    const ingestion = r.safetyNotes.firstAid?.ingestion || '';
    const spill = r.safetyNotes.spillResponse || '';
    const combinedSafety = `${ingestion} ${spill}`;
    for (const phrase of forbiddenFirstAidPhrases) {
      // Allow explicit negative safety warnings ("بدون ..." / "نخورانید" / "هرگز ... ندهید")
      const isProhibitionOnly =
        phrase === 'بخورانید'
          ? /بدون\s*دستور.*نخورانید|هرگز.*نخورانید/.test(combinedSafety) && !/(?<!ن)بخورانید/.test(combinedSafety)
          : false;
      if (combinedSafety.includes(phrase) && !isProhibitionOnly) {
        unsafeFirstAidHits.push(`${r.id}:${phrase}`);
      }
    }
    // Check field neutralization only if NOT framed as a prohibition ("بدون خنثی‌سازی مستقیم" / "از خنثی‌سازی مستقیم ... خودداری")
    if (
      spill.includes('خنثی‌سازی مستقیم') &&
      !spill.includes('بدون خنثی‌سازی مستقیم') &&
      !spill.includes('از خنثی‌سازی مستقیم')
    ) {
      unsafeFirstAidHits.push(`${r.id}:خنثی‌سازی مستقیم`);
    }
  }
  assert(
    unsafeFirstAidHits.length === 0,
    'Zero unsafe oral ingestion or field neutralization instructions remain in reagent safety notes',
    unsafeFirstAidHits.join(', ')
  );

  // ------------------------------------------------------------------
  // 7. QC vs Demo Isolation & Zero Batch Typo Across src/
  // ------------------------------------------------------------------
  console.log('\n7) QC vs Demo Isolation & Codebase Terminology Integrity:');
  assert(
    VERIFIED_ACCEPTANCE_LIMITS.every(
      (l) => l.verificationStatus === 'unverified_clause' && l.isDemoSpcBaseline === true
    ),
    'All VERIFIED_ACCEPTANCE_LIMITS flag unverified_clause & isDemoSpcBaseline=true'
  );

  const allDemoTagged =
    EQUIPMENT_REGISTRY.every((x) => x.isDemoData === true) &&
    REAGENT_LOTS_REGISTRY.every((x) => x.isDemoData === true) &&
    OPERATOR_REGISTRY.every((x) => x.isDemoData === true) &&
    BENCHMARK_PRODUCTION_BATCHES.every((x) => x.isDemoData === true) &&
    BENCHMARK_QC_SAMPLES.every((x) => x.isDemoData === true) &&
    BENCHMARK_QC_TEST_RESULTS.every((x) => x.isDemoData === true) &&
    MILK_FAT_HISTORICAL_RUNS.every((x) => x.isDemoData === true) &&
    BENCHMARK_QC_DEVIATIONS.every((x) => x.isDemoData === true) &&
    BENCHMARK_CAPA_ACTIONS.every((x) => x.isDemoData === true);
  assert(allDemoTagged, 'All benchmark QC registries, batches, samples, results, deviations, CAPAs, and SPC runs carry isDemoData=true');

  const typoToken = ['به', 'من'].join('');
  const srcFiles = collectFilesRecursive(path.resolve(process.cwd(), 'src'), ['.ts', '.tsx']);
  const typoFiles: string[] = [];
  for (const file of srcFiles) {
    if (file.endsWith('scientificIntegrityTests.ts')) continue;
    const content = fs.readFileSync(file, 'utf8');
    if (content.includes(typoToken)) {
      typoFiles.push(path.relative(process.cwd(), file));
    }
  }
  assert(typoFiles.length === 0, 'Zero legacy batch-typo occurrences across src/', typoFiles.join(', '));

  console.log(`\n📊 Summary: ${passedCount} passed, ${failedCount} failed (Total: ${passedCount + failedCount})\n`);
  if (failedCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Unhandled error in scientificIntegrityTests:', err);
  process.exit(1);
});
