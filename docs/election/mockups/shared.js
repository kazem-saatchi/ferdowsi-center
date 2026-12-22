/* Shared bits for the election mockups: Tailwind theme (same tokens as
   tailwind.config.ts), sample data, the admin/owner shells, and the small
   switchers that let one file show several states. Not production code. */

window.tailwind = window.tailwind || {};
tailwind.config = {
  theme: {
    extend: {
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))" },
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        sidebar: { DEFAULT: "hsl(var(--sidebar-background))", border: "hsl(var(--sidebar-border))" },
      },
    },
  },
};

/* ---------- helpers ---------- */

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
/** Latin digits to Persian, and . to the Persian decimal mark. */
function fa(value) {
  return String(value).replace(/\d/g, (d) => FA_DIGITS[d]).replace(/(\d|[۰-۹])\.(?=[۰-۹])/g, "$1٫");
}
function faList(items) { return items.map(fa).join("، "); }

/* ---------- sample data (invented people, not from the database) ---------- */

const RACES = [
  { id: "board", title: "هیئت مدیره", seats: 5, alternates: 2, maxChoices: 5 },
  { id: "inspector", title: "بازرس", seats: 1, alternates: 1, maxChoices: 1 },
];

const CANDIDATES = [
  { id: "b1", race: "board", name: "ابراهیم اسدی", plaques: ["042"], color: "#0ea5e9",
    bio: "۱۸ سال فروشنده‌ی پوشاک در طبقه‌ی همکف.\nعضو هیئت مدیره‌ی دوره‌ی ۱۴۰۲–۱۴۰۴.",
    statement: "تعمیر اساسی آسانسورهای ضلع شمالی.\nانتشار ماهانه‌ی صورت‌حساب شارژ در پنل مالکان." },
  { id: "b2", race: "board", name: "بهزاد امینی", plaques: ["225"], color: "#8b5cf6",
    rep: { ownerName: "رضا امینی", plaque: "225" },
    bio: "مهندس عمران، ۱۲ سال مدیر پروژه‌ی ساختمان‌های تجاری.",
    statement: "بازبینی قرارداد نگهبانی و نظافت.\nبرنامه‌ی پنج‌ساله برای نوسازی تأسیسات." },
  { id: "b3", race: "board", name: "پریسا توکلی", plaques: ["311"], color: "#ec4899",
    bio: "حسابدار رسمی؛ دفتر مشاوره‌ی مالیاتی در طبقه‌ی سوم.",
    statement: "حسابرسی سالانه‌ی مستقل.\nکاهش بدهی معوق شارژ با تقسیط." },
  { id: "b4", race: "board", name: "مهدی رستگار", plaques: ["104", "105"], color: "#f59e0b",
    bio: "مالک دو واحد کیف و کفش از سال ۱۳۸۸.",
    statement: "بهبود پارکینگ و ورودی ضلع غربی.\nجلسه‌ی ماهانه‌ی باز با مالکان." },
  { id: "b5", race: "board", name: "کامران شفیعی", plaques: ["130"], color: "#64748b", withdrawn: true,
    bio: "فروشنده‌ی لوازم خانگی.", statement: "تبلیغات مشترک برای جذب مشتری." },
  { id: "b6", race: "board", name: "سعید طاهرخانی", plaques: ["017"], color: "#10b981",
    bio: "۲۵ سال سابقه در بازار؛ از نخستین مالکان مجتمع.",
    statement: "پیگیری سند مشاعات.\nامنیت شبانه و دوربین‌های جدید." },
  { id: "b7", race: "board", name: "ناصر قربانی", plaques: ["119"], color: "#ef4444",
    bio: "تعمیرکار موبایل و لپ‌تاپ.", statement: "اینترنت مشترک برای واحدها.\nتعمیر سیستم سرمایش طبقه‌ی اول." },
  { id: "b8", race: "board", name: "فرزانه کاویانی", plaques: ["212"], color: "#14b8a6",
    rep: { ownerName: "حسین کاویانی", plaque: "212" },
    bio: "کارشناس ارشد مدیریت بازرگانی؛ اداره‌ی فروشگاه خانوادگی از ۱۳۹۵.",
    statement: "سامانه‌ی پیگیری درخواست‌های تعمیرات.\nشفافیت در قراردادهای اجاره‌ی مشاعات." },
  { id: "b9", race: "board", name: "علیرضا نیک‌پور", plaques: ["308"], color: "#6366f1",
    bio: "وکیل پایه‌یک دادگستری؛ دفتر وکالت در طبقه‌ی سوم.",
    statement: "بازنویسی آیین‌نامه‌ی داخلی مجتمع.\nپیگیری حقوقی بدهی‌های قدیمی." },
  { id: "i1", race: "inspector", name: "یوسف بهرامی", plaques: ["088"], color: "#0891b2",
    rep: { ownerName: "منیژه بهرامی", plaque: "088" },
    bio: "بازنشسته‌ی سازمان حسابرسی.", statement: "گزارش فصلی بازرس برای همه‌ی مالکان." },
  { id: "i2", race: "inspector", name: "پرویز جهانگیری", plaques: ["209"], color: "#a855f7",
    bio: "بازرس دوره‌ی قبل.", statement: "ادامه‌ی بررسی قراردادهای پیمانکاران." },
  { id: "i3", race: "inspector", name: "مریم فلاحی", plaques: ["315"], color: "#e11d48",
    bio: "حسابدار؛ دفتر خدمات مالی در طبقه‌ی سوم.", statement: "بررسی ماهانه‌ی حساب بانکی مجتمع و گزارش آن." },
];

/** Board results: total weight per candidate (closed state). */
const RESULTS = {
  board: [["b4", 98], ["b1", 91], ["b3", 84], ["b8", 77], ["b9", 70], ["b2", 55], ["b6", 41], ["b7", 41]],
  inspector: [["i3", 72], ["i2", 48], ["i1", 13]],
};

/* Inspectors of the sample election (ELEC-02, ELEC-14). key = when they made their key. */
const INSPECTORS = [
  { name: "مهناز کریمی", role: "مالک واحد ۲۴۱", phone: "0912 455 8120", key: "۱۳ دی ۱۴۰۵، ۱۸:۲۲", added: "۱۲ دی، سمیرا احمدی", color: "#7c3aed" },
  { name: "داوود فرهمند", role: "مالک واحد ۳۰۷", phone: "0935 612 4471", key: "۱۴ دی ۱۴۰۵، ۰۹:۵۱", added: "۱۲ دی، سمیرا احمدی", color: "#0d9488" },
];

/** A stand-in QR: a fixed pseudo-random 25x25 pattern with the three corner squares. */
function qrHtml(seed = 7, px = 3) {
  let cells = "";
  const corners = [[0, 0], [18, 0], [0, 18]];
  const inFinder = (x, y) => corners.some(([a, b]) => x >= a && x < a + 8 && y >= b && y < b + 8);
  const finder = (x, y) => corners.some(([a, b]) => x >= a && x < a + 7 && y >= b && y < b + 7 &&
    (x === a || x === a + 6 || y === b || y === b + 6 || (x >= a + 2 && x <= a + 4 && y >= b + 2 && y <= b + 4)));
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    seed = (seed * 9301 + 49297) % 233280;
    const on = inFinder(x, y) ? finder(x, y) : seed / 233280 > 0.5;
    cells += `<span style="background:${on ? "#111" : "#fff"}"></span>`;
  }
  return `<div style="display:grid;grid-template-columns:repeat(25,${px}px);grid-auto-rows:${px}px">${cells}</div>`;
}

const ELECTION = {
  title: "انتخابات هیئت مدیره و بازرس ـ دوره‌ی ۱۴۰۶–۱۴۰۷",
  opensAt: "۱۵ دی ۱۴۰۵، ساعت ۸:۰۰",
  closesAt: "۲۲ دی ۱۴۰۵، ساعت ۲۰:۰۰",
  voters: 148, units: 172, weight: 172, quorumPercent: 50,
};

/* ---------- candidate card (the one voters see; ELEC-03) ---------- */

function initials(name) {
  const parts = name.split(" ");
  return parts[0][0] + "." + parts[parts.length - 1][0];
}
function avatar(c, size = 48) {
  return `<span class="avatar" style="width:${size}px;height:${size}px;background:${c.color};font-size:${size / 2.8}px">${initials(c.name)}</span>`;
}
function plaqueText(c) { return "واحد " + faList(c.plaques); }

/** mode: "ballot" (selectable), "view" (read-only). */
function candCard(c, mode = "view") {
  const rep = c.rep
    ? `<span class="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">نماینده‌ی مالک واحد ${fa(c.rep.plaque)}</span>`
    : `<span class="text-xs text-muted-foreground">${plaqueText(c)}</span>`;
  const withdrawn = c.withdrawn
    ? `<span class="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">انصراف داده</span>` : "";
  const more = `
    <div class="cand-more mt-3 hidden space-y-2 border-t pt-3 text-sm leading-7" data-more>
      ${c.rep ? `<p class="text-xs text-muted-foreground">مالک: ${c.rep.ownerName}، ${plaqueText(c)} · نامه‌ی نمایندگی ثبت شده</p>` : ""}
      <div><p class="text-xs font-semibold text-muted-foreground">سوابق</p><p class="whitespace-pre-line">${c.bio}</p></div>
      <div><p class="text-xs font-semibold text-muted-foreground">برنامه‌ها</p><p class="whitespace-pre-line">${c.statement}</p></div>
    </div>`;
  const check = mode === "ballot"
    ? `<span class="cand-check flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-muted-foreground/40 bg-background text-transparent"><i data-lucide="check" class="h-4 w-4"></i></span>`
    : "";
  const role = mode === "ballot" && !c.withdrawn ? `role="checkbox" aria-checked="false" tabindex="0"` : "";
  return `
  <div class="cand rounded-lg border bg-background p-3 transition ${c.withdrawn ? "opacity-60" : ""} ${mode === "ballot" && !c.withdrawn ? "cursor-pointer" : ""}" data-cand="${c.id}" ${role} ${c.withdrawn ? 'aria-disabled="true"' : ""}>
    <div class="flex items-center gap-3">
      ${check}
      ${avatar(c)}
      <div class="min-w-0 flex-1">
        <p class="font-semibold ${c.withdrawn ? "line-through" : ""}">${c.name}</p>
        <div class="mt-0.5 flex flex-wrap items-center gap-1">${rep}${withdrawn}</div>
      </div>
      <button type="button" class="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent" data-more-toggle>بیشتر</button>
    </div>
    ${more}
  </div>`;
}

/* "بیشتر" toggles anywhere on a page. */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-more-toggle]");
  if (!t) return;
  e.stopPropagation();
  const box = t.closest(".cand").querySelector("[data-more]");
  const open = box.classList.toggle("hidden") === false;
  t.textContent = open ? "بستن" : "بیشتر";
}, true);

/* ---------- state switchers, tabs and dialogs ---------- */

/** Show state `name` in group `group`: [data-states=group] > [data-state]. */
function showState(group, name) {
  document.querySelectorAll(`[data-states="${group}"]`).forEach((root) => {
    root.querySelectorAll(":scope [data-state]").forEach((el) => {
      if (el.closest("[data-states]") === root) el.hidden = el.dataset.state !== name;
    });
  });
  document.querySelectorAll(`[data-switch="${group}"]`).forEach((b) => {
    const on = b.dataset.to === name;
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  document.dispatchEvent(new CustomEvent("statechange", { detail: { group, name } }));
}

/** Election status on the detail page: blocks with data-when="DRAFT OPEN". */
function setStatus(status) {
  document.body.dataset.status = status;
  document.querySelectorAll("[data-when]").forEach((el) => {
    el.hidden = !el.dataset.when.split(" ").includes(status);
  });
  document.querySelectorAll("[data-status-to]").forEach((b) =>
    b.setAttribute("aria-selected", b.dataset.statusTo === status ? "true" : "false"));
  document.dispatchEvent(new CustomEvent("statuschange", { detail: status }));
}

document.addEventListener("click", (e) => {
  // One element may carry several of these (e.g. close a dialog and switch status).
  const sw = e.target.closest("[data-switch]");
  if (sw) showState(sw.dataset.switch, sw.dataset.to);
  const st = e.target.closest("[data-status-to]");
  if (st) setStatus(st.dataset.statusTo);
  const op = e.target.closest("[data-open]");
  if (op) document.getElementById(op.dataset.open).classList.remove("hidden");
  const cl = e.target.closest("[data-close]");
  if (cl) cl.closest(".overlay").classList.add("hidden");
  if (sw || st || op || cl) return;
  if (e.target.classList.contains("overlay")) e.target.classList.add("hidden");
});

/** First state of each group, or the one named in the URL hash
 *  (#voter=ballot&tab=results&status=CLOSED&dialog=dlg-open). */
function initStates() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const groups = new Set([...document.querySelectorAll("[data-states]")].map((el) => el.dataset.states));
  groups.forEach((g) => {
    const root = document.querySelector(`[data-states="${g}"]`);
    const first = root.querySelector("[data-state]");
    showState(g, hash.get(g) || root.dataset.default || first.dataset.state);
  });
  if (document.body.dataset.status) setStatus(hash.get("status") || document.body.dataset.status);
  if (hash.get("dialog")) document.getElementById(hash.get("dialog"))?.classList.remove("hidden");
}

/* ---------- shells ---------- */

const ADMIN_GROUPS = [
  ["users", "مدیریت اشخاص"], ["store", "مدیریت واحدها"], ["zap", "شارژها"], ["credit-card", "پرداختی‌ها"],
  ["chart-no-axes-column", "تراز مالی"], ["history", "تاریخچه"], ["file-text", "هزینه‌ها و درآمدها"],
  ["import", "بارگذاری اطلاعات"], ["banknote", "حساب بانکی"], ["rotate-ccw", "عملیات‌های قابل بازگشت"],
];

function sidebar(area, itemsHtml) {
  return `
  <aside class="sticky top-0 hidden h-screen w-64 shrink-0 p-2 md:block">
    <div class="flex h-full flex-col rounded-lg border border-sidebar-border bg-sidebar shadow-sm">
      <div class="flex items-center gap-2 p-3">
        <span class="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground"><i data-lucide="building-2" class="h-4 w-4"></i></span>
        <span class="grid leading-tight"><span class="font-semibold">مجتمع تجاری فردوسی</span><span class="text-xs text-muted-foreground">${area}</span></span>
      </div>
      <div class="border-t"></div>
      <nav class="no-scrollbar flex-1 overflow-y-auto p-2 text-sm">${itemsHtml}</nav>
      <div class="border-t p-3 text-xs text-muted-foreground flex items-center gap-2"><i data-lucide="circle-user" class="h-4 w-4"></i> کاربر نمونه</div>
    </div>
  </aside>`;
}
function navItem(icon, label, { active = false, chevron = false, sub = false } = {}) {
  return `<a href="#" onclick="return false" class="flex h-8 items-center gap-2 rounded-md px-2 ${sub ? "ps-4" : ""} ${active ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent"}">
    <i data-lucide="${icon}" class="h-4 w-4"></i><span class="flex-1">${label}</span>${chevron ? '<i data-lucide="chevron-down" class="h-4 w-4"></i>' : ""}</a>`;
}

function mountShell(kind, title, { inspector = false, active = "elections" } = {}) {
  const page = document.getElementById("page");
  // Re-mounting (e.g. switching the voter record between admin and inspector) replaces the old shell.
  const old = document.getElementById("shell");
  if (old) { old.parentNode.insertBefore(page, old); old.remove(); }
  let nav;
  if (kind === "admin") {
    nav = navItem("house", "داشبورد") + '<div class="my-1 border-t"></div>' +
      ADMIN_GROUPS.map(([i, l]) => navItem(i, l, { chevron: true })).join("") +
      '<div class="my-1 border-t"></div>' +
      `<div class="flex h-8 items-center gap-2 rounded-md px-2 text-muted-foreground"><i data-lucide="vote" class="h-4 w-4"></i><span class="flex-1">انتخابات</span><i data-lucide="chevron-up" class="h-4 w-4"></i></div>` +
      navItem("list", "لیست انتخابات", { active: true, sub: true }) +
      navItem("circle-plus", "انتخابات جدید", { sub: true });
  } else {
    nav = navItem("square-chart-gantt", "داشبورد") + navItem("house", "واحدهای من") +
      navItem("banknote", "گزارش بانکی مجتمع") + navItem("newspaper", "اخبار") +
      navItem("vote", "انتخابات", { active: active === "elections" }) +
      (inspector ? navItem("shield-check", "بازرسی", { active: active === "inspector" }) : "") + '<div class="my-1 border-t"></div>' +
      navItem("user", "اطلاعات کاربر") + navItem("shield-plus", "تغییر رمز عبور");
  }
  const wrap = document.createElement("div");
  wrap.id = "shell";
  wrap.className = "flex w-full";
  wrap.innerHTML = sidebar(kind === "admin" ? "پنل مدیریت" : "حساب شخصی", nav) + `
    <main class="relative m-2 min-w-0 flex-1 rounded-md border-2">
      <header class="sticky top-0 z-10 flex h-12 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur">
        <span class="flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent"><i data-lucide="panel-right" class="h-4 w-4"></i></span>
        <span class="h-5 border-s"></span>
        <p class="truncate font-semibold">${title}</p>
      </header>
      <div class="w-full px-1 py-4 md:px-2" id="page-slot"></div>
    </main>`;
  page.parentNode.insertBefore(wrap, page);
  wrap.querySelector("#page-slot").appendChild(page);
}

/** The yellow strip above every mockup: back to index, title, switchers. */
function mockBar(html) {
  return `<div class="mock-bar sticky top-0 z-40 flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
    <a href="index.html" class="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 hover:bg-amber-50"><i data-lucide="arrow-right" class="h-4 w-4"></i> فهرست ماکاپ‌ها</a>
    ${html}</div>`;
}

/** Pill buttons for a switcher group. pairs: [[value, label], ...] */
function switcher(group, label, pairs, attr = "data-switch") {
  const btns = pairs.map(([v, l]) => attr === "data-switch"
    ? `<button type="button" data-switch="${group}" data-to="${v}" class="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-xs aria-selected:border-amber-600 aria-selected:bg-amber-500 aria-selected:text-white">${l}</button>`
    : `<button type="button" data-status-to="${v}" class="rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-xs aria-selected:border-amber-600 aria-selected:bg-amber-500 aria-selected:text-white">${l}</button>`).join("");
  return `<span class="flex flex-wrap items-center gap-1"><span class="text-xs font-semibold text-amber-900">${label}:</span>${btns}</span>`;
}

function ready(fn) {
  document.addEventListener("DOMContentLoaded", () => {
    fn();
    initStates();
    lucide.createIcons();
  });
}

/* ---------- ballot (ELEC-07; reused by the office dialog, ELEC-08) ---------- */

const ballot = { picks: {}, blank: {} };
RACES.forEach((r) => { ballot.picks[r.id] = new Set(); ballot.blank[r.id] = false; });

function ballotHtml() {
  return RACES.map((r) => `
  <section class="space-y-2" data-race="${r.id}">
    <div class="flex items-end justify-between gap-2">
      <div>
        <h2 class="font-semibold">${r.title}</h2>
        <p class="text-xs text-muted-foreground">حداکثر ${fa(r.maxChoices)} نفر را انتخاب کنید${r.maxChoices > 1 ? "؛ کمتر هم می‌شود" : ""}.</p>
      </div>
      <span class="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold" data-counter></span>
    </div>
    <p class="hidden rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900" data-maxhint>به حداکثر رسیدید. برای انتخاب نفر دیگر، یکی را بردارید.</p>
    <div class="space-y-2">${CANDIDATES.filter((c) => c.race === r.id).map((c) => candCard(c, "ballot")).join("")}</div>
    <div class="cand flex cursor-pointer items-center gap-3 rounded-lg border border-dashed bg-background p-3" role="checkbox" aria-checked="false" tabindex="0" data-blank>
      <span class="cand-check flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 border-muted-foreground/40 bg-background text-transparent"><i data-lucide="check" class="h-4 w-4"></i></span>
      <span><span class="block font-medium">رأی سفید در این بخش</span><span class="block text-xs text-muted-foreground">به هیچ نامزدی رأی نمی‌دهم؛ مشارکتم شمرده می‌شود.</span></span>
    </div>
  </section>`).join("");
}

function refreshBallot(root) {
  RACES.forEach((r) => {
    const sec = root.querySelector(`[data-race="${r.id}"]`);
    if (!sec) return;
    const picks = ballot.picks[r.id], blank = ballot.blank[r.id], full = picks.size >= r.maxChoices;
    sec.querySelectorAll("[data-cand]").forEach((el) => {
      const c = CANDIDATES.find((x) => x.id === el.dataset.cand);
      if (c.withdrawn) return;
      const on = picks.has(c.id);
      el.setAttribute("aria-checked", on);
      el.setAttribute("aria-disabled", (!on && (full || blank)) ? "true" : "false");
    });
    sec.querySelector("[data-blank]").setAttribute("aria-checked", blank);
    sec.querySelector("[data-counter]").textContent = blank ? "سفید" : `${fa(picks.size)} از ${fa(r.maxChoices)}`;
    sec.querySelector("[data-counter]").className = "rounded-full px-2.5 py-0.5 text-xs font-semibold " +
      (blank ? "bg-muted" : picks.size ? "bg-primary text-primary-foreground" : "bg-muted");
    sec.querySelector("[data-maxhint]").classList.toggle("hidden", !(full && r.maxChoices > 1));
  });
  root.querySelectorAll(".cand[aria-checked]").forEach((el) => {
    const box = el.querySelector(".cand-check");
    if (!box) return;
    const on = el.getAttribute("aria-checked") === "true";
    box.className = "cand-check flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 " +
      (on ? "border-primary bg-primary text-white" : "border-muted-foreground/40 bg-background text-transparent");
  });
}

function wireBallot(root, onChange = () => {}) {
  root.addEventListener("click", (e) => {
    if (e.target.closest("[data-more-toggle]")) return;
    const el = e.target.closest(".cand[role=checkbox]");
    if (!el || el.getAttribute("aria-disabled") === "true") return;
    const race = el.closest("[data-race]").dataset.race;
    if (el.hasAttribute("data-blank")) {
      ballot.blank[race] = !ballot.blank[race];
      if (ballot.blank[race]) ballot.picks[race].clear();
    } else {
      const id = el.dataset.cand, picks = ballot.picks[race];
      picks.has(id) ? picks.delete(id) : picks.add(id);
    }
    refreshBallot(root);
    onChange();
  });
  refreshBallot(root);
}

/** A race with no pick and no blank is not finished. */
function ballotMissing() {
  return RACES.filter((r) => !ballot.blank[r.id] && ballot.picks[r.id].size === 0);
}

function ballotSummaryHtml() {
  return RACES.map((r) => {
    const picks = [...ballot.picks[r.id]].map((id) => CANDIDATES.find((c) => c.id === id));
    const body = ballot.blank[r.id] ? `<p class="text-sm text-muted-foreground">رأی سفید</p>` :
      picks.map((c) => `<div class="flex items-center gap-2 py-1">${avatar(c, 28)}<span class="text-sm font-medium">${c.name}</span></div>`).join("");
    return `<div class="rounded-lg border p-3">
      <div class="mb-1 flex justify-between"><p class="font-semibold">${r.title}</p><span class="text-xs text-muted-foreground">${ballot.blank[r.id] ? "" : `${fa(picks.length)} از ${fa(r.maxChoices)} نفر`}</span></div>
      ${body}</div>`;
  }).join("");
}

/** Some sensible picks, so the confirm and office screens are not empty when opened directly. */
function presetBallot() {
  ["b1", "b3", "b8"].forEach((id) => ballot.picks.board.add(id));
  ballot.picks.inspector.add("i3");
}
