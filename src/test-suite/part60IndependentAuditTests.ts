/**
 * Food Science AI - Part 60 Independent Scientific & Numerical Cross-Verification Suite
 *
 * Strictly independent verification:
 *   1. Executes `python3 scripts/independentScientificAudit.py --json` (pure Python 3.11 stdlib)
 *      to obtain reference values without calling any TypeScript code.
 *   2. Compares TS calculation engines across 8 quantitative domains x 3 tiers (Basic, M.Sc., Ph.D.)
 *      printing: [level] check | refVal | tsVal | absErr | relErr | unit | tolerance.
 *   3. Verifies ISO 19662:2018 (homogenized milk exclusion -> ISO 23318:2022),
 *      ISO 1211:2010 (Withdrawn -> ISO 23318:2022), ISO 712:2009 (Superseded -> ISO 712-1/-2:2024),
 *      ISO 712-2:2024 (maize/pulses exclusion).
 *   4. Verifies RAG source-tier downgrade for Withdrawn/Superseded/Unverified/Under Review sources,
 *      metadata preservation (editionOrVersion, standardStatus, replacedByStandard, sectionHeading,
 *      evidenceLimitations), and explicit refusal notice on insufficient evidence.
 *   5. Verifies Experiment QC engine ('unknown' when incomplete, never fabricates limits)
 *      and zero deceptive ISO 17025 accreditation / CoA issuance strings across src/.
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

// Thermal kinetics
import {
  calculateDValue,
  calculateDValueFromRegression,
  calculateZValue,
  calculateFValue,
  computeBigelowLethalRate,
  calculateThermalDeathTime,
  integrateThermalHistory,
  calculateCookValue
} from '../lib/thermal/thermalKineticsEngine';

// Rheology & Hydraulics
import {
  fitNewtonianModel,
  fitPowerLawModel,
  fitBinghamModel,
  fitHerschelBulkleyModel,
  calculatePipeHydraulics
} from '../lib/rheology/rheologyEngine';

// Sorption Isotherms
import {
  convertMoistureBasis,
  fitBETModel,
  fitGABModel,
  fitOswinModel,
  fitPelegModel
} from '../lib/isotherm/isothermEngine';

// Freezing & Thawing
import { computeFreezingAndThawing } from '../lib/freezing/freezingEngine';

// Packaging & Migration
import {
  calculateSaturationVaporPressureAtm,
  calculateWvtr,
  calculateOtr,
  calculateLaminateBarrier,
  calculateFickianDiffusion,
  calculateMigrationAssessment
} from '../lib/packaging/packagingEngine';

// LP Optimization
import { solveFormulationLP } from '../lib/optimization/simplexSolver';

// Statistics & GUM Uncertainty
import {
  computeAdvancedDescriptiveStats,
  detectOutliers,
  fitRegressionModel,
  calculateUncertaintyPropagation,
  calculateOneWayAnovaFromGroups
} from '../lib/data-center/advancedStatsEngine';
import { calculateOneWayAnova } from '../lib/statistics/hypothesisTesting';
import { calculateCorrelationAndRegression } from '../lib/statistics/correlationRegression';

// Engineering Numerical Solvers
import { PROBLEM_ODE_RK4_KINETICS, PROBLEM_SIMPSON_INTEGRATION } from '../lib/engineering/calculusSolvers';
import { PROBLEM_MATRIX_MASS_BALANCE } from '../lib/engineering/linearAlgebraSolvers';
import { PROBLEM_NEWTON_COLEBROOK, PROBLEM_BISECTION_WATER_ACTIVITY } from '../lib/engineering/nonlinearSolvers';
import { PROBLEM_EVAPORATOR_ECONOMY, PROBLEM_PSYCHROMETRICS_DRYING } from '../lib/engineering/optimizationSolvers';
import { PROBLEM_PLANK_FREEZING, PROBLEM_METZNER_REED_FLOW } from '../lib/engineering/transportThermodynamicsSolvers';

// Standards, RAG, & QC Integrity
import { MASTER_SCIENTIFIC_SOURCES, findSourceByStandardNumber } from '../data/scientificSourcesRegistry';
import { VERIFIED_BENCHMARK_EXPERIMENTS } from '../data/experimentsData';
import { FOOD_CHEMISTRY_TESTS_DATABASE } from '../data/foodChemistryTests';
import { VERIFIED_LAB_ERRORS_DATABASE } from '../data/troubleshootingKnowledgeBase';
import { analyzeScientificResponse } from '../lib/scientificSourceEngine';
import { validateRagEvidence } from '../lib/rag/evidenceValidator';
import { RagConfig, RagIntentResult, RagRankedChunk } from '../lib/rag/types';
import { evaluateSessionQC } from '../lib/qc/experimentQCEngine';

let passed = 0;
let failed = 0;

interface ComparisonRecord {
  domain: string;
  level: 'Basic' | 'M.Sc.' | 'Ph.D.';
  check: string;
  refVal: number;
  tsVal: number;
  absErr: number;
  relErr: number;
  unit: string;
  tolerance: string;
  ok: boolean;
}

const comparisonRecords: ComparisonRecord[] = [];

function compareNumeric(
  domain: string,
  level: 'Basic' | 'M.Sc.' | 'Ph.D.',
  check: string,
  refVal: number,
  tsVal: number,
  unit: string,
  absTol: number,
  relTol: number = 1e-3
) {
  const absErr = Math.abs(tsVal - refVal);
  const denom = Math.max(1e-12, Math.abs(refVal));
  const relErr = absErr / denom;
  const ok = Number.isFinite(tsVal) && (absErr <= absTol || relErr <= relTol);
  const tolDesc = `abs<=${absTol} | rel<=${relTol}`;
  comparisonRecords.push({
    domain,
    level,
    check,
    refVal,
    tsVal,
    absErr,
    relErr,
    unit,
    tolerance: tolDesc,
    ok
  });
  if (ok) {
    passed++;
    console.log(
      `  ✅ [${level}] ${domain} :: ${check} | ref=${refVal.toPrecision(6)} ${unit} | ts=${tsVal.toPrecision(6)} ${unit} | absErr=${absErr.toExponential(2)} | relErr=${relErr.toExponential(2)} | tol=(${tolDesc})`
    );
  } else {
    failed++;
    console.error(
      `  ❌ [${level}] ${domain} :: ${check} | ref=${refVal} ${unit} | ts=${tsVal} ${unit} | absErr=${absErr.toExponential(2)} | relErr=${relErr.toExponential(2)} | tol=(${tolDesc})`
    );
  }
}

function assertCondition(condition: boolean, label: string, detail?: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ PASS: ${label}`);
  } else {
    failed++;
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

// ---------------------------------------------------------------------------
// Load Independent Python 3.11 Reference JSON
// ---------------------------------------------------------------------------
console.log('\n============================================================================');
console.log('FoodSci AI — Part 60 Independent Scientific Audit & Python Cross-Check');
console.log('============================================================================\n');

const pyJsonRaw = execSync('python3 scripts/independentScientificAudit.py --json', {
  encoding: 'utf-8'
});
const ref = JSON.parse(pyJsonRaw);
console.log(`Loaded Python ${ref.pythonVersion} reference payload.\n`);

// ---------------------------------------------------------------------------
// 1. Thermal Kinetics (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('1. Thermal Kinetics Verification');
{
  const dBasic = calculateDValue(1e7, 1e2, 12.0);
  compareNumeric('Thermal', 'Basic', 'D-value (12 min, 5 log)', ref.thermalKinetics.basic.dValueMin, dBasic.dValue, 'min', 1e-6, 1e-6);

  const zBasic = calculateZValue(115, 10.0, 125, 1.0);
  compareNumeric('Thermal', 'Basic', 'z-value (115->125C)', ref.thermalKinetics.basic.zValueC, zBasic.zValue, '°C', 1e-6, 1e-6);

  const fBasic = calculateFValue(1.0, 3.0, 121.1, 10.0);
  compareNumeric('Thermal', 'Basic', 'F0 isothermal (3D)', ref.thermalKinetics.basic.f0IsothermalMin, fBasic.fValue, 'min', 1e-6, 1e-6);

  const dReg = calculateDValueFromRegression([0, 2, 4, 6, 8], [1e7, 1e6, 1e5, 1e4, 1e3]);
  compareNumeric('Thermal', 'M.Sc.', 'D-value survivor regression', ref.thermalKinetics.msc.dValueRegressionMin, dReg.dValue, 'min', 1e-6, 1e-6);

  const lr111 = computeBigelowLethalRate(111.1, 121.1, 10.0);
  compareNumeric('Thermal', 'M.Sc.', 'Bigelow lethal rate @111.1C', ref.thermalKinetics.msc.lethalRate111C, lr111, '-', 1e-6, 1e-6);

  const tdt = calculateThermalDeathTime(24.0, 121.1, 121.1, 10.0);
  compareNumeric('Thermal', 'M.Sc.', '12D TDT @121.1C', ref.thermalKinetics.msc.tdt12DMin, tdt.tdtMinutes, 'min', 1e-6, 1e-6);

  const cook = calculateCookValue(
    [
      { timeMinutes: 0, temperatureC: 100 },
      { timeMinutes: 10, temperatureC: 100 }
    ],
    3.0
  );
  compareNumeric('Thermal', 'M.Sc.', 'Cook Value C0 @100C 10m', ref.thermalKinetics.msc.cookValue100C10Min, cook.c0CookValueQuality, 'min', 1e-6, 1e-6);
  compareNumeric('Thermal', 'M.Sc.', 'Thiamine retention F0=3', ref.thermalKinetics.msc.thiamineRetentionF03Pct, cook.nutrientRetentionPercentThiamine, '%', 1e-4, 1e-5);

  const hist = integrateThermalHistory(
    [
      { timeMinutes: 0, temperatureC: 70 },
      { timeMinutes: 5, temperatureC: 105 },
      { timeMinutes: 10, temperatureC: 121.1 },
      { timeMinutes: 15, temperatureC: 121.1 },
      { timeMinutes: 20, temperatureC: 121.1 },
      { timeMinutes: 25, temperatureC: 100 },
      { timeMinutes: 30, temperatureC: 70 }
    ],
    121.1,
    10.0
  );
  compareNumeric('Thermal', 'Ph.D.', 'Trapezoidal F0 integral', ref.thermalKinetics.phd.trapezoidalF0Min, hist.totalFValueTrapezoidal, 'min', 1e-4, 1e-4);

  const simpson = PROBLEM_SIMPSON_INTEGRATION.solve({
    T_hold: 121.1,
    T_init: 25.0,
    t_total: 24.0,
    z: 10.0,
    N: 12
  });
  compareNumeric('Thermal', 'Ph.D.', 'Simpson 1/3 F0 integral', ref.thermalKinetics.phd.simpsonF0Min, Number(simpson.finalResult.value), 'min', 1e-4, 1e-4);
}

// ---------------------------------------------------------------------------
// 2. Rheology & Pipe Hydraulics (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n2. Rheology & Pipe Hydraulics Verification');
{
  const newtPts = [10, 50, 100, 200].map((g) => ({ shearRate: g, shearStress: 0.05 * g }));
  const newtFit = fitNewtonianModel(newtPts);
  const pipeNewt = calculatePipeHydraulics(
    { pipeDiameterM: 0.05, pipeLengthM: 20, volumetricFlowRateM3h: 3.6, densityKgM3: 1000, pipeRoughnessM: 0.000045, pumpEfficiencyPercent: 70, staticElevationHeadM: 0 },
    newtFit
  );
  compareNumeric('Rheology', 'Basic', 'Pipe velocity v', ref.rheologyHydraulics.basic.velocityMs, pipeNewt.flowVelocityMs, 'm/s', 1e-6, 1e-6);
  compareNumeric('Rheology', 'Basic', 'Newtonian Re', ref.rheologyHydraulics.basic.newtonianRe, pipeNewt.generalizedReynoldsNumber, '-', 1e-3, 1e-5);
  compareNumeric('Rheology', 'Basic', 'Newtonian dP_f', ref.rheologyHydraulics.basic.newtonianDeltaPPa, pipeNewt.frictionPressureDropPa, 'Pa', 0.05, 1e-4);

  const plPts = [5, 20, 50, 100, 200].map((g) => ({ shearRate: g, shearStress: 2.5 * Math.pow(g, 0.6) }));
  const plFit = fitPowerLawModel(plPts);
  const pipePl = calculatePipeHydraulics(
    { pipeDiameterM: 0.05, pipeLengthM: 30, volumetricFlowRateM3h: 3.6, densityKgM3: 1050, pipeRoughnessM: 0.000045, pumpEfficiencyPercent: 70, staticElevationHeadM: 0 },
    plFit
  );
  compareNumeric('Rheology', 'M.Sc.', 'Power-Law Re_MR', ref.rheologyHydraulics.msc.powerLawReMR, pipePl.generalizedReynoldsNumber, '-', 1e-2, 1e-4);
  compareNumeric('Rheology', 'M.Sc.', 'Power-Law dP_f', ref.rheologyHydraulics.msc.powerLawDeltaPPa, pipePl.frictionPressureDropPa, 'Pa', 1.0, 1e-4);

  // Zero-flow NaN guard check
  const pipeZero = calculatePipeHydraulics(
    { pipeDiameterM: 0.05, pipeLengthM: 30, volumetricFlowRateM3h: 0, densityKgM3: 1050, pipeRoughnessM: 0.000045, pumpEfficiencyPercent: 70, staticElevationHeadM: 2 },
    plFit
  );
  assertCondition(
    Number.isFinite(pipeZero.frictionPressureDropPa) && pipeZero.frictionPressureDropPa === 0 && pipeZero.generalizedReynoldsNumber === 0,
    'Rheology zero-flow Q=0 guard avoids NaN/Infinity and returns Re=0, dP_f=0'
  );

  // Bingham plastic laminar pipe stress
  const bingPts = [10, 50, 100, 200, 300].map((g) => ({ shearRate: g, shearStress: 25.0 + 0.15 * g }));
  const bingFit = fitBinghamModel(bingPts);
  const pipeBing = calculatePipeHydraulics(
    { pipeDiameterM: 0.05, pipeLengthM: 30, volumetricFlowRateM3h: 3.6, densityKgM3: 1050, pipeRoughnessM: 0.000045, pumpEfficiencyPercent: 70, staticElevationHeadM: 0 },
    bingFit
  );
  compareNumeric('Rheology', 'Ph.D.', 'Bingham Buckingham-Reiner tau_w', ref.rheologyHydraulics.phd.binghamTauWPa, pipeBing.wallShearStressPa, 'Pa', 1e-3, 1e-4);

  // Herschel-Bulkley synthetic recovery & Rabinowitsch-Mooney pipe stress
  const hbPts = [1, 5, 10, 25, 50, 100, 200].map((g) => ({ shearRate: g, shearStress: 15.0 + 2.0 * Math.pow(g, 0.7) }));
  const hbFit = fitHerschelBulkleyModel(hbPts);
  compareNumeric('Rheology', 'Ph.D.', 'HB nonlinear tau_0 recovery', 15.0, hbFit.parameters.tau_0.value, 'Pa', 0.25, 0.02);
  const pipeHb = calculatePipeHydraulics(
    { pipeDiameterM: 0.05, pipeLengthM: 30, volumetricFlowRateM3h: 3.6, densityKgM3: 1050, pipeRoughnessM: 0.000045, pumpEfficiencyPercent: 70, staticElevationHeadM: 0 },
    hbFit
  );
  compareNumeric('Rheology', 'Ph.D.', 'HB Rabinowitsch-Mooney dP_f', ref.rheologyHydraulics.phd.hbDeltaPPa, pipeHb.frictionPressureDropPa, 'Pa', 150.0, 5e-3);
}

// ---------------------------------------------------------------------------
// 3. Moisture Sorption Isotherms (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n3. Moisture Sorption Isotherms Verification');
{
  const db = convertMoistureBasis(10.0, 'wet_basis', 'dry_basis');
  compareNumeric('Isotherm', 'Basic', 'Wet 10% -> Dry basis %', ref.isotherms.basic.wet10ToDryBasis, db, '% d.b.', 1e-4, 1e-5);

  const betPts = [0.1, 0.2, 0.3, 0.4].map((aw) => ({
    waterActivity: aw,
    moistureContent: (6.5 * 15.0 * aw) / ((1.0 - aw) * (1.0 + (15.0 - 1.0) * aw))
  }));
  const betFit = fitBETModel(betPts);
  compareNumeric('Isotherm', 'Basic', 'BET monolayer m0', ref.isotherms.basic.betM0, betFit.parameters.m0.value, 'g/100g DM', 1e-3, 1e-3);

  const gabPts = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9].map((aw) => ({
    waterActivity: aw,
    moistureContent: (7.2 * 18.0 * 0.82 * aw) / ((1.0 - 0.82 * aw) * (1.0 - 0.82 * aw + 18.0 * 0.82 * aw))
  }));
  const gabFit = fitGABModel(gabPts);
  compareNumeric('Isotherm', 'M.Sc.', 'GAB m0 recovery', ref.isotherms.msc.gabM0, gabFit.parameters.m0.value, 'g/100g DM', 0.05, 5e-3);
  compareNumeric('Isotherm', 'M.Sc.', 'GAB K recovery', ref.isotherms.msc.gabK, gabFit.parameters.K.value, '-', 0.01, 5e-3);

  const oswinPts = [0.15, 0.3, 0.5, 0.7, 0.85].map((aw) => ({
    waterActivity: aw,
    moistureContent: 10.5 * Math.pow(aw / (1.0 - aw), 0.35)
  }));
  const oswinFit = fitOswinModel(oswinPts);
  compareNumeric('Isotherm', 'M.Sc.', 'Oswin a recovery', ref.isotherms.msc.oswinA, oswinFit.parameters.a.value, 'g/100g DM', 1e-3, 1e-4);

  const pelegPts = [0.05, 0.12, 0.25, 0.4, 0.55, 0.7, 0.8, 0.9].map((aw) => ({
    waterActivity: aw,
    moistureContent: 12.0 * Math.pow(aw, 0.4) + 18.0 * Math.pow(aw, 4.5)
  }));
  const pelegFit = fitPelegModel(pelegPts);
  const pred08 = pelegFit.parameters.k1.value * Math.pow(0.8, pelegFit.parameters.n1.value) +
                 pelegFit.parameters.k2.value * Math.pow(0.8, pelegFit.parameters.n2.value);
  compareNumeric('Isotherm', 'Ph.D.', 'Peleg prediction @aw=0.8', ref.isotherms.phd.pelegPredAt08, pred08, 'g/100g DM', 0.1, 5e-3);
}

// ---------------------------------------------------------------------------
// 4. Freezing & Thawing (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n4. Freezing & Thawing Verification');
{
  const frRes = computeFreezingAndThawing({
    geometry: 'slab',
    thicknessOrDiameterM: 0.04,
    initialTemperatureTi: 10.0,
    ambientMediumTemperatureTa: -30.0,
    targetCenterTemperatureTc: -18.0,
    convectionMode: 'custom',
    heatTransferCoefficientH: 30.0,
    includeRadiation: false,
    properties: {
      id: 'beef_lean_ref',
      nameFa: 'گوشت گاو بدون چربی',
      nameEn: 'Lean Beef',
      category: 'meat_poultry',
      moistureFraction: 0.74,
      initialFreezingPointTif: -1.5,
      densityUnfrozen: 1020,
      densityFrozen: 960,
      specificHeatUnfrozen: 3.70,
      specificHeatFrozen: 1.95,
      thermalConductivityUnfrozen: 0.55,
      thermalConductivityFrozen: 1.6,
      latentHeatDeltaH: 260.0,
      literatureSource: 'ASHRAE Handbook - Refrigeration',
      descriptionFa: 'مدل مرجع گوشت بدون چربی'
    }
  });
  compareNumeric('Freezing', 'Basic', 'Plank slab freezing time', ref.freezingThawing.basic.plankSlabMin, frRes.plankFreezingTimeMinutes, 'min', 0.06, 1e-3);
  compareNumeric('Freezing', 'M.Sc.', 'Biot number frozen Bi_f', ref.freezingThawing.msc.biFrozen, frRes.dimensionlessNumbers.biotNumberFrozen, '-', 0.01, 0.02);
  compareNumeric('Freezing', 'M.Sc.', 'Cleland-Earle freezing time', ref.freezingThawing.msc.clelandEarleMin, frRes.clelandEarleFreezingTimeMinutes, 'min', 0.06, 1e-3);
  compareNumeric('Freezing', 'Ph.D.', 'Pham 1986 slab freezing time', ref.freezingThawing.phd.phamSlabMin, frRes.phamFreezingTimeMinutes, 'min', 0.06, 1e-3);
}

// ---------------------------------------------------------------------------
// 5. Packaging & Migration (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n5. Packaging & Migration Verification');
{
  const pSat378 = calculateSaturationVaporPressureAtm(37.8);
  compareNumeric('Packaging', 'Basic', 'Antoine P_sat @37.8C', ref.packagingMigration.basic.antoine378Atm, pSat378, 'atm', 1e-5, 1e-4);

  const wvtrRes = calculateWvtr({
    massChangeDataPoints: [
      { timeHours: 0, massGrams: 10.0 },
      { timeHours: 10, massGrams: 10.2 },
      { timeHours: 20, massGrams: 10.4 },
      { timeHours: 30, massGrams: 10.6 }
    ],
    exposedAreaM2: 0.005,
    thicknessMicrons: 50,
    testTemperatureC: 37.8,
    relativeHumidityHighSidePercent: 90,
    relativeHumidityLowSidePercent: 0
  });
  compareNumeric('Packaging', 'Basic', 'WVTR dry-cup linear', ref.packagingMigration.basic.wvtrDryCup, wvtrRes.wvtrGPerM2Day, 'g/(m2·day)', 1e-3, 1e-4);

  const otrRes = calculateOtr({
    oxygenPermeabilityMm: 20.0,
    thicknessMicrons: 50,
    exposedAreaM2: 0.01,
    temperatureC: 35.0,
    referenceTemperatureC: 23.0,
    activationEnergyO2KjPerMol: 40.0,
    oxygenPartialPressureDiffAtm: 0.21
  });
  compareNumeric('Packaging', 'Basic', 'Arrhenius OTR @35C', ref.packagingMigration.basic.otrArrhenius35C, otrRes.otrCm3PerM2Day, 'cm3/(m2·day)', 0.05, 5e-4);

  const lamRes = calculateLaminateBarrier([
    { materialId: 'l1', materialNameFa: 'لایه ۱', thicknessMicrons: 25, oxygenPermeabilityMm: 2.0, waterVaporPermeabilityMm: 0.5 },
    { materialId: 'l2', materialNameFa: 'لایه ۲', thicknessMicrons: 50, oxygenPermeabilityMm: 100.0, waterVaporPermeabilityMm: 1.0 }
  ]);
  compareNumeric('Packaging', 'M.Sc.', 'Laminate effective WVTR', ref.packagingMigration.msc.laminateEffWvtr, lamRes.effectiveWvtrGPerM2Day, 'g/(m2·day)', 1e-3, 1e-4);

  const fickRes = calculateFickianDiffusion({
    diffusionCoefficientM2PerSec: 1e-12,
    solubilityCoefficientCm3PerM3Pa: 0.5,
    thicknessMicrons: 100,
    concentrationHighSideGPerM3: 10,
    concentrationLowSideGPerM3: 0
  });
  compareNumeric('Packaging', 'M.Sc.', 'Fick lag time t_lag = L^2/6D', ref.packagingMigration.msc.fickLagTimeSec, fickRes.lagTimeSeconds, 's', 1.0, 1e-4);

  const migRes = calculateMigrationAssessment({
    materialTypeFa: 'HDPE پلی‌اتیلن سنگین',
    polymerMatrix: 'HDPE',
    simulant: 'simulant_D2',
    testTemperatureC: 40,
    testTimeHours: 240,
    contactAreaDm2: 6.0,
    foodVolumeKg: 1.0,
    evaporatedResidueMassGrams: 0.01,
    migrantNameFa: 'Irganox 1076 (Screening Test)',
    migrantMolecularWeightGPerMol: 300,
    initialMigrantConcentrationInPolymerMgPerKg: 1000,
    smlLimitMgPerKg: 6.0
  });
  compareNumeric('Packaging', 'Ph.D.', 'Piringer HDPE D_P* (m2/s)', ref.packagingMigration.phd.piringerHdpeDpM2S, migRes.piringerParametersUsed?.diffusionCoefficientM2PerSec ?? -1, 'm2/s', 1e-18, 5e-4);
}

// ---------------------------------------------------------------------------
// 6. Linear Programming Least-Cost Formulation (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n6. Linear Programming (Simplex) Verification');
{
  const lpBasic = solveFormulationLP({
    id: 'lp_basic',
    nameFa: 'مخلوط پروتئینی دو جزئی',
    nameEn: '2-Ingredient Blend',
    batchSizeKg: 100,
    categoryFa: 'تست',
    standardReference: 'Test',
    descriptionFa: 'Test',
    ingredients: [
      { id: 'w', nameFa: 'آب', nameEn: 'Water', categoryFa: 'آب و مایعات', costPerKg: 10, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 0, fatPercent: 0, moisturePercent: 100, ashPercent: 0, carbohydratePercent: 0, sodiumMgPer100g: 0, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' },
      { id: 'p', nameFa: 'پروتئین', nameEn: 'Protein', categoryFa: 'لبنیات', costPerKg: 500, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 80, fatPercent: 2, moisturePercent: 5, ashPercent: 3, carbohydratePercent: 10, sodiumMgPer100g: 200, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' }
    ],
    constraints: [
      { id: 'c_prot', nutrientKey: 'protein', nameFa: 'حداقل پروتئین', nameEn: 'Min Protein', unit: '%', minValue: 20, standardSourceFa: 'Test', isMandatory: true }
    ]
  });
  const protShare = lpBasic.ingredientShares.find((s) => s.ingredientId === 'p')?.percentage ?? -1;
  compareNumeric('LP_Simplex', 'Basic', 'Optimal protein concentrate %', ref.lpFormulation.basic.x2ProteinPct, protShare, '%', 1e-3, 1e-4);
  compareNumeric('LP_Simplex', 'Basic', 'Optimal cost/kg', ref.lpFormulation.basic.totalCostPerKg, lpBasic.totalCostPerKg, 'cost/kg', 0.05, 1e-4);
  const protShadow = lpBasic.shadowPrices.find((sp) => sp.constraintNameFa.includes('پروتئین'))?.shadowPrice ?? -1;
  compareNumeric('LP_Simplex', 'Basic', 'Dual shadow price (protein)', ref.lpFormulation.basic.shadowPriceProtein, Math.abs(protShadow), 'cost/%', 0.05, 5e-3);

  const lpMsc = solveFormulationLP({
    id: 'lp_msc',
    nameFa: 'استانداردسازی شیر',
    nameEn: 'Dairy Standardization',
    batchSizeKg: 1000,
    categoryFa: 'لبنیات',
    standardReference: 'Test',
    descriptionFa: 'Test',
    ingredients: [
      { id: 'cream', nameFa: 'خامه', nameEn: 'Cream', categoryFa: 'لبنیات', costPerKg: 300, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 2, fatPercent: 40.0, moisturePercent: 54.5, ashPercent: 0.5, carbohydratePercent: 3, sodiumMgPer100g: 30, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' },
      { id: 'skim', nameFa: 'شیر پس‌چرخ', nameEn: 'Skim', categoryFa: 'لبنیات', costPerKg: 40, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 3.5, fatPercent: 0.1, moisturePercent: 91.0, ashPercent: 0.7, carbohydratePercent: 4.7, sodiumMgPer100g: 45, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' },
      { id: 'nfdm', nameFa: 'پودر شیر بدون چربی', nameEn: 'NFDM', categoryFa: 'لبنیات', costPerKg: 250, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 35, fatPercent: 1.0, moisturePercent: 4.0, ashPercent: 8.0, carbohydratePercent: 52, sodiumMgPer100g: 500, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' }
    ],
    constraints: [
      { id: 'c_fat', nutrientKey: 'fat', nameFa: 'حداقل چربی', nameEn: 'Min Fat', unit: '%', minValue: 3.5, standardSourceFa: 'Test', isMandatory: true },
      { id: 'c_moist', nutrientKey: 'moisture', nameFa: 'حداکثر رطوبت', nameEn: 'Max Moisture', unit: '%', maxValue: 87.5, standardSourceFa: 'Test', isMandatory: true }
    ]
  });
  compareNumeric('LP_Simplex', 'M.Sc.', '3-var dairy LCF optimal cost', ref.lpFormulation.msc.totalCostPerKg, lpMsc.totalCostPerKg, 'cost/kg', 0.1, 1e-3);

  const lpInf = solveFormulationLP({
    id: 'lp_inf',
    nameFa: 'تست ناممکن',
    nameEn: 'Infeasible',
    batchSizeKg: 100,
    categoryFa: 'تست',
    standardReference: 'Test',
    descriptionFa: 'Test',
    ingredients: [
      { id: 'w', nameFa: 'آب', nameEn: 'Water', categoryFa: 'آب و مایعات', costPerKg: 10, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 0, fatPercent: 0, moisturePercent: 100, ashPercent: 0, carbohydratePercent: 0, sodiumMgPer100g: 0, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' },
      { id: 'p', nameFa: 'پودر', nameEn: 'Powder', categoryFa: 'لبنیات', costPerKg: 200, costCurrency: 'تومان', priceDate: '2026-01-01', proteinPercent: 35, fatPercent: 1, moisturePercent: 4, ashPercent: 8, carbohydratePercent: 52, sodiumMgPer100g: 400, minPercent: 0, maxPercent: 100, compositionSource: 'Exact' }
    ],
    constraints: [
      { id: 'c_prot_hi', nutrientKey: 'protein', nameFa: 'پروتئین غیرممکن', nameEn: 'Impossible Protein', unit: '%', minValue: 60, standardSourceFa: 'Test', isMandatory: true }
    ]
  });
  assertCondition(!lpInf.isFeasible && (lpInf.infeasibility?.conflictingConstraints.length ?? 0) > 0, '[Ph.D.] LP Simplex detects infeasible protein > max ingredient bound cleanly');
}

// ---------------------------------------------------------------------------
// 7. Statistics & Metrology (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n7. Statistics & Metrology Verification');
{
  const desc = computeAdvancedDescriptiveStats([10, 12, 14, 16, 18], 'x', 'X');
  compareNumeric('Statistics', 'Basic', 'Descriptive Mean', ref.statistics.basic.mean, desc.mean, 'unit', 1e-3, 1e-4);
  compareNumeric('Statistics', 'Basic', 'Descriptive SD', ref.statistics.basic.sd, desc.standardDeviation, 'unit', 1e-3, 1e-4);

  const corrPerfect = calculateCorrelationAndRegression([
    { x: 1, y: 2 },
    { x: 2, y: 4 },
    { x: 3, y: 6 },
    { x: 4, y: 8 }
  ]);
  assertCondition(corrPerfect.pearsonR === 1 && corrPerfect.tStatistic === Infinity && corrPerfect.pValue === 0, '[Basic] Pearson r=1.0 returns tStatistic=Infinity and pValue=0');

  const grubbs = detectOutliers([10.0, 10.2, 9.8, 10.1, 25.0], 'g', 'Grubbs');
  compareNumeric('Statistics', 'Basic', 'Grubbs G statistic', ref.statistics.basic.grubbsG, grubbs.grubbsTestResult?.gStatistic ?? -1, '-', 0.01, 1e-3);

  const anovaDirect = calculateOneWayAnovaFromGroups([
    { name: 'G1', values: [10, 11, 12] },
    { name: 'G2', values: [15, 16, 17] },
    { name: 'G3', values: [25, 26, 27] }
  ]);
  compareNumeric('Statistics', 'M.Sc.', 'ANOVA F-statistic', ref.statistics.msc.anovaF, anovaDirect.fStatistic, '-', 0.01, 1e-4);
  compareNumeric('Statistics', 'M.Sc.', 'ANOVA exact F p-value', ref.statistics.msc.anovaP, anovaDirect.pValue, '-', 1e-5, 1e-2);

  const fullAnova = calculateOneWayAnova(
    {
      id: 'ds_tukey',
      title: 'Tukey Verification',
      description: 'Test',
      foodMatrix: 'Dairy',
      designType: 'crd',
      responseVariable: { name: 'Score', unit: '-' },
      independentFactors: [{ id: 'f1', name: 'Treatment' }],
      groups: [
        { id: 'g1', name: 'G1', replicates: [{ id: '1', repNumber: 1, rawValue: 10 }, { id: '2', repNumber: 2, rawValue: 11 }, { id: '3', repNumber: 3, rawValue: 12 }] },
        { id: 'g2', name: 'G2', replicates: [{ id: '4', repNumber: 1, rawValue: 15 }, { id: '5', repNumber: 2, rawValue: 16 }, { id: '6', repNumber: 3, rawValue: 17 }] },
        { id: 'g3', name: 'G3', replicates: [{ id: '7', repNumber: 1, rawValue: 25 }, { id: '8', repNumber: 2, rawValue: 26 }, { id: '9', repNumber: 3, rawValue: 27 }] }
      ],
      alphaLevel: 0.05,
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01'
    },
    'tukey_hsd'
  );
  const comp12 = fullAnova.postHoc.comparisons.find((c) => c.groupA === 'G1' && c.groupB === 'G2');
  compareNumeric('Statistics', 'M.Sc.', 'Tukey HSD q-stat (G1 vs G2)', ref.statistics.msc.tukeyQ12, comp12?.qOrTStat ?? -1, '-', 0.01, 1e-3);
  compareNumeric('Statistics', 'M.Sc.', 'Tukey HSD Studentized Range p', ref.statistics.msc.tukeyP12, comp12?.pValue ?? -1, '-', 5e-4, 0.05);

  const kwTied = calculateOneWayAnova({
    id: 'ds_kw',
    title: 'Kruskal-Wallis Tie Test',
    description: 'Test',
    foodMatrix: 'Test',
    designType: 'crd',
    responseVariable: { name: 'Rank', unit: '-' },
    independentFactors: [{ id: 'f1', name: 'Treatment' }],
    groups: [
      { id: 'A', name: 'A', replicates: [1, 2, 2, 3].map((v, idx) => ({ id: `a${idx}`, repNumber: idx + 1, rawValue: v })) },
      { id: 'B', name: 'B', replicates: [2, 4, 5, 5].map((v, idx) => ({ id: `b${idx}`, repNumber: idx + 1, rawValue: v })) },
      { id: 'C', name: 'C', replicates: [6, 7, 7, 8].map((v, idx) => ({ id: `c${idx}`, repNumber: idx + 1, rawValue: v })) }
    ],
    alphaLevel: 0.05,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01'
  });
  compareNumeric('Statistics', 'M.Sc.', 'Kruskal-Wallis H (tie-corrected)', ref.statistics.msc.kruskalH, kwTied.nonParametricKruskalWallis?.hStatistic ?? -1, '-', 0.01, 1e-3);
  compareNumeric('Statistics', 'M.Sc.', 'Kruskal-Wallis Chi2 p-value', ref.statistics.msc.kruskalP, kwTied.nonParametricKruskalWallis?.pValue ?? -1, '-', 5e-4, 0.02);

  const polyFit = fitRegressionModel(
    [0, 1, 2, 3, 4, 5].map((x) => ({ x, y: 2 + 3 * x + 0.5 * x * x })),
    'polynomial_2'
  );
  assertCondition(polyFit.rSquared > 0.999 && Math.abs(polyFit.pValue) < 1e-4, '[Ph.D.] Polynomial quadratic OLS achieves R2>0.999 and non-swapped F pValue<1e-4');

  const gumSum = calculateUncertaintyPropagation('sum_difference', [
    { label: 'm1', value: 10, uncertainty: 0.3 },
    { label: 'm2', value: 20, uncertainty: 0.4 }
  ]);
  compareNumeric('Statistics', 'Ph.D.', 'GUM combined uncertainty (sum)', ref.statistics.phd.gumSumCombined, gumSum.combinedUncertaintyAbsolute, 'unit', 1e-3, 1e-4);
  compareNumeric('Statistics', 'Ph.D.', 'GUM expanded uncertainty k=2', ref.statistics.phd.gumSumExpandedK2, gumSum.expandedUncertaintyK2, 'unit', 1e-3, 1e-4);

  const gumProd = calculateUncertaintyPropagation('product_quotient', [
    { label: 'a', value: 10, uncertainty: 0.1 },
    { label: 'b', value: 20, uncertainty: 0.4 }
  ]);
  compareNumeric('Statistics', 'Ph.D.', 'GUM combined uncertainty (prod)', ref.statistics.phd.gumProdCombined, gumProd.combinedUncertaintyAbsolute, 'unit', 0.01, 1e-3);
}

// ---------------------------------------------------------------------------
// 8. Engineering Numerical Solvers (Basic / M.Sc. / Ph.D.)
// ---------------------------------------------------------------------------
console.log('\n8. Engineering Numerical Solvers Verification');
{
  const evap = PROBLEM_EVAPORATOR_ECONOMY.solve({
    F: 10000,
    x_F: 10,
    x_L: 50,
    T_F: 35,
    T_1: 60,
    T_S: 110,
    U: 1800
  });
  compareNumeric('Engineering', 'Basic', 'Evaporator Steam Economy', ref.engineeringSolvers.basic.evaporatorEconomy, Number(evap.finalResult.value), 'kg/kg', 1e-3, 1e-4);

  const psych = PROBLEM_PSYCHROMETRICS_DRYING.solve({ T_db: 65, RH: 25, P_atm: 101.325 });
  compareNumeric('Engineering', 'Basic', 'Psychrometrics Humidity Ratio W', ref.engineeringSolvers.basic.psychrometricsWGPerKg, Number(psych.finalResult.value), 'g/kg', 0.05, 5e-4);

  const cole = PROBLEM_NEWTON_COLEBROOK.solve({
    '\\text{Re}': 45000,
    D: 0.05,
    '\\varepsilon': 4.5e-5,
    f_0: 0.02,
    '\\text{Tol}': 1e-6
  });
  compareNumeric('Engineering', 'M.Sc.', 'Colebrook-White Darcy f', ref.engineeringSolvers.msc.colebrookDarcyF, Number(cole.finalResult.value), '-', 1e-5, 1e-4);

  const mat = PROBLEM_MATRIX_MASS_BALANCE.solve({
    M_target: 1000,
    Fat_target: 3.5,
    Solids_target: 12.5,
    Fat_1: 40.0,
    Solids_3: 96.0
  });
  assertCondition(
    mat.finalResult.displayFormatted.includes(ref.engineeringSolvers.msc.dairyCreamKg.toFixed(1)),
    '[M.Sc.] 3x3 Dairy mass balance matches Python Gaussian solution',
    `expected ${ref.engineeringSolvers.msc.dairyCreamKg.toFixed(1)}, got ${mat.finalResult.displayFormatted}`
  );

  // RK4 thermal kinetics with partial final step test (t_total=30, h=2)
  const rk4 = PROBLEM_ODE_RK4_KINETICS.solve({
    C_0: 50.0,
    k: 0.045,
    n: 1.0,
    t_total: 30.0,
    h: 2.0
  });
  compareNumeric('Engineering', 'Ph.D.', 'RK4 1st-order decay C(30)', ref.engineeringSolvers.phd.rk4AnalyticalC30, Number(rk4.finalResult.value), 'mg/100g', 1e-4, 1e-4);

  const gabRoot = PROBLEM_BISECTION_WATER_ACTIVITY.solve({
    m_target: 11.5,
    m_0: 6.8,
    C: 19.5,
    K: 0.85,
    '\\text{Tol}': 1e-4
  });
  compareNumeric('Engineering', 'Ph.D.', 'Bisection GAB water activity aw', ref.engineeringSolvers.phd.gabBisectionAw, Number(gabRoot.finalResult.value), '-', 2e-4, 1e-3);

  const plankEng = PROBLEM_PLANK_FREEZING.solve({
    a: 0.04,
    '\\text{Geom}': 1,
    T_a: -30,
    T_f: -1.5,
    h: 30,
    '\\rho_f': 960,
    '\\Delta H_f': 260,
    k_f: 1.6
  });
  compareNumeric('Engineering', 'Basic', 'Engineering Plank slab time (hr)', ref.freezingThawing.basic.plankSlabMin / 60.0, Number(plankEng.finalResult.value), 'hours', 1e-3, 1e-4);

  const mrEng = PROBLEM_METZNER_REED_FLOW.solve({
    n: 0.6,
    K: 2.5,
    '\\rho': 1050,
    D: 0.05,
    v: ref.rheologyHydraulics.basic.velocityMs,
    L: 30,
    '\\eta_{pump}': 70
  });
  compareNumeric('Engineering', 'M.Sc.', 'Engineering Metzner-Reed dP (bar)', ref.rheologyHydraulics.msc.powerLawDeltaPPa / 1e5, Number(mrEng.finalResult.value), 'bar', 1e-4, 1e-3);
}

// ---------------------------------------------------------------------------
// 9. Standards Scope, RAG Refusal & Metadata, QC Unknown, & ISO 17025 Honesty
// ---------------------------------------------------------------------------
console.log('\n9. Standards Scope, RAG Honesty, QC Unknown & ISO 17025 Credibility');
{
  const iso19662 = findSourceByStandardNumber('ISO 19662');
  const iso1211 = findSourceByStandardNumber('ISO 1211');
  const iso23318 = findSourceByStandardNumber('ISO 23318');
  const iso712_2009 = MASTER_SCIENTIFIC_SOURCES.find((s) => s.id === 'src-iso-712');
  const iso712_1 = MASTER_SCIENTIFIC_SOURCES.find((s) => s.id === 'src_iso_712_1');
  const iso712_2 = MASTER_SCIENTIFIC_SOURCES.find((s) => s.id === 'src_iso_712_2');

  assertCondition(
    !!iso19662 && iso19662.standardStatus === 'Current' && (iso19662.scopeFa.includes('هموژنیزه') || /homogenized/i.test(iso19662.scopeFa)),
    'ISO 19662:2018 is Current and explicitly documents exclusion of homogenized/UHT milk'
  );
  assertCondition(
    !!iso1211 && iso1211.standardStatus === 'Withdrawn' && (iso1211.replacedByStandard || '').includes('23318'),
    'ISO 1211:2010 is Withdrawn and replaced by ISO 23318:2022'
  );
  assertCondition(
    !!iso23318 && iso23318.standardStatus === 'Current' && (iso23318.url || '').includes('75226'),
    'ISO 23318:2022 (IDF 249:2022) is Current with official ISO URL 75226'
  );
  assertCondition(
    !!iso712_2009 && iso712_2009.standardStatus === 'Superseded' &&
      (iso712_2009.replacedByStandard || '').includes('712-1:2024') &&
      (iso712_2009.replacedByStandard || '').includes('712-2:2024'),
    'ISO 712:2009 is Superseded by ISO 712-1:2024 & ISO 712-2:2024'
  );
  assertCondition(
    !!iso712_1 && iso712_1.standardStatus === 'Current' && !!iso712_2 && iso712_2.standardStatus === 'Current' &&
      (iso712_2.scopeFa.includes('ذرت') || /maize/i.test(iso712_2.scopeFa)),
    'ISO 712-1:2024 & ISO 712-2:2024 are Current and ISO 712-2 excludes maize and pulses'
  );

  // Gerber experiment & chemistry & troubleshooting alignment
  const gerberExp = VERIFIED_BENCHMARK_EXPERIMENTS.find((e) => e.code === 'EXP-DRY-009');
  assertCondition(
    !!gerberExp &&
      gerberExp.standardReference.standardNumber.includes('19662') &&
      gerberExp.standardReference.standardNumber.includes('23318') &&
      gerberExp.scope.includes('هموژنیزه') &&
      !gerberExp.standardReference.standardNumber.startsWith('ISO 2446'),
    'EXP-DRY-009 Gerber protocol uses ISO 19662:2018 & directs homogenized/UHT milk to ISO 23318:2022'
  );

  const chemGerber = FOOD_CHEMISTRY_TESTS_DATABASE.find((t) => JSON.stringify(t).includes('19662'));
  assertCondition(!!chemGerber, 'Food chemistry Gerber entry aligns with ISO 19662:2018');

  const trGerber = VERIFIED_LAB_ERRORS_DATABASE.find((c) => JSON.stringify(c).includes('23318'));
  assertCondition(!!trGerber, 'Troubleshooting knowledge base documents homogenized milk Gerber bias -> ISO 23318:2022');

  // Discrepancy detector on outdated/homogenized response
  const diag = analyzeScientificResponse(
    'برای اندازه‌گیری چربی شیر هموژنیزه و UHT از روش ژربر ISO 19662 استفاده می‌کنیم.',
    'چربی شیر UHT'
  );
  assertCondition(
    diag.discrepancyAlerts.some((d) => d.id === 'disc-gerber-homogenized-milk') &&
      diag.citedSources.every((s) => s.standardStatus !== undefined && s.editionOrVersion !== undefined),
    'analyzeScientificResponse flags homogenized milk Gerber error and attaches editionOrVersion & standardStatus'
  );

  // RAG validator: Withdrawn / Superseded / Unverified chunks CANNOT grant VERIFIED tier
  const intentSample: RagIntentResult = {
    type: 'test_method',
    labelFa: 'روش آزمون',
    confidence: 0.9,
    extractedKeywords: ['چربی', 'شیر']
  };
  const withdrawnChunk: RagRankedChunk = {
    id: 'chk_1211',
    sourceId: 'src_iso_1211',
    sourceTitle: 'ISO 1211:2010',
    sourceType: 'iso_standard',
    standardNumber: 'ISO 1211:2010',
    editionOrVersion: '2nd Ed. (2010)',
    standardStatus: 'Withdrawn',
    replacedByStandard: 'ISO 23318:2022 (IDF 249:2022)',
    sectionHeading: 'Scope',
    evidenceLimitations: 'این استاندارد باطل شده و با ISO 23318:2022 جایگزین شده است.',
    isOcr: false,
    isVerified: true,
    text: 'روش آزمون تیتراسیون و وزن‌سنجی چربی شیر با معرف و دستور کار استاندارد.',
    characterCount: 72,
    keywordScore: 0.9,
    semanticScore: 0.9,
    hybridScore: 0.9,
    priorityMultiplier: 1.4,
    finalRankScore: 1.26,
    matchedTerms: ['چربی', 'شیر'],
    sourceConfidence: 'verified'
  };
  const valWithdrawn = validateRagEvidence('روش آزمون چربی شیر', intentSample, [withdrawnChunk], DEFAULT_RAG_CONFIG);
  assertCondition(
    valWithdrawn.tier === 'UNVERIFIED' && valWithdrawn.versionAlerts.length > 0 && !!valWithdrawn.warningNoticeFa,
    'RAG validateRagEvidence refuses VERIFIED tier when chunk standardStatus === Withdrawn'
  );

  const emptyVal = validateRagEvidence('سوال بدون سند', intentSample, [], DEFAULT_RAG_CONFIG);
  assertCondition(
    emptyVal.tier === 'UNVERIFIED' && emptyVal.level === 'insufficient' && !!emptyVal.warningNoticeFa,
    'RAG validateRagEvidence explicitly warns & refuses confirmation when zero chunks exist'
  );

  // Experiment QC engine partial unknown test (must return unknown, not pass)
  const qcRes = evaluateSessionQC(
    [
      {
        id: 'qc_1',
        type: 'blank',
        titleFa: 'شاهد حلال',
        descriptionFa: 'شاهد',
        sourceReference: 'GLP',
        isRequired: true,
        acceptanceCriteria: { specified: true, descriptionFa: 'حداکثر 0.05%', maxValue: 0.05, comparisonType: 'max', unit: '%' }
      },
      {
        id: 'qc_2',
        type: 'replicate',
        titleFa: 'تکرار دوم',
        descriptionFa: 'تکرار',
        sourceReference: 'GLP',
        isRequired: true,
        acceptanceCriteria: { specified: true, descriptionFa: 'حداکثر 0.1%', maxValue: 0.1, comparisonType: 'max', unit: '%' }
      }
    ],
    {
      qc_1: { value: 0.01 }
      // qc_2 omitted -> partial QC session
    }
  );
  assertCondition(
    qcRes.overallStatus === 'unknown' && qcRes.items.qc_1.evaluatedStatus === 'pass' && qcRes.items.qc_2.evaluatedStatus === 'unknown',
    'Experiment QC engine returns overallStatus="unknown" on partial evaluation without fabricated pass'
  );

  // Ensure zero deceptive ISO 17025 accreditation or official CoA certificate issuance wording remains in src/
  const srcFiles = collectFilesRecursive(path.resolve('src'), ['.ts', '.tsx']);
  const forbiddenPatterns = [
    'ISO 17025 Compliant',
    'سرممیز ISO 17025',
    'تصدیق نهایی و صدور گواهی آزمون',
    'Part 29 • ISO 17025'
  ];
  const offendingHits: string[] = [];
  for (const f of srcFiles) {
    if (f.endsWith('part60IndependentAuditTests.ts')) continue;
    const text = fs.readFileSync(f, 'utf-8');
    for (const pat of forbiddenPatterns) {
      if (text.includes(pat)) {
        offendingHits.push(`${path.relative(process.cwd(), f)} -> "${pat}"`);
      }
    }
  }
  assertCondition(
    offendingHits.length === 0,
    'Zero deceptive ISO 17025 accreditation / official test certificate claims remain in src/',
    offendingHits.join('; ')
  );
}

console.log('\n----------------------------------------------------------------------------');
console.log(`Part 60 Independent Audit Summary: ${passed} passed, ${failed} failed (Total: ${passed + failed})`);
console.log('----------------------------------------------------------------------------\n');

if (failed > 0) {
  process.exit(1);
}
