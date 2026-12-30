
import { Resvg } from "@cf-wasm/resvg/workerd";

const captions = [
  ["ОЖИДАНИЕ", "А реальность даже не пыталась."],
  ["МОИ ПЛАНЫ", "Но жизнь решила иначе."],
  ["ГЕНИАЛЬНО", "Жаль, что только в теории."],
  ["ПОЧТИ УСПЕХ", "Главное — не результат."],
  ["КОГДА ВСЁ ПОД КОНТРОЛЕМ", "Но контролирует не тебя."],
  ["НОВЫЙ ДЕНЬ", "Старые проблемы."],
  ["Я ВСЁ ПРОДУМАЛ", "Кроме последствий."],
  ["ПОБЕДА", "В параллельной вселенной."],
  ["НАДЕЖДА", "Последней не выдержала."],
  ["ПЛАН НА ДЕНЬ", "Пережить этот день."],
  ["ЛЕГЕНДА", "Но только в собственных глазах."],
  ["ВСЁ ИДЁТ ПО ПЛАНУ", "Просто план был плохой."]
];

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;"
  })[c]);
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

async function tg(token, method, params = null) {
  const options = params
    ? { method: "POST", body: params }
    : {};

  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    options
  );

  const data = await response.json();

  if (!response.ok || !data.ok) {
    console.error("TELEGRAM ERROR:", method, data);
    throw new Error(`${method}: ${data.description || response.status}`);
  }

  return data.result;
}

async function sendText(token, chatId, text, replyId) {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("text", text);

  if (replyId) {
    form.append("reply_to_message_id", String(replyId));
  }

  return tg(token, "sendMessage", form);
}

async function makeFrame(token, message) {
  const original = message.reply_to_message;

  if (!original?.photo?.length) {
    await sendText(
      token,
      message.chat.id,
      "Ответь командой /frame на фотографию.",
      message.message_id
    );
    return;
  }

  await sendText(
    token,
    message.chat.id,
    "⏳ Создаю демотиватор...",
    message.message_id
  );

  const photo = original.photo[original.photo.length - 1];

  // Получаем информацию о фотографии
  const file = await tg(
    token,
    "getFile",
    new URLSearchParams({ file_id: photo.file_id })
  );

  if (!file.file_path) {
    throw new Error("Telegram не вернул путь к фотографии");
  }

  // Скачиваем оригинал
  const downloaded = await fetch(
    `https://api.telegram.org/file/bot${token}/${file.file_path}`
  );

  if (!downloaded.ok) {
    throw new Error("Не удалось скачать фотографию");
  }

  const bytes = new Uint8Array(await downloaded.arrayBuffer());
  const base64 = toBase64(bytes);

  const me = await tg(token, "getMe");
  const username = me.username ? `@${me.username}` : "Telegram Bot";

  const caption = captions[
    Math.floor(Math.random() * captions.length)
  ];

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg"
       xmlns:xlink="http://www.w3.org/1999/xlink"
       width="1000" height="1250" viewBox="0 0 1000 1250">

    <rect width="1000" height="1250" fill="#050505"/>

    <rect x="45" y="45" width="910" height="910"
          fill="none" stroke="white" stroke-width="5"/>

    <image x="60" y="60" width="880" height="880"
           xlink:href="data:image/jpeg;base64,${base64}"
           preserveAspectRatio="xMidYMid meet"/>

    <text x="500" y="1030"
          text-anchor="middle"
          fill="white"
          font-family="Arial, sans-serif"
          font-size="55"
          font-weight="bold">${escapeXml(caption[0])}</text>

    <text x="500" y="1090"
          text-anchor="middle"
          fill="white"
          font-family="Arial, sans-serif"
          font-size="30">${escapeXml(caption[1])}</text>

    <text x="500" y="1200"
          text-anchor="middle"
          fill="#999"
          font-family="Arial, sans-serif"
          font-size="24">${escapeXml(username)}</text>
  </svg>`;

  const resvg = await Resvg.async(svg);

  try {
    const rendered = resvg.render();

    try {
      const png = rendered.asPng();
      const form = new FormData();

      form.append("chat_id", String(message.chat.id));
      form.append(
        "photo",
        new Blob([png], { type: "image/png" }),
        "demotivator.png"
      );
      form.append(
        "reply_to_message_id",
        String(original.message_id)
      );

      await tg(token, "sendPhoto", form);
    } finally {
      rendered.free();
    }
  } finally {
    resvg.free();
  }
}

export default {
  async fetch(request, env) {
    if (request.method === "GET") {
      return new Response("Demotivator bot is running!");
    }

    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    if (!env.BOT_TOKEN) {
      return new Response("BOT_TOKEN is missing", { status: 500 });
    }

    let message;

    try {
      const update = await request.json();
      message = update.message;

      if (!message) return new Response("OK");

      if (message.text) {
        const command = message.text
          .split(/\s+/)[0]
          .split("@")[0];

        if (command === "/start") {
          await sendText(
            env.BOT_TOKEN,
            message.chat.id,
            "Привет! Я бот-демотиватор.\n\nОтправь фото в группу и ответь на него командой /frame."
          );
        } else if (command === "/help") {
          await sendText(
            env.BOT_TOKEN,
            message.chat.id,
            "Команды:\n/start — запуск\n/help — помощь\n/frame — создать демотиватор (ответом на фото)"
          );
        } else if (command === "/frame") {
          await makeFrame(env.BOT_TOKEN, message);
        }
      }

      return new Response("OK");
    } catch (error) {
      console.error("BOT ERROR:", error?.stack || String(error));

      if (message?.chat?.id) {
        try {
          await sendText(
            env.BOT_TOKEN,
            message.chat.id,
            `Не удалось создать демотиватор: ${String(error.message || error).slice(0, 300)}`,
            message.message_id
          );
        } catch (sendError) {
          console.error("ERROR SENDING MESSAGE:", sendError);
        }
      }

      return new Response("OK");
    }
  }
};
