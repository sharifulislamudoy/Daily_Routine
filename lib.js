// সব ভাগের (টাকা, টিউশন, জব) কমন জিনিস

const DAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
const MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];

// ───────────── সময় আর লেখার সাহায্যকারী ─────────────
const bn = (x) => String(x).replace(/\d/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (date, n) => isoOf(Date.parse(date) + n * 864e5);
const dowOf = (date) => new Date(date + "T00:00:00Z").getUTCDay();
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s);

function clock() { // বাংলাদেশ সময় = UTC+6
  const d = new Date(Date.now() + 6 * 36e5);
  return { date: isoOf(d.getTime()), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
const short = (date) => `${bn(+date.slice(8))}/${bn(+date.slice(5, 7))}`;
const dayTitle = (date) => `${DAYS[dowOf(date)]}, ${bn(+date.slice(8))}/${bn(+date.slice(5, 7))}`;

// ───────────── Telegram ─────────────
async function tg(env, method, body) {
  const r = await fetch(`${env.TG_API || "https://api.telegram.org"}/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({ ok: false, description: "HTTP " + r.status }));
  if (!j.ok) console.log("telegram", method, j.description);
  return j;
}
const say = (env, chat, text, rows) => tg(env, "sendMessage", {
  chat_id: chat, text, parse_mode: "HTML", ...(rows ? { reply_markup: { inline_keyboard: rows } } : {}),
});
const nav = (env, chat, text, keyboard) => tg(env, "sendMessage", { // নিচের বড় বাটনগুলো বদলায়
  chat_id: chat, text, parse_mode: "HTML", reply_markup: { keyboard, resize_keyboard: true, is_persistent: true },
});
async function sendFile(env, chat, name, content, caption) {
  const f = new FormData();
  f.set("chat_id", chat); f.set("caption", caption); f.set("document", new Blob([content], { type: "text/csv" }), name);
  const r = await fetch(`${env.TG_API || "https://api.telegram.org"}/bot${env.BOT_TOKEN}/sendDocument`, { method: "POST", body: f });
  const j = await r.json().catch(() => ({ ok: false }));
  if (!j.ok) console.log("telegram sendDocument", j.description);
  return j;
}
const btn = (text, ...data) => ({ text, callback_data: data.join("|") });

async function sha(s) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const hookSecret = (env) => sha("hook:" + env.SETUP_KEY + ":" + env.BOT_TOKEN);

// ───────────── ডাটাবেস ─────────────
const q = (env, sql, ...a) => env.DB.prepare(sql).bind(...a);
const all = async (env, sql, ...a) => (await q(env, sql, ...a).all()).results;
const run = async (env, sql, ...a) => (await q(env, sql, ...a).run()).meta.changes;
const setS = (env, k, v) => run(env, `INSERT INTO settings VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, k, String(v));
const delS = (env, k) => run(env, `DELETE FROM settings WHERE k=?`, k);
// কাউকে কিছু লিখতে বলার পর পরের মেসেজটা কীসের উত্তর, সেটা এখানে থাকে
const setPending = (env, p) => setS(env, "pending", JSON.stringify(p));

async function daily(env, s, key, date, send) {
  if (s[key] === date) return;
  await setS(env, key, date);
  let ok = false;
  try { ok = (await send()).ok; } finally { if (!ok) await setS(env, key, s[key] || ""); }
}

const monthTitle = (ym) => `${MONTHS[+ym.slice(5) - 1]} ${bn(ym.slice(0, 4))}`;
const shiftMonth = (ym, n) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);

export {
  DAYS, MONTHS, bn, esc, isoOf, addDays, dowOf, isDate, clock, short, dayTitle, tg, say, nav, sendFile, btn, sha, hookSecret, q, all, run, setS, delS, setPending, daily, monthTitle, shiftMonth,
};
