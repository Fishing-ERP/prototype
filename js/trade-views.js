(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const U = ERP.ui;
  const { escape, button, cash, kg, date, icon, heading, panel, metric, table, empty, searchFilter,
    matches, name, fish, traderLink, ref, status, ownership } = U;
  const { invoiceTable } = ERP.overview;

  function back(label, page) {
    return `<a class="back-link" href="#${page}">${icon("right", 16)} ${label}</a>`;
  }

  function missing(label, page) {
    return `${heading("السجل غير موجود")}${panel(label, empty("هذا السجل غير متاح", "ارجع إلى القائمة لعرض البيانات الموجودة.",
      button("العودة للقائمة", { href: `#${page}` }))) }`;
  }

  function signedBalance(amount) {
    if (!amount) return `<span class="muted">${cash(0)}</span>`;
    return `<span class="${amount > 0 ? "positive" : "negative"}">${cash(Math.abs(amount))} <small>${amount > 0 ? "عليه" : "له"}</small></span>`;
  }

  function traderInitial(trader) {
    return escape(trader.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join(""));
  }

  function products({ state, filters }) {
    const rows = state.products.filter((item) => matches(filters.q, item.name)).map((item) => [
      escape(item.name),
    ]);
    const add = button("إضافة تصنيف", { command: "product", kind: "primary", glyph: "plus" });
    return `${heading("التصنيفات", "أضف أنواع البضاعة التي تستخدمها في الفواتير والمخزون.", add)}
      ${panel("تصنيفات البضاعة", (state.products.length ? searchFilter("ابحث باسم التصنيف", filters) : "") +
        table(["اسم التصنيف"], rows, empty(state.products.length ? "لا توجد نتائج مطابقة" : "لا توجد تصنيفات بعد",
          state.products.length ? "ابحث باسم آخر." : "أضف أول تصنيف لاختياره في فاتورة الشراء أو استلام العهدة.", "", "fish")))}`;
  }

  function traders({ state, filters, id }) {
    if (id) return traderDetail(state, id);
    const rows = state.traders.filter((trader) => matches(filters.q, trader.name, trader.phone, trader.address)).map((trader) => {
      const balance = A.traderBalances(state, trader.id);
      return [`<div class="operation-cell"><span class="operation-icon">${traderInitial(trader)}</span>
        <div><a class="text-link" href="#traders/${trader.id}">${escape(trader.name)}</a><small>${escape(trader.address || "—")}</small></div></div>`,
        trader.phone ? `<bdi>${escape(trader.phone)}</bdi>` : "—", cash(balance.ar), cash(-balance.ap - balance.ownerPayable),
        signedBalance(balance.net), button("كشف الحساب", { href: `#traders/${trader.id}`, kind: "text", glyph: "left" })];
    });
    return `${heading("التجار", "إدارة بيانات التجار ومتابعة المبالغ المستحقة لهم وعليهم.",
      button("إضافة تاجر", { command: "trader", glyph: "plus", kind: "primary" }))}
      ${panel("دليل التجار", searchFilter("ابحث بالاسم أو الهاتف", filters) +
        table(["التاجر", "الهاتف", "مستحقات عند التاجر", "مستحقات للتاجر", "صافي الحساب", "الإجراء"], rows,
          empty(state.traders.length ? "لا توجد نتائج مطابقة" : "لا يوجد تجار مسجلون",
            state.traders.length ? "جرّب البحث باسم آخر." : "أضف أول تاجر لبدء التسجيل.", "", "users")),
        { subtitle: `${state.traders.length} تجار مسجلون` })}`;
  }

  function traderDetail(state, id) {
    const trader = A.trader(state, id);
    if (!trader) return missing("التجار", "traders");
    const amounts = A.traderBalances(state, id);
    const statement = A.statement(state, id);
    const invoices = A.invoices(state).filter((item) =>
      item.traderId === id || A.batch(state, item.data.batchId)?.traderId === id).reverse();
    const actions = button("تعديل البيانات", { command: "trader", id, glyph: "pencil" }) +
      button("استلام تحصيل", { command: "collection", id, glyph: "incoming", kind: "primary" }) +
      button("دفع لتاجر", { command: "payment", id, glyph: "outgoing" });
    return `${back("كل التجار", "traders")}${heading(trader.name, [trader.address, trader.phone].filter(Boolean).join(" · ") || "حساب التاجر", actions)}
      <div class="metrics-grid">
        ${metric("صافي حساب التاجر", signedBalance(amounts.net), "accounts")}
        ${metric("مبيعات مستحقة عليه", cash(amounts.ar), "incoming")}
        ${metric("مشتريات مستحقة له", cash(-amounts.ap || 0), "outgoing", "", "blue")}
        ${metric("عمولات مستحقة له", cash(-amounts.ownerPayable || 0), "percent", "", "amber")}
      </div>
      ${panel("فواتير التاجر", traderInvoices(state, invoices, id), { subtitle: `${invoices.length} فاتورة بيع وشراء` })}
      ${panel("كشف حساب التاجر", table(["العملية", "التاريخ", "زيادة عليه", "زيادة له", "الرصيد بعد الحركة", "الملاحظات"],
        statement.slice().reverse().map(({ entry, effect, balance }) => [U.operationCell(entry), date(entry.date),
          effect > 0 ? cash(effect) : "—", effect < 0 ? cash(-effect) : "—", signedBalance(balance), escape(entry.note || "—")]),
        empty("لا توجد حركات", "تظهر الفواتير والمدفوعات وحركات العمولة بعد التسجيل.", "", "users")),
        { subtitle: `إجمالي المقدم المحصل ${U.moneyInput(-amounts.customerAdvance || 0)} ج.م · المقدم المدفوع ${U.moneyInput(amounts.supplierAdvance)} ج.م`,
          action: button("طباعة", { command: "print", glyph: "print", kind: "text" }) })}`;
  }

  function traderInvoices(state, invoices, traderId) {
    if (!invoices.length) return empty("لا توجد فواتير لهذا التاجر", "تظهر الفاتورة هنا بعد تسجيلها باسم التاجر.", "", "receipt");
    return `<div class="trader-invoices">${invoices.map((record, index) => {
      const total = A.invoiceTotals(state, record);
      const isOwner = record.traderId !== traderId;
      const kind = isOwner ? "بيع لحساب التاجر" : record.type === "sale" ? "بيع" : "شراء";
      return `<details class="trader-invoice"${index === 0 ? " open" : ""}>
        <summary><span><strong>فاتورة ${kind} ${ref(record)}</strong><small>${date(record.date)}</small></span>
          ${status(total.status)}<strong>${cash(total.total)}</strong></summary>
        <div class="trader-invoice-content">
          <div class="trader-invoice-totals">
            ${isOwner ? `<span>التاجر المشتري ${traderLink(state, record.traderId)}</span>` : ""}
            <span>طريقة السداد <strong>${U.methodText[record.data.mode]}</strong></span>
            <span>المسدد <strong>${cash(total.paid)}</strong></span>
            <span>المتبقي <strong>${cash(total.remaining)}</strong></span>
            ${ownership(record.data.ownership)}
          </div>
          ${invoiceItems(state, record)}
          ${record.note ? `<p class="record-note"><strong>ملاحظات</strong> ${escape(record.note)}</p>` : ""}
          ${record.data.batchId ? `<p class="inline-note">العمولة ${U.percent(record.data.rate)} · ${cash(record.data.commission)} · مستحق المالك ${cash(record.data.ownerDue)}</p>` : ""}
          <h3>تخصيصات السداد</h3>
          ${invoiceAllocations(state, record, '<p class="inline-note">لم يُخصص سداد لهذه الفاتورة.</p>')}
          ${button("فتح صفحة الفاتورة", { href: U.operationHref(record), kind: "text", glyph: "left" })}
        </div></details>`;
    }).join("")}</div>`;
  }

  function invoiceItems(state, record) {
    const rows = record.data.items.map((item) => [
      fish(state, item.productId), kg(item.grams), cash(item.unitPrice), cash(item.discount), cash(item.total),
    ]);
    return table(["التصنيف", "الوزن", "السعر / كجم", "الخصم", "الإجمالي"], rows, "");
  }

  function invoiceAllocations(state, record, fallback) {
    const allocations = state.entries.flatMap((item) => (item.data.allocations || [])
      .filter((allocation) => allocation.targetId === record.id)
      .map((allocation) => [U.operationCell(item), date(item.date), cash(allocation.amount)]));
    return table(["حركة السداد", "التاريخ", "المبلغ المخصص"], allocations, fallback);
  }

  function trade({ state, filters, id, page }) {
    const isSale = page === "sales";
    const type = isSale ? "sale" : "purchase";
    const title = isSale ? "المبيعات" : "المشتريات";
    const add = isSale ? "بيع جديد" : "شراء جديد";
    if (id) return invoiceDetail(state, A.entry(state, id), type, page, title);
    const records = A.invoices(state, [type]).reverse();
    const results = records.filter((record) => (!filters.status || A.invoiceTotals(state, record).status === filters.status) &&
      matches(filters.q, record.ref, A.trader(state, record.traderId)?.name));
    const due = A.sum(records, (record) => A.outstanding(state, record));
    const total = A.sum(records, (record) => record.data.total);
    return `${heading(title, isSale ? "فواتير البيع المملوك والبيع لحساب الغير." : "فواتير الشراء وإضافاتها إلى المخزون المملوك.",
      button(add, { command: type, glyph: "plus", kind: "primary" }))}
      <div class="metrics-grid metrics-three">
      ${metric("إجمالي الفواتير", cash(total), isSale ? "bag" : "cart", `${records.length} فاتورة`)}
      ${metric("المسدد", cash(total - due), "check")}
      ${metric("الرصيد المتبقي", cash(due), "clock", "بعد التخصيصات", "amber")}</div>
      ${panel("دفتر الفواتير", searchFilter("ابحث برقم الفاتورة أو التاجر", filters, [["حالة السداد", "status", [
        ["", "كل الحالات"], ["paid", "مسددة"], ["unpaid", "غير مسددة"], ["partial", "مسددة جزئيًا"]]]]) +
        invoiceTable(state, results), { subtitle: `${results.length} فاتورة` })}`;
  }

  function invoiceDetail(state, record, type, page, title) {
    if (record?.type !== type) return missing(title, page);
    const totals = A.invoiceTotals(state, record);
    const isSale = type === "sale";
    const batch = A.batch(state, record.data.batchId);
    const settle = totals.remaining ? button(isSale ? "تحصيل لهذه الفاتورة" : "سداد لهذه الفاتورة",
      { command: isSale ? "collection-invoice" : "payment-invoice", id: record.id, glyph: isSale ? "incoming" : "outgoing",
        kind: "primary" }) : "";
    return `${back(title, page)}${heading(`فاتورة ${isSale ? "بيع" : "شراء"} ${record.ref}`, date(record.date),
      button("طباعة", { command: "print", glyph: "print" }) + settle)}
      <div class="details-strip"><div><span>التاجر</span><strong>${traderLink(state, record.traderId)}</strong></div>
        <div><span>طريقة السداد عند التسجيل</span><strong>${U.methodText[record.data.mode]}</strong></div>
        <div><span>حالة السداد</span>${status(totals.status)}</div>
        <div><span>مصدر البضاعة</span>${ownership(record.data.ownership)}</div></div>
      <div class="metrics-grid metrics-three">${metric("إجمالي الفاتورة", cash(totals.total), "receipt")}
        ${metric("المسدد", cash(totals.paid), "check")}${metric("المتبقي", cash(totals.remaining), "clock", "", "amber")}</div>
      ${batch ? `<div class="notice">${icon("percent", 20)}<div><strong>بيع لحساب ${name(state, batch.traderId)}</strong>
        <p>العمولة ${U.percent(record.data.rate)} · ${cash(record.data.commission)} للنشاط، و${cash(record.data.ownerDue)} لصاحب البضاعة.
        <a href="#commissions/${batch.id}">عرض العهدة</a></p></div></div>` : ""}
      ${panel("تصنيفات الفاتورة", invoiceItems(state, record))}
      ${record.note ? `<p class="record-note"><strong>ملاحظات</strong> ${escape(record.note)}</p>` : ""}
      ${panel("تخصيصات السداد", invoiceAllocations(state, record,
        empty("لم يُخصص سداد لهذه الفاتورة", "يمكن تسجيل السداد من أعلى الفاتورة أو من صفحة الحسابات.", "", "wallet")))}`;
  }

  function commissions({ state, id, filters }) {
    if (id) return commissionDetail(state, A.batch(state, id));
    const batches = state.entries.filter((item) => item.type === "consignment");
    const summaries = batches.map((item) => [item, A.batchSummary(state, item)]);
    const intake = button("استلام عهدة", { command: "consignment", glyph: "plus", kind: "primary" });
    const rows = summaries.slice().reverse().filter(([item]) => matches(filters.q, item.ref, A.trader(state, item.traderId)?.name))
      .map(([item, balance]) => [`<a class="text-link" href="#commissions/${item.id}">${ref(item)}</a>`,
        traderLink(state, item.traderId), date(item.date), U.percent(item.data.rate), kg(balance.remaining),
        cash(balance.commission), cash(balance.due), batchStatus(balance)]);
    return `${heading("العمولات", "استلام بضاعة الغير ومتابعة البيع والتحصيل ومستحقات مالكها.", intake)}
      <div class="metrics-grid metrics-three">
        ${metric("مخزون العهدة المتبقي", kg(A.sum(summaries, ([, value]) => value.remaining)), "box", "", "amber")}
        ${metric("إيراد العمولة", cash(A.sum(summaries, ([, value]) => value.commission)), "percent")}
        ${metric("مستحقات أصحاب البضاعة", cash(A.sum(summaries, ([, value]) => value.due)), "wallet", "", "blue")}</div>
      ${panel("دفعات بضاعة العمولة", searchFilter("ابحث بالعهدة أو اسم المالك", filters) +
        table(["العهدة", "صاحب البضاعة", "الاستلام", "النسبة", "المتبقي بالمخزون", "إيراد العمولة", "المستحق للمالك", "الحالة"],
          rows, empty("لا توجد عهدات مطابقة", "تظهر العهدة بعد تسجيل استلام البضاعة.", intake, "percent")))}`;
  }

  function batchStatus(balance) {
    return balance.remaining ? U.pill("عهدة قائمة", "blue") : balance.due ? U.pill("بانتظار التسوية", "amber") : U.pill("مكتملة", "green");
  }

  function commissionDetail(state, source) {
    if (!source) return missing("العمولات", "commissions");
    const value = A.batchSummary(state, source);
    const intake = button("بيع من العهدة", { command: "commission-sale", id: source.id, glyph: "plus",
      kind: "primary", disabled: !value.remaining });
    const settle = button("دفع مستحقات المالك", { command: "owner-payment", id: source.id, glyph: "outgoing",
      disabled: !value.due });
    const returns = state.entries.filter((item) => item.data.batchId === source.id && item.type === "owner-payment");
    const rows = value.inventory.map((item) => [fish(state, item.productId), kg(item.received), kg(item.grams),
      item.grams ? button("رد للمالك", { command: "owner-return", id: item.id, kind: "text" }) : "—"]);
    return `${back("كل العهدات", "commissions")}${heading(`عهدة عمولة ${source.ref}`, date(source.date), intake + settle)}
      <div class="details-strip"><div><span>صاحب البضاعة</span><strong>${traderLink(state, source.traderId)}</strong></div>
        <div><span>نسبة العمولة</span><strong>${U.percent(source.data.rate)}</strong></div>
        <div><span>إجمالي البيع</span><strong>${cash(value.gross)}</strong></div><div><span>الحالة</span>${batchStatus(value)}</div></div>
      <div class="metrics-grid">
        ${metric("مباع من العهدة", kg(value.soldGrams), "bag")}
        ${metric("متبقي في العهدة", kg(value.remaining), "box", "", "amber")}
        ${metric("إيراد العمولة", cash(value.commission), "percent")}
        ${metric("المتبقي لصاحب البضاعة", cash(value.due), "wallet", `مدفوع ${U.moneyInput(value.paid)} ج.م`, "blue")}</div>
      ${panel("مخزون العهدة", table(["الصنف", "الوزن المستلم", "الوزن المتبقي", "الإجراء"], rows, ""))}
      ${panel("فواتير بيع العهدة", invoiceTable(state, value.sold.slice().reverse()))}
      ${panel("تسويات المالك", ERP.overview.activityTable(state, returns.slice().reverse()))}`;
  }

  function inventory({ state, filters }) {
    const lots = [...A.lots(state).values()];
    const owned = lots.filter((item) => item.ownership === "owned");
    const consigned = lots.filter((item) => item.ownership === "consigned");
    const visible = (item) => (!filters.kind || filters.kind === item.ownership) &&
      matches(filters.q, A.product(state, item.productId)?.name, A.trader(state, item.ownerId)?.name,
        A.entry(state, item.sourceId)?.ref);
    const rows = lots.slice().reverse().filter((item) => visible(item) && (filters.stock === "all" || item.grams > 0))
      .map((item) => {
        const source = A.entry(state, item.sourceId);
        return [fish(state, item.productId), ownership(item.ownership), item.ownerId ? traderLink(state, item.ownerId) : "النشاط",
          `<a class="text-link" href="${U.operationHref(source)}">${ref(source)}</a>`, date(item.date), kg(item.grams),
          item.ownership === "owned" ? cash(item.value) : "—",
          item.grams ? button("تسجيل هالك", { command: "waste", id: item.id, kind: "text" }) : "—"];
      });
    const map = new Map(lots.map((item) => [item.id, item]));
    const movements = state.entries.slice().reverse().flatMap((record) => record.stock.filter((move) => visible(map.get(move.lotId)))
      .map((move) => {
        const lot = map.get(move.lotId);
        return [U.operationCell(record), date(record.date), fish(state, lot.productId), ownership(lot.ownership),
          `<span class="${move.grams > 0 ? "positive" : "negative"}">${kg(move.grams)}</span>`, escape(record.note || "—")];
      }));
    return `${heading("المخزون", "راقب الدفعات المتاحة، وافصل البضاعة المملوكة عن بضاعة العهدة.",
      button("تسجيل هالك أو فرق وزن", { command: "waste", glyph: "plus", kind: "primary" }))}
      <div class="metrics-grid metrics-three">${metric("وزن المخزون المملوك", kg(A.sum(owned, (item) => item.grams)), "box")}
        ${metric("قيمة المخزون المملوك", cash(A.sum(owned, (item) => item.value)), "wallet", "بتكلفة الدفعة", "blue")}
        ${metric("وزن مخزون العهدة", kg(A.sum(consigned, (item) => item.grams)), "percent", "يُتابع بالكيلو", "amber")}</div>
      ${panel("دفعات المخزون", searchFilter("ابحث بالصنف أو المالك أو المرجع", filters, [
        ["نوع الملكية", "kind", [["", "كل أنواع الملكية"], ["owned", "مملوك"], ["consigned", "عهدة عمولة"]]],
        ["التوفر", "stock", [["", "متاح حاليًا"], ["all", "كل الدفعات"]]],
      ]) + table(["الصنف", "الملكية", "المالك", "المصدر", "التاريخ", "المتاح", "القيمة المملوكة", "الإجراء"], rows,
        empty("لا توجد دفعات مطابقة", "اختر نطاقًا مختلفًا أو سجّل فاتورة شراء.", button("المشتريات", { href: "#purchases" }))))}
      ${panel("حركة المخزون", table(["العملية", "التاريخ", "الصنف", "الملكية", "الوزن", "السبب"], movements.slice(0, 30),
        empty("لا توجد حركات مطابقة", "تظهر الحركة بعد شراء أو بيع أو تعديل دفعة.")), { subtitle: "آخر ٣٠ حركة ضمن التصفية" })}`;
  }

  ERP.tradeViews = { traders, trade, commissions, inventory, products, missing, back, signedBalance };
})();
