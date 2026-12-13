(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const U = ERP.ui;
  const { button, cash, date, kg, icon, metric, panel, heading, table, empty, traderLink } = U;

  function activityTable(state, records, { drawer = false } = {}) {
    return table(["العملية", ...(!drawer ? ["التاجر"] : []), "التاريخ", "المبلغ", ...(drawer ? ["حركة الدرج"] : [])], records.map((record) => {
      const amount = U.recordAmount(record);
      const flow = A.cashEffect(record);
      return [U.operationCell(record), ...(!drawer ? [traderLink(state, record.traderId)] : []), date(record.date),
        amount == null ? "—" : cash(amount), ...(drawer ? [`<span class="${flow > 0 ? "positive" : "negative"}">${cash(flow)}</span>`] : [])];
    }), empty("لا توجد عمليات في هذه الفترة", "تظهر العمليات هنا بعد تسجيلها.", "", "receipt"));
  }

  function invoiceTable(state, records, includeType = false) {
    return table(["الفاتورة", ...(includeType ? ["النوع"] : []), "التاجر", "التاريخ", "الإجمالي", "المسدد", "المتبقي", "الحالة"],
      records.map((record) => {
        const values = A.invoiceTotals(state, record);
        return [`<a class="text-link" href="${U.operationHref(record)}">${U.ref(record)}</a>`,
          ...(includeType ? [record.type === "sale" ? "بيع" : "شراء"] : []),
          traderLink(state, record.traderId), date(record.date), cash(values.total), cash(values.paid),
          cash(values.remaining), U.status(values.status)];
      }), empty("لا توجد فواتير مطابقة", "غيّر خيارات التصفية أو سجّل فاتورة جديدة.", "", "receipt"));
  }

  function chart(state, today) {
    const week = Array.from({ length: 7 }, (_, index) => {
      const key = A.shiftDate(today, index - 6);
      return { date: key, ...A.totals(state.entries.filter((item) => item.date === key)) };
    });
    if (week.every((item) => item.sales === 0 && item.purchases === 0)) {
      return empty("لا توجد حركة بيع أو شراء", "يظهر الرسم بعد تسجيل أول فاتورة خلال آخر ٧ أيام.", "", "chart");
    }
    const max = Math.max(400_000, Math.ceil(Math.max(...week.flatMap((item) => [item.sales, item.purchases])) / 400_000) * 400_000);
    return `<div class="chart-key"><span><i class="legend-sales"></i> المبيعات</span><span><i class="legend-purchases"></i> المشتريات</span></div>
      <div class="chart" aria-label="المبيعات والمشتريات لآخر سبعة أيام">
      <div class="chart-scale" aria-hidden="true">${[1, .75, .5, .25, 0].map((factor) => `<span><bdi>${new Intl.NumberFormat("en-EG", { maximumFractionDigits: 2 }).format(max * factor / 100_000)}</bdi>${factor ? " ألف" : ""}</span>`).join("")}</div>
      <div class="chart-data"><div class="chart-grid" aria-hidden="true">${Array.from({ length: 5 }, () => "<i></i>").join("")}</div>
      ${week.map((item) => `<div class="chart-day" title="${date(item.date)} | المبيعات ${U.moneyInput(item.sales)} ج.م | المشتريات ${U.moneyInput(item.purchases)} ج.م">
        <div class="chart-bars"><span class="bar bar-sales" style="--bar:${item.sales / max * 100}%"></span>
        <span class="bar bar-purchases" style="--bar:${item.purchases / max * 100}%"></span></div>
        <span class="chart-label"><span>${date(item.date, "short")}</span><bdi>${Number(item.date.slice(-2))}</bdi></span>
        <span class="sr-only">المبيعات ${U.moneyInput(item.sales)} جنيه، المشتريات ${U.moneyInput(item.purchases)} جنيه</span></div>`).join("")}</div></div>`;
  }

  function dashboard({ state }) {
    const todayDate = A.cairoDate();
    const today = state.entries.filter((item) => item.date === todayDate && !A.drawerTypes.has(item.type));
    const needsSetup = !state.traders.length || !state.products.length;
    const totals = A.totals(today);
    const openInvoices = A.invoices(state).filter((item) => A.outstanding(state, item) > 0).reverse();
    const balances = state.traders.map((item) => A.traderBalances(state, item.id));
    const owned = [...A.lots(state).values()].filter((item) => item.ownership === "owned");
    const consigned = [...A.lots(state).values()].filter((item) => item.ownership === "consigned");
    const owed = A.sum(balances, (item) => -item.ap - item.ownerPayable);
    const receivable = A.sum(balances, (item) => item.ar);
    const quick = [
      ["شراء جديد", "purchase", "cart", "blue"], ["استلام عمولة", "consignment", "percent", "amber"],
      ["تحصيل من تاجر", "collection", "incoming", "teal"], ["دفع لتاجر", "payment", "outgoing", "rose"],
      ["تسجيل مصروف", "expense", "receipt", "slate"],
    ];
    return `${heading("لوحة التحكم", "تابع عمليات اليوم وحركة التجار والمخزون من مكان واحد.",
      `<div class="date-chip">${icon("calendar", 17)} ${date(todayDate, "long")}</div>`)}
      <section class="hero"><div class="hero-rings" aria-hidden="true"></div>
        <div class="hero-copy"><h2>${needsSetup ? "ابدأ بإعداد مساحة العمل" : "عمليات اليوم"}</h2>
          <p>${needsSetup ? "أضف تاجرًا وتصنيفات البضاعة لتسجيل أول فاتورة." : "سجّل فاتورة جديدة وتابع حساب التاجر والمخزون."}</p>
          <div class="hero-actions">${needsSetup ?
            button("إضافة تاجر", { command: "trader", kind: "light", glyph: "plus" }) +
            button("إضافة تصنيف", { command: "product", kind: "hero-link", glyph: "plus" }) :
            button("بيع جديد", { command: "sale", kind: "light", glyph: "plus" })}</div></div>
        <div class="hero-balance"><span class="hero-wallet">${icon("receipt", 22)}</span><span>الفواتير المفتوحة</span><strong>${openInvoices.length}</strong><small>المبيعات والمشتريات غير مكتملة السداد</small></div></section>
      <div class="metrics-grid">
        ${metric("مبيعات اليوم", cash(totals.sales), "bag", `${today.filter((item) => item.type === "sale").length} فواتير بيع`)}
        ${metric("مشتريات اليوم", cash(totals.purchases), "cart", `${today.filter((item) => item.type === "purchase").length} فواتير شراء`, "blue")}
        ${metric("تحصيلات اليوم", cash(totals.collected), "incoming", "المبالغ المستلمة فعليًا", "teal")}
        ${metric("صافي الربح", cash(totals.profit), "up", "بعد التكلفة والمصروفات", "amber")}
      </div>
      <section class="quick-actions" aria-label="عمليات سريعة"><h2>عمليات سريعة</h2><div class="quick-grid">
      ${quick.map(([label, command, glyph, tone]) => `<button class="quick-button" type="button" data-command="${command}">
        <span class="metric-icon ${tone}">${icon(glyph, 18)}</span><span>${label}</span>${icon("left", 15)}</button>`).join("")}</div></section>
      <div class="dashboard-grid">
        ${panel("حركة البيع والشراء", chart(state, todayDate), { subtitle: "آخر ٧ أيام · بالجنيه المصري", className: "chart-panel" })}
        ${panel("ملخص الأرصدة", `<div class="summary-list">
          <div><span>مستحقات عند التجار</span><strong class="positive">${cash(receivable)}</strong></div>
          <div><span>مستحقات للتجار</span><strong>${cash(owed)}</strong></div>
          <div><span>مدفوعات اليوم للتجار</span><strong>${cash(totals.paid)}</strong></div>
          <div><span>مصروفات اليوم</span><strong>${cash(totals.expenses)}</strong></div>
          <div><span>إيراد العمولة اليوم</span><strong>${cash(totals.commission)}</strong></div>
          <div><span>المخزون المملوك</span><strong>${kg(A.sum(owned, (item) => item.grams))}</strong></div>
          <div><span>مخزون العهدة</span><strong>${kg(A.sum(consigned, (item) => item.grams))}</strong></div></div>`,
          { subtitle: "حسابات ومخزون", action: button("الحسابات", { href: "#accounts", kind: "text", glyph: "left" }) })}
      </div>
      ${panel("آخر العمليات", activityTable(state, today.slice().reverse().slice(0, 6)),
        { subtitle: "العمليات المسجلة في يوم العمل الحالي", action: button("تقرير العمليات", { href: "#reports", kind: "text", glyph: "left" }) })}
      ${panel("فواتير عليها رصيد", invoiceTable(state, openInvoices.slice(0, 5), true), { subtitle: `${openInvoices.length} فاتورة مفتوحة` })}`;
  }

  ERP.overview = { dashboard, activityTable, invoiceTable };
})();
