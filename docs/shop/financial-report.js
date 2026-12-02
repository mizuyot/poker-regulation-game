/* Roll the game's recorded transactions and closing balances into annual statements. */
function buildAnnualFinancialReport(report) {
  const monthly = new Map(report.months.filter(({ month }) => Number.isInteger(month) && month >= 1 && month <= 60)
    .map((record) => [record.month, record]));
  const periods = new Map(report.periods.map((period) => [period.year, period]));
  const flowFields = [
    "sales", "cogs", "otherOperatingIncome", "payroll", "rent", "otherOpEx", "operatingExpenses",
    "depreciation", "investingIncome", "financingCosts", "incomeTax", "taxPaid", "interestPaid",
    "capex", "depositPaid", "depositRefund", "contributions", "borrowings", "repayments",
  ];
  const balanceFields = ["cash", "deposit", "ppeCost", "accumulatedDepreciation", "debt", "cashShortfall", "retainedEarnings"];
  const add = (...amounts) => amounts.every(Number.isFinite) ? amounts.reduce((sum, value) => sum + value, 0) : null;
  const subtract = (amount, ...costs) => Number.isFinite(amount) && costs.every(Number.isFinite) ? amount - add(...costs) : null;
  const closingBalance = (month, field) => {
    if (month === 0) return 0;
    const amount = monthly.get(month)?.[field];
    return Number.isFinite(amount) ? amount : null;
  };

  let capital = 0;
  const years = Array.from({ length: 5 }, (_, index) => {
    const year = index + 1;
    const period = periods.get(year);
    const months = period?.months ?? 0;
    if (!months) return { year, months: 0, status: "未到達" };
    const start = index * 12;
    const end = start + months;
    const records = Array.from({ length: months }, (_, offset) => monthly.get(start + offset + 1));
    const flows = Object.fromEntries(flowFields.map((field) => [field, add(...records.map((row) => row?.[field]))]));
    const balances = Object.fromEntries(balanceFields.map((field) => [field, closingBalance(end, field)]));

    const ppeNet = subtract(balances.ppeCost, balances.accumulatedDepreciation);
    const assetDetailTotal = add(period.fitoutNet, period.tablesNet);
    const haveAssetDetail = Number.isFinite(ppeNet) && Number.isFinite(assetDetailTotal) && Math.abs(assetDetailTotal - ppeNet) < 1e-7;
    const noncurrentAssets = add(balances.deposit, ppeNet);
    const assets = add(balances.cash, noncurrentAssets);
    const liabilities = add(balances.debt, balances.cashShortfall);
    capital = add(capital, flows.contributions);
    const equity = add(capital, balances.retainedEarnings);
    const liabilitiesEquity = add(liabilities, equity);

    const grossProfit = subtract(flows.sales, flows.cogs);
    const ebitda = subtract(add(grossProfit, flows.otherOperatingIncome), flows.operatingExpenses);
    const ebitdaMargin = Number.isFinite(ebitda) && flows.sales > 0 ? ebitda / flows.sales : null;
    const operatingProfit = subtract(ebitda, flows.depreciation);
    const profitBeforeFinancing = add(operatingProfit, flows.investingIncome);
    const pretaxProfit = subtract(profitBeforeFinancing, flows.financingCosts);
    const netIncome = subtract(pretaxProfit, flows.incomeTax);

    const cashShortfallChange = subtract(balances.cashShortfall, closingBalance(start, "cashShortfall"));
    const operatingCashFlow = subtract(add(operatingProfit, flows.depreciation, cashShortfallChange), flows.taxPaid);
    const investmentCash = flows.investingIncome;
    const investingCashFlow = subtract(add(investmentCash, flows.depositRefund), flows.capex, flows.depositPaid);
    const financingCashFlow = subtract(add(flows.contributions, flows.borrowings), flows.repayments, flows.interestPaid);
    const cashChange = add(operatingCashFlow, investingCashFlow, financingCashFlow);
    const cashStart = closingBalance(start, "cash");

    return {
      year, months, status: period.status, ...flows, ...balances,
      fitoutNet: haveAssetDetail ? period.fitoutNet : null, tablesNet: haveAssetDetail ? period.tablesNet : null,
      ppeNet, noncurrentAssets, assets, liabilities, capital, equity, liabilitiesEquity,
      grossProfit, ebitda, ebitdaMargin, operatingProfit, profitBeforeFinancing, pretaxProfit, netIncome,
      otherComprehensiveIncome: 0, comprehensiveIncome: netIncome,
      cashShortfallChange, operatingCashFlow, investmentCash, investingCashFlow, financingCashFlow, cashChange, cashStart,
      cashEnd: balances.cash,
    };
  });

  return { years, exit: report.exit, policy: report.policy, legacy: report.legacy };
}
