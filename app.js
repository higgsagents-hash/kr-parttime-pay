/* 2026·2027 최저임금 · 주휴수당 · 4대보험 알바 인건비 계산기 */
(function () {
  "use strict";

  const STORAGE_KEY = "kr_parttime_pay_staff_v1";
  const WEEKS_PER_MONTH_AVG = 365 / 7 / 12; // 약 4.345238주 -> 주40h+주휴8h = 208.57 -> 올림 209h

  const FALLBACK_RATES = {
    updatedAt: "2026-12-21",
    years: {
      "2026": {
        label: "2026년",
        minWageHourly: 10320,
        minWageMonthly209: 2156880,
        minWageNotice: "고용노동부고시 제2025-47호",
        pensionWorkerRate: 0.0475,
        pensionEmployerRate: 0.0475,
        pensionFloor: 410000,
        pensionCap: 6590000,
        healthWorkerRate: 0.03595,
        healthEmployerRate: 0.03595,
        ltcOfHealthRate: 0.1314,
        eiWorkerRate: 0.009,
        eiEmployerRate: 0.009,
        freelanceNatRate: 0.03,
        freelanceLocRate: 0.003,
        freelanceTaxRate: 0.033,
      },
      "2027": {
        label: "2027년",
        minWageHourly: 10700,
        minWageMonthly209: 2236300,
        minWageNotice: "고용노동부고시 제2026-60호",
        pensionWorkerRate: 0.05,
        pensionEmployerRate: 0.05,
        pensionFloor: 410000,
        pensionCap: 6590000,
        healthWorkerRate: 0.03595,
        healthEmployerRate: 0.03595,
        ltcOfHealthRate: 0.139,
        eiWorkerRate: 0.009,
        eiEmployerRate: 0.009,
        eiProposedWorkerRate: 0.01,
        eiProposedEmployerRate: 0.01,
        freelanceNatRate: 0.02,
        freelanceLocRate: 0.002,
        freelanceTaxRate: 0.022,
      },
    },
    defaults: {
      eiStabilizationOptions: [
        { label: "150인 미만 (0.25%)", rate: 0.0025 },
        { label: "150인 이상 우선지원 (0.45%)", rate: 0.0045 },
        { label: "150인~1,000인 미만 (0.65%)", rate: 0.0065 },
        { label: "1,000인 이상·국가/지자체 (0.85%)", rate: 0.0085 },
      ],
      industrialRate: 0.007,
      mealTaxFreeMax: 200000,
      freelanceTaxRate: 0.033,
    },
    disclaimer:
      "본 계산기는 고용노동부·보건복지부 공식 고시 요율을 바탕으로 한 참고용 시뮬레이션입니다. 실제 4대보험 고지액, 업종별 산재보험 요율, 근로소득 간이세액(부양가족 수) 및 연장·야간·휴일 가산수당은 관할 공단·국세청 홈택스·노무사 기준을 확인해 주세요.",
  };

  function floor10(n) {
    return Math.floor(Math.max(0, n) / 10) * 10;
  }

  function won(n) {
    return Math.round(n).toLocaleString("ko-KR") + "원";
  }

  function signedWon(n) {
    const r = Math.round(n);
    if (r > 0) return "+" + r.toLocaleString("ko-KR") + "원";
    if (r < 0) return r.toLocaleString("ko-KR") + "원";
    return "0원";
  }

  // 1인 가구 월 과세급여 기준 근로소득 간이세액 참고 근사치 (국세청 간이세액표와 소폭 차이 가능)
  function approxIncomeTax(taxableMonthly) {
    if (taxableMonthly < 1060000) return 0;
    let incomeTax = 0;
    if (taxableMonthly <= 1500000) {
      incomeTax = (taxableMonthly - 1060000) * 0.019;
    } else if (taxableMonthly <= 2200000) {
      incomeTax = 8360 + (taxableMonthly - 1500000) * 0.025;
    } else if (taxableMonthly <= 3000000) {
      incomeTax = 25860 + (taxableMonthly - 2200000) * 0.072;
    } else if (taxableMonthly <= 4500000) {
      incomeTax = 83460 + (taxableMonthly - 3000000) * 0.115;
    } else {
      incomeTax = 255960 + (taxableMonthly - 4500000) * 0.15;
    }
    const nat = floor10(incomeTax);
    const local = floor10(nat * 0.1);
    return nat + local;
  }

  function calcYear(input, yearKey, ratesData) {
    const yr = ratesData.years[yearKey];
    const effectiveHourlyBase = input.probation90
      ? Math.round(input.hourlyWage * 0.9)
      : input.hourlyWage;

    const belowMinWage = input.hourlyWage < yr.minWageHourly;
    const weeklyWorkHours = Math.max(0, input.dailyHours * input.daysPerWeek);
    const eligibleWeeklyHoliday = weeklyWorkHours >= 15;
    const weeklyHolidayHours =
      input.includeWeeklyHoliday && eligibleWeeklyHoliday
        ? Math.min(weeklyWorkHours, 40) / 5
        : 0;

    const weeksFactor = input.monthCalcMode === "4w" ? 4 : WEEKS_PER_MONTH_AVG;
    const monthlyWorkHours =
      input.monthCalcMode === "4w"
        ? weeklyWorkHours * 4
        : Math.ceil(weeklyWorkHours * weeksFactor);
    const monthlyHolidayHours =
      input.monthCalcMode === "4w"
        ? weeklyHolidayHours * 4
        : Math.ceil((weeklyWorkHours + weeklyHolidayHours) * weeksFactor) - monthlyWorkHours;

    const totalMonthlyHours = monthlyWorkHours + monthlyHolidayHours;

    // 주 40시간 이상일 때는 209h × 시급 = 정확히 고용노동부 월 환산액과 일치
    const baseMonthly = Math.round(monthlyWorkHours * effectiveHourlyBase);
    const holidayMonthly = Math.round(monthlyHolidayHours * effectiveHourlyBase);
    const weeklyHolidayPay = Math.round(weeklyHolidayHours * effectiveHourlyBase);
    const meal = Math.min(Math.max(0, input.mealAllowance || 0), 200000);
    const grossPay = baseMonthly + holidayMonthly + meal;
    const taxableMonthly = Math.max(0, baseMonthly + holidayMonthly);

    // 4대보험 대상 판별 (주 15시간 미만 / 월 60시간 미만)
    const isShortTimeExempt = weeklyWorkHours < 15 || monthlyWorkHours < 60;
    const applyNpHi =
      input.contractType === "insurance4" && (!isShortTimeExempt || input.forceParttimeIns);
    const applyEi = input.contractType === "insurance4";
    const applyInd = input.contractType === "insurance4";

    const eiWorkerRate =
      yearKey === "2027" && input.includeEiProposal && yr.eiProposedWorkerRate
        ? yr.eiProposedWorkerRate
        : yr.eiWorkerRate;
    const eiEmployerRate =
      yearKey === "2027" && input.includeEiProposal && yr.eiProposedEmployerRate
        ? yr.eiProposedEmployerRate
        : yr.eiEmployerRate;

    let workerPension = 0;
    let employerPension = 0;
    let workerHealth = 0;
    let employerHealth = 0;
    let workerLtc = 0;
    let employerLtc = 0;
    let workerEi = 0;
    let employerEi = 0;
    let employerEiStab = 0;
    let employerIndustrial = 0;
    let freelanceTax = 0;
    let incomeTax = 0;

    if (input.contractType === "insurance4") {
      if (applyNpHi && taxableMonthly > 0) {
        const npBase = Math.min(Math.max(taxableMonthly, yr.pensionFloor), yr.pensionCap);
        workerPension = floor10(npBase * yr.pensionWorkerRate);
        employerPension = floor10(npBase * yr.pensionEmployerRate);
        workerHealth = floor10(taxableMonthly * yr.healthWorkerRate);
        employerHealth = floor10(taxableMonthly * yr.healthEmployerRate);
        workerLtc = floor10(workerHealth * yr.ltcOfHealthRate);
        employerLtc = floor10(employerHealth * yr.ltcOfHealthRate);
      }
      if (applyEi && taxableMonthly > 0) {
        workerEi = floor10(taxableMonthly * eiWorkerRate);
        employerEi = floor10(taxableMonthly * eiEmployerRate);
        employerEiStab = floor10(taxableMonthly * input.eiStabRate);
      }
      if (applyInd && taxableMonthly > 0) {
        employerIndustrial = floor10(taxableMonthly * input.industrialRate);
      }
      if (input.includeIncomeTax) {
        incomeTax = approxIncomeTax(taxableMonthly);
      }
    } else if (input.contractType === "freelance33") {
      const natRate = yr.freelanceNatRate ?? (yearKey === "2027" ? 0.02 : 0.03);
      const locRate = yr.freelanceLocRate ?? (yearKey === "2027" ? 0.002 : 0.003);
      const nat = floor10(grossPay * natRate);
      const loc = floor10(grossPay * locRate);
      freelanceTax = nat + loc;
    }

    const totalWorkerDeduction =
      workerPension + workerHealth + workerLtc + workerEi + freelanceTax + incomeTax;
    const netPay = grossPay - totalWorkerDeduction;

    const totalEmployerIns =
      employerPension + employerHealth + employerLtc + employerEi + employerEiStab + employerIndustrial;
    const severanceReserve =
      input.includeSeverance && weeklyWorkHours >= 15 ? Math.round(grossPay / 12) : 0;
    const employerTotalCost = grossPay + totalEmployerIns + severanceReserve;
    const effectiveEmployerHourly =
      monthlyWorkHours > 0 ? Math.round(employerTotalCost / monthlyWorkHours) : 0;

    return {
      yearKey,
      label: yr.label,
      minWageHourly: yr.minWageHourly,
      belowMinWage,
      effectiveHourlyBase,
      weeklyWorkHours,
      weeklyHolidayHours,
      weeklyHolidayPay,
      eligibleWeeklyHoliday,
      isShortTimeExempt,
      applyNpHi,
      monthlyWorkHours,
      monthlyHolidayHours,
      totalMonthlyHours,
      baseMonthly,
      holidayMonthly,
      meal,
      grossPay,
      taxableMonthly,
      workerPension,
      employerPension,
      workerHealth,
      employerHealth,
      workerLtc,
      employerLtc,
      workerEi,
      employerEi,
      employerEiStab,
      employerIndustrial,
      freelanceTax,
      freelanceTaxRate: yr.freelanceTaxRate ?? (yearKey === "2027" ? 0.022 : 0.033),
      incomeTax,
      totalWorkerDeduction,
      netPay,
      totalEmployerIns,
      severanceReserve,
      employerTotalCost,
      effectiveEmployerHourly,
      eiWorkerRate,
      eiEmployerRate,
      pensionWorkerRate: yr.pensionWorkerRate,
      ltcOfHealthRate: yr.ltcOfHealthRate,
    };
  }

  // Node 환경에서 순수 로직 테스트용 export
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { calcYear, approxIncomeTax, floor10, FALLBACK_RATES };
    return;
  }

  // 브라우저 실행부
  let RATES = FALLBACK_RATES;
  let contractType = "insurance4";
  let payslipYear = "2027";
  let staffList = [];

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2100);
  }

  function populateSelects() {
    const sel = $("eiStabRate");
    sel.innerHTML = "";
    RATES.defaults.eiStabilizationOptions.forEach((opt) => {
      const o = document.createElement("option");
      o.value = String(opt.rate);
      o.textContent = opt.label;
      sel.appendChild(o);
    });
    $("disclaimerText").textContent = RATES.disclaimer;
    $("rateUpdatedAt").textContent = RATES.updatedAt;
  }

  function readInput() {
    return {
      staffName: ($("staffName").value || "알바 직원").trim(),
      hourlyWage: Math.max(0, Number($("hourlyWage").value) || 0),
      dailyHours: Math.min(16, Math.max(0.5, Number($("dailyHours").value) || 0)),
      daysPerWeek: Math.min(7, Math.max(1, Number($("daysPerWeek").value) || 0)),
      monthCalcMode: $("monthCalcMode").value,
      mealAllowance: Math.max(0, Number($("mealAllowance").value) || 0),
      contractType,
      includeWeeklyHoliday: $("includeWeeklyHoliday").checked,
      probation90: $("probation90").checked,
      includeEiProposal: $("includeEiProposal").checked,
      includeIncomeTax: $("includeIncomeTax").checked,
      includeSeverance: $("includeSeverance").checked,
      forceParttimeIns: $("forceParttimeIns").checked,
      eiStabRate: Number($("eiStabRate").value) || 0.0025,
      industrialRate: Math.max(0, (Number($("industrialRate").value) || 0) / 100),
    };
  }

  function addMetricLine(container, label, value, cls) {
    const row = document.createElement("div");
    row.className = "metric-line" + (cls ? " " + cls : "");
    const a = document.createElement("span");
    a.textContent = label;
    const b = document.createElement("strong");
    b.textContent = value;
    if (cls && cls.includes("neg")) b.className = "neg";
    if (cls && cls.includes("pos")) b.className = "pos";
    row.appendChild(a);
    row.appendChild(b);
    container.appendChild(row);
  }

  function renderYearBreakdown(container, res, contract) {
    container.innerHTML = "";
    addMetricLine(container, `기본급 (${res.monthlyWorkHours}h)`, won(res.baseMonthly));
    if (res.holidayMonthly > 0) {
      addMetricLine(container, `주휴수당 (${res.monthlyHolidayHours}h)`, won(res.holidayMonthly));
    }
    if (res.meal > 0) {
      addMetricLine(container, "비과세 식대", won(res.meal));
    }
    addMetricLine(container, "세전 합계", won(res.grossPay), "sub-head");

    if (contract === "insurance4") {
      if (res.applyNpHi) {
        addMetricLine(container, `국민연금 (본인 ${(res.pensionWorkerRate * 100).toFixed(2)}%)`, "-" + won(res.workerPension), "neg");
        addMetricLine(container, "건강보험 (본인 3.595%)", "-" + won(res.workerHealth), "neg");
        addMetricLine(container, `장기요양 (건보료의 ${(res.ltcOfHealthRate * 100).toFixed(2)}%)`, "-" + won(res.workerLtc), "neg");
      } else {
        addMetricLine(container, "국민연금·건강보험", "대상 제외 (초단시간)");
      }
      addMetricLine(container, `고용보험 (본인 ${(res.eiWorkerRate * 100).toFixed(1)}%)`, "-" + won(res.workerEi), "neg");
      if (res.incomeTax > 0) {
        addMetricLine(container, "간이 소득세·지방세(참고)", "-" + won(res.incomeTax), "neg");
      }
      addMetricLine(container, "사업주 4대·산재보험 합계", "+" + won(res.totalEmployerIns), "sub-head");
      addMetricLine(container, "  └ 연금/건보/장기요양", won(res.employerPension + res.employerHealth + res.employerLtc));
      addMetricLine(container, "  └ 고용(실업+안정)/산재", won(res.employerEi + res.employerEiStab + res.employerIndustrial));
    } else if (contract === "freelance33") {
      const pct = ((res.freelanceTaxRate || 0.033) * 100).toFixed(1);
      addMetricLine(container, `사업소득세·지방세 (${pct}%)`, "-" + won(res.freelanceTax), "neg");
      addMetricLine(container, "사업주 4대보험 부담", "0원 (프리랜서 기준)", "sub-head");
    } else {
      addMetricLine(container, "공제 합계", "0원");
      addMetricLine(container, "사업주 보험 부담", "0원", "sub-head");
    }

    if (res.severanceReserve > 0) {
      addMetricLine(container, "퇴직금 월 적립(1/12)", "+" + won(res.severanceReserve));
    }
  }

  function renderPayslip(res, input) {
    const box = $("payslipBox");
    box.innerHTML = "";

    const head = document.createElement("div");
    head.className = "payslip-head";
    const titleWrap = document.createElement("div");
    const t = document.createElement("div");
    t.className = "payslip-title";
    t.textContent = `${res.label} 간이 급여명세서`;
    const sub = document.createElement("div");
    sub.className = "small muted";
    sub.textContent = `직원/포지션: ${input.staffName} · 주 ${res.weeklyWorkHours}시간 · 적용시급 ${won(res.effectiveHourlyBase)}`;
    titleWrap.appendChild(t);
    titleWrap.appendChild(sub);
    const meta = document.createElement("div");
    meta.className = "small muted";
    meta.textContent = `산정일: ${new Date().toISOString().slice(0, 10)}`;
    head.appendChild(titleWrap);
    head.appendChild(meta);
    box.appendChild(head);

    const grid = document.createElement("div");
    grid.className = "payslip-grid";

    const payCol = document.createElement("div");
    const payTitle = document.createElement("div");
    payTitle.className = "payslip-col-title";
    payTitle.textContent = "지급 항목";
    payCol.appendChild(payTitle);
    const payList = document.createElement("div");
    payList.className = "metric-list";
    addMetricLine(payList, `기본급 (${res.monthlyWorkHours}시간)`, won(res.baseMonthly));
    if (res.holidayMonthly > 0) {
      addMetricLine(payList, `주휴수당 (${res.monthlyHolidayHours}시간)`, won(res.holidayMonthly));
    }
    if (res.meal > 0) {
      addMetricLine(payList, "식대·복리(비과세)", won(res.meal));
    }
    addMetricLine(payList, "지급 합계 (세전)", won(res.grossPay), "sub-head");
    payCol.appendChild(payList);

    const dedCol = document.createElement("div");
    const dedTitle = document.createElement("div");
    dedTitle.className = "payslip-col-title";
    dedTitle.textContent = "공제 항목";
    dedCol.appendChild(dedTitle);
    const dedList = document.createElement("div");
    dedList.className = "metric-list";
    if (input.contractType === "insurance4") {
      addMetricLine(dedList, "국민연금", won(res.workerPension));
      addMetricLine(dedList, "건강보험", won(res.workerHealth));
      addMetricLine(dedList, "장기요양보험", won(res.workerLtc));
      addMetricLine(dedList, "고용보험", won(res.workerEi));
      if (res.incomeTax > 0) addMetricLine(dedList, "간이 소득세·지방세", won(res.incomeTax));
    } else if (input.contractType === "freelance33") {
      const pct = ((res.freelanceTaxRate || 0.033) * 100).toFixed(1);
      addMetricLine(dedList, `사업소득 원천징수 (${pct}%)`, won(res.freelanceTax));
    } else {
      addMetricLine(dedList, "공제 없음", "0원");
    }
    addMetricLine(dedList, "공제 합계", won(res.totalWorkerDeduction), "sub-head");
    dedCol.appendChild(dedList);

    grid.appendChild(payCol);
    grid.appendChild(dedCol);
    box.appendChild(grid);

    const net = document.createElement("div");
    net.className = "payslip-net";
    const netL = document.createElement("span");
    netL.textContent = "실지급액 (차인지급액)";
    const netR = document.createElement("span");
    netR.style.color = "#0f766e";
    netR.textContent = won(res.netPay);
    net.appendChild(netL);
    net.appendChild(netR);
    box.appendChild(net);
  }

  function render() {
    const input = readInput();
    const r26 = calcYear(input, "2026", RATES);
    const r27 = calcYear(input, "2027", RATES);

    // 상단 비교 배너
    const netDiff = r27.netPay - r26.netPay;
    const costDiff = r27.employerTotalCost - r26.employerTotalCost;
    const banner = $("diffBanner");
    if (r27.belowMinWage && !input.probation90) {
      banner.classList.add("warn");
      $("diffMain").textContent = `주의: 입력 시급(${won(input.hourlyWage)})이 2027년 최저임금(10,700원) 미달입니다`;
      $("diffSub").textContent = `최저임금 맞추려면 시간당 +${won(10700 - input.hourlyWage)} 인상 필요 · 동일 시급 가정 시 2027 4대보험 변동분: 사장님 ${signedWon(costDiff)}/월`;
    } else {
      banner.classList.remove("warn");
      $("diffMain").textContent = `동일 시급·근무 시 2027년 사장님 부담 ${signedWon(costDiff)} / 월`;
      $("diffSub").textContent = `근로자 실수령액 ${signedWon(netDiff)} / 월 (연간 ${signedWon(costDiff * 12)} 차이 · 2027 국민연금 10%·장기요양 13.90% 반영)`;
    }

    const pills = $("statusPills");
    pills.innerHTML = "";
    const addChip = (txt) => {
      const s = document.createElement("span");
      s.className = "status-chip";
      s.textContent = txt;
      pills.appendChild(s);
    };
    addChip(`주 ${r27.weeklyWorkHours}h`);
    addChip(r27.eligibleWeeklyHoliday ? "주휴 대상" : "주휴 미대상");
    addChip(r27.isShortTimeExempt ? "초단시간" : "4대보험 일반");

    // 경고 박스
    const warn = $("typeWarningBox");
    if (input.contractType === "freelance33") {
      warn.hidden = false;
      warn.textContent =
        "안내: 2027년 1월 1일 지급분부터 일반 인적용역 사업소득 원천징수가 3.3% → 2.2%(소득세 2%+지방세 0.2%)로 인하됩니다(보험모집인·방문판매·음료품 계약배달·의료보건 제외). 다만 출퇴근·지휘를 받는 일반 알바에 적용하면 4대보험 소급 추징 위험이 있으며, 최종 5월 종합소득세 총액이 줄어드는 것은 아닙니다.";
    } else if (input.probation90) {
      warn.hidden = false;
      warn.textContent =
        "안내: 수습 90% 감액은 1년 이상 근로계약 + 단순노무직 제외 + 3개월 이내에만 허용됩니다. 단기 알바에는 최저임금 100%가 적용됩니다.";
    } else {
      warn.hidden = true;
    }

    // 2026 / 2027 카드
    const p26 = $("pill2026");
    p26.textContent = r26.belowMinWage && !input.probation90 ? "최저임금 미달" : "최저임금 충족";
    p26.className = "pill " + (r26.belowMinWage && !input.probation90 ? "pill-warn" : "pill-good");
    $("net2026").textContent = won(r26.netPay);
    $("cost2026").textContent = won(r26.employerTotalCost);
    renderYearBreakdown($("breakdown2026"), r26, input.contractType);
    $("hours2026").textContent = `${r26.totalMonthlyHours}시간`;
    $("wh2026").textContent = won(r26.weeklyHolidayPay);
    $("eff2026").textContent = won(r26.effectiveEmployerHourly);

    const p27 = $("pill2027");
    p27.textContent = r27.belowMinWage && !input.probation90 ? "2027 미달" : "2027 충족";
    p27.className = "pill " + (r27.belowMinWage && !input.probation90 ? "pill-warn" : "pill-good");
    $("net2027").textContent = won(r27.netPay);
    $("cost2027").textContent = won(r27.employerTotalCost);
    renderYearBreakdown($("breakdown2027"), r27, input.contractType);
    $("hours2027").textContent = `${r27.totalMonthlyHours}시간`;
    $("wh2027").textContent = won(r27.weeklyHolidayPay);
    $("eff2027").textContent = won(r27.effectiveEmployerHourly);

    // 급여명세서 미리보기
    $("payslipYearToggle").textContent = payslipYear === "2027" ? "2026년 보기" : "2027년 보기";
    renderPayslip(payslipYear === "2027" ? r27 : r26, input);
    document.querySelector(".payslip-card h2").textContent = `2. 간이 급여명세서 미리보기 (${payslipYear}년 기준)`;
  }

  function loadStaff() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) staffList = parsed;
      }
    } catch (_) {
      staffList = [];
    }
  }

  function saveStaff() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(staffList));
    } catch (_) {
      // ignore quota errors
    }
  }

  function renderStaffTable() {
    const tbody = $("staffTableBody");
    tbody.innerHTML = "";
    const totalsEl = $("staffTotals");

    if (staffList.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 8;
      td.className = "muted";
      td.style.textAlign = "center";
      td.style.padding = "18px";
      td.textContent = "아직 담긴 직원이 없습니다. 위 [+ 현재 직원 담기] 버튼으로 매장 전체 인건비를 합산해 보세요.";
      tr.appendChild(td);
      tbody.appendChild(tr);
      totalsEl.textContent = "담긴 직원: 0명";
      return;
    }

    let sum26 = 0;
    let sum27 = 0;
    const typeLabelMap = {
      insurance4: "4대보험",
      freelance33: "3.3→2.2%",
      none: "미공제",
    };

    staffList.forEach((row, idx) => {
      sum26 += row.cost2026;
      sum27 += row.cost2027;
      const diff = row.cost2027 - row.cost2026;

      const tr = document.createElement("tr");
      const cells = [
        [row.name, ""],
        [`${row.weeklyHours}h`, "num"],
        [won(row.hourlyWage), "num"],
        [typeLabelMap[row.contractType] || row.contractType, "num"],
        [won(row.cost2026), "num"],
        [won(row.cost2027), "num"],
        [signedWon(diff), "num"],
      ];
      cells.forEach(([txt, cls], ci) => {
        const td = document.createElement("td");
        if (cls) td.className = cls;
        if (ci === 6) td.style.color = diff > 0 ? "#dc2626" : "#059669";
        td.textContent = txt;
        tr.appendChild(td);
      });
      const actTd = document.createElement("td");
      const del = document.createElement("button");
      del.type = "button";
      del.className = "del-btn";
      del.title = "삭제";
      del.textContent = "✕";
      del.addEventListener("click", () => {
        staffList.splice(idx, 1);
        saveStaff();
        renderStaffTable();
      });
      actTd.appendChild(del);
      tr.appendChild(actTd);
      tbody.appendChild(tr);
    });

    totalsEl.innerHTML = "";
    const left = document.createElement("span");
    left.textContent = `총 ${staffList.length}명 · 2026 월 인건비 ${won(sum26)} → 2027 ${won(sum27)}`;
    const right = document.createElement("strong");
    right.style.color = sum27 - sum26 > 0 ? "#dc2626" : "#059669";
    right.textContent = `월 변동 ${signedWon(sum27 - sum26)} (연 ${signedWon((sum27 - sum26) * 12)})`;
    totalsEl.appendChild(left);
    totalsEl.appendChild(right);
  }

  function csvCell(v) {
    const s = String(v ?? "");
    const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
    return `"${safe.replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    if (staffList.length === 0) {
      showToast("먼저 [+ 현재 직원 담기]로 목록을 추가해 주세요");
      return;
    }
    const headers = [
      "직원명",
      "시급",
      "주근무시간",
      "계약유형",
      "2026_근로자실수령",
      "2026_사장님총비용",
      "2027_근로자실수령",
      "2027_사장님총비용",
      "월증가액(2027-2026)",
    ];
    const rows = staffList.map((r) => [
      r.name,
      r.hourlyWage,
      r.weeklyHours,
      r.contractType,
      r.net2026,
      r.cost2026,
      r.net2027,
      r.cost2027,
      r.cost2027 - r.cost2026,
    ]);
    const csv = "\uFEFF" + [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `알바_인건비_비교_2026_2027_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast("CSV 파일을 다운로드했습니다");
  }

  function applyQueryParams() {
    const q = new URLSearchParams(location.search);
    if (q.has("w")) $("hourlyWage").value = q.get("w");
    if (q.has("dh")) $("dailyHours").value = q.get("dh");
    if (q.has("dw")) $("daysPerWeek").value = q.get("dw");
    if (q.has("m")) $("mealAllowance").value = q.get("m");
    if (q.has("t")) {
      const t = q.get("t");
      if (["insurance4", "freelance33", "none"].includes(t)) {
        contractType = t;
        document.querySelectorAll(".seg-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.type === contractType);
        });
      }
    }
  }

  function copyShareLink() {
    const input = readInput();
    const q = new URLSearchParams({
      w: String(input.hourlyWage),
      dh: String(input.dailyHours),
      dw: String(input.daysPerWeek),
      m: String(input.mealAllowance),
      t: input.contractType,
    });
    const url = `${location.origin}${location.pathname}?${q.toString()}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => showToast("현재 조건 링크를 복사했습니다"));
    } else {
      showToast(url);
    }
  }

  function bindEvents() {
    const ids = [
      "staffName",
      "hourlyWage",
      "dailyHours",
      "daysPerWeek",
      "monthCalcMode",
      "mealAllowance",
      "includeWeeklyHoliday",
      "probation90",
      "includeEiProposal",
      "includeIncomeTax",
      "includeSeverance",
      "forceParttimeIns",
      "eiStabRate",
      "industrialRate",
    ];
    ids.forEach((id) => {
      $(id).addEventListener("input", render);
      $(id).addEventListener("change", render);
    });

    document.querySelectorAll("[data-wage]").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("hourlyWage").value = btn.dataset.wage;
        render();
      });
    });

    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.dataset.preset;
        if (p === "14") {
          $("dailyHours").value = "3.5";
          $("daysPerWeek").value = "4";
        } else if (p === "15") {
          $("dailyHours").value = "5";
          $("daysPerWeek").value = "3";
        } else if (p === "25") {
          $("dailyHours").value = "5";
          $("daysPerWeek").value = "5";
        } else if (p === "40") {
          $("dailyHours").value = "8";
          $("daysPerWeek").value = "5";
        }
        render();
      });
    });

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        contractType = btn.dataset.type;
        document.querySelectorAll(".seg-btn").forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
        render();
      });
    });

    $("resetBtn").addEventListener("click", () => {
      $("staffName").value = "홀 서빙 알바";
      $("hourlyWage").value = "10700";
      $("dailyHours").value = "5";
      $("daysPerWeek").value = "5";
      $("monthCalcMode").value = "avg";
      $("mealAllowance").value = "0";
      $("includeWeeklyHoliday").checked = true;
      $("probation90").checked = false;
      $("includeEiProposal").checked = false;
      $("includeIncomeTax").checked = false;
      $("includeSeverance").checked = false;
      $("forceParttimeIns").checked = false;
      $("eiStabRate").value = "0.0025";
      $("industrialRate").value = "0.7";
      contractType = "insurance4";
      document.querySelectorAll(".seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.type === contractType);
      });
      render();
      showToast("기본값으로 초기화했습니다");
    });

    $("shareBtn").addEventListener("click", copyShareLink);
    $("payslipYearToggle").addEventListener("click", () => {
      payslipYear = payslipYear === "2027" ? "2026" : "2027";
      render();
    });
    $("printBtn").addEventListener("click", () => window.print());

    $("addStaffBtn").addEventListener("click", () => {
      const input = readInput();
      const r26 = calcYear(input, "2026", RATES);
      const r27 = calcYear(input, "2027", RATES);
      staffList.push({
        name: input.staffName,
        hourlyWage: input.hourlyWage,
        weeklyHours: r27.weeklyWorkHours,
        contractType: input.contractType,
        net2026: r26.netPay,
        cost2026: r26.employerTotalCost,
        net2027: r27.netPay,
        cost2027: r27.employerTotalCost,
      });
      saveStaff();
      renderStaffTable();
      showToast(`"${input.staffName}" 항목을 목록에 담았습니다`);
    });

    $("exportCsvBtn").addEventListener("click", exportCsv);
    $("clearStaffBtn").addEventListener("click", () => {
      if (staffList.length === 0) return;
      staffList = [];
      saveStaff();
      renderStaffTable();
      showToast("직원 목록을 비웠습니다");
    });
  }

  async function init() {
    populateSelects();
    try {
      const res = await fetch("/pay/data/rates.json", { cache: "no-cache" });
      if (res.ok) {
        RATES = await res.json();
        populateSelects();
      }
    } catch (_) {
      // use FALLBACK_RATES
    }
    loadStaff();
    applyQueryParams();
    bindEvents();
    render();
    renderStaffTable();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
