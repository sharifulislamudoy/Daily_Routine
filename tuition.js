// 📚 টিউশন: কাকে মাসে কয়দিন পড়ালাম। কোনো রিমাইন্ডার নেই, নিজে টিক দিতে হয়।
import { addDays, all, bn, btn, clock, dayTitle, esc, monthTitle, run, say, setPending, delS, shiftMonth, isDate } from "./lib.js";

export const MENU = "📚 টিউশন";
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS students (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, active INTEGER DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS lessons (date TEXT, student_id INTEGER, PRIMARY KEY (date, student_id))`,
];
// আগের রুটিন-বটের স্টুডেন্ট আর পড়ানোর দিনগুলো একবার নতুন তালিকায় আনে। পুরনো টেবিল মোছা হয় না।
const BASE = (c) => `REPLACE(${c}, ' (মেকআপ)', '')`;
export const IMPORT = [
  `INSERT OR IGNORE INTO students (name) SELECT ${BASE("name")} FROM tasks WHERE kind='tuition' AND dow IS NOT NULL GROUP BY 1 ORDER BY MIN(id)`,
  `INSERT OR IGNORE INTO students (name, active) SELECT DISTINCT ${BASE("name")}, 0 FROM state WHERE kind='tuition' AND status='done'`,
  `INSERT OR IGNORE INTO lessons SELECT s.date, t.id FROM state s JOIN students t ON t.name=${BASE("s.name")} WHERE s.kind='tuition' AND s.status='done'`,
];

export async function dayMenu(env, date) {
  const today = clock().date;
  const list = await all(env, `SELECT s.id, s.name, l.date AS done FROM students s LEFT JOIN lessons l ON l.student_id=s.id AND l.date=? WHERE s.active=1 OR l.date IS NOT NULL ORDER BY s.id`, date);
  const rows = [];
  list.forEach((x, i) => { const b = btn(`${x.done ? "✅" : "⬜"} ${x.name}`, "#t", date, x.id); if (i % 2) rows[rows.length - 1].push(b); else rows.push([b]); });
  const nav = [btn("◀️ আগের দিন", "#d", addDays(date, -1))];
  if (date < today) nav.push(btn("পরের দিন ▶️", "#d", addDays(date, 1)));
  rows.push(nav, [btn("🧾 মাসের হিসাব", "#m", date.slice(0, 7)), btn("👥 স্টুডেন্ট বদলাও", "#s")]);
  const n = list.filter((x) => x.done).length;
  return [`📚 <b>${dayTitle(date)}</b>${date === today ? " (আজ)" : ""}\n\n` + (list.length ? `কাকে পড়িয়েছ? নামে চাপ দাও, আবার চাপলে উঠে যাবে।\n\nপড়িয়েছ: <b>${bn(n)} জন</b>` : "এখনো কোনো স্টুডেন্ট নেই। 👥 চেপে যোগ করো।"), rows];
}
async function month(env, ym) {
  const list = await all(env, `SELECT s.id, s.name, l.date FROM students s LEFT JOIN lessons l ON l.student_id=s.id AND l.date>=? AND l.date<=? WHERE s.active=1 OR l.date IS NOT NULL ORDER BY s.id, l.date`, ym + "-01", ym + "-31");
  const by = new Map();
  for (const x of list) { if (!by.has(x.id)) by.set(x.id, { name: x.name, days: [] }); if (x.date) by.get(x.id).days.push(bn(+x.date.slice(8))); }
  const total = [...by.values()].reduce((a, x) => a + x.days.length, 0);
  let out = `🧾 <b>${monthTitle(ym)}: কাকে কয়দিন পড়ালাম</b>\n\nমোট: <b>${bn(total)}টা ক্লাস</b>\n`;
  for (const x of by.values()) out += `\n📚 <b>${esc(x.name)}: ${bn(x.days.length)} দিন</b>${x.days.length ? `\n   তারিখ: ${x.days.join(", ")}` : ""}`;
  const cur = clock().date.slice(0, 7), nav = [btn(`◀️ ${monthTitle(shiftMonth(ym, -1))}`, "#m", shiftMonth(ym, -1))];
  if (ym < cur) nav.push(btn(`${monthTitle(shiftMonth(ym, 1))} ▶️`, "#m", shiftMonth(ym, 1)));
  const last = addDays(shiftMonth(ym, 1) + "-01", -1), today = clock().date;
  return [out, [nav, [btn("✏️ দিন ঠিক করো", "#d", last < today ? last : today)]]];
}
async function students(env) {
  const list = await all(env, `SELECT * FROM students WHERE active=1 ORDER BY id`);
  return [`👥 <b>স্টুডেন্ট</b>\n\n${list.map((x) => "• " + esc(x.name)).join("\n") || "কেউ নেই"}\n\nবাদ দিলেও আগের মাসের হিসাব থেকে যাবে।`,
    [[btn("➕ নতুন স্টুডেন্ট", "#new")], ...list.map((x) => [btn(`🗑 ${x.name} আর পড়ে না`, "#x", x.id)]), [btn("⬅️ পেছনে", "#d", clock().date)]]];
}
export async function onAnswer(env, chat, text) {
  const name = text.split("\n")[0].replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return say(env, chat, "স্টুডেন্টের নামটা লেখো।");
  await run(env, `INSERT INTO students (name) VALUES (?) ON CONFLICT(name) DO UPDATE SET active=1`, name);
  await delS(env, "pending");
  return say(env, chat, ...(await students(env)));
}
export async function onButton(env, chat, op, a, edit) {
  if (op === "#t" && isDate(a[0])) {
    if (!(await run(env, `DELETE FROM lessons WHERE date=? AND student_id=?`, a[0], +a[1])))
      await run(env, `INSERT OR IGNORE INTO lessons SELECT ?, id FROM students WHERE id=?`, a[0], +a[1]);
    await edit(...(await dayMenu(env, a[0])));
  } else if (op === "#d") await edit(...(await dayMenu(env, a[0])));
  else if (op === "#m") await edit(...(await month(env, a[0])));
  else if (op === "#s") await edit(...(await students(env)));
  else if (op === "#x") { await run(env, `UPDATE students SET active=0 WHERE id=?`, +a[0]); await edit(...(await students(env))); }
  else if (op === "#new") { await setPending(env, { type: "#new" }); await say(env, chat, "➕ নতুন স্টুডেন্টের নাম লিখে পাঠাও।"); }
}
