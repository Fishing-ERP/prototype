(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const U = ERP.ui;
  const store = ERP.storage;
  const sidebar = document.getElementById("sidebar");
  const topbar = document.getElementById("topbar");
  const main = document.getElementById("main-content");
  const dialog = document.getElementById("command-dialog");
  const navigation = document.getElementById("navigation-dialog");
  const toast = document.getElementById("announcement");
  const filters = new Map();
  const views = {
    dashboard: ERP.overview.dashboard, traders: ERP.tradeViews.traders, sales: ERP.tradeViews.trade,
    purchases: ERP.tradeViews.trade, commissions: ERP.tradeViews.commissions, inventory: ERP.tradeViews.inventory,
    products: ERP.tradeViews.products,
    ...ERP.financeViews,
  };
  const drawerCommands = new Set(["treasury", "close-day", "open-day"]);
  let snapshot;
  let loadError;
  let toastTimer;

  function load() {
    try {
      snapshot = store.load();
      loadError = null;
    } catch (error) {
      snapshot = null;
      loadError = error;
    }
  }

  function route() {
    const [page, id] = location.hash.slice(1).split("/");
    return Object.hasOwn(views, page) ? { page, id } : { page: "dashboard", id: undefined };
  }

  function render() {
    const current = route();
    const info = U.pages[current.page] || { title: "تفاصيل العملية" };
    document.title = `${info.title} | تجارة الأسماك`;
    sidebar.innerHTML = U.navMarkup(current.page);
    topbar.innerHTML = U.topbar(info);
    if (!snapshot) {
      main.innerHTML = U.heading("تعذّر تحميل البيانات المحلية") + U.panel("النسخة التجريبية",
        U.empty("البيانات غير متاحة", "حدّث الصفحة إذا كان المتصفح يمنع التخزين. للبدء من مساحة فارغة، استخدم زر مسح البيانات.",
          U.button("مسح البيانات المحلية", { command: "reset", glyph: "reset" }), "info"));
      return;
    }
    const state = snapshot.state;
    const day = A.currentDay(state);
    try {
      main.innerHTML = views[current.page]({
        ...current, state, filters: filters.get(current.page) || {}, day,
      });
    } catch (error) {
      console.error("Unable to render demo data", error);
      main.innerHTML = U.heading("تعذّر عرض البيانات") + U.panel("النسخة التجريبية", U.empty(
        "تعذّر فتح هذه الصفحة", "ارجع إلى لوحة التحكم وأعد المحاولة.",
        U.button("لوحة التحكم", { href: "#dashboard" }), "info"));
    }
  }

  function announce(text, error = false) {
    clearTimeout(toastTimer);
    toast.classList.toggle("toast-error", error);
    toast.innerHTML = `${U.icon(error ? "info" : "check", 17)}<span>${U.escape(text)}</span>`;
    toast.classList.add("visible");
    toastTimer = setTimeout(() => toast.classList.remove("visible"), 4600);
  }

  function go(href) {
    if (href && location.hash !== href) location.hash = href;
    else render();
  }

  function saveProduct(name) {
    const next = structuredClone(snapshot.state);
    const product = A.addProduct(next, { name });
    snapshot = store.save(next, snapshot.raw);
    render();
    return { product, state: snapshot.state };
  }

  function openCommand(cmd, id) {
    const state = snapshot?.state;
    const day = state ? A.currentDay(state) : null;
    if (!state && !["demo", "reset"].includes(cmd)) {
      announce(loadError?.message?.includes("إصدار") ? loadError.message : "تحقق من التخزين المحلي أولًا.", true);
      return;
    }
    if (drawerCommands.has(cmd)) {
      const drawerOpen = day && !day.closing;
      if (cmd === "open-day" ? drawerOpen : !drawerOpen) {
        announce(drawerOpen ? "الدرج مفتوح بالفعل." : "افتح الدرج لتسجيل الحركة.", true);
        return;
      }
    }
    let definition;
    try {
      definition = ERP.forms.get(state, cmd, id);
    } catch (error) {
      announce(error.message, true);
      return;
    }
    if (!definition) return;
    if (navigation.open) navigation.close();
    dialog.innerHTML = definition.html;
    const form = dialog.querySelector("form");
    dialog.classList.toggle("dialog-expanded", !!dialog.querySelector(".dialog-wide"));
    if (!dialog.open) dialog.showModal();
    if (form) {
      definition.bind?.(form, { saveProduct });
      form.addEventListener("submit", (event) => submitCommand(event, definition));
      const first = form.querySelector('input:not([disabled]), select:not([disabled]), textarea') ||
        form.querySelector('[data-command="dismiss"]');
      first?.focus();
    } else {
      definition.bindSearch?.(dialog);
      dialog.querySelector("input")?.focus();
    }
  }

  function submitCommand(event, definition) {
    event.preventDefault();
    const form = event.currentTarget;
    const error = form.querySelector("[data-error]");
    error.hidden = true;
    try {
      const next = snapshot ? structuredClone(snapshot.state) : null;
      const result = definition.run(next, form);
      if (result.reset) {
        snapshot = store.reset();
        loadError = null;
        filters.clear();
      } else {
        snapshot = store.save(next, snapshot.raw);
        if (["#dashboard", "#treasury", "#products"].includes(result.href)) filters.delete(result.href.slice(1));
      }
      dialog.close();
      go(result.reset ? "#dashboard" : result.href);
      announce(result.reset ? "تم مسح البيانات المحلية." : result.message);
    } catch (failure) {
      error.textContent = failure instanceof DOMException && ["QuotaExceededError", "SecurityError"].includes(failure.name)
        ? "تعذّر حفظ البيانات محليًا. تأكد أن التخزين متاح في إعدادات المتصفح."
        : failure.message || "تعذّر حفظ العملية.";
      error.hidden = false;
      error.scrollIntoView({ block: "nearest" });
    }
  }

  document.addEventListener("click", (event) => {
    const clicked = event.target.closest("[data-command]");
    const href = event.target.closest('a[href^="#"]');
    if (href?.classList.contains("skip-link")) {
      event.preventDefault();
      main.focus();
      return;
    }
    if (href && dialog.contains(href)) dialog.close();
    if (href && navigation.contains(href)) navigation.close();
    if (!clicked || clicked.disabled) return;
    const { command, id } = clicked.dataset;
    if (command === "dismiss") {
      dialog.close();
    } else if (command === "menu") {
      navigation.innerHTML = `<button type="button" class="button icon-button mobile-close" aria-label="إغلاق القائمة" data-command="close-menu">${U.icon("x", 19)}</button>` + U.navMarkup(route().page);
      navigation.showModal();
    } else if (command === "close-menu") {
      navigation.close();
    } else if (command === "print") {
      window.print();
    } else if (command !== "add-line" && command !== "remove-line") {
      openCommand(command, id);
    }
  });

  main.addEventListener("submit", (event) => {
    if (!event.target.matches("[data-filter]")) return;
    event.preventDefault();
    const current = route();
    filters.set(current.page, Object.fromEntries(new FormData(event.target)));
    render();
    main.querySelector("[data-filter] button[type='submit']")?.focus({ preventScroll: true });
  });

  window.addEventListener("hashchange", () => {
    if (dialog.open) dialog.close();
    if (navigation.open) navigation.close();
    render();
    window.scrollTo({ top: 0 });
    main.focus({ preventScroll: true });
  });

  window.addEventListener("storage", (event) => {
    if ((event.key === store.KEY || event.key === null) && snapshot && event.newValue !== snapshot.raw) {
      announce("تم تحديث البيانات في تبويب آخر. حدّث هذه الصفحة قبل تسجيل عملية جديدة.", true);
    }
  });

  load();
  render();
})();
