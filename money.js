// 💰 কাকিবো: শুরুর টাকা + আয় − খরচ ± ধার = হাতে আছে। আজকের শেষটাই কালকের শুরু।
import {
  DAYS, addDays, all, bn, btn, clock, daily, dayTitle, dowOf, esc, isDate, monthTitle, run, say, sendFile, setPending, delS, sha, shiftMonth, short,
} from "./lib.js";

export const MENU = "💰 কাকিবো";
const K = { out: "➖ খরচ", in: "➕ আয়", loan: "🤝 ধার", today: "📒 আজকের টাকা", month: "📈 মাসের খরচ", edit: "✏️ টাকার ভুল ঠিক", exp: "📤 এক্সপোর্ট", fix: "🔧 হাতের টাকা মিলাও" };
export const KEYS = [[K.out, K.in], [K.loan, K.today], [K.month, K.edit], [K.exp, K.fix]];

// amount পয়সায় রাখা হয়, যাতে দশমিকের হিসাবে ভুল না হয়
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS money (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, type TEXT, amount INTEGER, note TEXT DEFAULT '', cat TEXT DEFAULT '')`,
  `CREATE INDEX IF NOT EXISTS money_date ON money (date)`,
];
const T = {
  income: { icon: "➕", label: "আয়", sign: 1 },
  expense: { icon: "➖", label: "খরচ", sign: -1 },
  lend: { icon: "📤", label: "ধার দিলাম", sign: -1, person: true },
  borrow: { icon: "📥", label: "ধার নিলাম", sign: 1, person: true },
  lendback: { icon: "↩️", label: "ধার ফেরত পেলাম", sign: 1, person: true },
  payback: { icon: "↪️", label: "ধার শোধ করলাম", sign: -1, person: true },
  open: { icon: "🌅", label: "শুরুর টাকা", sign: 1 }, // প্রথম দিনের টাকা
  adjust: { icon: "🔧", label: "মিলিয়ে ঠিক করা", sign: 1 }, // amount ঋণাত্মকও হতে পারে
};
const CAT = { need: "🍚 দরকারি", want: "🎮 শখ", learn: "📚 শেখা", sudden: "⚡ হঠাৎ" }; // কাকিবোর ৪ ভাগ
const SLOTS = [660, 1020, 1380]; // সকাল ১১টা, বিকেল ৫টা, রাত ১১টা (৬ ঘণ্টা পরপর; শেষেরটা রাতের ফাইনাল হিসাব)
const SUM = `COALESCE(SUM(CASE WHEN type IN ('expense','lend','payback') THEN -amount ELSE amount END),0)`;

export function tk(p, plain) {
  const a = Math.abs(p), whole = String(Math.floor(a / 100)), dec = a % 100;
  const g = whole.length > 3 ? whole.slice(0, -3).replace(/\B(?=(\d\d)+$)/g, ",") + "," + whole.slice(-3) : whole; // ১,২৩,৪৫৬
  const t = (p < 0 ? "−" : "") + (plain ? "" : "৳") + g + (dec ? "." + String(dec).padStart(2, "0") : "");
  return bn(t);
}

// ───────────── লেখা থেকে টাকা বের করা ─────────────
const nfc = (s) => s.normalize("NFC");
const NUM = new RegExp(nfc("(৳|\\btk\\.?\\s*)?(\\d+(?:\\.\\d{1,2})?)\\s*(k(?![a-z])|হাজার|লাখ)?\\s*(টাকা|taka|tk|৳|/-)?"), "giu");
const INCOME = new RegExp(nfc("^(?:\\+|(?:আয়|income)(?=[\\s:]|$))\\s*:?\\s*"), "iu");
const EXPENSE = new RegExp(nfc("^(?:[-−]|(?:খরচ|expense)(?=[\\s:]|$))\\s*:?\\s*"), "iu");
// "চা ২০", "৫০০ বাজার", "+5000 টিউশন" → { amount, note, type? }
export function parseMoney(line) {
  let t = nfc(line).replace(/[০-৯]/g, (d) => "০১২৩৪৫৬৭৮৯".indexOf(d)).replace(/(\d),(?=\d)/g, "$1").trim(), type;
  if (INCOME.test(t)) { type = "income"; t = t.replace(INCOME, ""); }
  else if (EXPENSE.test(t)) { type = "expense"; t = t.replace(EXPENSE, ""); }
  const all = [...t.matchAll(NUM)];
  if (!all.length) return null;
  const last = all[all.length - 1], endsAtEnd = last.index + last[0].trimEnd().length === t.length;
  const m = all.find((x) => x[1] || x[4]) || (endsAtEnd ? last : all[0].index === 0 ? all[0] : last);
  const mul = !m[3] ? 1 : /k/i.test(m[3]) || m[3] === nfc("হাজার") ? 1e3 : 1e5;
  const amount = Math.round(+m[2] * mul * 100);
  if (!(amount >= 0) || amount > 1e9) return null; // সর্বোচ্চ ১ কোটি; ফোন নম্বর টাকা না
  const note = (t.slice(0, m.index) + " " + t.slice(m.index + m[0].length)).replace(/\s+/g, " ").replace(/^[\s:,\-–=]+|[\s:,\-–=]+$/g, "").slice(0, 80);
  return { amount, note, type };
}
// কোনো বাটন না চেপে সরাসরি লিখলে: সংখ্যা আর লেখা দুটোই থাকতে হবে, আর "৩টায়" বা "7:30pm"-এর মতো সময় হলে না
const TIME = new RegExp(nfc("\\d\\s*:\\s*\\d|\\d\\s*(am|pm)\\b|\\d\\s*টা(য়|র|\\s|$)"), "iu");
export const looksLikeMoney = (text) => !TIME.test(nfc(text).replace(/[০-৯]/g, "0")) &&
  text.split("\n").some((l) => { const p = parseMoney(l); return p && p.amount > 0 && (p.note || p.type); });

// ───────────── হিসাব ─────────────
const sumTo = async (env, date) => (await all(env, `SELECT ${SUM} AS n FROM money WHERE date<=?`, date))[0].n;
const started = async (env) => !!(await all(env, `SELECT 1 FROM money WHERE type='open' LIMIT 1`)).length;
const entry = async (env, id) => (await all(env, `SELECT * FROM money WHERE id=?`, id))[0];
const signed = (e) => (T[e.type].sign < 0 ? -e.amount : e.amount);
const add = async (env, date, type, amount, note = "") =>
  (await all(env, `INSERT INTO money (date,type,amount,note) VALUES (?,?,?,?) RETURNING id`, date, type, amount, note))[0].id;

async function dayData(env, date) {
  const list = await all(env, `SELECT * FROM money WHERE date=? ORDER BY id`, date);
  const end = await sumTo(env, date), by = {};
  for (const e of list) by[e.type] = (by[e.type] || 0) + e.amount;
  const open = end - list.reduce((a, e) => a + (e.type === "open" ? 0 : signed(e)), 0);
  return { list, by, open, end };
}
async function dayText(env, date, title = "💰") {
  const d = await dayData(env, date);
  let out = `${title} <b>${dayTitle(date)}</b>\n\n🌅 শুরুর টাকা: <b>${tk(d.open)}</b>`;
  for (const type of ["income", "expense", "lend", "borrow", "lendback", "payback", "adjust"]) {
    const items = d.list.filter((e) => e.type === type);
    if (!items.length && !["income", "expense"].includes(type)) continue;
    out += `\n\n${T[type].icon} ${T[type].label}: <b>${tk(d.by[type] || 0)}</b>`;
    for (const e of items.slice(-25)) out += `\n   • ${esc(e.note || T[type].label)}: ${tk(e.amount)}`;
    if (items.length > 25) out += `\n   • আর আগের ${bn(items.length - 25)}টা`;
  }
  return out + `\n\n━━━━━━━━━━\n💵 ${date === clock().date ? "এখন হাতে" : "দিন শেষে হাতে"}: <b>${tk(d.end)}</b>`;
}
const dayRows = (date) => {
  const nav = [btn(`◀️ ${short(addDays(date, -1))}`, "$day", addDays(date, -1))];
  if (date < clock().date) nav.push(btn(`${short(addDays(date, 1))} ▶️`, "$day", addDays(date, 1)));
  return [[btn("➖ খরচ", "$add", "expense", date), btn("➕ আয়", "$add", "income", date), btn("🤝 ধার", "$loan", date)],
    [btn("✏️ বদলাও / মুছো", "$list", date)], nav];
};
const START = "💰 <b>কাকিবো শুরু করি!</b>\n\nএখন তোমার হাতে মোট কত টাকা আছে? শুধু সংখ্যাটা লিখে পাঠাও, যেমন: <code>5000</code>";

export async function intro(env, date) {
  if (await started(env)) return (await dayText(env, date)) + "\n\n💡 খরচ হলে সাথে সাথে লিখে দাও: <code>চা ২০</code>\nআয় হলে সামনে + দাও: <code>+৫০০০ টিউশন</code>";
  await setPending(env, { type: "$bal", date });
  return START;
}

// ───────────── লেখা ─────────────
const catRow = (e) => Object.entries(CAT).map(([k, v]) => btn((e.cat === k ? "✔️ " : "") + v, "$cat", e.id, k));
const cardRows = (e) => [
  ...(e.type === "expense" ? [catRow(e).slice(0, 2), catRow(e).slice(2)] : []),
  [btn("✏️ বদলাও", "$e", e.id), btn("🗑 মুছো", "$del", e.id)]];
async function card(env, e, title) {
  const today = clock().date;
  const spent = (await all(env, `SELECT COALESCE(SUM(amount),0) AS n FROM money WHERE type='expense' AND date=?`, e.date))[0].n;
  return `${title}\n\n${T[e.type].icon} ${T[e.type].label}: <b>${tk(e.amount)}</b>${e.note ? `\n📝 ${esc(e.note)}` : ""}${e.date !== today ? `\n📅 ${dayTitle(e.date)}` : ""}` +
    (e.type === "expense" ? `\n\n${e.date === today ? "আজ" : "ওই দিন"} মোট খরচ: ${tk(spent)}` : "\n") + `\n💵 এখন হাতে: <b>${tk(await sumTo(env, today))}</b>`;
}
export async function quickAdd(env, chat, text, type, date) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 15), ids = [], bad = [];
  for (const l of lines) {
    const p = parseMoney(l), t = p?.type && !T[type].person ? p.type : type;
    if (!p || !p.amount || (T[t].person && !p.note)) { bad.push(l); continue; }
    ids.push(await add(env, date, t, p.amount, p.note));
  }
  const badText = bad.length ? `\n\n⚠️ বুঝিনি: ${bad.map(esc).join(", ")}\n` + (T[type].person ? "নাম আর টাকা দুটোই লেখো: <code>রাকিব ৫০০</code>" : "এভাবে লেখো: <code>চা ২০</code>") : "";
  if (!ids.length) return say(env, chat, badText.trim());
  await delS(env, "pending");
  if (ids.length === 1) { const e = await entry(env, ids[0]); return say(env, chat, (await card(env, e, "✅ <b>লিখে রাখলাম</b>")) + badText, cardRows(e)); }
  return say(env, chat, `✅ <b>${bn(ids.length)}টা লিখে রাখলাম</b>\n\n${await dayText(env, date)}${badText}`, dayRows(date));
}

const ASK = {
  expense: "➖ <b>কী খরচ, কত টাকা?</b>\n\nযেমন: <code>চা ২০</code>\nকয়েকটা হলে আলাদা লাইনে লেখো।",
  income: "➕ <b>কোথা থেকে আয়, কত টাকা?</b>\n\nযেমন: <code>টিউশন ৫০০০</code>",
  lend: "📤 <b>কাকে ধার দিলে, কত টাকা?</b>\n\nযেমন: <code>রাকিব ৫০০</code>",
  borrow: "📥 <b>কার কাছ থেকে ধার নিলে, কত টাকা?</b>\n\nযেমন: <code>রাকিব ৫০০</code>",
};
async function prompt(env, type, date) {
  await setPending(env, { type: "$add", kind: type, date });
  return ASK[type] + (date !== clock().date ? `\n\n📅 লেখা হবে: ${dayTitle(date)}` : "");
}

// ───────────── ধার ─────────────
async function loanMenu(env, date) {
  const list = await all(env, `SELECT MIN(id) AS id, note, SUM(CASE type WHEN 'lend' THEN amount WHEN 'lendback' THEN -amount ELSE 0 END) AS owed,
    SUM(CASE type WHEN 'borrow' THEN amount WHEN 'payback' THEN -amount ELSE 0 END) AS owe
    FROM money WHERE type IN ('lend','borrow','lendback','payback') GROUP BY note HAVING owed<>0 OR owe<>0 ORDER BY MIN(id)`);
  const get = list.filter((x) => x.owed > 0), pay = list.filter((x) => x.owe > 0);
  let out = "🤝 <b>ধারের হিসাব</b>\n";
  out += "\n📤 <b>আমি পাব:</b> " + (get.length ? tk(get.reduce((a, x) => a + x.owed, 0)) + get.map((x) => `\n   • ${esc(x.note)}: ${tk(x.owed)}`).join("") : "কিছু না");
  out += "\n\n📥 <b>আমাকে দিতে হবে:</b> " + (pay.length ? tk(pay.reduce((a, x) => a + x.owe, 0)) + pay.map((x) => `\n   • ${esc(x.note)}: ${tk(x.owe)}`).join("") : "কিছু না");
  return [out, [[btn("📤 ধার দিলাম", "$add", "lend", date), btn("📥 ধার নিলাম", "$add", "borrow", date)],
    ...get.slice(0, 20).map((x) => [btn(`↩️ ${x.note} ফেরত দিল`, "$ret", "lendback", x.id, date)]),
    ...pay.slice(0, 20).map((x) => [btn(`↪️ ${x.note}-কে শোধ করলাম`, "$ret", "payback", x.id, date)])]];
}
const due = async (env, type, name) => (await all(env, `SELECT COALESCE(SUM(CASE type WHEN ? THEN amount WHEN ? THEN -amount ELSE 0 END),0) AS n FROM money WHERE note=?`,
  type === "lendback" ? "lend" : "borrow", type, name))[0].n;

// ───────────── বদলানো ─────────────
async function listMenu(env, date) {
  const { list } = await dayData(env, date), shown = list.slice(-40);
  const nav = [btn(`◀️ ${short(addDays(date, -1))}`, "$list", addDays(date, -1))];
  if (date < clock().date) nav.push(btn(`${short(addDays(date, 1))} ▶️`, "$list", addDays(date, 1)));
  return [`✏️ <b>${dayTitle(date)}</b>\n\n${shown.length ? "কোনটা বদলাবে?" : "এই দিনে কিছু লেখা নেই।"}`,
    [...shown.map((e) => [btn(`${T[e.type].icon} ${e.note || T[e.type].label} · ${tk(e.amount)}`, "$e", e.id)]), nav]];
}
async function entryMenu(env, e) {
  const special = e.type === "open" || e.type === "adjust", other = { expense: "income", income: "expense" }[e.type];
  const rows = [[btn("💵 টাকা বদলাও", "$set", "amount", e.id), ...(special ? [] : [btn("📝 নাম বদলাও", "$set", "note", e.id)])]];
  if (e.type === "expense") rows.push(catRow(e).slice(0, 2), catRow(e).slice(2));
  if (other) rows.push([btn(`🔄 আসলে এটা ${T[other].label}`, "$type", e.id, other)]);
  if (!special) rows.push([btn("📅 আগের দিনে নাও", "$move", e.id, -1), ...(e.date < clock().date ? [btn("📅 পরের দিনে নাও", "$move", e.id, 1)] : [])]);
  rows.push([btn("🗑 মুছো", "$del", e.id), btn("⬅️ পেছনে", "$list", e.date)]);
  return [`${T[e.type].icon} <b>${T[e.type].label}</b>: ${tk(e.amount)}${e.note ? `\n📝 ${esc(e.note)}` : ""}${e.cat ? `\n${CAT[e.cat]}` : ""}\n📅 ${dayTitle(e.date)}`, rows];
}

export async function onKey(env, chat, text, date) {
  if (!(await started(env)) && text !== K.exp) return say(env, chat, await intro(env, date));
  if (text === K.out) return say(env, chat, await prompt(env, "expense", date));
  if (text === K.in) return say(env, chat, await prompt(env, "income", date));
  if (text === K.loan) return say(env, chat, ...(await loanMenu(env, date)));
  if (text === K.today) return say(env, chat, await dayText(env, date), dayRows(date));
  if (text === K.month) return say(env, chat, ...(await monthText(env, date.slice(0, 7))));
  if (text === K.edit) return say(env, chat, ...(await listMenu(env, date)));
  if (text === K.exp) return say(env, chat, ...exportMenu());
  if (text === K.fix) return say(env, chat, await askBalance(env, date));
}
async function askBalance(env, date) {
  await setPending(env, { type: "$bal", date });
  return `🔧 হিসাব বলছে ${date === clock().date ? "এখন" : dayTitle(date) + " শেষে"} হাতে <b>${tk(await sumTo(env, date))}</b>।\n\nআসলে কত আছে? শুধু সংখ্যাটা লিখে পাঠাও, আমি মিলিয়ে নেব।`;
}

// বটের প্রশ্নের উত্তরে লেখা মেসেজ
export async function onAnswer(env, chat, p, text) {
  const n = parseMoney(text);
  if (p.type === "$add") return quickAdd(env, chat, text, p.kind, p.date);
  if (p.type === "$set" && p.field === "note") {
    await run(env, `UPDATE money SET note=? WHERE id=?`, text.replace(/\s+/g, " ").slice(0, 80), p.id);
  } else {
    if (!n || (!n.amount && p.type !== "$bal")) return say(env, chat, "টাকার সংখ্যাটা লেখো, যেমন: <code>500</code>");
    if (p.type === "$bal") {
      if (!n.note && !n.type); else return say(env, chat, "শুধু সংখ্যাটা লেখো, যেমন: <code>5000</code>");
      await delS(env, "pending");
      const first = !(await started(env)), diff = n.amount - (await sumTo(env, p.date));
      if (first || diff) await add(env, p.date, first ? "open" : "adjust", diff, "");
      return say(env, chat, (first ? "✅ <b>কাকিবো চালু!</b> এখন থেকে খরচ হলেই লিখে দাও: <code>চা ২০</code>\n\n" : diff ? `✅ মিলিয়ে দিলাম (${diff > 0 ? "+" : ""}${tk(diff)})।\n\n` : "✅ হিসাব ঠিক মিলেছে!\n\n") + (await dayText(env, p.date)), dayRows(p.date));
    }
    if (p.type === "$ret") {
      const e = await entry(env, p.id);
      await delS(env, "pending");
      if (!e) return say(env, chat, "এই ধারটা আর নেই।");
      const x = await entry(env, await add(env, p.date, p.kind, n.amount, e.note)), left = await due(env, p.kind, e.note);
      return say(env, chat, (await card(env, x, "✅ <b>লিখে রাখলাম</b>")) + (left > 0 ? `\n🤝 বাকি থাকল: ${tk(left)}` : "\n🤝 ধার শেষ 🎉"), cardRows(x));
    }
    const old = await entry(env, p.id); // "মিলিয়ে ঠিক করা" কমতি হলে চিহ্নটা থাকে
    await run(env, `UPDATE money SET amount=? WHERE id=?`, old?.type === "adjust" && old.amount < 0 ? -n.amount : n.amount, p.id);
  }
  await delS(env, "pending");
  const e = await entry(env, p.id);
  return e ? say(env, chat, await card(env, e, "✅ <b>বদলেছি</b>"), cardRows(e)) : say(env, chat, "এটা আর নেই, মুছে ফেলা হয়েছে।");
}

export async function onButton(env, s, chat, op, a, edit) {
  const today = clock().date;
  if (op === "$day") return void (await edit(await dayText(env, a[0]), dayRows(a[0])));
  if (op === "$list") return void (await edit(...(await listMenu(env, a[0]))));
  if (op === "$mon") return void (await edit(...(await monthText(env, a[0]))));
  if (op === "$loan") return void (await edit(...(await loanMenu(env, a[0]))));
  if (op === "$add" && ASK[a[0]] && isDate(a[1])) return void (await say(env, chat, await prompt(env, a[0], a[1])));
  if (op === "$bal") return void (await say(env, chat, (await started(env)) ? await askBalance(env, a[0]) : await intro(env, today)));
  if (op === "$no") return void (await edit("👍 ঠিক আছে। কিছু খরচ হলে সাথে সাথে লিখে দিও।"));
  if (op === "$ok") {
    const d = await dayData(env, a[0]);
    return void (await edit(`${await dayText(env, a[0], "🌙 রাতের হিসাব শেষ:")}\n\n✅ কালকের শুরুর টাকা: <b>${tk(d.end)}</b>`, [[btn("✏️ তবু কিছু বদলাও", "$list", a[0])]]));
  }
  if (op === "$x") return exportNow(env, chat, a[0], edit);
  if (op === "$ret") {
    const e = await entry(env, a[1]);
    if (!e) return "এই ধারটা আর নেই।";
    const left = await due(env, a[0], e.note);
    if (left <= 0) return "এই ধার আগেই শেষ।";
    await setPending(env, { type: "$ret", kind: a[0], id: e.id, date: a[2] });
    return void (await say(env, chat, `${T[a[0]].icon} <b>${esc(e.note)}</b>: ${T[a[0]].label}\n\nকত টাকা? (বাকি আছে <code>${left / 100}</code>)`));
  }
  // বাকিগুলো একটা নির্দিষ্ট লেখার উপর কাজ করে
  const id = op === "$set" ? a[1] : a[0], e = await entry(env, id);
  if (!e) return void (await edit("🗑 এটা মুছে ফেলা হয়েছে।"));
  if (op === "$e") await edit(...(await entryMenu(env, e)));
  else if (op === "$cat" && CAT[a[1]]) {
    await run(env, `UPDATE money SET cat=? WHERE id=?`, e.cat = e.cat === a[1] ? "" : a[1], e.id);
    await edit(await card(env, e, "✅ <b>লিখে রাখলাম</b>"), cardRows(e));
  } else if (op === "$type" && T[a[1]]) {
    await run(env, `UPDATE money SET type=?, cat='' WHERE id=?`, a[1], e.id);
    await edit(...(await entryMenu(env, { ...e, type: a[1], cat: "" })));
  } else if (op === "$move") {
    const d = addDays(e.date, +a[1] || 0);
    if (d > today) return "সামনের দিনে নেওয়া যাবে না।";
    await run(env, `UPDATE money SET date=? WHERE id=?`, d, e.id);
    await edit(...(await entryMenu(env, { ...e, date: d })));
  } else if (op === "$set") {
    await setPending(env, { type: "$set", field: a[0] === "note" ? "note" : "amount", id: e.id });
    await say(env, chat, a[0] === "note" ? `📝 এখন আছে: <b>${esc(e.note || "ফাঁকা")}</b>\n\nনতুন নামটা লিখে পাঠাও।` : `💵 এখন আছে: <b>${tk(e.amount)}</b>\n\nনতুন টাকার সংখ্যাটা লিখে পাঠাও।`);
  } else if (op === "$del") {
    if (e.type === "open") return "শুরুর টাকা মোছা যায় না, ✏️ দিয়ে বদলাও।";
    await edit(`🗑 মুছব?\n\n${T[e.type].icon} ${esc(e.note || T[e.type].label)}: <b>${tk(e.amount)}</b>`, [[btn("হ্যাঁ, মুছো", "$delok", e.id), btn("না, থাক", "$e", e.id)]]);
  } else if (op === "$delok" && e.type !== "open") {
    await run(env, `DELETE FROM money WHERE id=?`, e.id);
    await edit(`🗑 মুছে দিয়েছি: ${esc(e.note || T[e.type].label)}, ${tk(e.amount)}\n💵 এখন হাতে: <b>${tk(await sumTo(env, today))}</b>`);
  }
}

// ───────────── রিমাইন্ডার ─────────────
export async function tick(env, s, chat, date, min) {
  if (s.money !== "1") return;
  for (const at of SLOTS) if (min >= at && min < at + 60) await daily(env, s, "money_" + at, date, async () => {
    if (!(await started(env))) return at === SLOTS[0] ? say(env, chat, await intro(env, date)) : { ok: true };
    const { by, list } = await dayData(env, date);
    if (at !== SLOTS[2]) return say(env, chat, `💰 <b>কিছু খরচ বা আয় হয়েছে?</b>\n\nআজ এ পর্যন্ত খরচ: ${tk(by.expense || 0)}, আয়: ${tk(by.income || 0)}`,
      [[btn("➖ হ্যাঁ, খরচ হয়েছে", "$add", "expense", date), btn("➕ হ্যাঁ, আয় হয়েছে", "$add", "income", date)], [btn("না, কিছু হয়নি", "$no")]]);
    const text = await dayText(env, date, "🌙 রাতের হিসাব:");
    const r = await say(env, chat, text + (list.length ? "\n\nসব ঠিক আছে?" : "\n\n⚠️ <b>আজ কিছুই লেখোনি।</b> ভুলে গেছ?"),
      [[btn("✅ ঠিক আছে, দিন শেষ", "$ok", date)], [btn("➖ খরচ বাদ গেছে", "$add", "expense", date), btn("➕ আয় বাদ গেছে", "$add", "income", date)], [btn("🔧 হাতে অন্য টাকা আছে", "$bal", date)]]);
    if (r.ok && addDays(date, 1).endsWith("-01")) await say(env, chat, ...(await monthText(env, date.slice(0, 7))));
    return r;
  });
}

// ───────────── মাসের হিসাব ─────────────
async function monthText(env, ym) {
  const totals = async (m) => {
    const o = {};
    for (const r of await all(env, `SELECT type, SUM(amount) AS n FROM money WHERE date>=? AND date<=? GROUP BY type`, m + "-01", m + "-31")) o[r.type] = r.n;
    return o;
  };
  const t = await totals(ym), old = await totals(shiftMonth(ym, -1)), inc = t.income || 0, exp = t.expense || 0;
  let out = `📈 <b>${monthTitle(ym)}</b>\n\n➕ আয়: <b>${tk(inc)}</b>\n➖ খরচ: <b>${tk(exp)}</b>\n🐷 ${inc >= exp ? "বাঁচল" : "আয়ের চেয়ে বেশি খরচ"}: <b>${tk(Math.abs(inc - exp))}</b>${inc > exp ? ` (আয়ের ${bn(Math.round(((inc - exp) * 100) / inc))}%)` : ""}`;
  if (old.expense) out += `\n\nগত মাসে খরচ ছিল ${tk(old.expense)}`;
  if (exp) {
    const cats = await all(env, `SELECT cat, SUM(amount) AS n FROM money WHERE type='expense' AND date>=? AND date<=? GROUP BY cat ORDER BY n DESC`, ym + "-01", ym + "-31");
    out += "\n\n<b>কোথায় গেল:</b>";
    for (const c of cats) { const f = Math.round((c.n * 10) / exp); out += `\n${CAT[c.cat] || "❔ ভাগ করা হয়নি"}\n${"🟦".repeat(f)}${"⬜".repeat(10 - f)} ${bn(Math.round((c.n * 100) / exp))}%, ${tk(c.n)}`; }
    const top = await all(env, `SELECT note, SUM(amount) AS n FROM money WHERE type='expense' AND note<>'' AND date>=? AND date<=? GROUP BY note ORDER BY n DESC LIMIT 5`, ym + "-01", ym + "-31");
    if (top.length) out += "\n\n<b>সবচেয়ে বেশি খরচ:</b>" + top.map((x) => `\n• ${esc(x.note)}: ${tk(x.n)}`).join("");
  }
  const nav = [btn(`◀️ ${monthTitle(shiftMonth(ym, -1))}`, "$mon", shiftMonth(ym, -1))];
  if (ym < clock().date.slice(0, 7)) nav.push(btn(`${monthTitle(shiftMonth(ym, 1))} ▶️`, "$mon", shiftMonth(ym, 1)));
  return [out, [nav]];
}

// ───────────── এক্সপোর্ট ─────────────
const exportMenu = () => ["📤 <b>কোন সময়ের হিসাব লাগবে?</b>", [[btn("এই সপ্তাহ", "$x", "w0"), btn("গত সপ্তাহ", "$x", "w1")], [btn("এই মাস", "$x", "m0"), btn("গত মাস", "$x", "m1")]]];
function period(k) {
  const { date } = clock(), n = +k[1] || 0;
  if (k[0] === "w") { // সপ্তাহ শুরু শনিবার
    const from = addDays(date, -((dowOf(date) + 1) % 7) - 7 * n);
    return { from, to: n ? addDays(from, 6) : date };
  }
  const ym = shiftMonth(date.slice(0, 7), -n);
  return { from: ym + "-01", to: n ? addDays(shiftMonth(ym, 1) + "-01", -1) : date };
}
const printSig = (env, from, to, exp) => sha(`print:${env.SETUP_KEY}:${env.BOT_TOKEN}:${from}:${to}:${exp}`);
async function report(env, from, to) {
  const list = await all(env, `SELECT * FROM money WHERE date>=? AND date<=? ORDER BY date, id`, from, to);
  let bal = await sumTo(env, addDays(from, -1));
  const open = bal, days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const items = list.filter((e) => e.date === d), row = { date: d, open: bal, income: 0, expense: 0, out: 0, in: 0, adjust: 0, items };
    for (const e of items) {
      bal += signed(e); e.balance = bal;
      if (e.type === "open") row.open += e.amount;
      else if (e.type === "lend" || e.type === "payback") row.out += e.amount;
      else if (e.type === "borrow" || e.type === "lendback") row.in += e.amount;
      else row[e.type] += e.amount;
    }
    row.end = bal;
    if (items.length) days.push(row);
  }
  return { list, days, open, end: bal };
}
async function exportNow(env, chat, key, edit) {
  if (!/^[wm][01]$/.test(key)) return;
  const { from, to } = period(key), r = await report(env, from, to);
  if (!r.list.length) return "এই সময়ে কিছু লেখা নেই।";
  const cell = (v) => { let t = String(v ?? ""); if (/^[=+\-@\t]/.test(t) && !/^-?\d/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const rows = [["তারিখ", "বার", "ধরন", "বিবরণ", "ভাগ", "টাকা এলো", "টাকা গেল", "হাতে থাকল"]];
  for (const e of r.list) {
    const v = signed(e) / 100;
    rows.push([e.date, DAYS[dowOf(e.date)], T[e.type].label, e.note, (CAT[e.cat] || "").replace(/^\S+ /, ""), v > 0 ? v : "", v < 0 ? -v : "", e.balance / 100]);
  }
  const csv = "\ufeff" + rows.map((x) => x.map(cell).join(",")).join("\r\n");
  const exp = Date.now() + 864e5, url = `${env.ORIGIN}/print?from=${from}&to=${to}&exp=${exp}&sig=${await printSig(env, from, to, exp)}`;
  await edit(`📤 <b>${short(from)} থেকে ${short(to)}</b>\n\n🖨 বাটনে চাপলে সুন্দর করে সাজানো পাতা খুলবে, সেখান থেকে প্রিন্ট বা PDF করা যাবে। লিংকটা ২৪ ঘণ্টা চলবে, কাউকে দিও না।\n\nExcel-এর ফাইলটাও নিচে দিচ্ছি।`, [[{ text: "🖨 প্রিন্ট / PDF", url }]]);
  await sendFile(env, chat, `kakeibo_${from}_${to}.csv`, csv, "Excel বা Google Sheets-এ খোলো");
}

export async function printPage(env, url) {
  const g = (k) => url.searchParams.get(k) || "", from = g("from"), to = g("to"), exp = g("exp");
  const head = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" };
  if (!env.SETUP_KEY || !isDate(from) || !isDate(to) || !(+exp > Date.now()) || g("sig") !== (await printSig(env, from, to, exp)))
    return new Response("<meta charset=utf-8><h2>লিংকটার মেয়াদ শেষ। বট থেকে আবার 📤 এক্সপোর্ট করো।</h2>", { status: 403, headers: head });
  const r = await report(env, from, to), sum = (k) => r.days.reduce((a, d) => a + d[k], 0);
  const n = (v) => (v ? tk(v, true) : "–"), tile = (l, v) => `<div><small>${l}</small><b>${tk(v)}</b></div>`;
  const cats = {};
  for (const e of r.list) if (e.type === "expense") cats[e.cat] = (cats[e.cat] || 0) + e.amount;
  return new Response(`<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>কাকিবো ${from} – ${to}</title>
<style>body{font:14px/1.5 "Noto Sans Bengali",system-ui,sans-serif;max-width:52rem;margin:1.5rem auto;padding:0 1rem;color:#191919}h1{font-size:1.4rem;margin:0}h2{font-size:1.05rem;margin:1.6rem 0 .4rem}
.tiles{display:flex;flex-wrap:wrap;gap:.6rem;margin:1rem 0}.tiles div{border:1px solid #ddd;border-radius:8px;padding:.5rem .8rem;flex:1 1 7rem}.tiles small{display:block;color:#666}.tiles b{font-size:1.15rem}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #ddd;padding:.35rem .4rem;text-align:right;white-space:nowrap}th{color:#666;font-weight:600}td:first-child,th:first-child,.l{text-align:left}.w{white-space:normal}tr{break-inside:avoid}tfoot td{font-weight:700;border-top:2px solid #191919}
button{font:inherit;padding:.6rem 1.2rem;border:0;border-radius:8px;background:#191919;color:#fff;cursor:pointer}@media print{button{display:none}body{margin:0;max-width:none}}</style>
<h1>💰 কাকিবো হিসাব</h1><p>${dayTitle(from)} থেকে ${dayTitle(to)}, ${bn(to.slice(0, 4))}</p><button onclick="print()">🖨 প্রিন্ট / PDF</button>
<div class="tiles">${tile("শুরুতে ছিল", r.days[0]?.items[0]?.type === "open" ? r.days[0].open : r.open)}${tile("আয়", sum("income"))}${tile("খরচ", sum("expense"))}${tile("শেষে আছে", r.end)}</div>
<h2>দিন অনুযায়ী</h2><div class="scroll"><table><thead><tr><th>দিন<th>শুরু<th>আয়<th>খরচ<th>ধার গেল<th>ধার এলো<th>মিলানো<th>শেষ</tr></thead><tbody>
${r.days.map((d) => `<tr><td>${dayTitle(d.date)}<td>${n(d.open)}<td>${n(d.income)}<td>${n(d.expense)}<td>${n(d.out)}<td>${n(d.in)}<td>${n(d.adjust)}<td>${tk(d.end, true)}</tr>`).join("\n")}
</tbody><tfoot><tr><td>মোট<td><td>${n(sum("income"))}<td>${n(sum("expense"))}<td>${n(sum("out"))}<td>${n(sum("in"))}<td>${n(sum("adjust"))}<td></tr></tfoot></table></div>
${Object.keys(cats).length ? `<h2>খরচের ভাগ</h2><table><tbody>${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, v]) => `<tr><td>${CAT[c] || "ভাগ করা হয়নি"}<td>${tk(v, true)}</tr>`).join("")}</tbody></table>` : ""}
<h2>সব লেখা</h2><div class="scroll"><table><thead><tr><th>তারিখ<th class="l">ধরন<th class="l">বিবরণ<th>টাকা</tr></thead><tbody>
${r.list.map((e) => `<tr><td>${short(e.date)}<td class="l">${T[e.type].label}<td class="l w">${esc(e.note)}<td>${tk(signed(e), true)}</tr>`).join("\n")}
</tbody></table></div></html>`, { headers: { ...head, "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" } });
}
