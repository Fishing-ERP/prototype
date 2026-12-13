(function () {
  'use strict';

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const KEY = 'fishing-mini-erp.workspace';

  function assert(test, message = 'البيانات المحلية غير صالحة.') {
    if (!test) throw new Error(message);
  }

  function indexed(list) {
    assert(Array.isArray(list));
    const ids = new Map();
    for (const record of list) {
      assert(record && typeof record.id === 'string' && !ids.has(record.id));
      ids.set(record.id, record);
    }
    return ids;
  }

  function validate(state) {
    assert(state?.version === A.VERSION, 'إصدار البيانات المحلية غير مدعوم.');
    const traders = indexed(state.traders);
    const products = indexed(state.products);
    const days = indexed(state.days);
    const entries = indexed(state.entries);
    for (const trader of traders.values()) {
      assert(
        /^trader-[1-9]\d*$/.test(trader.id) &&
          typeof trader.name === 'string' &&
          Number.isInteger(trader.rate) &&
          trader.rate >= 0 &&
          trader.rate <= 10_000
      );
    }
    for (const product of products.values())
      assert(typeof product.name === 'string');

    for (const [index, day] of state.days.entries()) {
      assert(
        A.validDate(day.date) &&
          day.id === `day-${day.date}` &&
          Number.isSafeInteger(day.opening) &&
          day.opening >= 0
      );
      const previous = state.days[index - 1];
      if (previous)
        assert(
          previous.closing &&
            previous.date < day.date &&
            previous.closing.counted === day.opening
        );
      if (day.closing) {
        const closing = day.closing;
        assert(
          [closing.expected, closing.counted, closing.variance].every(
            Number.isSafeInteger
          ) &&
            closing.counted >= 0 &&
            closing.counted - closing.expected === closing.variance
        );
        const adjustment = entries.get(closing.adjustmentId);
        assert(
          !closing.variance ||
            (adjustment?.type === 'close' &&
              adjustment.dayId === day.id &&
              A.cashEffect(adjustment) === closing.variance)
        );
      }
    }

    const stock = new Map();
    const allocations = new Map();
    const advances = new Map();
    const cash = new Map(state.days.map((day) => [day.id, day.opening]));
    for (const [index, record] of state.entries.entries()) {
      const day = days.get(record.dayId);
      const drawerEntry = A.drawerTypes.has(record.type);
      assert(
        record.id === `op-${index + 1}` &&
          A.validDate(record.date) &&
          (drawerEntry ? day?.date === record.date : record.dayId === null)
      );
      assert(
        Object.hasOwn(A.types, record.type) &&
          typeof record.ref === 'string' &&
          record.data &&
          Array.isArray(record.stock) &&
          Array.isArray(record.journal) &&
          (!record.traderId || traders.has(record.traderId))
      );
      assert(
        record.journal.every(
          (line) =>
            A.accounts.has(line.account) &&
            (line.account !== 'cash' || drawerEntry) &&
            Number.isSafeInteger(line.amount) &&
            (!line.traderId || traders.has(line.traderId))
        ) && A.sum(record.journal, (line) => line.amount) === 0
      );
      for (const move of record.stock) {
        assert(
          Number.isSafeInteger(move.grams) && Number.isSafeInteger(move.value)
        );
        if (move.origin) {
          assert(
            !stock.has(move.lotId) &&
              products.has(move.origin.productId) &&
              move.grams > 0 &&
              ['owned', 'consigned'].includes(move.origin.ownership)
          );
          if (move.origin.ownership === 'consigned') {
            assert(
              move.value === 0 &&
                record.type === 'consignment' &&
                move.origin.batchId === record.id &&
                traders.has(move.origin.ownerId)
            );
          }
          stock.set(move.lotId, { grams: 0, value: 0 });
        }
        const lot = stock.get(move.lotId);
        assert(lot);
        lot.grams += move.grams;
        lot.value += move.value;
        assert(
          Number.isSafeInteger(lot.grams) &&
            Number.isSafeInteger(lot.value) &&
            lot.grams >= 0 &&
            lot.value >= 0 &&
            (lot.grams > 0 || lot.value === 0)
        );
      }
      if (['purchase', 'sale', 'consignment'].includes(record.type)) {
        assert(
          Array.isArray(record.data.items) && record.data.items.length > 0
        );
        assert(
          record.data.items.every(
            (item) =>
              stock.has(item.lotId) &&
              products.has(item.productId) &&
              Number.isSafeInteger(item.grams) &&
              item.grams > 0
          )
        );
      }
      if (record.type === 'advance') {
        const source = entries.get(record.data.sourceId);
        assert(
          source &&
            ['collection', 'payment'].includes(source.type) &&
            source.traderId === record.traderId
        );
        const total = (advances.get(source.id) || 0) + record.data.amount;
        assert(
          Number.isSafeInteger(total) &&
            total <=
              source.data.amount -
                A.sum(source.data.allocations, (item) => item.amount)
        );
        advances.set(source.id, total);
      }
      for (const allocation of record.data.allocations || []) {
        const target = entries.get(allocation.targetId);
        assert(
          target &&
            ['sale', 'purchase', 'expense'].includes(target.type) &&
            target.traderId === record.traderId &&
            Number(target.id.slice(3)) <= index &&
            Number.isSafeInteger(allocation.amount) &&
            allocation.amount > 0
        );
        const allocated = (allocations.get(target.id) || 0) + allocation.amount;
        assert(
          allocated <= target.data.total && Number.isSafeInteger(allocated)
        );
        allocations.set(target.id, allocated);
      }
      if (day) {
        const balance = cash.get(day.id) + A.cashEffect(record);
        assert(Number.isSafeInteger(balance) && balance >= 0);
        cash.set(day.id, balance);
      }
    }
    for (const day of state.days)
      if (day.closing) assert(cash.get(day.id) === day.closing.counted);
    return state;
  }

  function encode(state) {
    return JSON.stringify(validate(state));
  }

  function load(storage = localStorage) {
    const raw = storage.getItem(KEY);
    if (raw === null) return reset(storage);
    return { state: validate(JSON.parse(raw)), raw };
  }

  function save(state, previous, storage = localStorage) {
    const raw = encode(state);
    assert(
      storage.getItem(KEY) === previous,
      'تغيرت البيانات في تبويب آخر. حدّث الصفحة ثم أعد المحاولة.'
    );
    storage.setItem(KEY, raw);
    return { state, raw };
  }

  function reset(storage = localStorage) {
    const state = A.create();
    const raw = encode(state);
    storage.setItem(KEY, raw);
    return { state, raw };
  }

  ERP.storage = { KEY, validate, load, save, reset };
})();
