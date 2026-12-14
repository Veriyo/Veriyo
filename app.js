/**
 * UI Controller, Paystack Unlock & Optional Supabase Telemetry
 * Configure your live keys below once ready to collect payments.
 */
window.AppConfig = {
  PRICE_ZAR: 99,
  PAYSTACK_PAYMENT_URL: "https://paystack.com/pay/your-link-here",
  SUPABASE_URL: "",      // Optional: e.g. "https://xyzcompany.supabase.co"
  SUPABASE_ANON_KEY: "", // Optional: public anon key
  VALID_LOCAL_CODES: ["SARS2027", "VERIYO99", "PRO2027"]
};

(function () {
  "use strict";

  const STORAGE_KEY = "za_tax_pro_unlocked_v1";
  let isProUnlocked = localStorage.getItem(STORAGE_KEY) === "true";

  function fmtZAR(val) {
    const num = Math.round(Number(val) || 0);
    return "R" + num.toLocaleString("en-ZA");
  }

  /* ---------------- Optional Supabase Telemetry ---------------- */
  async function logEvent(eventName, meta) {
    if (!window.AppConfig.SUPABASE_URL || !window.AppConfig.SUPABASE_ANON_KEY) return;
    try {
      await fetch(`${window.AppConfig.SUPABASE_URL}/rest/v1/simulator_events`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": window.AppConfig.SUPABASE_ANON_KEY,
          "Authorization": `Bearer ${window.AppConfig.SUPABASE_ANON_KEY}`,
          "Prefer": "return=minimal"
        },
        body: JSON.stringify({
          event_name: eventName,
          meta: meta || {},
          page_path: window.location.pathname
        })
      });
    } catch (e) {
      // Silent fail
    }
  }

  async function verifyCodeRemote(code) {
    if (!window.AppConfig.SUPABASE_URL || !window.AppConfig.SUPABASE_ANON_KEY) return false;
    try {
      const res = await fetch(
        `${window.AppConfig.SUPABASE_URL}/rest/v1/simulator_codes?code=eq.${encodeURIComponent(code)}&is_active=eq.true&select=code`,
        {
          headers: {
            "apikey": window.AppConfig.SUPABASE_ANON_KEY,
            "Authorization": `Bearer ${window.AppConfig.SUPABASE_ANON_KEY}`
          }
        }
      );
      if (!res.ok) return false;
      const rows = await res.json();
      return Array.isArray(rows) && rows.length > 0;
    } catch (e) {
      return false;
    }
  }

  /* ---------------- Pro Unlock State ---------------- */
  function syncUnlockUI() {
    const badge = document.getElementById("proStatusBadge");
    const demoBtn = document.getElementById("demoToggleBtn");

    document.querySelectorAll(".lock-wrapper").forEach(wrap => {
      const content = wrap.querySelector(".locked-content");
      const card = wrap.querySelector(".paywall-card");
      if (isProUnlocked) {
        if (content) content.classList.remove("locked-content");
        if (card) card.style.display = "none";
      } else {
        if (content && !content.classList.contains("locked-content")) {
          content.classList.add("locked-content");
        }
        if (card) card.style.display = "flex";
      }
    });

    document.querySelectorAll(".nav-tab[data-pro='true']").forEach(tab => {
      const tag = tab.querySelector(".lock-tag");
      if (isProUnlocked) {
        tab.classList.add("unlocked");
        if (tag) tag.textContent = "UNLOCKED";
      } else {
        tab.classList.remove("unlocked");
        if (tag) tag.textContent = "PRO • R" + window.AppConfig.PRICE_ZAR;
      }
    });

    if (badge) {
      badge.textContent = isProUnlocked ? "PRO LABS: UNLOCKED" : "FREE TIER • PRO R" + window.AppConfig.PRICE_ZAR;
      badge.classList.toggle("unlocked", isProUnlocked);
    }

    if (demoBtn) {
      demoBtn.textContent = isProUnlocked ? "Lock Pro Preview" : "Creator Preview Mode";
    }
  }

  /* ---------------- Tab Switching ---------------- */
  function initTabs() {
    document.querySelectorAll(".nav-tab").forEach(btn => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".nav-tab").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        const panel = document.getElementById(target);
        if (panel) panel.classList.add("active");
        logEvent("tab_view", { tab: target });
      });
    });
  }

  /* ---------------- Tab 1: Salary & Bonus ---------------- */
  function updateSalaryTab() {
    const monthlyGross = Number(document.getElementById("salGross").value) || 0;
    const annualBonus = Number(document.getElementById("salBonus").value) || 0;
    const monthlyPension = Number(document.getElementById("salPension").value) || 0;
    const medicalMembers = Number(document.getElementById("salMed").value) || 0;
    const ageGroup = document.getElementById("salAge").value;

    document.getElementById("salGrossVal").textContent = fmtZAR(monthlyGross) + "/mo";
    document.getElementById("salBonusVal").textContent = fmtZAR(annualBonus);
    document.getElementById("salPensionVal").textContent = fmtZAR(monthlyPension) + "/mo";

    const r = window.ZATaxEngine.calculatePayAndBonus({
      monthlyGross,
      annualBonus,
      monthlyPension,
      medicalMembers,
      ageGroup
    });

    document.getElementById("resNetMonthly").textContent = fmtZAR(r.monthlyNet);
    document.getElementById("resNetNote").textContent =
      `Marginal bracket: ${r.marginalRate.toFixed(0)}% • Effective annual tax rate: ${r.effectiveRate.toFixed(1)}%`;

    document.getElementById("resMonthlyPAYE").textContent = fmtZAR(r.monthlyPAYE);
    document.getElementById("resMonthlyUIF").textContent = fmtZAR(r.monthlyUIF);
    document.getElementById("resBonusNet").textContent = fmtZAR(r.bonusNet);
    document.getElementById("resBonusTax").textContent =
      `${fmtZAR(r.bonusPAYE + r.bonusUIF)} (${r.bonusEffectiveTaxRate.toFixed(1)}%)`;

    const total = Math.max(1, r.monthlyGross);
    const netPct = Math.max(0, Math.min(100, (r.monthlyNet / total) * 100));
    const payePct = Math.max(0, Math.min(100, (r.monthlyPAYE / total) * 100));
    const otherPct = Math.max(0, 100 - netPct - payePct);

    document.getElementById("barNet").style.width = netPct + "%";
    document.getElementById("barPAYE").style.width = payePct + "%";
    document.getElementById("barOther").style.width = otherPct + "%";

    document.getElementById("tblGross").textContent = fmtZAR(r.monthlyGross);
    document.getElementById("tblPension").textContent = "-" + fmtZAR(r.monthlyPension);
    document.getElementById("tblMedCredit").textContent = "+" + fmtZAR(r.monthlyMedCredit) + " credit";
    document.getElementById("tblPAYE").textContent = "-" + fmtZAR(r.monthlyPAYE);
    document.getElementById("tblUIF").textContent = "-" + fmtZAR(r.monthlyUIF);
    document.getElementById("tblNet").textContent = fmtZAR(r.monthlyNet);

    const raIncomeInput = document.getElementById("raAnnualIncome");
    if (raIncomeInput && !raIncomeInput.dataset.touched) {
      raIncomeInput.value = Math.round(monthlyGross * 12 + annualBonus);
      updateRATab();
    }
  }

  /* ---------------- Tab 2: RA Refund Maximizer ---------------- */
  function updateRATab() {
    const annualTaxableIncome = Number(document.getElementById("raAnnualIncome").value) || 0;
    const existingAnnualPension = Number(document.getElementById("raExisting").value) || 0;
    const extraRALumpSum = Number(document.getElementById("raExtra").value) || 0;

    document.getElementById("raExtraVal").textContent = fmtZAR(extraRALumpSum);

    const res = window.ZATaxEngine.calculateRARefund({
      annualTaxableIncome,
      existingAnnualPension,
      extraRALumpSum,
      ageGroup: document.getElementById("salAge").value,
      medicalMembers: Number(document.getElementById("salMed").value) || 0
    });

    document.getElementById("resRARefund").textContent = fmtZAR(res.sarsCashRefund);
    document.getElementById("resRANote").textContent =
      `SARS pays back ${res.instantReturnPct.toFixed(1)}% of your contribution after 28 Feb 2027 filing`;
    document.getElementById("resRANetCost").textContent = fmtZAR(res.netOutOfPocketCost);
    document.getElementById("resRARoom").textContent = fmtZAR(res.remainingRoom);
    document.getElementById("resRAAllowable").textContent = fmtZAR(res.allowableExtraRA);
    document.getElementById("resRAExcess").textContent = fmtZAR(res.excessCarriedForward);
  }

  /* ---------------- Tab 3: Bond vs TFSA ---------------- */
  function updateBondTab() {
    const bondPrincipal = Number(document.getElementById("bondAmount").value) || 1200000;
    const interestRate = Number(document.getElementById("bondRate").value) || 10.75;
    const termYears = Number(document.getElementById("bondYears").value) || 20;
    const extraMonthly = Number(document.getElementById("bondExtra").value) || 0;

    document.getElementById("bondRateVal").textContent = interestRate.toFixed(2) + "%";
    document.getElementById("bondExtraVal").textContent = fmtZAR(extraMonthly) + "/mo";

    const res = window.ZATaxEngine.calculateBondVsTFSA({
      bondPrincipal,
      interestRate,
      termYears,
      extraMonthly,
      tfsaReturnPct: 10.5
    });

    document.getElementById("resBondSaved").textContent = fmtZAR(res.interestSaved);
    document.getElementById("resBondNote").textContent =
      `Cuts ${res.yearsSaved} years (${res.monthsSaved} months) off your home loan`;
    document.getElementById("resBondBasePay").textContent = fmtZAR(res.baseMonthlyRepayment) + "/mo";
    document.getElementById("resBondNewPay").textContent = fmtZAR(res.newMonthlyRepayment) + "/mo";
    document.getElementById("resTFSABalance").textContent = fmtZAR(res.tfsaBalance);
    document.getElementById("resTFSAGain").textContent =
      `${fmtZAR(res.tfsaTaxFreeGain)} tax-free growth over ${res.simYears} yrs`;
  }

  /* ---------------- Tab 4: Job Offer Comparator ---------------- */
  function updateOfferTab() {
    const res = window.ZATaxEngine.compareJobOffers(
      {
        monthlyCTC: document.getElementById("offACTC").value,
        pensionPct: document.getElementById("offAPension").value,
        medicalCost: document.getElementById("offAMedCost").value,
        medicalMembers: document.getElementById("offAMedCount").value,
        travelAllowance: document.getElementById("offATravel").value
      },
      {
        monthlyCTC: document.getElementById("offBCTC").value,
        pensionPct: document.getElementById("offBPension").value,
        medicalCost: document.getElementById("offBMedCost").value,
        medicalMembers: document.getElementById("offBMedCount").value,
        travelAllowance: document.getElementById("offBTravel").value
      }
    );

    const diff = res.cashDiff;
    const winner = diff >= 0 ? "Offer B" : "Offer A";
    document.getElementById("resOfferWinner").textContent =
      `${winner} puts ${fmtZAR(Math.abs(diff))}/mo more cash in your bank`;
    document.getElementById("resOfferNote").textContent =
      `Total wealth difference (cash + pension): ${res.wealthDiff >= 0 ? "+" : "-"}${fmtZAR(Math.abs(res.wealthDiff))}/mo`;

    document.getElementById("resOfferACash").textContent = fmtZAR(res.offerA.cashInBank) + "/mo";
    document.getElementById("resOfferBCash").textContent = fmtZAR(res.offerB.cashInBank) + "/mo";
    document.getElementById("resOfferAPaye").textContent = fmtZAR(res.offerA.paye) + "/mo";
    document.getElementById("resOfferBPaye").textContent = fmtZAR(res.offerB.paye) + "/mo";
  }

  /* ---------------- Wire All Inputs & Unlock Buttons ---------------- */
  function bindEvents() {
    const salGross = document.getElementById("salGross");
    const salGrossRange = document.getElementById("salGrossRange");
    salGross.addEventListener("input", () => { salGrossRange.value = salGross.value; updateSalaryTab(); });
    salGrossRange.addEventListener("input", () => { salGross.value = salGrossRange.value; updateSalaryTab(); });

    const salBonus = document.getElementById("salBonus");
    const salBonusRange = document.getElementById("salBonusRange");
    salBonus.addEventListener("input", () => { salBonusRange.value = salBonus.value; updateSalaryTab(); });
    salBonusRange.addEventListener("input", () => { salBonus.value = salBonusRange.value; updateSalaryTab(); });

    const salPension = document.getElementById("salPension");
    const salPensionRange = document.getElementById("salPensionRange");
    salPension.addEventListener("input", () => { salPensionRange.value = salPension.value; updateSalaryTab(); });
    salPensionRange.addEventListener("input", () => { salPension.value = salPensionRange.value; updateSalaryTab(); });

    document.getElementById("salMed").addEventListener("change", updateSalaryTab);
    document.getElementById("salAge").addEventListener("change", updateSalaryTab);

    const raIncome = document.getElementById("raAnnualIncome");
    raIncome.addEventListener("input", () => { raIncome.dataset.touched = "1"; updateRATab(); });
    document.getElementById("raExisting").addEventListener("input", updateRATab);
    const raExtra = document.getElementById("raExtra");
    const raExtraRange = document.getElementById("raExtraRange");
    raExtra.addEventListener("input", () => { raExtraRange.value = raExtra.value; updateRATab(); });
    raExtraRange.addEventListener("input", () => { raExtra.value = raExtraRange.value; updateRATab(); });

    document.getElementById("bondAmount").addEventListener("input", updateBondTab);
    document.getElementById("bondYears").addEventListener("change", updateBondTab);
    const bondRate = document.getElementById("bondRate");
    bondRate.addEventListener("input", updateBondTab);
    const bondExtra = document.getElementById("bondExtra");
    const bondExtraRange = document.getElementById("bondExtraRange");
    bondExtra.addEventListener("input", () => { bondExtraRange.value = bondExtra.value; updateBondTab(); });
    bondExtraRange.addEventListener("input", () => { bondExtra.value = bondExtraRange.value; updateBondTab(); });

    ["offACTC", "offAPension", "offAMedCost", "offAMedCount", "offATravel",
     "offBCTC", "offBPension", "offBMedCost", "offBMedCount", "offBTravel"].forEach(id => {
      document.getElementById(id).addEventListener("input", updateOfferTab);
    });

    document.querySelectorAll(".paystack-cta").forEach(btn => {
      btn.href = window.AppConfig.PAYSTACK_PAYMENT_URL;
      btn.addEventListener("click", () => {
        logEvent("unlock_clicked", { price_zar: window.AppConfig.PRICE_ZAR });
      });
    });

    document.querySelectorAll(".unlock-code-form").forEach(form => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const input = form.querySelector("input");
        const msg = form.parentElement.querySelector(".msg");
        const code = (input.value || "").trim().toUpperCase();
        if (!code) return;

        msg.style.color = "#94A3B8";
        msg.textContent = "Verifying code...";

        const validLocal = window.AppConfig.VALID_LOCAL_CODES.includes(code);
        const validRemote = validLocal ? true : await verifyCodeRemote(code);

        if (validRemote) {
          isProUnlocked = true;
          localStorage.setItem(STORAGE_KEY, "true");
          syncUnlockUI();
          logEvent("pro_unlocked", { code_used: code });
        } else {
          msg.style.color = "#FCA5A5";
          msg.textContent = "Invalid code. Complete Paystack checkout to receive your unlock code.";
        }
      });
    });

    const demoBtn = document.getElementById("demoToggleBtn");
    if (demoBtn) {
      demoBtn.addEventListener("click", () => {
        isProUnlocked = !isProUnlocked;
        localStorage.setItem(STORAGE_KEY, isProUnlocked ? "true" : "false");
        syncUnlockUI();
      });
    }

    const printBtn = document.getElementById("printPdfBtn");
    if (printBtn) {
      printBtn.addEventListener("click", () => {
        logEvent("pdf_exported", { unlocked: isProUnlocked });
        window.print();
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    initTabs();
    bindEvents();
    updateSalaryTab();
    updateRATab();
    updateBondTab();
    updateOfferTab();
    syncUnlockUI();
    logEvent("page_view", { tax_year: "2026/2027" });
  });
})();
