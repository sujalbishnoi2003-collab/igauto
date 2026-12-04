const express = require("express");
const app = express();
app.use(express.json());

const { VERIFY_TOKEN, IG_TOKEN, IG_USER_ID } = process.env;
const PORT = process.env.PORT || 3000;

// {name} gets replaced with the commenter's username
const SHAYARIS = [
  "{name}, aapka comment dil ko chhu gaya,\nlafzon mein aapke pyaar ka rang ghul gaya. ❤️",
  "{name}, aap jaise log mile toh lagta hai,\nzindagi ka safar thoda aur haseen ho gaya. ✨",
  "Teri ek nazar ne {name} kamaal kar diya,\nhumari page ko tune khushiyon se bhar diya. 🌹",
  "{name}, dosti aur pyaar ka ye silsila yun hi chalta rahe,\nteri muskurahat se ye jahan roshan rahe. 😊",
  "Comment toh bahut aaye, par {name} ki baat alag hai,\ndil se likha hua har lafz kuch khaas hai. 💫",
  "{name}, aap hi se toh hai ye mehfil saji,\nbas yunhi saath rehna, ye dua hai meri. 🙏",
];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const repliedIds = new Set(); // avoid duplicate replies (resets on restart)

// 1) Webhook verification (Meta calls this once when you save the webhook)
app.get("/webhook", (req, res) => {
  if (
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === VERIFY_TOKEN
  ) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

// 2) Incoming comment events
app.post("/webhook", async (req, res) => {
  res.sendStatus(200); // reply fast, process after

  try {
    for (const entry of req.body.entry || []) {
      for (const change of entry.changes || []) {
        if (change.field !== "comments") continue;
        const c = change.value;

        if (!c?.id || !c?.from?.username) continue;
        if (c.from.id === IG_USER_ID) continue; // ignore my own comments
        if (repliedIds.has(c.id)) continue;
        repliedIds.add(c.id);

        const message = pick(SHAYARIS).replace("{name}", "@" + c.from.username);
        await replyToComment(c.id, message);
      }
    }
  } catch (err) {
    console.error("Webhook error:", err);
  }
});

async function replyToComment(commentId, message) {
  const url = `https://graph.instagram.com/v21.0/${commentId}/replies`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, access_token: IG_TOKEN }),
  });
  const data = await r.json();
  console.log("Reply result:", JSON.stringify(data));
}

app.get("/", (_, res) => res.send("Bot is running"));
app.listen(PORT, () => console.log("Server on " + PORT));
