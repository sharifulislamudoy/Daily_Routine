# 💰 হিসাবের বট (Telegram)

নিজের টাকা, টিউশনের দিন আর জব অ্যাপ্লাইয়ের হিসাব। Cloudflare Workers + D1, পুরোটা ফ্রি প্ল্যানে।

| ভাগ | কাজ | ফাইল |
|---|---|---|
| 💰 কাকিবো | আয়, খরচ, ধার, দিনশেষের হিসাব, সপ্তাহ/মাসের এক্সপোর্ট | `money.js` |
| 📚 টিউশন | কাকে মাসে কয়দিন পড়ালাম, নামে টিক দিয়ে | `tuition.js` |
| 💼 জব | আজ অ্যাপ্লাই করেছি কিনা (বিস্তারিত [Job-Tracking](https://github.com/sharifulislamudoy/Job-Tracking) অ্যাপে) | `job.js` |

বট নিজে থেকে দিনে বড়জোর দুইটা মেসেজ দেয়: সকাল ৭টায় জব, রাত ১১টায় টাকার হিসাব (মাসের শেষ দিনে সাথে মাসের হিসাবও)। **⚙️ সেটিংস** থেকে বন্ধ করা যায়।

## সেটআপ
GitHub-এ push হলেই Cloudflare-এ নিজে deploy হয়। ডাটাবেস আর Cron `wrangler.toml` থেকে বসে, টেবিল নিজে তৈরি হয়।

1. **@BotFather** → `/newbot` → token
2. Worker → **Settings → Variables and Secrets** (Builds-এর ভেতরেরটা না) → টাইপ **Secret**:

| নাম | কী |
|---|---|
| `BOT_TOKEN` | BotFather-এর token |
| `SETUP_KEY` | নিজের বানানো পাসওয়ার্ড: ১২–৬৪ অক্ষর, ইংরেজি অক্ষর, সংখ্যা, `_`, `-` |
| `JOB_APP_URL` | ঐচ্ছিক, জব অ্যাপের `https://...` লিংক |
| `JOB_API_KEY` | ঐচ্ছিক, জব অ্যাপের `API_KEY`-এর সমান |

3. `https://<worker>.workers.dev/setup?key=<SETUP_KEY>` খুলে ওই পেজের লিংক থেকে **Start** চাপো।

## টেস্ট
`npm test` (Node 22+)
