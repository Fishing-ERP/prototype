(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const U = ERP.ui;
  const { escape, icon, cash, kg, date, options, moneyInput, weightInput, button } = U;
  const placeholder = (label, choices, selected = "") => options([["", label], ...choices], selected);
  const traderOptions = (state, selected) =>
    placeholder("اختر تاجرًا", state.traders.map((item) => [item.id, item.name]), selected);
  const productOptions = (state, selected) =>
    placeholder("اختر التصنيف", state.products.map((item) => [item.id, item.name]), selected);
  const lotLabel = (state, item) => `${A.product(state, item.productId).name} · ${weightInput(item.grams)} كجم · ${A.entry(state, item.sourceId).ref}`;
  const lotOptions = (state, lotList, selected = "") =>
    placeholder("اختر دفعة متاحة", lotList.map((item) => [item.id, lotLabel(state, item)]), selected);
  const field = (label, body, className = "") => `<label class="field ${className}"><span>${label}</span>${body}</label>`;
  const input = (name, config = {}) => {
    const { value = "", placeholder = "", required = false, limit = 120, type = "text", decimal = false } = config;
    return `<input name="${name}" type="${type}"${decimal ? ' inputmode="decimal" dir="ltr"' : ""} value="${escape(value)}"
      placeholder="${escape(placeholder)}" maxlength="${limit}"${required ? " required" : ""}>`;
  };
  const amount = (name, config = {}) => input(name, { required: true, limit: 16, placeholder: "0.00", decimal: true, ...config });
  const notes = (label = "ملاحظات", value = "") =>
    field(label, `<textarea name="note" rows="2" maxlength="400" placeholder="اكتب ملاحظاتك هنا">${escape(value)}</textarea>`, "field-full");
  const select = (name, contents, config = "") => `<select name="${name}" ${config}>${contents}</select>`;
  const linked = (target, message) => ({ href: U.operationHref(target), message });
  const decode = (form) => Object.fromEntries(new FormData(form));
  const parsePreview = (parser, value) => {
    try { return value ? parser(value) : 0; } catch { return 0; }
  };

  function shell(title, lead, body, footer, className = "") {
    return `<div class="dialog-shell ${className}">
      <div class="dialog-heading"><div><h2 id="dialog-title">${escape(title)}</h2>${lead ? `<p>${escape(lead)}</p>` : ""}</div>
      ${button("", { command: "dismiss", glyph: "x", kind: "bare", aria: "إغلاق النافذة" })}</div>
      ${body}${footer}</div>`;
  }

  function command(title, lead, body, run, { bind, submit = "حفظ العملية", wide = false, danger = false } = {}) {
    return {
      html: shell(title, lead, `<form class="command-form">
        <div class="dialog-body">${body}<p class="form-error" data-error role="alert" hidden></p></div>
        <div class="dialog-actions">${button("إلغاء", { command: "dismiss" })}
        <button class="button button-${danger ? "danger" : "primary"}" type="submit">${icon(danger ? "reset" : "check", 17)}${escape(submit)}</button></div></form>`, "", wide ? "dialog-wide" : ""),
      run, bind,
    };
  }

  function traderForm(state, id) {
    const record = id ? A.trader(state, id) : null;
    return command(record ? "تعديل بيانات التاجر" : "إضافة تاجر", "التاجر نفسه يمكن أن يشتري منك ويبيع لك ويسلّمك بضاعة عمولة.",
      `<div class="field-grid">
      ${field("اسم التاجر", input("name", { required: true, limit: 80, value: record?.name, placeholder: "اسم التاجر" }))}
      ${field("الهاتف", input("phone", { type: "tel", value: record?.phone, limit: 36 }))}
      ${field("العنوان", input("address", { value: record?.address }))}
      ${field("نسبة العمولة الافتراضية %", amount("rate", { value: record ? String(record.rate / 100) : String(A.policy.commissionBasisPoints / 100), required: false }))}
      ${notes("ملاحظات", record?.note)}</div>`,
      (next, form) => {
        const trader = A.saveTrader(next, { ...decode(form), id });
        return { href: `#traders/${trader.id}`, message: record ? "تم تحديث بيانات التاجر." : "تمت إضافة التاجر." };
      }, { submit: "حفظ التاجر" });
  }

  function productForm() {
    return command("إضافة تصنيف", "يظهر التصنيف في الشراء واستلام العهدة، وفي البيع بعد إضافة رصيد له.",
      field("اسم التصنيف", input("name", { required: true, limit: 80, placeholder: "مثال: بلطي كبير" })),
      (next, form) => {
        A.addProduct(next, decode(form));
        return { href: "#products", message: "تمت إضافة التصنيف." };
      }, { submit: "حفظ التصنيف" });
  }

  function invoiceForm(state, type, batchId) {
    const isSale = type === "sale";
    const isIntake = type === "consignment";
    const source = batchId ? A.batch(state, batchId) : null;
    const catalog = [...A.lots(state).values()].filter((item) => item.grams > 0);
    const payOptions = [["cash", "نقدي بالكامل"], ["credit", "آجل بالكامل"], ["partial", "سداد جزئي"]];
    const title = isIntake ? "استلام عهدة عمولة" : isSale ? "فاتورة بيع جديدة" : "فاتورة شراء جديدة";
    const lead = isIntake ? "تُسجّل الكمية في مخزون العهدة، وتُحسب العمولة عند بيعها." :
      isSale ? "اختر الدفعات المتاحة وطريقة التحصيل." : "تُضاف الكميات إلى المخزون المملوك، ويُسجّل السداد في حساب التاجر.";
    let categoryState = state;
    function lineMarkup(mode) {
      const eligible = catalog.filter((item) => item.ownership === mode && (!source || item.batchId === source.id));
      const choice = isSale ? field("دفعة البضاعة", select("lotId", lotOptions(state, eligible), "required"), "line-product") :
        field("التصنيف", select("productId", productOptions(categoryState), "required"), "line-product");
      return `<div data-line class="invoice-line${isIntake ? " intake-line" : ""}">${choice}
        ${field("الوزن (كجم)", amount("quantity", { placeholder: "0.000" }))}
        ${isIntake ? "" : field("السعر / كجم", amount("unitPrice")) + field("الخصم", amount("discount", { required: false }))}
        ${button("", { command: "remove-line", glyph: "x", kind: "bare", aria: "حذف الصنف" })}</div>`;
    }

    const body = `<div class="field-grid">${field(isIntake ? "صاحب البضاعة" : isSale ? "التاجر المشتري" : "التاجر المورد",
      select("traderId", traderOptions(state), "required"))}
      ${isSale ? field("نوع البضاعة", select("ownership", options([["owned", "مخزون مملوك"], ["consigned", "بضاعة عمولة"]],
        source ? "consigned" : "owned"), source ? "disabled" : "")) : ""}
      ${isIntake ? field("نسبة العمولة %", amount("rate", { required: false }) + '<small data-rate-hint></small>') : ""}
      </div>${source ? `<div class="inline-note">${icon("percent", 17)} عهدة ${U.ref(source)} · ${U.name(state, source.traderId)}</div>` : ""}
      <div class="line-heading"><h3>${isIntake ? "تصنيفات العهدة" : "تصنيفات الفاتورة"}</h3>${button("إضافة سطر", { command: "add-line", glyph: "plus", kind: "text" })}</div>
      ${isSale ? (catalog.length ? "" : '<p class="inline-note">سجّل فاتورة شراء أو استلام عهدة لإضافة رصيد قابل للبيع.</p>') :
        `<details class="inline-category"${state.products.length ? "" : " open"}><summary>إضافة تصنيف جديد</summary>
        <div>${field("اسم التصنيف الجديد", input("newProductName", { limit: 80, placeholder: "مثال: بلطي كبير" }))}
        <button type="button" class="button button-secondary" data-save-product>حفظ التصنيف</button></div>
        <p class="form-error" data-category-error role="alert" hidden></p></details>`}
      <div data-lines class="invoice-lines">${lineMarkup(source ? "consigned" : "owned")}</div>
      ${isIntake ? "" : `<div class="field-grid payment-fields">${field("طريقة السداد", select("mode", options(payOptions, "cash")))}
        ${field(isSale ? "المبلغ المحصّل" : "المبلغ المدفوع", amount("paid"), "partial-field")}</div>`}
      <div class="field-grid">${notes()}</div>
      <div class="form-summary" aria-live="polite"><div><span>${isIntake ? "إجمالي الوزن" : "إجمالي الفاتورة"}</span>
      <strong data-preview="total"></strong></div>${isIntake ? "" : '<div><span>المسدد</span><strong data-preview="paid"></strong></div><div><span>المتبقي</span><strong data-preview="due"></strong></div>'}</div>`;

    function bind(form, { saveProduct }) {
      const lines = form.querySelector("[data-lines]");
      const mode = () => form.elements.ownership?.value || "owned";
      const visibleLots = () => catalog.filter((item) => item.ownership === mode() && (!source || item.batchId === source.id));
      function update() {
        const all = [...lines.querySelectorAll("[data-line]")];
        for (const row of all) row.querySelector('[data-command="remove-line"]').disabled = all.length === 1;
        const grams = A.sum(all, (row) => parsePreview(A.weight, row.querySelector('[name="quantity"]').value));
        const set = (key, value) => { form.querySelector(`[data-preview="${key}"]`).innerHTML = value; };
        if (isIntake) {
          set("total", kg(grams));
          const party = A.trader(state, form.elements.traderId.value);
          form.querySelector("[data-rate-hint]").textContent =
            `النسبة الافتراضية ${(party?.rate ?? A.policy.commissionBasisPoints) / 100}%`;
          return;
        }
        const total = A.sum(all, (row) => {
          const weight = parsePreview(A.weight, row.querySelector('[name="quantity"]').value);
          const unit = parsePreview(A.money, row.querySelector('[name="unitPrice"]').value);
          const discount = parsePreview(A.money, row.querySelector('[name="discount"]').value);
          const gross = parsePreview(() => A.amountFor(weight, unit), weight && unit);
          return Math.max(0, gross - discount);
        });
        const partial = form.elements.mode.value === "partial";
        form.elements.paid.disabled = !partial;
        form.elements.paid.closest("label").hidden = !partial;
        const paid = partial ? parsePreview(A.money, form.elements.paid.value) : form.elements.mode.value === "cash" ? total : 0;
        set("total", cash(total));
        set("paid", cash(paid));
        set("due", cash(Math.max(total - paid, 0)));
      }
      form.addEventListener("input", update);
      form.addEventListener("change", (event) => {
        if (event.target.name === "ownership") {
          for (const control of lines.querySelectorAll('[name="lotId"]')) control.innerHTML = lotOptions(state, visibleLots());
        }
        update();
      });
      form.addEventListener("click", (event) => {
        const clicked = event.target.closest("[data-command]");
        if (clicked?.dataset.command === "add-line" && lines.childElementCount < 30) {
          lines.insertAdjacentHTML("beforeend", lineMarkup(mode()));
          lines.lastElementChild.querySelector("select").focus();
        } else if (clicked?.dataset.command === "remove-line" && lines.childElementCount > 1) {
          clicked.closest("[data-line]").remove();
          form.querySelector('[data-command="add-line"]').focus();
        }
        update();
      });
      if (!isSale) {
        const category = form.elements.newProductName;
        const error = form.querySelector("[data-category-error]");
        function saveCategory() {
          error.hidden = true;
          try {
            const result = saveProduct(category.value);
            categoryState = result.state;
            const controls = [...lines.querySelectorAll('[name="productId"]')];
            const unselected = controls.find((control) => !control.value);
            for (const control of controls) {
              control.innerHTML = productOptions(categoryState, control === unselected ? result.product.id : control.value);
            }
            category.value = "";
            if (unselected) unselected.focus();
          } catch (failure) {
            error.textContent = failure.message;
            error.hidden = false;
          }
        }
        form.querySelector("[data-save-product]").addEventListener("click", saveCategory);
        category.addEventListener("keydown", (event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          saveCategory();
        });
      }
      update();
    }

    return command(title, lead, body, (next, form) => {
      const rows = [...form.querySelectorAll("[data-line]")].map((row) =>
        Object.fromEntries([...row.querySelectorAll("[name]")].map((control) => [control.name, control.value])));
      const posted = (isIntake ? A.receiveConsignment : A[type])(next, {
        ...decode(form), ownership: source ? "consigned" : form.elements.ownership?.value, items: rows,
      });
      return linked(posted, isIntake ? "تم استلام العهدة وتحديث مخزون العمولة." : "تم تسجيل الفاتورة وتحديث الحسابات.");
    }, { wide: true, bind, submit: isIntake ? "اعتماد الاستلام" : "اعتماد الفاتورة" });
  }

  function allocationRows(state, traderId, type, source) {
    const bills = A.invoices(state, [type]).filter((item) => item.traderId === traderId &&
      A.outstanding(state, item) > 0 && (!source || item.id === source.id)).reverse();
    if (!bills.length) return `<p class="inline-note">${traderId ? "لا توجد فواتير مفتوحة لهذا التاجر من هذا النوع." : "اختر تاجرًا لعرض الفواتير المتاحة."}</p>`;
    return bills.map((record) => {
      const outstanding = A.outstanding(state, record);
      return `<label class="allocation-row"><span>${U.ref(record)}<small>${date(record.date)} · المتبقي ${cash(outstanding)}</small></span>
        <input name="allocation" data-target="${record.id}" aria-label="تخصيص لفاتورة ${record.ref}" type="text"
          inputmode="decimal" dir="ltr" maxlength="16" placeholder="0.00" value="${source ? moneyInput(outstanding) : ""}"></label>`;
    }).join("");
  }

  function allocationInputs(form) {
    return [...form.querySelectorAll('[name="allocation"]')].map((control) => ({ targetId: control.dataset.target, amount: control.value }));
  }

  function paymentForm(state, cmd, id) {
    const fromInvoice = cmd.endsWith("-invoice");
    const type = cmd.startsWith("collection") ? "collection" : "payment";
    const receipt = type === "collection";
    const source = fromInvoice ? A.entry(state, id) : null;
    const party = source?.traderId || id || "";
    const needed = source ? A.outstanding(state, source) : null;
    const invoiceType = receipt ? "sale" : "purchase";
    const body = `<div class="field-grid">
      ${field("التاجر", select("traderId", traderOptions(state, party), source ? "disabled" : "required"))}
      ${field("المبلغ النقدي", amount("amount", { value: needed != null ? moneyInput(needed) : "" }))}
      </div><fieldset class="allocations"><legend>تخصيص على فواتير</legend>
      <p class="muted">المبلغ المتبقي بدون تخصيص يُسجّل كدفعة مقدمة.</p><div data-allocations>${allocationRows(state, party, invoiceType, source)}</div></fieldset>
      <div class="field-grid">${notes()}</div>
      <div class="form-summary" aria-live="polite"><div><span>إجمالي التخصيص</span><strong data-allocated></strong></div>
      <div><span>المقدم غير المخصص</span><strong data-unapplied></strong></div></div>`;
    return command(receipt ? "تحصيل من تاجر" : "دفع لتاجر", "يُسجّل المبلغ في حساب التاجر.",
      body, (next, form) => {
        const data = decode(form);
        const posted = A.payment(next, { ...data, traderId: source?.traderId || data.traderId,
          type, allocations: allocationInputs(form) });
        return source ? { href: U.operationHref(source), message: "تم تسجيل الدفعة وتحديث الفاتورة." } :
          linked(posted, "تم تسجيل الحركة النقدية.");
      }, { wide: true, bind(form) {
        function refresh() {
          const total = parsePreview(A.money, form.elements.amount.value);
          const allocated = A.sum(allocationInputs(form), (item) => parsePreview(A.money, item.amount));
          form.querySelector("[data-allocated]").innerHTML = cash(allocated);
          form.querySelector("[data-unapplied]").innerHTML = cash(Math.max(0, total - allocated));
        }
        form.elements.traderId.addEventListener("change", (event) => {
          form.querySelector("[data-allocations]").innerHTML = allocationRows(state, event.target.value, invoiceType);
          refresh();
        });
        form.addEventListener("input", (event) => {
          if (source && event.target.name === "amount") {
            const control = form.querySelector('[name="allocation"]');
            if (control) control.value = moneyInput(Math.min(needed, parsePreview(A.money, event.target.value)));
          }
          refresh();
        });
        refresh();
      } });
  }

  function advanceForm(state, id) {
    const source = A.entry(state, id);
    if (!source) throw new Error("الدفعة غير موجودة.");
    return command("تخصيص مبلغ مقدم", `المتاح من ${source.ref} هو ${moneyInput(A.advanceRemaining(state, source))} ج.م.`,
      `<fieldset class="allocations"><legend>الفواتير المتاحة</legend>${allocationRows(state, source.traderId, source.type === "collection" ? "sale" : "purchase")}</fieldset>
      <div class="field-grid">${notes()}</div>`, (next, form) => {
        A.allocateAdvance(next, { sourceId: id, allocations: allocationInputs(form), note: form.elements.note.value });
        return { href: "#accounts", message: "تم التخصيص دون حركة نقدية جديدة." };
      }, { submit: "اعتماد التخصيص" });
  }

  function offsetForm(state) {
    function openInvoices(traderId, type) {
      return placeholder("اختر فاتورة", A.invoices(state, [type]).filter((record) => record.traderId === traderId && A.outstanding(state, record) > 0)
        .map((record) => [record.id, `${record.ref} · ${moneyInput(A.outstanding(state, record))} ج.م`]));
    }
    return command("مقاصة بين فاتورتين", "تسوية مبلغ من البيع والشراء لنفس التاجر دون دفعة جديدة.",
      `<div class="field-grid">${field("التاجر", select("traderId", traderOptions(state), "required"), "field-full")}
        ${field("فاتورة البيع", select("saleId", openInvoices("", "sale"), "required"))}
        ${field("فاتورة الشراء", select("purchaseId", openInvoices("", "purchase"), "required"))}
        ${field("المبلغ", amount("amount"))}${notes()}</div>`,
      (next, form) => linked(A.offset(next, decode(form)), "تمت المقاصة دون دفعة جديدة."), {
        submit: "اعتماد المقاصة", bind(form) {
          form.elements.traderId.addEventListener("change", ({ target }) => {
            form.elements.saleId.innerHTML = openInvoices(target.value, "sale");
            form.elements.purchaseId.innerHTML = openInvoices(target.value, "purchase");
          });
        },
      });
  }

  function expenseForm() {
    return command("تسجيل مصروف", "يظهر المصروف في الأرباح والخسائر عند التسجيل. يُتابع المدفوع والمتبقي من سجل المصروف.",
      `<div class="field-grid">${field("وصف المصروف", input("description", { required: true, limit: 160 }), "field-full")}
      ${field("الفئة", select("category", placeholder("اختر فئة", A.expenseCategories.map((item) => [item, item])), "required"))}
      ${field("المستفيد", input("beneficiary", { limit: 100 }))}
      ${field("المبلغ", amount("amount"))}
      ${field("حالة الدفع", select("mode", options([["cash", "مدفوع نقدًا"], ["credit", "مستحق / آجل"]], "cash")))}
      ${notes()}</div>`,
      (next, form) => linked(A.expense(next, decode(form)), "تم تسجيل المصروف."));
  }

  function settlementForm(state, cmd, id) {
    const owner = cmd === "owner-payment";
    const record = A.entry(state, id);
    if (!record) throw new Error("العملية غير موجودة.");
    const due = owner ? A.batchSummary(state, record).due : A.outstanding(state, record);
    return command(owner ? "دفع مستحقات صاحب العهدة" : "سداد مصروف",
      `المتبقي ${moneyInput(due)} ج.م · ${record.ref}`,
      `<div class="field-grid">${field("المبلغ المدفوع", amount("amount", { value: moneyInput(due) }), "field-full")}${notes()}</div>`,
      (next, form) => {
        const data = { ...decode(form), batchId: id, sourceId: id };
        if (owner) A.payOwner(next, data);
        else A.settleExpense(next, data);
        return linked(record, "تم تسجيل السداد وتحديث المتبقي.");
      }, { submit: "اعتماد السداد" });
  }

  function adjustForm(state, type, id) {
    const owner = type === "owner-return";
    const lots = [...A.lots(state).values()].filter((lot) => lot.grams > 0 && (!owner || lot.id === id));
    const lot = lots.find((item) => item.id === id);
    return command(owner ? "رد بضاعة لصاحب العهدة" : "تسجيل هالك أو نقص وزن",
      owner ? "يُخصم الوزن المرتجع من العهدة." : "يُخصم الوزن من الدفعة المحددة ويُحفظ سبب الحركة.",
      `<div class="field-grid">${field("دفعة المخزون", select("lotId", lotOptions(state, lots, id), "required"), "field-full")}
      ${field("الوزن المخصوم (كجم)", amount("quantity", { placeholder: "0.000", value: owner && lot ? weightInput(lot.grams) : "" }), "field-full")}
      ${notes("سبب الحركة")}</div>`,
      (next, form) => {
        const record = A.adjustStock(next, { ...decode(form), type });
        const source = lot?.batchId ? A.batch(next, lot.batchId) : null;
        return { href: owner && source ? U.operationHref(source) : "#inventory", message: `تم تحديث المخزون · ${record.ref}` };
      }, { submit: "اعتماد حركة المخزون" });
  }

  function treasuryForm() {
    return command("حركة الدرج", "سجّل إدخال أو إخراج النقد يدويًا.",
      `<div class="field-grid">${field("الحركة", select("type", options([["deposit", "إيداع نقدي"], ["withdrawal", "سحب نقدي"]], "deposit")))}
      ${field("المبلغ النقدي", amount("amount"))}${notes("سبب الحركة")}</div>`,
      (next, form) => {
        A.treasury(next, decode(form));
        return { href: "#treasury", message: "تم تسجيل حركة الدرج." };
      });
  }

  function closeForm(state) {
    const day = A.currentDay(state);
    const expected = A.cashBalance(state);
    return command("اعتماد إقفال الدرج", `بعد الإقفال يُرحّل الرصيد الفعلي لجلسة الدرج التالية · ${date(day.date)}`,
      `<div class="field-grid">${field("النقد الفعلي بعد العد", amount("counted"), "field-full")}
      ${field("سبب الفرق عند وجوده", input("reason", { limit: 400 }), "field-full")}</div>
      <div class="form-summary" aria-live="polite"><div><span>الرصيد المتوقع</span><strong>${cash(expected)}</strong></div>
      <div><span>الفرق</span><strong data-variance>—</strong></div></div>`,
      (next, form) => {
        A.closeDay(next, decode(form));
        return { href: "#closing", message: "تم إقفال الدرج واعتماد الرصيد الفعلي." };
      }, { submit: "تأكيد وإقفال الدرج", bind(form) {
        form.elements.counted.addEventListener("input", ({ target }) => {
          const output = form.querySelector("[data-variance]");
          try { output.innerHTML = target.value ? cash(A.money(target.value) - expected) : "—"; }
          catch { output.textContent = "—"; }
        });
      } });
  }

  function openForm(state) {
    const day = A.currentDay(state);
    const min = day ? A.shiftDate(day.date, 1) : "";
    const nextDate = [A.cairoDate(), min].sort().at(-1);
    return command("فتح الدرج", day ? "يُرحّل الرصيد المعتمد من جلسة الدرج السابقة." : "أدخل النقد الموجود في الدرج عند بداية التسجيل.",
      `<div class="field-grid">${field("تاريخ جلسة الدرج", `<input type="date" name="date" value="${nextDate}" min="${min}" required>`, "field-full")}
      ${day ? "" : field("رصيد الافتتاح", amount("opening", { value: "0.00" }), "field-full")}</div>
      ${day ? `<div class="form-summary"><div><span>رصيد الافتتاح المرحّل</span><strong>${cash(day.closing.counted)}</strong></div></div>` : ""}`,
      (next, form) => {
        A.openDay(next, decode(form));
        return { href: "#treasury", message: "تم فتح الدرج." };
      }, { submit: "تأكيد فتح الدرج" });
  }

  function demo() {
    return { html: shell("البيانات المحلية", "ابدأ بإضافة التجار وتصنيفات البضاعة.",
      `<div class="dialog-body demo-info"><p>مساحة العمل تبدأ فارغة، وما تسجّله يُحفظ محليًا في هذا المتصفح.</p>
       <h3>قواعد التجربة</h3><ul>
       <li>العمولة الافتراضية ${A.policy.commissionBasisPoints / 100}% وقابلة للتعديل لكل عهدة. تُحتسب عند البيع بعد خصم الفاتورة وقبل المصروفات. سداد المالك منفصل عن تحصيل المشتري.</li>
       <li>تكلفة المخزون المملوك من الدفعة المختارة. تُسجّل الكميات بدقة ثلاثة منازل والمبالغ حتى القرش.</li>
       <li>تخصيص السداد للفواتير يدوي. حركة الدرج تُسجّل من شاشة الدرج فقط.</li>
       <li>تُسجّل تعديلات النقص والرد للمالك من الدفعة الأصلية. فرق العد يُسجّل كتسوية للدرج.</li>
       </ul><p>قواعد التشغيل والحسابات النهائية تنتظر مراجعة العميل.</p></div>`,
      `<div class="dialog-actions">${button("مسح البيانات المحلية", { command: "reset", glyph: "reset", kind: "danger" })}
      ${button("رجوع", { command: "dismiss" })}</div>`) };
  }

  function reset() {
    return command("مسح البيانات المحلية", "سيُحذف كل ما سجلته في مساحة العمل على هذا المتصفح.",
      '<p class="reset-warning">بعد التأكيد ستبدأ بمساحة فارغة. لا يمكن التراجع عن المسح.</p>', () => ({ reset: true }),
      { submit: "تأكيد المسح", danger: true });
  }

  function search(state) {
    const body = `<div class="dialog-body"><label class="search-field search-dialog-input">${icon("search", 18)}
      <input type="search" aria-label="اسم التاجر أو رقم الفاتورة" placeholder="اكتب اسم التاجر أو رقم الفاتورة" autofocus></label>
      <div class="search-results" aria-live="polite"></div></div>`;
    return { html: shell("البحث في مساحة العمل", "", body, ""), bindSearch(dialog) {
      const input = dialog.querySelector("input");
      const result = dialog.querySelector(".search-results");
      function render() {
        const query = input.value.trim();
        if (!query) {
          result.innerHTML = '<p class="inline-note">ابحث بالاسم أو برقم الفاتورة للوصول للسجل مباشرة.</p>';
          return;
        }
        const people = state.traders.filter((item) => U.matches(query, item.name, item.phone)).slice(0, 5).map((item) =>
          `<a href="#traders/${item.id}">${icon("users", 17)}<span>${escape(item.name)} <small>تاجر</small></span>${icon("left", 16)}</a>`);
        const docs = A.invoices(state).filter((item) => U.matches(query, item.ref, A.trader(state, item.traderId)?.name))
          .reverse().slice(0, 7).map((item) => `<a href="${U.operationHref(item)}">${icon("receipt", 17)}<span>
          ${U.ref(item)} <small>${U.name(state, item.traderId)}</small></span>${icon("left", 16)}</a>`);
        result.innerHTML = people.concat(docs).join("") || '<p class="inline-note">لا توجد نتائج مطابقة.</p>';
      }
      input.addEventListener("input", render);
      render();
    } };
  }

  ERP.forms = {
    get(state, cmd, id) {
      if (cmd === "demo") return demo();
      if (cmd === "reset") return reset();
      if (cmd === "search") return search(state);
      if (cmd === "trader") return traderForm(state, id);
      if (cmd === "product") return productForm();
      if (["sale", "purchase", "consignment"].includes(cmd)) return invoiceForm(state, cmd);
      if (cmd === "commission-sale") return invoiceForm(state, "sale", id);
      if (["collection", "payment", "collection-invoice", "payment-invoice"].includes(cmd)) return paymentForm(state, cmd, id);
      if (cmd === "allocate") return advanceForm(state, id);
      if (cmd === "offset") return offsetForm(state);
      if (cmd === "expense") return expenseForm();
      if (["settle-expense", "owner-payment"].includes(cmd)) return settlementForm(state, cmd, id);
      if (["waste", "owner-return"].includes(cmd)) return adjustForm(state, cmd, id);
      if (cmd === "treasury") return treasuryForm();
      if (cmd === "close-day") return closeForm(state);
      if (cmd === "open-day") return openForm(state);
      return null;
    },
  };
})();
