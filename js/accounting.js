(function () {
  "use strict";

  const ERP = globalThis.FishingERP = globalThis.FishingERP || {};
  const VERSION = 2;
  const MAX_AMOUNT = 100_000_000_00;
  const MAX_GRAMS = 1_000_000_000;
  const policy = Object.freeze({ commissionBasisPoints: 600, timeZone: "Africa/Cairo" });
  const types = Object.freeze({
    purchase: ["PUR", "شراء"], sale: ["SAL", "بيع"], consignment: ["LOT", "استلام عهدة"],
    collection: ["REC", "تحصيل"], payment: ["PAY", "دفع مورد"], "owner-payment": ["SET", "تسوية عمولة"],
    advance: ["ALC", "تخصيص مقدم"], offset: ["OFF", "مقاصة"], expense: ["EXP", "مصروف"],
    "expense-payment": ["EPY", "سداد مصروف"], waste: ["WST", "هالك / فرق وزن"],
    "owner-return": ["RTN", "رد عهدة"], deposit: ["DEP", "إيداع نقدي"],
    withdrawal: ["WDR", "سحب نقدي"], close: ["CLS", "تسوية إقفال الدرج"],
  });
  const accounts = new Set([
    "cash", "outsideDrawer", "inventory", "ar", "ap", "ownerPayable", "customerAdvance", "supplierAdvance",
    "sales", "cogs", "commission", "expense", "expensePayable", "stockLoss", "equity", "variance",
  ]);
  const traderAccounts = new Set(["ar", "ap", "ownerPayable", "customerAdvance", "supplierAdvance"]);
  const drawerTypes = new Set(["deposit", "withdrawal", "close"]);

  function requireRule(test, message) {
    if (!test) throw new Error(message);
  }

  function scaled(value, digits, label, limit = MAX_AMOUNT) {
    const input = String(value ?? "").trim()
      .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0))
      .replace(/٫/g, ".");
    const match = new RegExp(`^(\\d+)(?:\\.(\\d{1,${digits}}))?$`).exec(input);
    requireRule(match, `أدخل ${label} كرقم صحيح أو عشري حتى ${digits} منازل.`);
    const result = Number(match[1]) * 10 ** digits + Number((match[2] || "").padEnd(digits, "0"));
    requireRule(Number.isSafeInteger(result) && result <= limit, `قيمة ${label} أكبر من الحد المسموح.`);
    return result;
  }

  function money(value) { return scaled(value, 2, "المبلغ"); }
  function weight(value) { return scaled(value, 3, "الوزن", MAX_GRAMS); }
  function rate(value) { return scaled(value, 2, "نسبة العمولة", 10_000); }

  function ratio(value, numerator, denominator) {
    requireRule(denominator > 0, "تعذّر حساب التكلفة.");
    const total = BigInt(value) * BigInt(numerator);
    const result = Number((total + BigInt(denominator) / 2n) / BigInt(denominator));
    requireRule(Number.isSafeInteger(result), "القيمة الناتجة أكبر من الحد المسموح.");
    return result;
  }

  function amountFor(grams, unitPrice) { return ratio(unitPrice, grams, 1000); }
  function sum(items, get) { return items.reduce((total, item) => total + get(item), 0); }
  function text(value) { return String(value ?? "").trim(); }

  function cairoDate() {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: policy.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts();
    const part = (name) => parts.find((value) => value.type === name).value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  }

  function shiftDate(date, count) {
    const day = new Date(`${date}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + count);
    return day.toISOString().slice(0, 10);
  }

  function validDate(date) {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const day = new Date(`${date}T12:00:00Z`);
    return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === date;
  }

  function create(products = []) {
    return { version: VERSION, traders: [], products, days: [], entries: [] };
  }

  function currentDay(state) { return state.days.at(-1); }
  function trader(state, id) { return state.traders.find((item) => item.id === id); }
  function product(state, id) { return state.products.find((item) => item.id === id); }
  function entry(state, id) { return state.entries.find((item) => item.id === id); }
  function batch(state, id) {
    const item = entry(state, id);
    return item?.type === "consignment" ? item : undefined;
  }

  function openDay(state, data) {
    const last = currentDay(state);
    requireRule(!last || last.closing, "يجب إقفال الدرج قبل فتح يوم جديد.");
    requireRule(validDate(data.date) && (!last || data.date > last.date), "اختر تاريخًا بعد آخر يوم للدرج.");
    const day = {
      id: `day-${data.date}`, date: data.date,
      opening: last ? last.closing.counted : money(data.opening || "0"),
      closing: null,
    };
    state.days.push(day);
    return day;
  }

  function saveTrader(state, data) {
    const name = text(data.name);
    requireRule(name.length >= 2 && name.length <= 80, "أدخل اسم التاجر من حرفين إلى ٨٠ حرفًا.");
    const existing = data.id ? trader(state, data.id) : null;
    requireRule(!data.id || existing, "التاجر غير موجود.");
    requireRule(!state.traders.some((item) => item !== existing && item.name.toLowerCase() === name.toLowerCase()),
      "يوجد تاجر بهذا الاسم بالفعل.");
    const record = {
      id: existing?.id ?? `trader-${state.traders.length + 1}`, name,
      phone: text(data.phone).slice(0, 36), address: text(data.address).slice(0, 120),
      note: text(data.note).slice(0, 240),
      rate: text(data.rate) ? rate(data.rate) : policy.commissionBasisPoints,
    };
    if (existing) Object.assign(existing, record);
    else state.traders.push(record);
    return record;
  }

  function addProduct(state, data) {
    const name = text(data.name).replace(/\s+/g, " ").normalize("NFC");
    requireRule(name.length >= 2 && name.length <= 80, "أدخل اسم التصنيف من حرفين إلى ٨٠ حرفًا.");
    requireRule(!state.products.some((item) => item.name.normalize("NFC").toLowerCase() === name.toLowerCase()),
      "يوجد تصنيف بهذا الاسم بالفعل.");
    let number = state.products.length + 1;
    while (product(state, `product-${number}`)) number++;
    const record = { id: `product-${number}`, name };
    state.products.push(record);
    return record;
  }

  function line(account, amount, traderId, batchId) {
    return { account, amount, ...(traderId ? { traderId } : {}), ...(batchId ? { batchId } : {}) };
  }

  function posted(state, type, data = {}, journal = [], stock = [], traderId = null, note = "") {
    const isDrawer = drawerTypes.has(type);
    const day = isDrawer ? currentDay(state) : null;
    requireRule(!isDrawer || (day && !day.closing), "افتح الدرج لتسجيل الحركة.");
    requireRule(sum(journal, (item) => item.amount) === 0, "العملية غير متوازنة.");
    const seq = state.entries.length + 1;
    const record = {
      id: `op-${seq}`, ref: `${types[type][0]}-${String(seq).padStart(3, "0")}`,
      type, date: day?.date ?? cairoDate(), dayId: day?.id ?? null, at: new Date().toISOString(),
      traderId, note: text(note).slice(0, 400), data,
      journal: journal.filter((item) => item.amount !== 0), stock,
    };
    state.entries.push(record);
    return record;
  }

  function lots(state) {
    const result = new Map();
    for (const record of state.entries) {
      for (const move of record.stock) {
        if (move.origin) result.set(move.lotId, {
          ...move.origin, id: move.lotId, date: record.date, sourceId: record.id,
          grams: 0, value: 0, received: move.grams,
        });
        const lot = result.get(move.lotId);
        lot.grams += move.grams;
        lot.value += move.value;
      }
    }
    return result;
  }

  function invoicePaid(state, id) {
    return sum(state.entries, (record) =>
      sum(record.data.allocations || [], (allocation) => allocation.targetId === id ? allocation.amount : 0));
  }

  function outstanding(state, invoice) {
    return invoice.data.total - invoicePaid(state, invoice.id);
  }

  function invoices(state, typesToRead = ["sale", "purchase"]) {
    return state.entries.filter((record) => typesToRead.includes(record.type));
  }

  function invoiceTotals(state, record) {
    const total = record.data.total;
    const paid = invoicePaid(state, record.id);
    return { total, paid, remaining: total - paid, status: paid === total ? "paid" : paid ? "partial" : "unpaid" };
  }

  function registerTrade(state, input, type) {
    const isPurchase = type === "purchase";
    requireRule(isPurchase || type === "sale", "نوع الفاتورة غير صالح.");
    requireRule(trader(state, input.traderId), "اختر تاجرًا.");
    requireRule(Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 30, "أضف من صنف واحد إلى ٣٠ صنفًا.");
    const ownership = isPurchase || input.ownership !== "consigned" ? "owned" : "consigned";
    const available = lots(state);
    const moves = [];
    let batchId = null;
    const nextId = `op-${state.entries.length + 1}`;
    const items = input.items.map((item, index) => {
      const grams = weight(item.quantity);
      const unitPrice = money(item.unitPrice);
      const discount = money(item.discount || "0");
      const gross = amountFor(grams, unitPrice);
      requireRule(grams > 0 && unitPrice > 0 && gross > discount, "تحقق من وزن وسعر وخصم كل صنف.");
      const total = gross - discount;
      if (isPurchase) {
        requireRule(product(state, item.productId), "اختر نوع السمك لكل سطر.");
        const lotId = `${nextId}-lot-${index + 1}`;
        moves.push({ lotId, grams, value: total, origin: { productId: item.productId, ownership } });
        return { lotId, productId: item.productId, grams, unitPrice, discount, total };
      }
      const lot = available.get(item.lotId);
      requireRule(lot && lot.ownership === ownership, "اختر دفعة مخزون من نوع الملكية المحدد.");
      requireRule(grams <= lot.grams, `الكمية تتجاوز المتاح في دفعة ${product(state, lot.productId).name}.`);
      if (ownership === "consigned") {
        requireRule(!batchId || lot.batchId === batchId, "استخدم أصنافًا من نفس عهدة العمولة في هذه الفاتورة.");
        batchId = lot.batchId;
      }
      const cost = ratio(lot.value, grams, lot.grams);
      lot.grams -= grams;
      lot.value -= cost;
      moves.push({ lotId: lot.id, grams: -grams, value: -cost || 0 });
      return { lotId: lot.id, productId: lot.productId, grams, unitPrice, discount, total, cost };
    });
    const total = sum(items, (item) => item.total);
    requireRule(Number.isSafeInteger(total) && total <= MAX_AMOUNT, "إجمالي الفاتورة أكبر من الحد المسموح.");
    requireRule(["cash", "credit", "partial"].includes(input.mode), "اختر نوع السداد.");
    const paid = input.mode === "cash" ? total : input.mode === "partial" ? money(input.paid) : 0;
    requireRule(input.mode !== "partial" || (paid > 0 && paid < total), "السداد الجزئي يجب أن يكون أكبر من صفر وأقل من الإجمالي.");
    const party = input.traderId;
    const data = { ownership, batchId, items, total, mode: input.mode };
    let journal;
    if (isPurchase) {
      journal = [line("inventory", total), line("ap", -total, party)];
    } else if (batchId) {
      const source = batch(state, batchId);
      data.rate = source.data.rate;
      data.commission = ratio(total, data.rate, 10_000);
      data.ownerDue = total - data.commission;
      journal = [line("ar", total, party), line("commission", -data.commission),
        line("ownerPayable", -data.ownerDue, source.traderId, batchId)];
    } else {
      const cost = sum(items, (item) => item.cost);
      journal = [line("ar", total, party), line("sales", -total), line("cogs", cost), line("inventory", -cost)];
    }
    const record = posted(state, type, data, journal, moves, party, input.note);
    if (paid) {
      postPayment(state, {
        type: isPurchase ? "payment" : "collection", party, amount: paid,
        allocations: [{ targetId: record.id, amount: paid }], note: `سداد عند تسجيل ${record.ref}`,
      });
    }
    return record;
  }

  function receiveConsignment(state, input) {
    const owner = trader(state, input.traderId);
    requireRule(owner, "اختر صاحب البضاعة.");
    requireRule(Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 30, "أضف أصناف العهدة.");
    const appliedRate = text(input.rate) ? rate(input.rate) : owner.rate;
    const id = `op-${state.entries.length + 1}`;
    const items = input.items.map((item, index) => {
      const grams = weight(item.quantity);
      requireRule(product(state, item.productId) && grams > 0, "اختر الصنف وأدخل وزنًا أكبر من صفر.");
      return { lotId: `${id}-lot-${index + 1}`, productId: item.productId, grams };
    });
    const movements = items.map((item) => ({
      lotId: item.lotId, grams: item.grams, value: 0,
      origin: { productId: item.productId, ownership: "consigned", ownerId: owner.id, batchId: id },
    }));
    return posted(state, "consignment", { items, rate: appliedRate }, [], movements, owner.id, input.note);
  }

  function validAllocations(state, list, type, party, limit) {
    const seen = new Set();
    for (const item of list) {
      const target = entry(state, item.targetId);
      requireRule(target?.type === type && target.traderId === party && !seen.has(item.targetId),
        "اختر فواتير من حساب التاجر المحدد ومن نفس نوع الحركة.");
      seen.add(item.targetId);
      requireRule(Number.isSafeInteger(item.amount) && item.amount > 0 && item.amount <= outstanding(state, target),
        `التخصيص أكبر من المتبقي في ${target.ref}.`);
    }
    const allocated = sum(list, (item) => item.amount);
    requireRule(allocated <= limit, "مجموع التخصيصات أكبر من المبلغ المتاح.");
    return allocated;
  }

  function postPayment(state, { type, party, amount, allocations, note }) {
    const receipt = type === "collection";
    requireRule(receipt || type === "payment", "نوع الدفعة غير صالح.");
    requireRule(trader(state, party) && Number.isSafeInteger(amount) && amount > 0, "اختر تاجرًا وأدخل مبلغًا أكبر من صفر.");
    const allocated = validAllocations(state, allocations, receipt ? "sale" : "purchase", party, amount);
    const sign = receipt ? 1 : -1;
    return posted(state, type, { amount, allocations }, [
      line("outsideDrawer", amount * sign), line(receipt ? "ar" : "ap", -allocated * sign, party),
      line(receipt ? "customerAdvance" : "supplierAdvance", -(amount - allocated) * sign, party),
    ], [], party, note);
  }

  function parseAllocations(input) {
    return (input || []).filter((item) => text(item.amount) && money(item.amount) > 0)
      .map((item) => ({ targetId: item.targetId, amount: money(item.amount) }));
  }

  function payment(state, data) {
    return postPayment(state, {
      type: data.type, party: data.traderId, amount: money(data.amount),
      allocations: parseAllocations(data.allocations), note: data.note,
    });
  }

  function advanceRemaining(state, source) {
    return source.data.amount - sum(source.data.allocations, (item) => item.amount) -
      sum(state.entries, (item) => item.type === "advance" && item.data.sourceId === source.id ? item.data.amount : 0);
  }

  function allocateAdvance(state, input) {
    const source = entry(state, input.sourceId);
    requireRule(source && ["collection", "payment"].includes(source.type), "الدفعة غير موجودة.");
    const receipt = source.type === "collection";
    const allocations = parseAllocations(input.allocations);
    const amount = validAllocations(state, allocations, receipt ? "sale" : "purchase", source.traderId,
      advanceRemaining(state, source));
    requireRule(amount > 0, "أدخل قيمة التخصيص.");
    const sign = receipt ? 1 : -1;
    return posted(state, "advance", { sourceId: source.id, amount, allocations }, [
      line(receipt ? "customerAdvance" : "supplierAdvance", amount * sign, source.traderId),
      line(receipt ? "ar" : "ap", -amount * sign, source.traderId),
    ], [], source.traderId, input.note);
  }

  function offset(state, input) {
    const sale = entry(state, input.saleId);
    const purchase = entry(state, input.purchaseId);
    const amount = money(input.amount);
    requireRule(sale?.type === "sale" && purchase?.type === "purchase" && sale.traderId === purchase.traderId,
      "اختر فاتورة بيع وشراء لنفس التاجر.");
    requireRule(amount > 0 && amount <= Math.min(outstanding(state, sale), outstanding(state, purchase)),
      "مبلغ المقاصة يجب أن يكون في حدود المتبقي على الفاتورتين.");
    const party = sale.traderId;
    const allocations = [sale.id, purchase.id].map((targetId) => ({ targetId, amount }));
    return posted(state, "offset", { amount, allocations }, [line("ar", -amount, party),
      line("ap", amount, party)], [], party, input.note);
  }

  function batchSummary(state, source) {
    const inventory = [...lots(state).values()].filter((item) => item.batchId === source.id);
    const sold = state.entries.filter((item) => item.type === "sale" && item.data.batchId === source.id);
    const due = -sum(state.entries, (record) => sum(record.journal,
      (item) => item.account === "ownerPayable" && item.batchId === source.id ? item.amount : 0)) || 0;
    return {
      inventory, sold, due,
      received: sum(inventory, (item) => item.received),
      remaining: sum(inventory, (item) => item.grams),
      soldGrams: sum(sold, (item) => sum(item.data.items, (row) => row.grams)),
      gross: sum(sold, (item) => item.data.total),
      commission: sum(sold, (item) => item.data.commission),
      paid: sum(state.entries, (item) => item.type === "owner-payment" && item.data.batchId === source.id ? item.data.amount : 0),
    };
  }

  function payOwner(state, input) {
    const source = batch(state, input.batchId);
    const amount = money(input.amount);
    requireRule(source && amount > 0 && amount <= batchSummary(state, source).due, "المبلغ يجب أن يكون في حدود مستحقات هذه العهدة.");
    return posted(state, "owner-payment", { amount, batchId: source.id }, [
      line("outsideDrawer", -amount), line("ownerPayable", amount, source.traderId, source.id),
    ], [], source.traderId, input.note);
  }

  const expenseCategories = Object.freeze(["نقل وعربيات", "عمالة وتحميل", "ثلج", "فل وتعبئة", "تشغيل", "أخرى"]);

  function expense(state, input) {
    const amount = money(input.amount);
    const paid = input.mode === "cash";
    requireRule(expenseCategories.includes(input.category) && amount > 0 &&
      (paid || input.mode === "credit"), "حدد فئة المصروف ومبلغه وحالة الدفع.");
    requireRule(text(input.description).length >= 2, "أدخل وصفًا للمصروف.");
    const record = posted(state, "expense", {
      total: amount, category: input.category, beneficiary: text(input.beneficiary).slice(0, 100),
      description: text(input.description).slice(0, 160),
    }, [line("expense", amount), line("expensePayable", -amount)], [], null, input.note);
    if (paid) settleExpense(state, { sourceId: record.id, amount: input.amount });
    return record;
  }

  function settleExpense(state, input) {
    const source = entry(state, input.sourceId);
    const amount = money(input.amount);
    requireRule(source?.type === "expense" && amount > 0 && amount <= outstanding(state, source),
      "المبلغ يجب أن يكون في حدود الرصيد المستحق للمصروف.");
    return posted(state, "expense-payment", {
      amount, allocations: [{ targetId: source.id, amount }],
    }, [line("outsideDrawer", -amount), line("expensePayable", amount)], [], null, input.note);
  }

  function adjustStock(state, input) {
    const lot = lots(state).get(input.lotId);
    const grams = weight(input.quantity);
    requireRule(lot && grams > 0 && grams <= lot.grams, "الوزن يجب أن يكون في حدود المتاح في الدفعة.");
    requireRule(["waste", "owner-return"].includes(input.type) && (input.type !== "owner-return" || lot.ownership === "consigned"),
      "رد العهدة متاح لدفعات العمولة فقط.");
    requireRule(text(input.note).length >= 2, "أدخل سبب الحركة.");
    const cost = ratio(lot.value, grams, lot.grams);
    return posted(state, input.type, { grams, lotId: lot.id, productId: lot.productId }, [
      line("stockLoss", cost), line("inventory", -cost),
    ], [{ lotId: lot.id, grams: -grams, value: -cost || 0 }], lot.ownerId, input.note);
  }

  function cashEffect(record) {
    return sum(record.journal, (item) => item.account === "cash" ? item.amount : 0);
  }

  function cashBalance(state, day = currentDay(state)) {
    if (!day) return 0;
    return day.opening + sum(state.entries, (item) => item.dayId === day.id ? cashEffect(item) : 0);
  }

  function requireCash(state, amount) {
    requireRule(amount <= cashBalance(state), "رصيد الدرج لا يكفي لهذه الحركة.");
  }

  function treasury(state, input) {
    const day = currentDay(state);
    requireRule(day && !day.closing, "افتح الدرج لتسجيل الحركة.");
    const amount = money(input.amount);
    requireRule(amount > 0 && ["deposit", "withdrawal"].includes(input.type), "اختر الحركة وأدخل مبلغًا أكبر من صفر.");
    requireRule(text(input.note).length >= 2, "أدخل سبب الحركة.");
    if (input.type === "withdrawal") requireCash(state, amount);
    const signed = input.type === "deposit" ? amount : -amount;
    return posted(state, input.type, { amount }, [line("cash", signed), line("equity", -signed)], [], null, input.note);
  }

  function closeDay(state, input) {
    const day = currentDay(state);
    requireRule(day && !day.closing, "الدرج غير مفتوح.");
    const counted = money(input.counted);
    const expected = cashBalance(state, day);
    const variance = counted - expected;
    const reason = text(input.reason).slice(0, 400);
    requireRule(!variance || reason.length >= 2, "أدخل سبب فرق الدرج قبل اعتماد الإقفال.");
    const adjustment = variance ? posted(state, "close", { amount: Math.abs(variance) },
      [line("cash", variance), line("variance", -variance)], [], null, reason) : null;
    day.closing = { counted, expected, variance, reason, adjustmentId: adjustment?.id ?? null, at: new Date().toISOString() };
    return day;
  }

  function traderBalances(state, id) {
    const balance = { ar: 0, ap: 0, ownerPayable: 0, customerAdvance: 0, supplierAdvance: 0, net: 0 };
    for (const record of state.entries) {
      for (const item of record.journal) {
        if (item.traderId !== id || !traderAccounts.has(item.account)) continue;
        balance[item.account] += item.amount;
        balance.net += item.amount;
      }
    }
    return balance;
  }

  function statement(state, id) {
    let balance = 0;
    return state.entries.filter((item) => item.traderId === id || item.journal.some((row) => row.traderId === id))
      .map((item) => {
        const effect = sum(item.journal, (row) => row.traderId === id && traderAccounts.has(row.account) ? row.amount : 0);
        balance += effect;
        return { entry: item, effect, balance };
      });
  }

  function totals(records) {
    const ledger = {};
    for (const record of records) {
      for (const item of record.journal) ledger[item.account] = (ledger[item.account] || 0) + item.amount;
    }
    const get = (account) => ledger[account] || 0;
    const reported = (type) => sum(records, (item) => item.type === type ? (item.data.total ?? item.data.amount) : 0);
    const ownedSales = -get("sales") || 0;
    const commission = -get("commission") || 0;
    return {
      sales: reported("sale"), purchases: reported("purchase"), collected: reported("collection"),
      paid: reported("payment") + reported("owner-payment"), expenses: get("expense"),
      ownedSales, cost: get("cogs"), commission,
      loss: get("stockLoss"), cashIn: sum(records, (item) => Math.max(cashEffect(item), 0)),
      cashOut: sum(records, (item) => Math.max(-cashEffect(item), 0)),
      profit: ownedSales - get("cogs") + commission - get("expense") - get("stockLoss"),
    };
  }

  ERP.accounting = {
    VERSION, policy, types, accounts, traderAccounts, drawerTypes, expenseCategories, create, cairoDate, shiftDate, validDate,
    money, weight, rate, amountFor, sum, currentDay, trader, product, entry, batch, openDay, saveTrader, addProduct, lots,
    invoices, invoiceTotals, outstanding, purchase: (state, data) => registerTrade(state, data, "purchase"),
    sale: (state, data) => registerTrade(state, data, "sale"), receiveConsignment, payment, advanceRemaining,
    allocateAdvance, offset, batchSummary, payOwner, expense, settleExpense, adjustStock, cashEffect, cashBalance,
    treasury, closeDay, traderBalances, statement, totals,
  };
})();
