/**
 * Food Science AI - Statistical Probability Distributions
 * Exact numerical functions for Student's t, Snedecor's F, Normal,
 * Chi-Square, and Studentized Range distributions.
 */

// Natural log of the Gamma function via Lanczos approximation
export function logGamma(z: number): number {
  if (z <= 0) return 0;
  const c = [
    76.18009172947146,
    -86.50532032941677,
    24.01409824083091,
    -1.231739572450155,
    0.001208650973866179,
    -0.000005395239384953
  ];
  let x = z;
  let y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < 6; j++) {
    y += 1;
    ser += c[j] / y;
  }
  return -tmp + Math.log(2.5066282746310005 * ser / x);
}

export function gamma(z: number): number {
  return Math.exp(logGamma(z));
}

// Continued fraction representation of Regularized Incomplete Beta function I_x(a, b)
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  // Symmetry transformation
  if (x > (a + 1) / (a + b + 2)) {
    return 1 - incompleteBeta(1 - x, b, a);
  }

  const factor = Math.exp(
    a * Math.log(x) +
    b * Math.log(1 - x) -
    logGamma(a) -
    logGamma(b) +
    logGamma(a + b)
  ) / a;

  // Lentz's method for continued fraction
  const maxIterations = 200;
  const epsilon = 1e-14;
  let c = 1.0;
  let d = 1.0 - (a + b) * x / (a + 1);
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1.0 / d;
  let h = d;

  for (let m = 1; m <= maxIterations; m++) {
    const m2 = 2 * m;
    
    // Even step
    let numerator = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1.0 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1.0 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1.0 / d;
    h *= d * c;

    // Odd step
    numerator = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1.0 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1.0 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1.0 / d;
    const del = d * c;
    h *= del;

    if (Math.abs(del - 1.0) < epsilon) break;
  }

  return factor * h;
}

// Standard Normal CDF (Gauss error function approximation)
export function standardNormalCDF(z: number): number {
  const b1 = 0.319381530;
  const b2 = -0.356563782;
  const b3 = 1.781477937;
  const b4 = -1.821255978;
  const b5 = 1.330274429;
  const p = 0.2316419;
  const c2 = 0.3989422804014327; // 1 / sqrt(2*pi)

  if (z >= 0) {
    const t = 1.0 / (1.0 + p * z);
    return 1.0 - c2 * Math.exp(-z * z / 2.0) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  } else {
    const t = 1.0 / (1.0 - p * z);
    return c2 * Math.exp(-z * z / 2.0) * t * (t * (t * (t * (t * b5 + b4) + b3) + b2) + b1);
  }
}

// Inverse standard normal CDF (Acklam approximation, accuracy > 1e-9)
export function inverseNormalCDF(p: number): number {
  if (p <= 0) return -8.0;
  if (p >= 1) return 8.0;

  const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
  const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
  const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
  const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];

  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
}

// Student's t-distribution two-tailed p-value
export function studentTPValue(t: number, df: number): number {
  if (df <= 0) return 1.0;
  const absT = Math.abs(t);
  const x = df / (df + absT * absT);
  const p = incompleteBeta(x, df / 2, 0.5);
  return Math.min(1.0, Math.max(0.0, p));
}

// Critical t-value for given alpha and degrees of freedom (two-tailed)
export function criticalT(alpha: number, df: number): number {
  if (df <= 0) return 1.96;
  // Use Cornish-Fisher expansion / bisection for high accuracy
  const p = 1.0 - alpha / 2.0;
  const z = inverseNormalCDF(p);

  // Initial estimate via Hill approximation
  const z2 = z * z;
  const tApprox = z + (z * z2 + z) / (4 * df) + (5 * z * z2 * z2 + 16 * z * z2 + 3 * z) / (96 * df * df);

  // Refine using Newton-Raphson or Bisection
  let t = tApprox;
  for (let i = 0; i < 15; i++) {
    const pCurrent = 1.0 - studentTPValue(t, df) / 2.0;
    const err = pCurrent - p;
    if (Math.abs(err) < 1e-8) break;
    // Derivative of Student t CDF
    const dt = Math.exp(
      logGamma((df + 1) / 2) -
      logGamma(df / 2)
    ) * Math.pow(1 + (t * t) / df, -(df + 1) / 2) / Math.sqrt(Math.PI * df);
    if (dt > 1e-12) {
      t -= err / dt;
    } else {
      break;
    }
  }
  return Math.abs(t);
}

// Snedecor's F-distribution p-value: P(F >= fVal | df1, df2)
export function fDistributionPValue(fVal: number, df1: number, df2: number): number {
  if (fVal <= 0 || df1 <= 0 || df2 <= 0) return 1.0;
  const x = df2 / (df2 + df1 * fVal);
  const p = incompleteBeta(x, df2 / 2, df1 / 2);
  return Math.min(1.0, Math.max(0.0, p));
}

// Critical F value for alpha, df1, df2
export function criticalF(alpha: number, df1: number, df2: number): number {
  if (df1 <= 0 || df2 <= 0) return 1.0;
  // Bisection search between 0.01 and 1000
  let low = 0.001;
  let high = 1000.0;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    const p = fDistributionPValue(mid, df1, df2);
    if (p > alpha) {
      low = mid;
    } else {
      high = mid;
    }
    if (high - low < 1e-6) break;
  }
  return (low + high) / 2;
}

// Regularized upper incomplete gamma Q(a, x) = 1 - P(a, x)
export function upperIncompleteGammaQ(a: number, x: number): number {
  if (x <= 0) return 1.0;
  if (a <= 0) return 0.0;

  const gln = logGamma(a);
  if (x < a + 1.0) {
    // Series representation for P(a, x)
    let ap = a;
    let sum = 1.0 / a;
    let del = sum;
    for (let n = 1; n <= 300; n++) {
      ap += 1.0;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
    }
    const pLower = sum * Math.exp(-x + a * Math.log(x) - gln);
    return Math.min(1.0, Math.max(0.0, 1.0 - pLower));
  }

  // Lentz's continued fraction for Q(a, x)
  const FPMIN = 1e-30;
  let b = x + 1.0 - a;
  let c = 1.0 / FPMIN;
  let d = 1.0 / (Math.abs(b) < FPMIN ? FPMIN : b);
  let h = d;
  for (let i = 1; i <= 300; i++) {
    const an = -i * (i - a);
    b += 2.0;
    d = an * d + b;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = b + an / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1.0 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1.0) < 1e-14) break;
  }
  const qUpper = Math.exp(-x + a * Math.log(x) - gln) * h;
  return Math.min(1.0, Math.max(0.0, qUpper));
}

// Chi-Square distribution p-value: P(X^2 >= chiSq | df)
export function chiSquarePValue(chiSq: number, df: number): number {
  if (chiSq <= 0 || df <= 0) return 1.0;
  return upperIncompleteGammaQ(df / 2.0, chiSq / 2.0);
}

// Critical Grubbs test value G_crit for n observations at alpha = 0.05
export function grubbsCriticalValue(n: number, alpha: number = 0.05): number {
  if (n < 3) return 1.15;
  const df = n - 2;
  const tVal = criticalT(alpha / (2 * n), df);
  const g = ((n - 1) / Math.sqrt(n)) * Math.sqrt((tVal * tVal) / (n - 2 + tVal * tVal));
  return g;
}

// Critical Dixon Q values for small sample sizes (95% confidence, n = 3 to 10)
export const DIXON_Q_CRITICAL_95: Record<number, number> = {
  3: 0.970,
  4: 0.829,
  5: 0.710,
  6: 0.625,
  7: 0.568,
  8: 0.526,
  9: 0.493,
  10: 0.466
};

// 16-point Gauss-Legendre nodes & weights on [-1, 1]
const GL16_NODES = [
  -0.9894009349916499, -0.9445750230732326, -0.8656312023878318, -0.7554044083550030,
  -0.6178762444026438, -0.4580167776572274, -0.2816035507792589, -0.0950125098376374,
   0.0950125098376374,  0.2816035507792589,  0.4580167776572274,  0.6178762444026438,
   0.7554044083550030,  0.8656312023878318,  0.9445750230732326,  0.9894009349916499
];
const GL16_WEIGHTS = [
  0.0271524594117541, 0.0622535239386479, 0.0951585116824928, 0.1246289712555339,
  0.1495959888165767, 0.1691565193950025, 0.1826034150449236, 0.1894506104550685,
  0.1894506104550685, 0.1826034150449236, 0.1691565193950025, 0.1495959888165767,
  0.1246289712555339, 0.0951585116824928, 0.0622535239386479, 0.0271524594117541
];

function normalRangeCDF(w: number, k: number): number {
  if (w <= 0) return 0.0;
  const invSqrt2Pi = 0.3989422804014327;
  // Integrate z over [-6.0, 6.0] using composite 2x16-point Gauss-Legendre
  let total = 0.0;
  const spans: [number, number][] = [[-6.0, 0.0], [0.0, 6.0]];
  for (const [a, b] of spans) {
    const mid = 0.5 * (a + b);
    const half = 0.5 * (b - a);
    let sub = 0.0;
    for (let i = 0; i < 16; i++) {
      const z = mid + half * GL16_NODES[i];
      const phiZ = invSqrt2Pi * Math.exp(-0.5 * z * z);
      const diffCdf = Math.max(0.0, standardNormalCDF(z + w) - standardNormalCDF(z));
      sub += GL16_WEIGHTS[i] * phiZ * Math.pow(diffCdf, k - 1);
    }
    total += half * sub;
  }
  return Math.min(1.0, Math.max(0.0, k * total));
}

// Studentized Range CDF: P(Q <= q | k groups, dfError)
export function studentizedRangeCDF(q: number, k: number, dfError: number): number {
  if (q <= 0 || k < 2) return 0.0;
  if (dfError > 200) {
    return normalRangeCDF(q, k);
  }
  const halfNu = 0.5 * dfError;
  const logConst = Math.log(2.0) + halfNu * Math.log(halfNu) - logGamma(halfNu);
  const stdS = 1.0 / Math.sqrt(2.0 * dfError);
  const sMin = Math.max(1e-4, 1.0 - 5.5 * stdS);
  const sMax = Math.max(2.5, 1.0 + 6.5 * stdS);
  const mid = 0.5 * (sMin + sMax);
  const half = 0.5 * (sMax - sMin);

  let cdf = 0.0;
  for (let i = 0; i < 16; i++) {
    const s = mid + half * GL16_NODES[i];
    const logPdf = logConst + (dfError - 1.0) * Math.log(s) - halfNu * s * s;
    const pdf = Math.exp(logPdf);
    cdf += GL16_WEIGHTS[i] * pdf * normalRangeCDF(q * s, k);
  }
  return Math.min(1.0, Math.max(0.0, half * cdf));
}

// Studentized Range upper-tail p-value: P(Q >= q | k groups, dfError)
export function studentizedRangePValue(q: number, k: number, dfError: number): number {
  if (q <= 0) return 1.0;
  return Math.min(1.0, Math.max(0.0, 1.0 - studentizedRangeCDF(q, k, dfError)));
}

// Studentized Range (q) critical value for Tukey's HSD & Duncan's MRT
export function studentizedRangeCriticalQ(k: number, dfError: number, alpha: number = 0.05): number {
  if (dfError <= 0 || k < 2) return 2.77;
  if (alpha <= 0) return 20.0;
  if (alpha >= 1) return 0.0;

  let low = 0.1;
  let high = dfError <= 2 ? 40.0 : 18.0;
  while (studentizedRangePValue(high, k, dfError) > alpha && high < 200) {
    high *= 2.0;
  }

  for (let iter = 0; iter < 36; iter++) {
    const mid = 0.5 * (low + high);
    const p = studentizedRangePValue(mid, k, dfError);
    if (p > alpha) {
      low = mid;
    } else {
      high = mid;
    }
    if (high - low < 1e-5) break;
  }
  return 0.5 * (low + high);
}
