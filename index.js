const express = require("express");
const fs = require("fs");
const app = express();
app.use(express.json());

const { VERIFY_TOKEN, IG_TOKEN, IG_USER_ID } = process.env;
const IG_USERNAME = process.env.IG_USERNAME || "cicks_hindi";
const TELEGRAM_LINK = process.env.TELEGRAM_LINK || "LINK_YAHAN_DAALO";
const PORT = process.env.PORT || 3000;
const GRAPH = "https://graph.facebook.com/v21.0";

/* ---------------- 1) COMMENT REPLY: shayari ---------------- */
const SHAYARIS = [
  "{name}, aapka comment dil ko chhu gaya,\nlafzon mein aapke pyaar ka rang ghul gaya. ❤️",
  "{name}, aap jaise log mile toh lagta hai,\nzindagi ka safar thoda aur haseen ho gaya. ✨",
  "Teri ek nazar ne {name} kamaal kar diya,\nhumari page ko tune khushiyon se bhar diya. 🌹",
  "{name}, dosti aur pyaar ka ye silsila yun hi chalta rahe,\nteri muskurahat se ye jahan roshan rahe. 😊",
  "Comment toh bahut aaye, par {name} ki baat alag hai,\ndil se likha hua har lafz kuch khaas hai. 💫",
  "{name}, aap hi se toh hai ye mehfil saji,\nbas yunhi saath rehna, ye dua hai meri. 🙏",
];

/* ---------------- 2) DM FUNNEL: keyword -> DM ---------------- */
const FUNNELS = [
  {
    keywords: ["link", "notes", "join"],
    dm: `Hey {name}! 🙌\nYe raha tumhara link 👉 ${TELEGRAM_LINK}\nJoin karo aur roz ke notes pao!`,
  },
];
const DEFAULT_DM =
  "Namaste! 🙏 Link chahiye to bas 'link' likh ke bhejo, main turant bhej dunga.";

/* ---------------- helpers ---------------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randDelay = (minSec, maxSec) => (minSec + Math.random() * (maxSec - minSec)) * 1000;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const findFunnel = (text) =>
  FUNNELS.find((f) => f.keywords.some((k) => text.includes(k)));
const seen = new Set();

async function graph(path, method = "GET", params = {}) {
  let url = `${GRAPH}${path}`;
  const opts = { method };
  if (method === "GET") {
    url += "?" + new URLSearchParams({ ...params, access_token: IG_TOKEN });
  } else {
    opts.headers = { "Content-Type": "application/json" };
    opts.body = JSON.stringify({ ...params, access_token: IG_TOKEN });
  }
  const r = await fetch(url, opts);
  const data = await r.json();
  if (data.error) console.error("API error", path, JSON.stringify(data.error));
  return data;
}

/* ---------------- webhook ---------------- */
app.get("/webhook", (req, res) => {
  if (
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === VERIFY_TOKEN
  ) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

app.post("/webhook", (req, res) => {
  res.sendStatus(200);
  console.log("Webhook aaya:", JSON.stringify(req.body));
  for (const entry of req.body.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field === "comments") {
        handleComment(change.value).catch((e) => console.error(e));
      }
    }
    for (const m of entry.messaging || []) {
      handleMessage(m).catch((e) => console.error(e));
    }
  }
});

async function handleComment(c) {
  if (!c?.id || !c?.from?.id) return;
  if (c.from.id === IG_USER_ID || c.from.username === IG_USERNAME) return;
  if (seen.has(c.id)) return;
  seen.add(c.id);

  const username = c.from.username || "dost";
  const funnel = findFunnel((c.text || "").toLowerCase());

  await sleep(randDelay(10, 40));

  let reply = pick(SHAYARIS).replace("{name}", "@" + username);
  if (funnel) reply += "\n\nLink DM mein bhej diya hai 📩";
  await graph(`/${c.id}/replies`, "POST", { message: reply });

  if (funnel) {
    await graph(`/${IG_USER_ID}/messages`, "POST", {
      recipient: { comment_id: c.id },
      message: { text: funnel.dm.replace("{name}", username) },
    });
  }
}

async function handleMessage(m) {
  const senderId = m.sender?.id;
  if (!senderId || senderId === IG_USER_ID) return;
  if (m.message?.is_echo || !m.message?.text) return;

  const funnel = findFunnel(m.message.text.toLowerCase());
  const text = funnel ? funnel.dm.replace("{name}", "dost") : DEFAULT_DM;

  await sleep(randDelay(2, 8));
  await graph(`/${IG_USER_ID}/messages`, "POST", {
    recipient: { id: senderId },
    message: { text },
  });
}

/* ---------------- 3) AUTO-POSTING + SCHEDULING ---------------- */
function loadPosts() {
  try {
    return JSON.parse(fs.readFileSync("posts.json", "utf8"));
  } catch (e) {
    console.error("posts.json error:", e.message);
    return [];
  }
}

const handled = new Set();

async function alreadyPosted(p) {
  const d = await graph(`/${IG_USER_ID}/media`, "GET", { fields: "caption", limit: 30 });
  return (d.data || []).some((m) => m.caption === p.caption);
}

async function publish(p) {
  const params =
    p.type === "IMAGE"
      ? { image_url: p.image_url, caption: p.caption }
      : { media_type: "REELS", video_url: p.video_url, caption: p.caption, share_to_feed: true };

  const c = await graph(`/${IG_USER_ID}/media`, "POST", params);
  if (!c.id) throw new Error("Media container nahi bana");

  for (let i = 0; i < 30; i++) {
    const s = await graph(`/${c.id}`, "GET", { fields: "status_code" });
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR") throw new Error("Instagram ne video process nahi kiya");
    await sleep(10000);
  }
  const r = await graph(`/${IG_USER_ID}/media_publish`, "POST", { creation_id: c.id });
  console.log("Posted:", p.id, JSON.stringify(r));
}

async function tick() {
  const now = Date.now();
  for (const p of loadPosts()) {
    const t = new Date(p.time).getTime();
    if (isNaN(t) || t > now || now - t > 3 * 3600 * 1000) continue;
    if (handled.has(p.id)) continue;
    handled.add(p.id);
    try {
      if (await alreadyPosted(p)) {
        console.log("Already posted, skip:", p.id);
        continue;
      }
      await publish(p);
    } catch (e) {
      console.error("Post fail:", p.id, e.message);
    }
  }
}
setInterval(tick, 60 * 1000);
setTimeout(tick, 15 * 1000);

app.get("/", (_, res) => res.send("Bot is running"));
app.listen(PORT, () => console.log("Server on " + PORT));