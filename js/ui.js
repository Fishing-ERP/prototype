(function () {
  "use strict";

  const ERP = globalThis.FishingERP;
  const A = ERP.accounting;
  const glyphs = {
    fish: '<path d="M6.5 12c2.2-3.9 5.4-6.2 9.1-6.2 2.7 0 4.6 2.2 5.4 6.2-.8 4-2.7 6.2-5.4 6.2-3.7 0-6.9-2.3-9.1-6.2Zm0 0L3 8.3v7.4l3.5-3.7ZM16.5 11.2h.1"/><path d="M10 8 8.7 5.1l5.8.7"/>',
    dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    users: '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
    cart: '<path d="M2 3h3l3 13h11l3-9H6m3 4h11"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
    bag: '<path d="M5 7h14l2 14H3L5 7Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>',
    percent: '<path d="m5 19 14-14"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
    box: '<path d="m12 3 9 5v8l-9 5-9-5V8l9-5Zm0 18v-9m-9-4 9 4 9-4M7.5 5.5l9 5"/>',
    receipt: '<path d="M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2V3Zm3 6h8m-8 4h8m-8 4h4"/>',
    accounts: '<path d="M7 4v16M3 8l4-4 4 4m6-4v16m-4-4 4 4 4-4"/>',
    wallet: '<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v9H6a3 3 0 0 1-3-3V7m17 5h-4a2 2 0 0 0 0 4h4"/><path d="M16 14h.1"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"/>',
    chart: '<path d="M4 4v16h16M8 16v-3m4 3V8m4 8v-5m4 5V5"/>',
    search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M19 12H5m7-7-7 7 7 7"/>',
    right: '<path d="M5 12h14m-7-7 7 7-7 7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    up: '<path d="m5 16 6-6 4 4 4-7m-5 0h5v5"/>',
    incoming: '<path d="M5 19 19 5M5 9v10h10"/>',
    outgoing: '<path d="M5 19 19 5M9 5h10v10"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.1"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    dots: '<path d="M5 12h.01m7 0h.01m7 0h.01" stroke-width="3"/>',
    print: '<path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6z"/>',
    filter: '<path d="M4 6h16M7 12h10m-7 6h4"/>',
    reset: '<path d="M3 10a9 9 0 1 1 2 8m-2-8V4m0 6h6"/>',
    pencil: '<path d="m4 16 12-12 4 4L8 20H4v-4Zm10-10 4 4"/>',
  };

  const sections = [
    ["نظرة عامة", [["dashboard", "لوحة التحكم", "dashboard"]]],
    ["العمليات", [
      ["traders", "التجار", "users"], ["sales", "المبيعات", "bag"], ["purchases", "المشتريات", "cart"],
      ["commissions", "العمولات", "percent"], ["products", "التصنيفات", "fish"], ["inventory", "المخزون", "box"],
    ]],
    ["المالية", [
      ["expenses", "المصروفات", "receipt"], ["accounts", "الحسابات", "accounts"],
      ["reports", "التقارير", "chart"],
    ]],
    ["الدرج النقدي", [["treasury", "الدرج", "wallet"], ["closing", "إقفال الدرج", "calendar"]]],
  ];
  const pages = Object.fromEntries(sections.flatMap(([, rows]) => rows.map(([id, title, glyph]) => [id, { title, glyph }])));
  const statusText = { paid: "مسددة", partial: "مسددة جزئيًا", unpaid: "غير مسددة" };
  const methodText = { cash: "نقدي", credit: "آجل", partial: "جزئي" };
  const decimal = new Intl.NumberFormat("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const compact = new Intl.NumberFormat("en-EG", { maximumFractionDigits: 3 });
  const dateFormatter = new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const longDateFormatter = new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const weekdayFormatter = new Intl.DateTimeFormat("ar-EG", { weekday: "short", day: "numeric", timeZone: "UTC" });
  const timeFormatter = new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit", timeZone: A.policy.timeZone });
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const icon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name] || glyphs.info}</svg>`;
  const cash = (amount) => `<span class="amount"><bdi>${decimal.format((amount || 0) / 100)}</bdi> <small>ج.م</small></span>`;
  const kg = (grams) => `<span class="amount"><bdi>${compact.format(grams / 1000)}</bdi> <small>كجم</small></span>`;
  const percent = (basisPoints) => `<bdi>${compact.format(basisPoints / 100)}%</bdi>`;
  const moneyInput = (amount) => (amount / 100).toFixed(2);
  const weightInput = (grams) => String(grams / 1000);
  const date = (value, mode = "date") => {
    const fmt = { date: dateFormatter, long: longDateFormatter, short: weekdayFormatter }[mode];
    return value && A.validDate(value) ? fmt.format(new Date(`${value}T12:00:00Z`)) : "—";
  };
  const time = (value) => Number.isFinite(Date.parse(value)) ? timeFormatter.format(new Date(value)) : "—";
  const name = (state, id) => escape(A.trader(state, id)?.name || "—");
  const fish = (state, id) => escape(A.product(state, id)?.name || "—");
  const ref = (record) => `<bdi class="ref">${escape(record.ref)}</bdi>`;
  const pill = (label, tone = "neutral") => `<span class="pill ${tone}"><span class="pill-dot"></span>${escape(label)}</span>`;
  const status = (key) => pill(statusText[key], { paid: "green", partial: "amber", unpaid: "red" }[key]);
  const ownership = (value) => pill(value === "owned" ? "مملوك" : "عهدة عمولة", value === "owned" ? "blue" : "amber");
  const dayStatus = (day) => !day || day.closing ? pill("الدرج مغلق", "amber") : pill("الدرج مفتوح", "green");

  function button(label, { command, id, glyph, kind = "secondary", href, disabled, aria } = {}) {
    const content = `${glyph ? icon(glyph, 17) : ""}${label ? `<span>${escape(label)}</span>` : ""}`;
    const css = `button button-${kind}${label ? "" : " icon-button"}`;
    if (href) return `<a class="${css}" href="${escape(href)}">${content}</a>`;
    return `<button type="button" class="${css}"${command ? ` data-command="${escape(command)}"` : ""}${id ? ` data-id="${escape(id)}"` : ""}${disabled ? " disabled" : ""}${aria ? ` aria-label="${escape(aria)}"` : ""}>${content}</button>`;
  }

  function heading(title, description, actions = "", eyebrow = "") {
    return `<div class="page-heading"><div>${eyebrow ? `<div class="eyebrow">${eyebrow}</div>` : ""}<h1>${escape(title)}</h1>
      ${description ? `<p>${escape(description)}</p>` : ""}</div>${actions ? `<div class="heading-actions">${actions}</div>` : ""}</div>`;
  }

  function panel(title, body, { subtitle = "", action = "", className = "" } = {}) {
    return `<section class="panel ${className}"><div class="panel-heading"><div><h2>${escape(title)}</h2>
      ${subtitle ? `<p>${escape(subtitle)}</p>` : ""}</div>${action}</div>${body}</section>`;
  }

  function metric(title, value, glyph, note = "", tone = "teal") {
    return `<article class="metric"><div class="metric-top"><span class="metric-icon ${tone}">${icon(glyph, 19)}</span><span>${escape(title)}</span></div>
      <div class="metric-value">${value}</div>${note ? `<div class="metric-note">${escape(note)}</div>` : ""}</article>`;
  }

  function table(headers, rows, empty, className = "") {
    if (!rows.length) return empty;
    return `<div class="table-scroll" tabindex="0" role="region" aria-label="جدول البيانات"><table class="${className}"><thead><tr>${headers.map((title) => `<th scope="col">${escape(title)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  }

  function empty(title, description, action = "", glyph = "box") {
    return `<div class="empty"><span class="metric-icon teal">${icon(glyph, 22)}</span><strong>${escape(title)}</strong><p>${escape(description)}</p>${action}</div>`;
  }

  function options(values, selected) {
    return values.map(([id, label]) => `<option value="${escape(id)}"${id === selected ? " selected" : ""}>${escape(label)}</option>`).join("");
  }

  function searchFilter(placeholder, filters, choices = []) {
    return `<form class="filters" data-filter><label class="search-field">${icon("search", 17)}<input name="q" type="search" aria-label="${escape(placeholder)}" placeholder="${escape(placeholder)}" value="${escape(filters.q || "")}"></label>
      ${choices.map(([label, name, values]) => `<label class="filter-select"><span class="sr-only">${escape(label)}</span><select name="${name}">${options(values, filters[name] || "")}</select></label>`).join("")}
      <button class="button button-secondary" type="submit">${icon("filter", 16)} تصفية</button></form>`;
  }

  function matches(query, ...values) {
    const clean = (value) => String(value ?? "").trim().toLowerCase()
      .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/[\u064b-\u065f\u0670]/g, "");
    return !query || values.some((value) => clean(value).includes(clean(query)));
  }

  function operationHref(record) {
    const routes = { sale: "sales", purchase: "purchases", consignment: "commissions", expense: "expenses" };
    return routes[record.type] ? `#${routes[record.type]}/${record.id}` : `#activity/${record.id}`;
  }

  function operationCell(record) {
    const symbols = { sale: "bag", purchase: "cart", consignment: "percent", expense: "receipt",
      collection: "incoming", payment: "outgoing", "owner-payment": "outgoing", "expense-payment": "outgoing", close: "calendar" };
    return `<div class="operation-cell"><span class="operation-icon">${icon(symbols[record.type] || "accounts", 16)}</span>
      <div><a class="text-link" href="${operationHref(record)}">${escape(A.types[record.type][1])}</a><small>${ref(record)}</small></div></div>`;
  }

  function recordAmount(record) {
    return record.data.total ?? record.data.amount ?? null;
  }

  function traderLink(state, id) {
    return id ? `<a class="text-link" href="#traders/${escape(id)}">${name(state, id)}</a>` : "—";
  }

  function navMarkup(active) {
    const menu = sections.map(([label, list]) => `<div class="nav-group"><p>${label}</p>${list.map(([id, title, glyph]) =>
      `<a href="#${id}" class="nav-link${active === id ? " active" : ""}"${active === id ? ' aria-current="page"' : ""}>
      ${icon(glyph, 19)}<span>${title}</span></a>`).join("")}</div>`).join("");
    return `<a href="#dashboard" class="brand"><span class="brand-icon">${icon("fish", 27)}</span><span><strong>تجارة الأسماك</strong><small>إدارة العمليات والحسابات</small></span></a>
      <nav class="nav-list" aria-label="أقسام النظام">${menu}</nav>
      <div class="nav-footer"><button class="demo-button" type="button" data-command="demo">${icon("info", 17)}<span>البيانات المحلية</span></button></div>`;
  }

  function topbar(page) {
    return `<div class="topbar-location">${button("", { command: "menu", glyph: "menu", kind: "bare", aria: "فتح القائمة الرئيسية" })}
      <span class="workspace-label">مساحة العمل</span><span class="breadcrumb-divider">/</span><strong>${escape(page.title)}</strong></div>
      <div class="topbar-tools"><button class="topbar-search" type="button" data-command="search" aria-label="بحث عن تاجر أو فاتورة">${icon("search", 18)}<span>بحث عن تاجر أو فاتورة</span></button>
      <button class="demo-badge" type="button" data-command="demo"><span></span>نسخة تجريبية</button></div>`;
  }

  ERP.ui = { pages, escape, icon, cash, kg, percent, moneyInput, weightInput, date, time, name, fish, ref,
    pill, status, ownership, dayStatus, button, heading, panel, metric, table, empty, options, searchFilter,
    matches, operationHref, operationCell, recordAmount, traderLink, navMarkup, topbar, methodText };
})();
