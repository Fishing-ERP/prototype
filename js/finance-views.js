(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const U = ERP.ui;
  const { escape, button, cash, kg, date, icon, heading, panel, metric, table, empty,
    searchFilter, matches, traderLink, ref, options } = U;
  const { activityTable, invoiceTable } = ERP.overview;
  const { back, missing, signedBalance } = ERP.tradeViews;

  function expenses({ state, id, filters }) {
    const add = button("تسجيل مصروف", { command: "expense", kind: "primary", glyph: "plus" });
    if (id) {
      const source = A.entry(state, id);
      if (source?.type !== "expense") return missing("المصروفات", "expenses");
      const value = A.invoiceTotals(state, source);
      return `${back("المصروفات", "expenses")}${heading(source.data.description, `${source.ref} · ${date(source.date)}`,
        value.remaining ? button("سداد المصروف", { command: "settle-expense", id, kind: "primary", glyph: "outgoing" }) : "")}
        <div class="details-strip"><div><span>الفئة</span><strong>${escape(source.data.category)}</strong></div>
        <div><span>المستفيد</span><strong>${escape(source.data.beneficiary || "—")}</strong></div>
        <div><span>حالة الدفع</span>${U.status(value.status)}</div><div><span>الملاحظات</span><strong>${escape(source.note || "—")}</strong></div></div>
        <div class="metrics-grid metrics-three">${metric("المصروف", cash(value.total), "receipt")}${metric("المدفوع", cash(value.paid), "outgoing")}
        ${metric("المتبقي", cash(value.remaining), "clock", "", "amber")}</div>
        ${panel("مدفوعات المصروف", activityTable(state, state.entries.filter((record) => record.data.allocations
          ?.some((allocation) => allocation.targetId === source.id)).reverse()))}`;
    }
    const all = state.entries.filter((item) => item.type === "expense").reverse();
    const total = A.sum(all, (item) => item.data.total);
    const remaining = A.sum(all, (item) => A.outstanding(state, item));
    const rows = all.filter((item) => matches(filters.q, item.data.description, item.data.beneficiary, item.ref) &&
      (!filters.category || filters.category === item.data.category) &&
      (!filters.status || A.invoiceTotals(state, item).status === filters.status)).map((item) => {
      const value = A.invoiceTotals(state, item);
      return [`<a class="text-link" href="#expenses/${item.id}">${escape(item.data.description)}</a>`,
        escape(item.data.category), date(item.date), cash(value.total), cash(value.paid), cash(value.remaining), U.status(value.status)];
    });
    return `${heading("المصروفات", "تابع مصروفات التشغيل والمدفوع منها والآجل.", add)}
      <div class="metrics-grid metrics-three">${metric("إجمالي المصروفات", cash(total), "receipt")}
        ${metric("المدفوع فعليًا", cash(total - remaining), "outgoing")}${metric("مصروفات مستحقة", cash(remaining), "clock", "", "amber")}</div>
      ${panel("سجل المصروفات", searchFilter("ابحث بالوصف أو رقم العملية", filters, [
        ["الفئة", "category", [["", "كل الفئات"], ...A.expenseCategories.map((item) => [item, item])]],
        ["حالة السداد", "status", [["", "كل الحالات"], ["paid", "مسددة"], ["partial", "مسددة جزئيًا"], ["unpaid", "غير مسددة"]]],
      ]) + table(["المصروف", "الفئة", "التاريخ", "الإجمالي", "المدفوع", "المتبقي", "الحالة"], rows,
        empty("لا توجد مصروفات مطابقة", "سجّل مصروفًا أو غيّر التصفية.", add, "receipt")))}`;
  }

  function accounts({ state, filters }) {
    const people = state.traders.map((item) => [item, A.traderBalances(state, item.id)]);
    const matchesParty = (id) => matches(filters.q, A.trader(state, id)?.name);
    const due = A.invoices(state).filter((item) => A.outstanding(state, item) > 0 && matchesParty(item.traderId)).reverse();
    const movements = state.entries.filter((item) => ["collection", "payment", "owner-payment", "offset", "advance"].includes(item.type) &&
      matchesParty(item.traderId)).reverse();
    const advances = movements.filter((item) => ["collection", "payment"].includes(item.type) && A.advanceRemaining(state, item) > 0);
    const actions = button("تحصيل", { command: "collection", kind: "primary", glyph: "incoming" }) +
      button("دفع لتاجر", { command: "payment", glyph: "outgoing" }) +
      button("مقاصة", { command: "offset", glyph: "accounts" });
    return `${heading("الحسابات", "خصّص المدفوعات للفواتير وتابع المستحقات والمبالغ المقدمة.", actions)}
      <div class="metrics-grid metrics-three">
        ${metric("مستحقات عند التجار", cash(A.sum(people, ([, item]) => item.ar)), "incoming")}
        ${metric("مستحقات مشتريات للتجار", cash(A.sum(people, ([, item]) => -item.ap)), "outgoing", "", "blue")}
        ${metric("مستحقات أصحاب العهد", cash(A.sum(people, ([, item]) => -item.ownerPayable)), "percent", "", "amber")}</div>
      ${panel("أرصدة التجار", searchFilter("ابحث باسم التاجر", filters) + table(["التاجر", "عليه من الفواتير", "له من الشراء والعمولة", "صافي الحساب"],
        people.filter(([item]) => matchesParty(item.id)).map(([item, value]) => [traderLink(state, item.id), cash(value.ar),
          cash(-value.ap - value.ownerPayable), signedBalance(value.net)]), empty("لا توجد نتائج", "ابحث عن تاجر آخر.", "", "users")))}
      ${panel("دفعات مقدمة غير مخصصة", table(["الدفعة", "التاجر", "التاريخ", "المبلغ غير المخصص", "الإجراء"],
        advances.map((item) => [U.operationCell(item), traderLink(state, item.traderId), date(item.date), cash(A.advanceRemaining(state, item)),
          button("تخصيص لفواتير", { command: "allocate", id: item.id, kind: "text" })]),
        empty("لا توجد مبالغ مقدمة", "أي جزء غير مخصص من دفعة يظهر هنا.", "", "wallet")))}
      ${panel("الفواتير المفتوحة", invoiceTable(state, due, true), { subtitle: `${due.length} فاتورة عليها رصيد` })}
      ${panel("حركات التجار", activityTable(state, movements.slice(0, 24)), { subtitle: "آخر ٢٤ حركة ضمن التصفية" })}`;
  }

  function selectDay(state, selected) {
    return `<form class="filters" data-filter><label class="filter-select"><span class="sr-only">يوم العمل</span>
      <select name="day">${options(state.days.slice().reverse().map((item) => [item.id, date(item.date, "long")]), selected)}</select></label>
      <button class="button button-secondary" type="submit">${icon("filter", 16)} عرض اليوم</button></form>`;
  }

  function noDrawer(title) {
    return `${heading(title, "سجّل النقد الموجود عند فتح الدرج، ثم أضف الإيداعات والسحوبات يدويًا.")}
      ${panel("بدء استخدام الدرج", empty("الدرج مغلق", "افتح أول جلسة للدرج وأدخل رصيد الافتتاح.",
        button("فتح الدرج", { command: "open-day", glyph: "plus", kind: "primary" }), "wallet"))}`;
  }

  function treasury({ state, day, filters }) {
    if (!day) return noDrawer("الدرج");
    const selected = state.days.find((item) => item.id === filters.day) || day;
    const records = state.entries.filter((item) => item.dayId === selected.id && A.cashEffect(item)).reverse();
    const summary = A.totals(records);
    const actions = (day.closing ? button("فتح الدرج", { command: "open-day", glyph: "plus", kind: "primary" }) :
      button("إيداع أو سحب", { command: "treasury", glyph: "plus", kind: "primary" })) +
      button("إقفال الدرج", { href: "#closing", glyph: "calendar" });
    return `${heading("الدرج", "رصيد مستقل تحدّثه الحركات المسجّلة يدويًا من هذه الشاشة.", actions)}
      <div class="metrics-grid">${metric("رصيد الافتتاح", cash(selected.opening), "wallet", date(selected.date), "blue")}
        ${metric("النقد الداخل", cash(summary.cashIn), "incoming")}${metric("النقد الخارج", cash(summary.cashOut), "outgoing", "", "rose")}
        ${metric(selected.closing ? "رصيد الإقفال المعتمد" : "الرصيد الحالي", cash(A.cashBalance(state, selected)), "wallet")}</div>
      ${panel("حركات الدرج", selectDay(state, selected.id) + activityTable(state, records, { drawer: true }),
        { subtitle: "الجنيه المصري" })}`;
  }

  function closing({ state, day }) {
    if (!day) return noDrawer("إقفال الدرج");
    const locked = !!day.closing;
    const expected = day.closing?.expected ?? A.cashBalance(state, day);
    const actual = day.closing?.counted;
    const adjustment = day.closing?.variance;
    const summary = A.totals(state.entries.filter((item) => item.dayId === day.id && item.type !== "close"));
    const action = locked ? button("فتح الدرج", { command: "open-day", glyph: "plus", kind: "primary" }) :
      button("عدّ النقد وإقفال الدرج", { command: "close-day", glyph: "lock", kind: "primary" });
    return `${heading("إقفال الدرج", "طابق النقد الفعلي واعتمد رصيد جلسة الدرج التالية.", action)}
      <div class="notice">${icon(locked ? "lock" : "calendar", 24)}<div><strong>${date(day.date, "long")}</strong>
        <p>${locked ? "رصيد العد المعتمد سيصبح رصيد افتتاح الجلسة التالية." :
          "بعد الاعتماد تتوقف حركات الدرج لهذه الجلسة."}</p></div>${U.dayStatus(day)}</div>
      <div class="metrics-grid metrics-three">${metric("رصيد الدرج المتوقع", cash(expected), "wallet")}
        ${metric("النقد الفعلي", actual == null ? "—" : cash(actual), "check", "", "blue")}
        ${metric("فرق العد", adjustment == null ? "—" : cash(adjustment), "accounts", "", "amber")}</div>
      ${panel("مطابقة رصيد اليوم", `<div class="summary-list closing-summary">
        <div><span>رصيد الافتتاح</span><strong>${cash(day.opening)}</strong></div>
        <div><span>إجمالي النقد الداخل</span><strong class="positive">${cash(summary.cashIn)}</strong></div>
        <div><span>إجمالي النقد الخارج</span><strong class="negative">${cash(summary.cashOut)}</strong></div>
        ${day.closing?.reason ? `<div><span>سبب فرق الدرج</span><strong>${escape(day.closing.reason)}</strong></div>` : ""}</div>`,
        { action: button("طباعة", { command: "print", glyph: "print", kind: "text" }) })}
      ${panel("الأيام المقفلة", table(["التاريخ", "الافتتاح", "المتوقع", "الفعلي المعتمد", "فرق العد", "السبب"],
        state.days.filter((item) => item.closing).reverse().map((item) => [date(item.date), cash(item.opening),
          cash(item.closing.expected), cash(item.closing.counted), cash(item.closing.variance), escape(item.closing.reason || "—")]),
        empty("لا توجد أيام مقفلة", "يُضاف اليوم إلى السجل بعد اعتماد الإقفال.", "", "calendar")))}`;
  }

  const reportTypes = [
    ["daily", "العمليات اليومية"], ["sales", "فواتير المبيعات"], ["purchases", "فواتير المشتريات"],
    ["profit", "الأرباح والخسائر"], ["cash", "حركة الدرج"], ["inventory", "رصيد المخزون"],
    ["commissions", "بيع العمولات"], ["expenses", "المصروفات"],
  ];
  function reports({ state, filters }) {
    const kind = reportTypes.some(([key]) => key === filters.kind) ? filters.kind : "daily";
    const today = A.cairoDate();
    const start = filters.from ?? today;
    const end = filters.to ?? today;
    const subject = reportTypes.find(([key]) => key === kind)[1];
    const valid = (!start || A.validDate(start)) && (!end || A.validDate(end)) && (!start || !end || start <= end);
    const records = state.entries.filter((item) => (!start || item.date >= start) && (!end || item.date <= end)).reverse();
    const summary = A.totals(records);
    const form = `<form class="filters report-filter" data-filter><label>التقرير<select name="kind">${options(reportTypes, kind)}</select></label>
      <label>من تاريخ<input name="from" type="date" value="${escape(start)}"></label>
      <label>إلى تاريخ<input name="to" type="date" value="${escape(end)}"></label>
      <button class="button button-primary" type="submit">${icon("filter", 16)} عرض التقرير</button></form>`;
    let result = "";
    if (!valid) result = empty("الفترة غير صالحة", "تأكد أن تاريخ البداية يسبق أو يساوي تاريخ النهاية.", "", "calendar");
    else if (kind === "profit") {
      const values = [["صافي المبيعات المملوكة", summary.ownedSales], ["تكلفة البضاعة المباعة", -summary.cost],
        ["إيراد العمولة", summary.commission], ["مصروفات التشغيل", -summary.expenses],
        ["هالك المخزون المملوك", -summary.loss], ["صافي الربح أو الخسارة", summary.profit]];
      result = `<div class="summary-list closing-summary">${values.map(([label, amount]) =>
        `<div><span>${label}</span><strong class="${amount < 0 ? "negative" : ""}">${cash(amount)}</strong></div>`).join("")}</div>`;
    } else if (kind === "inventory") {
      const snapshot = A.lots({ ...state, entries: state.entries.filter((item) => !end || item.date <= end) });
      result = table(["الصنف", "الملكية", "الوزن", "القيمة المملوكة"], [...snapshot.values()].filter((item) => item.grams > 0)
        .map((item) => [U.fish(state, item.productId), U.ownership(item.ownership), kg(item.grams),
          item.ownership === "owned" ? cash(item.value) : "—"]), empty("لا يوجد مخزون في هذا التاريخ", "اختر تاريخ نهاية آخر."));
    } else if (["sales", "purchases"].includes(kind)) result = invoiceTable(state, records.filter((item) => item.type === (kind === "sales" ? "sale" : "purchase")));
    else if (kind === "commissions") {
      result = table(["فاتورة البيع", "إجمالي البيع", "العمولة", "مستحق المالك قبل الدفع"],
        records.filter((item) => item.type === "sale" && item.data.batchId).map((item) => [
          `<a href="${U.operationHref(item)}" class="text-link">${ref(item)}</a>`,
          cash(item.data.total), cash(item.data.commission), cash(item.data.ownerDue),
        ]), empty("لا توجد مبيعات عمولة", "اختر فترة تتضمن عمليات بيع من عهدة.", "", "percent"));
    } else {
      const subset = kind === "cash" ? records.filter((item) => A.cashEffect(item)) :
        kind === "expenses" ? records.filter((item) => item.type === "expense") : records.filter((item) => !A.drawerTypes.has(item.type));
      result = activityTable(state, subset, { drawer: kind === "cash" });
    }
    return `${heading("التقارير", "راجع دفتر العمليات والأرباح حسب الفترة.",
      button("طباعة التقرير", { command: "print", glyph: "print" }))}
      ${panel("خيارات التقرير", form)}
      ${panel(subject, result, { subtitle: kind === "inventory" ? `الرصيد حتى ${end ? date(end) : "آخر حركة"}` :
        `${start ? date(start) : "البداية"} — ${end ? date(end) : "آخر حركة"}` })}`;
  }

  function activity({ state, id }) {
    const item = A.entry(state, id);
    if (!item) return missing("التقارير", "reports");
    const source = A.entry(state, item.data.sourceId || item.data.batchId);
    const amount = U.recordAmount(item);
    const cashChange = A.cashEffect(item);
    const rows = (item.data.allocations || []).map((allocation) => {
      const invoice = A.entry(state, allocation.targetId);
      return [`<a class="text-link" href="${U.operationHref(invoice)}">${ref(invoice)}</a>`, cash(allocation.amount)];
    });
    return `${back("التقارير", "reports")}${heading(`${A.types[item.type][1]} ${item.ref}`, date(item.date))}
      <div class="details-strip"><div><span>التاجر</span><strong>${traderLink(state, item.traderId)}</strong></div><div><span>المبلغ</span><strong>${amount == null ? "—" : cash(amount)}</strong></div>
      ${cashChange ? `<div><span>حركة الدرج</span><strong>${cash(cashChange)}</strong></div>` : ""}<div><span>المرجع</span><strong>${source ?
        `<a class="text-link" href="${U.operationHref(source)}">${ref(source)}</a>` : "—"}</strong></div></div>
      ${item.note ? `<p class="record-note"><strong>ملاحظات</strong> ${escape(item.note)}</p>` : ""}
      ${rows.length ? panel("تخصيصات العملية", table(["المستند", "المبلغ"], rows, "")) : ""}`;
  }

  ERP.financeViews = { expenses, accounts, treasury, closing, reports, activity };
})();
