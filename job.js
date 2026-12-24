// 💼 জব: প্রতিদিন সকাল ৭টায় অ্যাপ্লাইয়ের রিমাইন্ডার। আসল কাজ আর হিসাব জব ট্র্যাকার অ্যাপে।
import { addDays, all, bn, btn, clock, daily, esc, fmt, run, say, setS, delS, short } from "./lib.js";

export const MENU = "💼 জব";
const MORNING = 420, AGAIN = 980; // সকাল ৭:০০, আর উত্তর না দিলে বিকেল ৪:২০
export const SCHEMA = [`CREATE TABLE IF NOT EXISTS jobdays (date TEXT PRIMARY KEY, answer TEXT)`];

const answerOf = async (env, date) => (await all(env, `SELECT answer FROM jobdays WHERE date=?`, date))[0]?.answer;
const setAnswer = (env, date, v) => run(env, `INSERT OR REPLACE INTO jobdays VALUES (?,?)`, date, v);
const appUrl = (env) => (/^https:\/\//.test(env.JOB_APP_URL || "") ? env.JOB_APP_URL.replace(/\/+$/, "") : null);

// জব অ্যাপ থেকে আজকের অবস্থা। অ্যাপ যুক্ত না থাকলে বা না চললে null, রিমাইন্ডার তবু যায়।
async function summary(env) {
  if (!appUrl(env) || !env.JOB_API_KEY) return null;
  try {
    const r = await fetch(appUrl(env) + "/api/summary", { headers: { authorization: "Bearer " + env.JOB_API_KEY }, signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } catch (e) { console.log("job app", e.message); return null; }
}
async function status(env, date) {
  const x = await summary(env);
  let answer = await answerOf(env, date);
  if (x?.today > 0 && answer !== "done") await setAnswer(env, date, answer = "done"); // অ্যাপে লিখলেই এখানে গোনা হয়
  const done = (await all(env, `SELECT COUNT(*) AS n FROM jobdays WHERE answer='done' AND date>?`, addDays(date, -7)))[0].n;
  let text = `📈 শেষ ৭ দিনে অ্যাপ্লাই করেছ: <b>${bn(done)} দিন</b>`;
  if (x) {
    text += `\n🎯 এই সপ্তাহে: <b>${bn(x.week)}/${bn(x.goal)}টা</b> জব (মোট ${bn(x.total)}টা)`;
    if (x.followups?.length) text += "\n\n📞 <b>ফলো-আপ করার সময় হয়েছে:</b>\n" + x.followups.slice(0, 5).map((f) => `• ${esc(f.company)}, ${esc(f.title)} (${short(f.due)})`).join("\n");
  }
  return { answer, text };
}
function rows(env, date, answer) {
  const out = answer ? [[btn("↩️ উত্তর বদলাও", "j", date, "undo")]]
    : [[btn("✅ অ্যাপ্লাই করেছি", "j", date, "done")], [btn("⏰ ১ ঘণ্টা পর", "j", date, "snooze"), btn("❌ আজ পারব না", "j", date, "no")]];
  if (appUrl(env)) out.push([{ text: "🌐 জব ট্র্যাকার খোলো", url: appUrl(env) }]);
  return out;
}
const LABEL = { done: "✅ আজ অ্যাপ্লাই করেছ, দারুণ!", no: "❌ আজ হয়নি। কাল আবার চেষ্টা!" };

export async function menu(env, date) {
  const st = await status(env, date);
  return [`💼 <b>জব অ্যাপ্লাই</b>\n\n${LABEL[st.answer] || "আজ এখনো অ্যাপ্লাই করোনি।"}\n\n${st.text}`, rows(env, date, st.answer)];
}

export async function tick(env, s, chat, date, min) {
  if (s.job !== "1") return;
  if (min >= MORNING && min < MORNING + 180) await daily(env, s, "job_am", date, async () => {
    const st = await status(env, date);
    if (st.answer) return { ok: true };
    return say(env, chat, `💼 <b>আজ একটা জবে অ্যাপ্লাই করো!</b>\n\n${st.text}\n\nকরার পর কোম্পানি, বেতন, লিংক জব ট্র্যাকারে লিখে রাখো।`, rows(env, date));
  });
  const ask = async () => {
    const st = await status(env, date);
    return st.answer ? { ok: true } : say(env, chat, `💼 <b>আজকের জবটায় অ্যাপ্লাই করেছ?</b>\n\n${st.text}`, rows(env, date));
  };
  const [sd, sm] = (s.job_snooze || "").split("|");
  if (sd === date) { if (min >= +sm) { await delS(env, "job_snooze"); await ask(); } }
  else if (min >= AGAIN && min < AGAIN + 120) await daily(env, s, "job_pm", date, ask);
}

export async function onButton(env, s, [date, what], edit) {
  if (what === "snooze") {
    const now = clock(), at = now.min + 60;
    if (date !== now.date || at >= 1430) return "আজ আর পেছানো যাবে না।";
    await setS(env, "job_snooze", `${date}|${at}`);
    await edit(`⏰ ঠিক আছে, ${fmt(at)}-এ আবার বলব।`, rows(env, date).slice(0, 1));
    return;
  }
  if (what === "undo") await run(env, `DELETE FROM jobdays WHERE date=?`, date);
  else if (what === "done" || what === "no") await setAnswer(env, date, what);
  if (date === clock().date) await delS(env, "job_snooze");
  await edit(...(await menu(env, date)));
}
