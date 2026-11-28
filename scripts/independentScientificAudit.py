#!/usr/bin/env python3
"""
Independent Pure-Python 3.11 Reference Verification Solver for FoodSci AI (Part 60 Audit).
Uses ONLY Python standard library (math, statistics, json, sys) — zero numpy/scipy/external dependencies,
providing an independent cross-language mathematical reference across 8 quantitative domains x 3 tiers:
  - Basic (کارشناسی / پایه)
  - M.Sc. (کارشناسی ارشد)
  - Ph.D. / Research (دکتری / پژوهشی)

Usage:
  python3 scripts/independentScientificAudit.py          # Human-readable summary
  python3 scripts/independentScientificAudit.py --json   # Machine-readable JSON reference payload
"""

import json
import math
import statistics
import sys
from typing import Any, Dict, List, Tuple


# ---------------------------------------------------------------------------
# Pure-Python Special Functions (for independent statistical reference)
# ---------------------------------------------------------------------------

def norm_cdf(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def norm_pdf(z: float) -> float:
    return math.exp(-0.5 * z * z) / math.sqrt(2.0 * math.pi)


def reg_inc_beta(x: float, a: float, b: float) -> float:
    """Regularized incomplete beta I_x(a, b) via Lentz's continued fraction (Numerical Recipes)."""
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    lbeta = math.lgamma(a) + math.lgamma(b) - math.lgamma(a + b)
    front = math.exp(math.log(x) * a + math.log(1.0 - x) * b - lbeta)

    def cf(xx: float, aa: float, bb: float) -> float:
        max_iter = 200
        eps = 3.0e-12
        fpmin = 1.0e-30
        qab = aa + bb
        qap = aa + 1.0
        qam = aa - 1.0
        c = 1.0
        d = 1.0 - qab * xx / qap
        if abs(d) < fpmin:
            d = fpmin
        d = 1.0 / d
        h = d
        for m in range(1, max_iter + 1):
            m2 = 2 * m
            aa_num = m * (bb - m) * xx / ((qam + m2) * (aa + m2))
            d = 1.0 + aa_num * d
            if abs(d) < fpmin:
                d = fpmin
            c = 1.0 + aa_num / c
            if abs(c) < fpmin:
                c = fpmin
            d = 1.0 / d
            h *= d * c
            aa_num = -(aa + m) * (qab + m) * xx / ((aa + m2) * (qap + m2))
            d = 1.0 + aa_num * d
            if abs(d) < fpmin:
                d = fpmin
            c = 1.0 + aa_num / c
            if abs(c) < fpmin:
                c = fpmin
            d = 1.0 / d
            delta = d * c
            h *= delta
            if abs(delta - 1.0) < eps:
                break
        return h

    if x < (a + 1.0) / (a + b + 2.0):
        return front * cf(x, a, b) / a
    return 1.0 - (front * cf(1.0 - x, b, a) / b)


def f_cdf_p_value(f_val: float, df1: int, df2: int) -> float:
    if f_val <= 0.0:
        return 1.0
    x = (df2) / (df2 + df1 * f_val)
    return reg_inc_beta(x, 0.5 * df2, 0.5 * df1)


def student_t_p_value(t_val: float, df: int) -> float:
    if not math.isfinite(t_val):
        return 0.0
    x = df / (df + t_val * t_val)
    return reg_inc_beta(x, 0.5 * df, 0.5)


def upper_inc_gamma_q(a: float, x: float) -> float:
    """Upper regularized incomplete gamma Q(a, x) = 1 - P(a, x)."""
    if x <= 0.0:
        return 1.0
    if x < a + 1.0:
        ap = a
        term = 1.0 / a
        total = term
        for _ in range(300):
            ap += 1.0
            term *= x / ap
            total += term
            if abs(term) <= abs(total) * 1e-13:
                break
        p_low = total * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return max(0.0, min(1.0, 1.0 - p_low))
    # Lentz CF
    b = x + 1.0 - a
    c = 1.0 / 1e-30
    d = 1.0 / b
    h = d
    for i in range(1, 300):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < 1e-30:
            d = 1e-30
        c = b + an / c
        if abs(c) < 1e-30:
            c = 1e-30
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-13:
            break
    q = math.exp(-x + a * math.log(x) - math.lgamma(a)) * h
    return max(0.0, min(1.0, q))


def chi_square_p_value(chi2: float, df: int) -> float:
    if chi2 <= 0.0:
        return 1.0
    return upper_inc_gamma_q(0.5 * df, 0.5 * chi2)


def simpson_studentized_range_p(q: float, k: int, nu: int) -> float:
    """
    Independent high-precision 2D composite Simpson integrator for the Studentized Range CDF
    P(Q <= q | k, nu) -> returns p-value = 1 - P(Q <= q).
    """
    if q <= 0.0:
        return 1.0
    half_nu = 0.5 * nu
    log_c = math.log(2.0) + half_nu * math.log(half_nu) - math.lgamma(half_nu)

    def cdf_given_s(s: float) -> float:
        # P(Q_range <= q * s) = k * int_{-inf}^{inf} phi(z) * (Phi(z + q*s) - Phi(z))^{k-1} dz
        qs = q * s
        n_z = 80
        a_z, b_z = -7.0, 7.0
        hz = (b_z - a_z) / n_z
        tot = 0.0
        for i in range(n_z + 1):
            z = a_z + i * hz
            w = 1.0 if (i == 0 or i == n_z) else (4.0 if i % 2 == 1 else 2.0)
            diff = max(0.0, min(1.0, norm_cdf(z + qs) - norm_cdf(z)))
            val = norm_pdf(z) * (diff ** (k - 1))
            tot += w * val
        return max(0.0, min(1.0, k * (hz / 3.0) * tot))

    # Integrate over s in [0, 3.5] (chi/sqrt(nu)) via Simpson
    n_s = 60
    a_s, b_s = 1e-6, 4.0
    hs = (b_s - a_s) / n_s
    total_cdf = 0.0
    for j in range(n_s + 1):
        s = a_s + j * hs
        w = 1.0 if (j == 0 or j == n_s) else (4.0 if j % 2 == 1 else 2.0)
        f_s = math.exp(log_c + (nu - 1.0) * math.log(s) - 0.5 * nu * s * s)
        total_cdf += w * f_s * cdf_given_s(s)
    cdf = max(0.0, min(1.0, (hs / 3.0) * total_cdf))
    return max(0.0, min(1.0, 1.0 - cdf))


# ---------------------------------------------------------------------------
# Domain 1: Thermal Kinetics Reference
# ---------------------------------------------------------------------------

def ref_thermal_kinetics() -> Dict[str, Any]:
    # Basic: D = t / (log10(N0) - log10(N)); z = (T2 - T1) / (log10(D1) - log10(D2))
    d_basic = 12.0 / (math.log10(1e7) - math.log10(1e2))
    z_basic = (125.0 - 115.0) / (math.log10(10.0) - math.log10(1.0))
    f0_basic = 3.0 * (10.0 ** ((121.1 - 121.1) / 10.0))

    # M.Sc.: Linear regression log10(N) = a + b*t => D = -1/b; Bigelow L(111.1) = 0.1; F=12*D; Cook C0
    times = [0.0, 2.0, 4.0, 6.0, 8.0]
    counts = [1e7, 1e6, 1e5, 1e4, 1e3]
    log_n = [math.log10(c) for c in counts]
    t_mean = statistics.mean(times)
    y_mean = statistics.mean(log_n)
    slope = sum((t - t_mean) * (y - y_mean) for t, y in zip(times, log_n)) / sum(
        (t - t_mean) ** 2 for t in times
    )
    d_reg = -1.0 / slope
    lethal_rate_111 = 10.0 ** ((111.1 - 121.1) / 10.0)
    tdt_12d = 12.0 * d_reg

    # Cook value C0 at constant 100C for 10 min (z_cook=33, T_ref=100) + thiamine retention for F0=3
    c0_iso = 10.0 * (10.0 ** ((100.0 - 100.0) / 33.0))
    thiamine_ret_f0_3 = (10.0 ** (-3.0 / 150.0)) * 100.0

    # Ph.D.: 7-point come-up/hold/cool trapezoidal F0 + Simpson 1/3 F0 (Thold=121.1, Tinit=25, tTotal=24, z=10, N=12)
    curve = [(0, 70.0), (5, 105.0), (10, 121.1), (15, 121.1), (20, 121.1), (25, 100.0), (30, 70.0)]
    f0_trap = 0.0
    for i in range(len(curve) - 1):
        t1, T1 = curve[i]
        t2, T2 = curve[i + 1]
        l1 = 10.0 ** ((T1 - 121.1) / 10.0)
        l2 = 10.0 ** ((T2 - 121.1) / 10.0)
        f0_trap += 0.5 * (l1 + l2) * (t2 - t1)

    t_tot, n_int = 24.0, 12
    h_s = t_tot / n_int
    t_lag = 0.25 * t_tot
    def t_prof(t: float) -> float:
        return 25.0 + (121.1 - 25.0) * ((t / t_lag) ** 1.25) if t <= t_lag else 121.1
    def l_prof(t: float) -> float:
        return 10.0 ** ((t_prof(t) - 121.1) / 10.0)
    simpson_sum = l_prof(0.0) + l_prof(t_tot)
    for i in range(1, n_int):
        simpson_sum += (4.0 if i % 2 == 1 else 2.0) * l_prof(i * h_s)
    f0_simpson = (h_s / 3.0) * simpson_sum

    return {
        "basic": {"dValueMin": d_basic, "zValueC": z_basic, "f0IsothermalMin": f0_basic},
        "msc": {
            "dValueRegressionMin": d_reg,
            "lethalRate111C": lethal_rate_111,
            "tdt12DMin": tdt_12d,
            "cookValue100C10Min": c0_iso,
            "thiamineRetentionF03Pct": thiamine_ret_f0_3,
        },
        "phd": {"trapezoidalF0Min": f0_trap, "simpsonF0Min": f0_simpson},
    }


# ---------------------------------------------------------------------------
# Domain 2: Rheology & Pipe Hydraulics Reference
# ---------------------------------------------------------------------------

def ref_rheology_hydraulics() -> Dict[str, Any]:
    D, L, Q_m3h, rho = 0.05, 20.0, 3.6, 1000.0
    Q = Q_m3h / 3600.0
    v = Q / (math.pi * D * D / 4.0)
    mu = 0.05
    re_newt = rho * v * D / mu
    dp_newt = 4.0 * (16.0 / re_newt) * (L / D) * (0.5 * rho * v * v)

    # M.Sc.: Power-law (K=2.5, n=0.6, L=30, rho=1050)
    K_pl, n_pl, L_pl, rho_pl = 2.5, 0.6, 30.0, 1050.0
    k_prime = K_pl * (((3.0 * n_pl + 1.0) / (4.0 * n_pl)) ** n_pl)
    re_mr = (D ** n_pl) * (v ** (2.0 - n_pl)) * rho_pl / ((8.0 ** (n_pl - 1.0)) * k_prime)
    f_pl = 16.0 / re_mr
    dp_pl = 4.0 * f_pl * (L_pl / D) * (0.5 * rho_pl * v * v)

    # Ph.D.: Bingham plastic (tau_0=25, mu_p=0.15) & Herschel-Bulkley (tau_0=15, K=2.0, n=0.7)
    shear_nom = 8.0 * v / D

    def solve_bingham_tau_w(tau0: float, mup: float) -> float:
        lo, hi = tau0 * (1.0 + 1e-9), tau0 + max(10.0, mup * shear_nom * 5.0)
        def g(tw: float) -> float:
            r = tau0 / tw
            return (tw / mup) * (1.0 - (4.0 / 3.0) * r + (1.0 / 3.0) * (r ** 4))
        while g(hi) < shear_nom:
            hi *= 2.0
        for _ in range(100):
            mid = 0.5 * (lo + hi)
            if g(mid) < shear_nom:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)

    def solve_hb_tau_w(tau0: float, k_hb: float, n_hb: float) -> float:
        lo, hi = tau0 * (1.0 + 1e-9), tau0 + max(10.0, k_hb * (shear_nom ** n_hb) * 5.0)
        def g(tw: float) -> float:
            diff = tw - tau0
            coeff = (4.0 * n_hb * (k_hb ** (-1.0 / n_hb))) / (tw ** 3)
            poly = (
                (diff * diff) / (3.0 * n_hb + 1.0)
                + (2.0 * tau0 * diff) / (2.0 * n_hb + 1.0)
                + (tau0 * tau0) / (n_hb + 1.0)
            )
            return coeff * (diff ** ((1.0 + n_hb) / n_hb)) * poly
        while g(hi) < shear_nom:
            hi *= 2.0
        for _ in range(100):
            mid = 0.5 * (lo + hi)
            if g(mid) < shear_nom:
                lo = mid
            else:
                hi = mid
        return 0.5 * (lo + hi)

    tau_w_bingham = solve_bingham_tau_w(25.0, 0.15)
    tau_w_hb = solve_hb_tau_w(15.0, 2.0, 0.7)
    dp_hb = 4.0 * tau_w_hb * (L_pl / D)

    return {
        "basic": {"velocityMs": v, "newtonianRe": re_newt, "newtonianDeltaPPa": dp_newt},
        "msc": {"powerLawReMR": re_mr, "powerLawDeltaPPa": dp_pl},
        "phd": {"binghamTauWPa": tau_w_bingham, "hbTauWPa": tau_w_hb, "hbDeltaPPa": dp_hb},
    }


# ---------------------------------------------------------------------------
# Domain 3: Moisture Sorption Isotherms Reference
# ---------------------------------------------------------------------------

def ref_isotherms() -> Dict[str, Any]:
    wb_10_to_db = (10.0 / (100.0 - 10.0)) * 100.0
    # Synthetic BET (m0=6.5, C=15.0)
    m0_bet, c_bet = 6.5, 15.0
    # Synthetic GAB (m0=7.2, C=18.0, K=0.82)
    m0_gab, c_gab, k_gab = 7.2, 18.0, 0.82
    # Synthetic Oswin (A=10.5, B=0.35)
    a_oswin, b_oswin = 10.5, 0.35
    # Synthetic Peleg (k1=12.0, n1=0.4, k2=18.0, n2=4.5)
    k1_p, n1_p, k2_p, n2_p = 12.0, 0.4, 18.0, 4.5
    m_peleg_08 = k1_p * (0.8 ** n1_p) + k2_p * (0.8 ** n2_p)

    return {
        "basic": {"wet10ToDryBasis": wb_10_to_db, "betM0": m0_bet, "betC": c_bet},
        "msc": {"gabM0": m0_gab, "gabC": c_gab, "gabK": k_gab, "oswinA": a_oswin, "oswinB": b_oswin},
        "phd": {"pelegK1": k1_p, "pelegN1": n1_p, "pelegK2": k2_p, "pelegN2": n2_p, "pelegPredAt08": m_peleg_08},
    }


# ---------------------------------------------------------------------------
# Domain 4: Freezing & Thawing Reference
# ---------------------------------------------------------------------------

def ref_freezing() -> Dict[str, Any]:
    a = 0.04
    h = 30.0
    Ti, Ta, Tc, Tif = 10.0, -30.0, -18.0, -1.5
    rho_f, rho_u = 960.0, 1020.0
    k_f, k_u = 1.6, 0.55
    cp_f, cp_u = 1.95, 3.70
    dH = 260.0  # kJ/kg
    P, R, Lc = 0.5, 0.125, a / 2.0

    delta_T = Tif - Ta
    t_plank_min = ((rho_f * dH * 1000.0) / delta_T) * ((P * a / h) + (R * a * a / k_f)) / 60.0

    bi_f = (h * Lc) / k_f
    pk = (cp_u * (Ti - Tif)) / dH
    ste = (cp_f * (Tif - Ta)) / dH
    p_mod = P * (1.0 + 1.026 * pk + 0.580 * ste)
    r_mod = R * (1.0 + 1.202 * pk + 0.519 * ste)
    dH_eff = dH + cp_u * (Ti - Tif) + 0.5 * cp_f * (Tif - Tc)
    t_cleland_min = ((rho_f * dH_eff * 1000.0) / delta_T) * ((p_mod * a / h) + (r_mod * a * a / k_f)) / 60.0

    # Pham 1986 (slab: Ef=1, dc=a/2)
    dc = a / 2.0
    ef = 0.5 / P  # = 1.0
    bi_pham = (h * dc) / k_f
    tm = min(Tif - 0.1, 1.8 + 0.263 * Tc + 0.105 * Ta)
    dH1 = rho_u * (cp_u * 1000.0) * max(0.0, Ti - tm)
    dH2 = rho_f * (dH * 1000.0 + (cp_f * 1000.0) * max(0.0, tm - Tc))
    dT1 = max(0.5, 0.5 * (Ti + tm) - Ta)
    dT2 = max(0.5, tm - Ta)
    t_pham_min = (dc / (ef * h)) * ((dH1 / dT1) + (dH2 / dT2)) * (1.0 + bi_pham / 2.0) / 60.0

    return {
        "basic": {"plankSlabMin": t_plank_min},
        "msc": {"biFrozen": bi_f, "plankNoPk": pk, "stefanNo": ste, "clelandEarleMin": t_cleland_min},
        "phd": {"phamTmC": tm, "phamBi": bi_pham, "phamSlabMin": t_pham_min},
    }


# ---------------------------------------------------------------------------
# Domain 5: Packaging & Migration Reference
# ---------------------------------------------------------------------------

def ref_packaging_migration() -> Dict[str, Any]:
    # Basic: Antoine at 37.8C, WVTR dry-cup (slope 0.02 g/h, area 0.005 m2), Arrhenius OTR
    p_sat_mmhg = 10.0 ** (8.07131 - 1730.63 / (233.426 + 37.8))
    p_sat_atm = p_sat_mmhg / 760.0
    wvtr = (0.02 * 24.0) / 0.005  # g/(m2*day)

    # OTR at 35C vs 23C (P_ref=20 cm3*mm/(m2*day*atm), L=50 um=0.05 mm, Ea=40 kJ/mol, dP=0.21 atm)
    R_gas = 8.314462618
    temp_factor = math.exp((40000.0 / R_gas) * (1.0 / 296.15 - 1.0 / 308.15))
    p_35 = 20.0 * temp_factor
    otr_35 = (p_35 / 0.05) * 0.21

    # M.Sc.: 2-layer laminate (L1=25um, Po2=2, Ph2o=0.5; L2=50um, Po2=100, Ph2o=1.0), Fick lag
    # Resistance R_i = L_i_mm / P_i
    r_o2 = (0.025 / 2.0) + (0.050 / 100.0)
    eff_otr_1atm = 1.0 / r_o2  # Note calculateLaminateBarrier uses P_i / L_mm without *0.21 or with? Let's compare both
    r_wv = (0.025 / 0.5) + (0.050 / 1.0)
    eff_wvtr = 1.0 / r_wv
    # Fickian lag time L=100 um = 1e-4 m, D=1e-12 m2/s -> t_lag = L^2 / (6D)
    t_lag_sec = ((100e-6) ** 2) / (6.0 * 1e-12)

    # Ph.D.: Piringer D_P* for HDPE (Ap'=14.5, tau=1577, Mr=300, T=40C=313.15K)
    ap_prime, tau, mr, temp_k = 14.5, 1577.0, 300.0, 313.15
    dp_star_cm2_s = 1e4 * math.exp(ap_prime - 0.1351 * (mr ** (2.0 / 3.0)) + 0.003 * mr - (10454.0 + tau) / temp_k)
    dp_star_m2_s = dp_star_cm2_s * 1e-4

    return {
        "basic": {"antoine378Atm": p_sat_atm, "wvtrDryCup": wvtr, "otrArrhenius35C": otr_35},
        "msc": {"laminateEffOtr1Atm": eff_otr_1atm, "laminateEffWvtr": eff_wvtr, "fickLagTimeSec": t_lag_sec},
        "phd": {"piringerHdpeDpCm2S": dp_star_cm2_s, "piringerHdpeDpM2S": dp_star_m2_s},
    }


# ---------------------------------------------------------------------------
# Domain 6: Linear Programming Formulation Reference
# ---------------------------------------------------------------------------

def ref_lp_formulation() -> Dict[str, Any]:
    # Basic 2-var: Ing1 Water (cost 10, prot 0%), Ing2 Protein Concentrate (cost 500, prot 80%)
    # Total = 100%, min protein = 20% => x2 >= 25%, min cost at x2 = 25%, x1 = 75%
    x2_basic = 25.0
    x1_basic = 75.0
    cost_basic = 0.75 * 10.0 + 0.25 * 500.0
    shadow_protein_basic = (500.0 - 10.0) / 80.0  # per +1% protein => +0.0125 kg/kg swap => +6.125/kg

    # M.Sc. 3-var dairy standardization (exact vertex where Fat=3.5%, SNF+Fat=Solids=12.5%):
    # Cream: Fat=0.40, Sol=0.455, Cost=300
    # Skim:  Fat=0.001, Sol=0.09, Cost=40
    # NFDM:  Fat=0.01, Sol=0.96, Cost=250
    # Solve 3x3 linear system for unique intersection vertex:
    a_mat = [
        [0.40, 0.001, 0.01],
        [0.455, 0.09, 0.96],
        [1.0, 1.0, 1.0],
    ]
    b_vec = [3.5, 12.5, 100.0]
    x_msc = solve_linear_3x3(a_mat, b_vec)
    cost_msc = (x_msc[0] * 300.0 + x_msc[1] * 40.0 + x_msc[2] * 250.0) / 100.0

    return {
        "basic": {
            "x1WaterPct": x1_basic,
            "x2ProteinPct": x2_basic,
            "totalCostPerKg": cost_basic,
            "shadowPriceProtein": shadow_protein_basic,
        },
        "msc": {
            "creamPct": x_msc[0],
            "skimPct": x_msc[1],
            "nfdmPct": x_msc[2],
            "totalCostPerKg": cost_msc,
        },
        "phd": {"infeasibleExpected": True},
    }


def solve_linear_3x3(A: List[List[float]], b: List[float]) -> List[float]:
    m = [row[:] + [rhs] for row, rhs in zip(A, b)]
    n = 3
    for i in range(n):
        piv = max(range(i, n), key=lambda r: abs(m[r][i]))
        m[i], m[piv] = m[piv], m[i]
        for r in range(i + 1, n):
            fac = m[r][i] / m[i][i]
            for c in range(i, n + 1):
                m[r][c] -= fac * m[i][c]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        s = m[i][n] - sum(m[i][j] * x[j] for j in range(i + 1, n))
        x[i] = s / m[i][i]
    return x


# ---------------------------------------------------------------------------
# Domain 7: Statistics & GUM Uncertainty Reference
# ---------------------------------------------------------------------------

def ref_statistics() -> Dict[str, Any]:
    # Basic descriptive [10, 12, 14, 16, 18]
    vals = [10.0, 12.0, 14.0, 16.0, 18.0]
    mean_b = statistics.mean(vals)
    sd_b = statistics.stdev(vals)
    # Grubbs G on [10.0, 10.2, 9.8, 10.1, 25.0]
    g_vals = [10.0, 10.2, 9.8, 10.1, 25.0]
    g_stat = (25.0 - statistics.mean(g_vals)) / statistics.stdev(g_vals)

    # M.Sc. ANOVA + Tukey + Kruskal-Wallis with ties
    g1 = [10.0, 11.0, 12.0]
    g2 = [15.0, 16.0, 17.0]
    g3 = [25.0, 26.0, 27.0]
    groups = [g1, g2, g3]
    all_v = g1 + g2 + g3
    grand_mean = statistics.mean(all_v)
    ss_b = sum(len(g) * ((statistics.mean(g) - grand_mean) ** 2) for g in groups)
    ss_w = sum((v - statistics.mean(g)) ** 2 for g in groups for v in g)
    ms_b = ss_b / 2.0
    ms_w = ss_w / 6.0
    f_stat = ms_b / ms_w
    p_anova = f_cdf_p_value(f_stat, 2, 6)
    # Tukey q between g1 (mean 11) and g2 (mean 16): diff = 5, se_tukey = sqrt(MSE/2 * (1/3 + 1/3)) = sqrt(MSE/3)
    se_tukey = math.sqrt(ms_w * (1.0 / 3.0 + 1.0 / 3.0) * 0.5)
    q_12 = 5.0 / se_tukey
    p_tukey_12 = simpson_studentized_range_p(q_12, 3, 6)

    # Tied Kruskal-Wallis: A=[1,2,2,3], B=[2,4,5,5], C=[6,7,7,8]
    kw_groups = {"A": [1.0, 2.0, 2.0, 3.0], "B": [2.0, 4.0, 5.0, 5.0], "C": [6.0, 7.0, 7.0, 8.0]}
    items = sorted([(v, gid) for gid, arr in kw_groups.items() for v in arr], key=lambda x: x[0])
    n_tot = len(items)
    rank_sums = {gid: 0.0 for gid in kw_groups}
    tie_sum = 0
    idx = 0
    while idx < n_tot:
        j = idx
        while j < n_tot and items[j][0] == items[idx][0]:
            j += 1
        t_cnt = j - idx
        if t_cnt > 1:
            tie_sum += t_cnt ** 3 - t_cnt
        avg_r = (idx + 1 + j) / 2.0
        for m_idx in range(idx, j):
            rank_sums[items[m_idx][1]] += avg_r
        idx = j
    h_uncorr = (12.0 / (n_tot * (n_tot + 1))) * sum((rank_sums[g] ** 2) / len(kw_groups[g]) for g in kw_groups) - 3.0 * (n_tot + 1)
    tie_corr = 1.0 - tie_sum / (n_tot ** 3 - n_tot)
    h_kw = h_uncorr / tie_corr
    p_kw = chi_square_p_value(h_kw, 2)

    # Ph.D.: GUM uncertainty sum (10±0.3, 20±0.4) -> combined u=0.5, U_k2=1.0; product (10±0.1, 20±0.4) -> rel=sqrt(0.01^2+0.02^2)
    u_sum = math.sqrt(0.3 ** 2 + 0.4 ** 2)
    u_prod_rel = math.sqrt((0.1 / 10.0) ** 2 + (0.4 / 20.0) ** 2)
    u_prod_abs = 200.0 * u_prod_rel

    return {
        "basic": {"mean": mean_b, "sd": sd_b, "grubbsG": g_stat},
        "msc": {
            "anovaF": f_stat,
            "anovaP": p_anova,
            "tukeyQ12": q_12,
            "tukeyP12": p_tukey_12,
            "kruskalH": h_kw,
            "kruskalP": p_kw,
        },
        "phd": {"gumSumCombined": u_sum, "gumSumExpandedK2": 2.0 * u_sum, "gumProdCombined": u_prod_abs},
    }


# ---------------------------------------------------------------------------
# Domain 8: Engineering Numerical Solvers Reference
# ---------------------------------------------------------------------------

def ref_engineering_solvers() -> Dict[str, Any]:
    # Basic: Evaporator Economy (F=10000, xF=10, xL=50, TF=35, T1=60, TS=110, U=1800)
    F, xF, xL, TF, T1, TS, U = 10000.0, 0.10, 0.50, 35.0, 60.0, 110.0, 1800.0
    L = F * (xF / xL)
    V = F - L
    cpF = 4.187 * (1.0 - xF) + 1.42 * xF
    lam1 = 2501.0 - 2.37 * T1
    lamS = 2501.0 - 2.37 * TS
    q_kw = (F * cpF * (T1 - TF) + V * lam1) / 3600.0
    S = (q_kw * 3600.0) / lamS
    economy = V / S
    area = (q_kw * 1000.0) / (U * (TS - T1))

    # Psychrometrics (T=65, RH=25%, Patm=101.325)
    T, RH, Patm = 65.0, 0.25, 101.325
    pvs_kpa = (10.0 ** (8.07131 - 1730.63 / (233.426 + T))) * 0.133322
    pv_kpa = RH * pvs_kpa
    w_g_kg = 0.622 * (pv_kpa / (Patm - pv_kpa)) * 1000.0

    # M.Sc.: Colebrook-White (Re=45000, D=0.05, eps=4.5e-5, f0=0.02, tol=1e-6)
    Re_c, D_c, eps_c = 45000.0, 0.05, 4.5e-5
    f_c = 0.02
    for _ in range(50):
        sq = math.sqrt(f_c)
        arg = (eps_c / D_c) / 3.7 + 2.51 / (Re_c * sq)
        F_val = 1.0 / sq + 2.0 * math.log10(arg)
        dF_val = -0.5 * (f_c ** -1.5) + (2.0 / math.log(10.0)) * ((-0.5 * (2.51 / Re_c) * (f_c ** -1.5)) / arg)
        f_next = f_c - F_val / dF_val
        if abs(f_next - f_c) < 1e-6:
            f_c = f_next
            break
        f_c = f_next

    # 3x3 Cream/Skim/NFDM matrix mass balance for 1000 kg (Fat 3.5%, Solids 12.5%, Cream Fat 40%, NFDM Sol 96%)
    x_dairy = solve_linear_3x3(
        [[0.40, 0.001, 0.01], [0.455, 0.09, 0.96], [1.0, 1.0, 1.0]],
        [35.0, 125.0, 1000.0],
    )

    # Ph.D.: Exact exponential 1st-order ODE C(30) = 50*exp(-0.045*30) + Bisection GAB aw for m=11.5
    c_exact = 50.0 * math.exp(-0.045 * 30.0)
    a_lo, b_hi = 0.01, 0.98
    def g_gab(aw: float) -> float:
        return (6.8 * 19.5 * 0.85 * aw) / ((1.0 - 0.85 * aw) * (1.0 - 0.85 * aw + 19.5 * 0.85 * aw)) - 11.5
    for _ in range(40):
        mid = 0.5 * (a_lo + b_hi)
        if 0.5 * (b_hi - a_lo) < 1e-4 or abs(g_gab(mid)) < 1e-7:
            a_lo = b_hi = mid
            break
        if g_gab(a_lo) * g_gab(mid) < 0:
            b_hi = mid
        else:
            a_lo = mid
    aw_root = 0.5 * (a_lo + b_hi)

    return {
        "basic": {"evaporatorEconomy": economy, "evaporatorAreaM2": area, "psychrometricsWGPerKg": w_g_kg},
        "msc": {"colebrookDarcyF": f_c, "dairyCreamKg": x_dairy[0], "dairySkimKg": x_dairy[1], "dairyNfdmKg": x_dairy[2]},
        "phd": {"rk4AnalyticalC30": c_exact, "gabBisectionAw": aw_root},
    }


def build_reference_payload() -> Dict[str, Any]:
    return {
        "pythonVersion": sys.version.split()[0],
        "thermalKinetics": ref_thermal_kinetics(),
        "rheologyHydraulics": ref_rheology_hydraulics(),
        "isotherms": ref_isotherms(),
        "freezingThawing": ref_freezing(),
        "packagingMigration": ref_packaging_migration(),
        "lpFormulation": ref_lp_formulation(),
        "statistics": ref_statistics(),
        "engineeringSolvers": ref_engineering_solvers(),
    }


if __name__ == "__main__":
    payload = build_reference_payload()
    if "--json" in sys.argv:
        print(json.dumps(payload, indent=2))
    else:
        print(f"FoodSci AI Independent Python {payload['pythonVersion']} Reference Solver")
        print("=" * 72)
        for domain, tiers in payload.items():
            if domain == "pythonVersion":
                continue
            print(f"[{domain}]")
            for tier, vals in tiers.items():
                formatted = ", ".join(f"{k}={v:.6g}" if isinstance(v, float) else f"{k}={v}" for k, v in vals.items())
                print(f"  {tier:6s}: {formatted}")
