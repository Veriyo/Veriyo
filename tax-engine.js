/**
 * South African Tax, Bonus & Bond Calculation Engine (2026/2027 Tax Year)
 * Period: 1 March 2026 – 28 February 2027
 * Pure deterministic financial math — zero DOM or external API dependencies.
 */
window.ZATaxEngine = (function () {
  "use strict";

  const CONFIG_2026_2027 = {
    taxYearLabel: "2026/2027 (1 Mar 2026 – 28 Feb 2027)",
    brackets: [
      { min: 0, max: 245100, base: 0, rate: 0.18 },
      { min: 245100, max: 383100, base: 44118, rate: 0.26 },
      { min: 383100, max: 530200, base: 79998, rate: 0.31 },
      { min: 530200, max: 695800, base: 125599, rate: 0.36 },
      { min: 695800, max: 887000, base: 185215, rate: 0.39 },
      { min: 887000, max: 1878600, base: 259783, rate: 0.41 },
      { min: 1878600, max: Infinity, base: 666339, rate: 0.45 }
    ],
    rebates: {
      primary: 17820,    // Under 65 (Threshold: R99,000)
      secondary: 9765,   // 65 to 74  (Threshold: R153,250)
      tertiary: 3249     // 75+       (Threshold: R171,300)
    },
    medicalCreditsMonthly: {
      mainMember: 376,
      firstDependant: 376,
      additionalDependant: 254
    },
    uif: {
      rate: 0.01,
      monthlyCeiling: 17712 // Max R177.12/month employee contribution
    },
    raCap: {
      percentage: 0.275,
      annualMax: 430000
    },
    tfsa: {
      annualLimit: 46000,
      lifetimeLimit: 500000
    },
    defaultPrimeRate: 10.75
  };

  function calcAnnualGrossTax(taxableIncome) {
    const income = Math.max(0, Number(taxableIncome) || 0);
    if (income <= 0) return { grossTax: 0, marginalRate: 0.18 };

    for (let i = 0; i < CONFIG_2026_2027.brackets.length; i++) {
      const b = CONFIG_2026_2027.brackets[i];
      if (income <= b.max) {
        const grossTax = b.base + (income - b.min) * b.rate;
        return { grossTax, marginalRate: b.rate };
      }
    }
    return { grossTax: 0, marginalRate: 0.18 };
  }

  function calcAnnualRebate(ageGroup) {
    const r = CONFIG_2026_2027.rebates;
    if (ageGroup === "75plus") return r.primary + r.secondary + r.tertiary;
    if (ageGroup === "65to74") return r.primary + r.secondary;
    return r.primary;
  }

  function calcMonthlyMedicalCredit(dependantsCount) {
    const d = Math.max(0, Math.floor(Number(dependantsCount) || 0));
    if (d === 0) return 0;
    const m = CONFIG_2026_2027.medicalCreditsMonthly;
    if (d === 1) return m.mainMember;
    if (d === 2) return m.mainMember + m.firstDependant;
    return m.mainMember + m.firstDependant + (d - 2) * m.additionalDependant;
  }

  function calcMonthlyUIF(monthlyGross) {
    const capped = Math.min(Math.max(0, Number(monthlyGross) || 0), CONFIG_2026_2027.uif.monthlyCeiling);
    return capped * CONFIG_2026_2027.uif.rate;
  }

  /**
   * 1. Take-Home Pay & Bonus Shock Calculator
   */
  function calculatePayAndBonus(params) {
    const monthlyGross = Math.max(0, Number(params.monthlyGross) || 0);
    const annualBonus = Math.max(0, Number(params.annualBonus) || 0);
    const monthlyPension = Math.max(0, Number(params.monthlyPension) || 0);
    const medicalMembers = Math.max(0, Math.floor(Number(params.medicalMembers) || 0));
    const ageGroup = params.ageGroup || "under65";

    const annualBaseGross = monthlyGross * 12;
    const annualPension = Math.min(monthlyPension * 12, Math.min(annualBaseGross * 0.275, CONFIG_2026_2027.raCap.annualMax));
    const annualRebate = calcAnnualRebate(ageGroup);
    const monthlyMedCredit = calcMonthlyMedicalCredit(medicalMembers);
    const annualMedCredit = monthlyMedCredit * 12;

    // Base salary without bonus
    const baseTaxable = Math.max(0, annualBaseGross - annualPension);
    const baseTaxObj = calcAnnualGrossTax(baseTaxable);
    const baseAnnualTax = Math.max(0, baseTaxObj.grossTax - annualRebate - annualMedCredit);
    const monthlyPAYE = baseAnnualTax / 12;
    const monthlyUIF = calcMonthlyUIF(monthlyGross);
    const monthlyNet = Math.max(0, monthlyGross - monthlyPAYE - monthlyUIF - monthlyPension);

    // Combined with annual bonus
    const totalAnnualGross = annualBaseGross + annualBonus;
    const totalTaxable = Math.max(0, totalAnnualGross - annualPension);
    const totalTaxObj = calcAnnualGrossTax(totalTaxable);
    const totalAnnualTax = Math.max(0, totalTaxObj.grossTax - annualRebate - annualMedCredit);

    const bonusPAYE = Math.max(0, totalAnnualTax - baseAnnualTax);
    const bonusUIF = Math.max(0, calcMonthlyUIF(monthlyGross + annualBonus) - monthlyUIF);
    const bonusNet = Math.max(0, annualBonus - bonusPAYE - bonusUIF);
    const bonusEffectiveTaxRate = annualBonus > 0 ? ((bonusPAYE + bonusUIF) / annualBonus) * 100 : 0;

    return {
      monthlyGross,
      monthlyPAYE,
      monthlyUIF,
      monthlyPension,
      monthlyMedCredit,
      monthlyNet,
      marginalRate: totalTaxObj.marginalRate * 100,
      effectiveRate: totalAnnualGross > 0 ? (totalAnnualTax / totalAnnualGross) * 100 : 0,
      annualBonus,
      bonusPAYE,
      bonusUIF,
      bonusNet,
      bonusEffectiveTaxRate,
      annualNetTotal: monthlyNet * 12 + bonusNet
    };
  }

  /**
   * 2. SARS Retirement Annuity (RA) Refund Maximizer (Before 28 Feb 2027)
   */
  function calculateRARefund(params) {
    const annualTaxableBeforeRA = Math.max(0, Number(params.annualTaxableIncome) || 0);
    const existingAnnualPension = Math.max(0, Number(params.existingAnnualPension) || 0);
    const extraRALumpSum = Math.max(0, Number(params.extraRALumpSum) || 0);
    const ageGroup = params.ageGroup || "under65";
    const medicalMembers = Math.max(0, Math.floor(Number(params.medicalMembers) || 0));

    const maxDeductibleTotal = Math.min(
      annualTaxableBeforeRA * CONFIG_2026_2027.raCap.percentage,
      CONFIG_2026_2027.raCap.annualMax
    );
    const remainingRoom = Math.max(0, maxDeductibleTotal - existingAnnualPension);
    const allowableExtraRA = Math.min(extraRALumpSum, remainingRoom);
    const excessCarriedForward = Math.max(0, extraRALumpSum - allowableExtraRA);

    const rebate = calcAnnualRebate(ageGroup);
    const medCredit = calcMonthlyMedicalCredit(medicalMembers) * 12;

    const taxableWithoutExtra = Math.max(0, annualTaxableBeforeRA - existingAnnualPension);
    const taxWithoutExtra = Math.max(0, calcAnnualGrossTax(taxableWithoutExtra).grossTax - rebate - medCredit);

    const taxableWithExtra = Math.max(0, taxableWithoutExtra - allowableExtraRA);
    const taxWithExtra = Math.max(0, calcAnnualGrossTax(taxableWithExtra).grossTax - rebate - medCredit);

    const sarsCashRefund = Math.max(0, taxWithoutExtra - taxWithExtra);
    const netOutOfPocketCost = Math.max(0, extraRALumpSum - sarsCashRefund);
    const instantReturnPct = extraRALumpSum > 0 ? (sarsCashRefund / extraRALumpSum) * 100 : 0;

    return {
      maxDeductibleTotal,
      remainingRoom,
      allowableExtraRA,
      excessCarriedForward,
      sarsCashRefund,
      netOutOfPocketCost,
      instantReturnPct
    };
  }

  /**
   * 3. Home Loan Extra Payment vs. TFSA Compound Simulator
   */
  function calculateBondVsTFSA(params) {
    const bondPrincipal = Math.max(50000, Number(params.bondPrincipal) || 1200000);
    const annualRatePct = Math.max(1, Number(params.interestRate) || CONFIG_2026_2027.defaultPrimeRate);
    const termYears = Math.max(1, Math.min(30, Number(params.termYears) || 20));
    const extraMonthly = Math.max(0, Number(params.extraMonthly) || 0);
    const tfsaReturnPct = Math.max(1, Number(params.tfsaReturnPct) || 10.5);

    const r = annualRatePct / 100 / 12;
    const n = termYears * 12;
    const baseMonthlyRepayment = (bondPrincipal * r) / (1 - Math.pow(1 + r, -n));

    // Standard amortization
    let balStd = bondPrincipal;
    let totalInterestStd = 0;
    let monthsStd = 0;
    while (balStd > 0.01 && monthsStd < 600) {
      const interest = balStd * r;
      const principalPaid = Math.min(balStd, baseMonthlyRepayment - interest);
      balStd -= principalPaid;
      totalInterestStd += interest;
      monthsStd++;
    }

    // Accelerated amortization with extraMonthly
    let balAcc = bondPrincipal;
    let totalInterestAcc = 0;
    let monthsAcc = 0;
    while (balAcc > 0.01 && monthsAcc < 600) {
      const interest = balAcc * r;
      const payment = baseMonthlyRepayment + extraMonthly;
      const principalPaid = Math.min(balAcc, payment - interest);
      if (principalPaid <= 0) break;
      balAcc -= principalPaid;
      totalInterestAcc += interest;
      monthsAcc++;
    }

    const interestSaved = Math.max(0, totalInterestStd - totalInterestAcc);
    const monthsSaved = Math.max(0, monthsStd - monthsAcc);

    // Parallel TFSA growth over the same accelerated payoff horizon (or 10 yrs min)
    const simMonths = Math.max(60, monthsAcc);
    const monthlyTFSA = Math.min(extraMonthly, CONFIG_2026_2027.tfsa.annualLimit / 12);
    const rTfsa = tfsaReturnPct / 100 / 12;
    let tfsaBalance = 0;
    let tfsaContributed = 0;
    for (let m = 0; m < simMonths; m++) {
      if (tfsaContributed + monthlyTFSA <= CONFIG_2026_2027.tfsa.lifetimeLimit) {
        tfsaBalance = (tfsaBalance + monthlyTFSA) * (1 + rTfsa);
        tfsaContributed += monthlyTFSA;
      } else {
        tfsaBalance = tfsaBalance * (1 + rTfsa);
      }
    }

    return {
      baseMonthlyRepayment,
      newMonthlyRepayment: baseMonthlyRepayment + extraMonthly,
      totalInterestStd,
      totalInterestAcc,
      interestSaved,
      monthsSaved,
      yearsSaved: (monthsSaved / 12).toFixed(1),
      simYears: (simMonths / 12).toFixed(1),
      monthlyTFSA,
      tfsaContributed,
      tfsaBalance,
      tfsaTaxFreeGain: Math.max(0, tfsaBalance - tfsaContributed)
    };
  }

  /**
   * 4. Side-by-Side Job Offer / CTC Comparator
   */
  function compareJobOffers(offerA, offerB) {
    function solveOffer(o) {
      const ctc = Math.max(0, Number(o.monthlyCTC) || 0);
      const pensionPct = Math.max(0, Math.min(27.5, Number(o.pensionPct) || 0)) / 100;
      const medicalCost = Math.max(0, Number(o.medicalCost) || 0);
      const medicalMembers = Math.max(0, Math.floor(Number(o.medicalMembers) || 0));
      const travelAllowance = Math.max(0, Number(o.travelAllowance) || 0);

      const pensionContribution = ctc * pensionPct;
      // SARS taxes 80% of a travel allowance via monthly PAYE
      const nonTravelCash = Math.max(0, ctc - pensionContribution - medicalCost - travelAllowance);
      const taxableMonthly = nonTravelCash + travelAllowance * 0.8;

      const payResult = calculatePayAndBonus({
        monthlyGross: taxableMonthly,
        annualBonus: 0,
        monthlyPension: 0,
        medicalMembers,
        ageGroup: "under65"
      });

      const uif = calcMonthlyUIF(nonTravelCash + travelAllowance);
      const cashInBank = Math.max(0, nonTravelCash + travelAllowance - payResult.monthlyPAYE - uif);
      const totalWealthValue = cashInBank + pensionContribution;

      return {
        ctc,
        pensionContribution,
        medicalCost,
        paye: payResult.monthlyPAYE,
        uif,
        cashInBank,
        totalWealthValue
      };
    }

    const resA = solveOffer(offerA);
    const resB = solveOffer(offerB);
    return {
      offerA: resA,
      offerB: resB,
      cashDiff: resB.cashInBank - resA.cashInBank,
      wealthDiff: resB.totalWealthValue - resA.totalWealthValue
    };
  }

  return {
    CONFIG: CONFIG_2026_2027,
    calculatePayAndBonus,
    calculateRARefund,
    calculateBondVsTFSA,
    compareJobOffers
  };
})();
