const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../js/accounting.js");
require("../js/seed-data.js");
require("../js/storage.js");

const { accounting: A, seed, storage } = globalThis.FishingERP;
const DATE = "2026-11-29";

function business() {
  const state = A.create([{ id: "tilapia", name: "بلطي" }]);
  const buyer = A.saveTrader(state, { name: "تاجر اختبار" }).id;
  const owner = A.saveTrader(state, { name: "صاحب عهدة" }).id;
  A.openDay(state, { date: DATE, opening: "5000" });
  return { state, buyer, owner };
}

function buy(state, traderId, mode = "credit", paid = "", quantity = "10", unitPrice = "50") {
  return A.purchase(state, { traderId, mode, paid, items: [{ productId: "tilapia", quantity, unitPrice }] });
}

function sell(state, traderId, lotId, mode = "credit", paid = "", quantity = "2", unitPrice = "75", ownership = "owned") {
  return A.sale(state, { traderId, mode, paid, ownership, items: [{ lotId, quantity, unitPrice }] });
}

test("cash, credit and partial trading post only actual cash and conserve owned stock cost", () => {
  const { state, buyer } = business();
  const credit = buy(state, buyer);
  assert.equal(A.cashBalance(state), 500_000);
  assert.equal(A.outstanding(state, credit), 50_000);
  const paid = buy(state, buyer, "cash");
  assert.equal(A.outstanding(state, paid), 0);
  const partial = buy(state, buyer, "partial", "100");
  assert.equal(A.outstanding(state, partial), 40_000);
  assert.equal(A.cashBalance(state), 440_000);

  const [{ lotId }] = credit.data.items;
  const creditSale = sell(state, buyer, lotId);
  const cashSale = sell(state, buyer, lotId, "cash");
  const partialSale = sell(state, buyer, lotId, "partial", "50");
  assert.deepEqual([creditSale, cashSale, partialSale].map((item) => A.invoiceTotals(state, item).status),
    ["unpaid", "paid", "partial"]);
  assert.equal(A.lots(state).get(lotId).grams, 4000);
  assert.equal(A.lots(state).get(lotId).value, 20_000);
  assert.equal(A.cashBalance(state), 460_000);
  assert.equal(A.traderBalances(state, buyer).net, -65_000);
  const before = JSON.stringify(state);
  assert.throws(() => sell(state, buyer, lotId, "credit", "", "4.001"), /تتجاوز المتاح/);
  assert.equal(JSON.stringify(state), before);
  storage.validate(state);
});

test("manual split allocations, advances and offset affect invoices without double-counting cash", () => {
  const { state, buyer } = business();
  const purchase = buy(state, buyer);
  const [{ lotId }] = purchase.data.items;
  const first = sell(state, buyer, lotId);
  const second = sell(state, buyer, lotId);
  const receipt = A.payment(state, { type: "collection", traderId: buyer, amount: "180", allocations: [
    { targetId: first.id, amount: "100" }, { targetId: second.id, amount: "60" },
  ] });
  assert.equal(A.advanceRemaining(state, receipt), 2000);
  assert.equal(A.outstanding(state, first), 5000);
  assert.equal(A.outstanding(state, second), 9000);
  A.allocateAdvance(state, { sourceId: receipt.id, allocations: [{ targetId: second.id, amount: "20" }] });
  A.offset(state, { saleId: first.id, purchaseId: purchase.id, amount: "50" });
  assert.equal(A.outstanding(state, first), 0);
  assert.equal(A.outstanding(state, second), 7000);
  assert.equal(A.outstanding(state, purchase), 45_000);
  assert.equal(A.advanceRemaining(state, receipt), 0);
  assert.equal(A.cashBalance(state), 518_000);
  assert.throws(() => A.payment(state, { type: "collection", traderId: buyer, amount: "71",
    allocations: [{ targetId: second.id, amount: "71" }] }), /أكبر من المتبقي/);
  storage.validate(state);
});

test("consignment records custody, commission and owner settlement independently", () => {
  const { state, buyer, owner } = business();
  const batch = A.receiveConsignment(state, { traderId: owner, items: [{ productId: "tilapia", quantity: "110" }] });
  const [{ lotId }] = batch.data.items;
  const sale = sell(state, buyer, lotId, "credit", "", "100", "100", "consigned");
  assert.equal(sale.data.commission, 60_000);
  assert.equal(sale.data.ownerDue, 940_000);
  assert.equal(A.batchSummary(state, batch).remaining, 10_000);
  assert.equal(A.lots(state).get(lotId).value, 0);
  assert.equal(A.cashBalance(state), 500_000);
  A.payOwner(state, { batchId: batch.id, amount: "300" });
  A.adjustStock(state, { type: "owner-return", lotId, quantity: "10", note: "رد المتبقي" });
  assert.equal(A.batchSummary(state, batch).remaining, 0);
  assert.equal(A.batchSummary(state, batch).due, 910_000);
  assert.equal(A.outstanding(state, sale), 1_000_000);
  assert.equal(A.totals(state.entries).profit, 60_000);
  assert.equal(A.cashBalance(state), 470_000);
  storage.validate(state);
});

test("expense accrual, expense settlement and closing adjustment preserve distinct balances", () => {
  const { state, buyer } = business();
  const expense = A.expense(state, { category: "ثلج", description: "ثلج للعرض", mode: "credit", amount: "500" });
  assert.equal(A.cashBalance(state), 500_000);
  assert.equal(A.totals(state.entries).profit, -50_000);
  A.settleExpense(state, { sourceId: expense.id, amount: "200" });
  assert.equal(A.outstanding(state, expense), 30_000);
  assert.equal(A.cashBalance(state), 480_000);
  assert.equal(A.totals(state.entries).profit, -50_000);
  assert.throws(() => A.closeDay(state, { counted: "4750" }), /سبب فرق/);
  const day = A.closeDay(state, { counted: "4750", reason: "عجز عد في المثال" });
  assert.equal(day.closing.variance, -5000);
  assert.equal(A.cashBalance(state), 475_000);
  assert.throws(() => buy(state, buyer), /افتح يوم/);
  assert.throws(() => A.openDay(state, { date: DATE }), /بعد آخر يوم/);
  assert.equal(A.openDay(state, { date: A.shiftDate(DATE, 1) }).opening, 475_000);
  storage.validate(state);
});

test("integer Arabic inputs and proportional lot costing preserve the last piastre", () => {
  assert.equal(A.money("١٢٫٣٤"), 1234);
  assert.equal(A.weight("٠٫١٢٣"), 123);
  assert.throws(() => A.money("1.001"), /منازل/);
  const { state, buyer } = business();
  const purchase = buy(state, buyer, "credit", "", "0.003", "6");
  const [{ lotId }] = purchase.data.items;
  const sales = Array.from({ length: 3 }, () => sell(state, buyer, lotId, "cash", "", "0.001", "20"));
  assert.deepEqual(sales.map((sale) => sale.data.items[0].cost), [1, 1, 0]);
  assert.equal(A.lots(state).get(lotId).value, 0);
  assert.equal(A.totals(state.entries).cost, 2);
  storage.validate(state);
});

test("seed, reload, version validation, stale writes and reset work with the storage adapter", () => {
  const data = new Map();
  const adapter = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  const first = storage.load(adapter);
  assert.deepEqual(storage.load(adapter).state, first.state);
  const changed = structuredClone(first.state);
  A.saveTrader(changed, { name: "تاجر أضيف للاختبار" });
  storage.save(changed, first.raw, adapter);
  assert.equal(storage.load(adapter).state.traders.length, 7);
  assert.throws(() => storage.save(first.state, first.raw, adapter), /تبويب آخر/);
  assert.equal(storage.reset(adapter).state.traders.length, 6);
  assert.throws(() => storage.validate({ ...first.state, version: 0 }), /إصدار/);
  assert.equal(storage.validate(seed(DATE)).entries.length, 46);
});
