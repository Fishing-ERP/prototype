(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const products = [
    { id: "tilapia", name: "بلطي" }, { id: "mullet", name: "بوري" },
    { id: "shrimp", name: "جمبري" }, { id: "catfish", name: "قراميط" },
    { id: "sardine", name: "سردين" }, { id: "sea-bass", name: "قاروص" },
  ];

  ERP.seed = function seed(today = A.cairoDate()) {
    const state = A.create(products.map((item) => ({ ...item })));
    const names = ["حمدي أبو زيد", "محمود البحيري", "سالم المرسى", "شركة الندى للأسماك", "أحمد أبو العز", "سوق البركة"];
    const people = names.map((name, index) => A.saveTrader(state, {
      name, address: ["سوق الجملة", "الميناء", "سوق الجملة", "منطقة التوزيع", "الميناء", "السوق المركزي"][index],
      note: "تاجر في البيانات التجريبية",
    }).id);
    const make = (productId, quantity, unitPrice) => ({ productId, quantity: String(quantity), unitPrice: String(unitPrice) });
    const sell = (lotId, quantity, unitPrice) => ({ lotId, quantity: String(quantity), unitPrice: String(unitPrice) });
    const stamp = (start) => {
      for (let index = start; index < state.entries.length; index++) {
        const record = state.entries[index];
        const seq = state.entries.slice(0, index).filter((item) => item.date === record.date).length;
        const minutes = 5 * 60 + seq * 26;
        record.at = `${record.date}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00.000Z`;
      }
    };

    for (let i = 0; i < 6; i++) {
      const day = A.openDay(state, { date: A.shiftDate(today, i - 6), opening: "45000" });
      const start = state.entries.length;
      const purchase = A.purchase(state, {
        traderId: people[i % 3], mode: i % 2 ? "credit" : "partial", paid: "2200",
        items: [make("tilapia", 65 + i * 4, 62 + i), make(i % 2 ? "mullet" : "sardine", 35, 75 + i)],
      });
      A.sale(state, {
        traderId: people[(i + 3) % 6], mode: i % 3 === 1 ? "credit" : "cash",
        items: [sell(purchase.data.items[0].lotId, 53 + i * 4, 88 + i * 2),
          sell(purchase.data.items[1].lotId, 27 + i, 97 + i * 2)],
      });
      A.expense(state, {
        category: i % 2 ? "عمالة وتحميل" : "نقل وعربيات", description: "تجهيز وشحن طلبات اليوم",
        amount: String(280 + i * 35), mode: "cash",
      });
      stamp(start);
      A.closeDay(state, { counted: String(A.cashBalance(state) / 100) });
      day.closing.at = `${day.date}T15:00:00.000Z`;
    }

    A.openDay(state, { date: today });
    const start = state.entries.length;
    const shipment = A.purchase(state, {
      traderId: people[0], mode: "partial", paid: "4700",
      items: [make("tilapia", 155, 64), make("shrimp", 56, 157)],
      note: "بضاعة سوق الجملة صباحًا",
    });
    const second = A.purchase(state, {
      traderId: people[1], mode: "credit", items: [make("mullet", 90, 96), make("sea-bass", 30, 145)],
    });
    const consignment = A.receiveConsignment(state, {
      traderId: people[2], items: [make("mullet", 100), make("sardine", 45)], note: "بضاعة للبيع لحساب صاحب العهدة",
    });
    const [tilapia, shrimp] = shipment.data.items.map((item) => item.lotId);
    const [mullet] = second.data.items.map((item) => item.lotId);
    A.sale(state, { traderId: people[3], mode: "cash", items: [sell(tilapia, 30, 92), sell(shrimp, 16, 206)] });
    A.sale(state, { traderId: people[0], mode: "credit", items: [sell(tilapia, 42, 91), sell(mullet, 19, 132)] });
    const partial = A.sale(state, {
      traderId: people[4], mode: "partial", paid: "2600",
      items: [sell(tilapia, 29, 90), sell(shrimp, 14, 210)],
    });
    A.sale(state, {
      traderId: people[3], mode: "credit", ownership: "consigned",
      items: [sell(consignment.data.items[0].lotId, 40, 130)],
    });
    A.payOwner(state, { batchId: consignment.id, amount: "1600", note: "دفعة من مستحقات العهدة" });
    A.payment(state, {
      type: "collection", traderId: people[4], amount: "1250",
      allocations: [{ targetId: partial.id, amount: "950" }], note: "٣٠٠ جنيه تُترك كتَحصيل مقدم",
    });
    A.expense(state, { category: "ثلج", description: "ثلج لتجهيز الطلبيات", amount: "420", mode: "cash" });
    A.expense(state, { category: "عمالة وتحميل", description: "تحميل وردية المساء", amount: "600", mode: "credit" });
    stamp(start);
    return state;
  };
})();
