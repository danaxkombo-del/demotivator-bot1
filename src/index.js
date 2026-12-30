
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
  ["ПЛАН НА ДЕНЬ", "Пережить этот день."]
];

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (char) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;"
  })[char]);
}

function toBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

async function telegram(token, method, body) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    body ? { method: "POST", body } : {}
  );

  const result = await response.json();

  if (!result.ok) {
    throw new Error(result.description || "Telegram API error");
  }

  return result.result;
}

async function sendText(token, chatId, text, replyId) {
  const body = new FormData();
  body.append("chat_id", String(chatId));
  body.append("text", text);

  if (replyId) {
    body.append("reply_to_message_id", String(replyId));
  }

  return telegram(token, "sendMessage", body);
}

async function makeDemotivator(token, message) {
  const original = message.reply_to_message;
  const photos = original?.photo;

  if (!photos || photos.length === 0) {
    await sendText(
      token,
      message.chat.id,
      "Ответь командой /frame на сообщение с фотографией.",
      message.message_id
    );
    return;
  }

  const photo = photos[photos.length - 1];

  const fileInfo = await telegram(
    token,
    "getFile",
    new URLSearchParams({ file_id: photo.file_id })
  );

  const fileResponse = await fetch(
    `https://api.telegram.org/file/bot${token}/${fileInfo.file_path}`
  );

  if (!fileResponse.ok) {
    throw new Error("Не удалось скачать фотографию");
  }

  const imageBytes = new Uint8Array(await fileResponse.arrayBuffer());
  const imageBase64 = toBase64(imageBytes);

  const me = await telegram(token, "getMe");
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

    <rect x="60" y="60" width="880" height="880" fill="#111"/>

    <image x="60" y="60" width="880" height="880"
           xlink:href="data:image/jpeg;base64,${imageBase64}"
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

      const body = new FormData();
      body.append("chat_id", String(message.chat.id));
      body.append(
        "photo",
        new Blob([png], { type: "image/png" }),
        "demotivator.png"
      );
      body.append(
        "reply_to_message_id",
        String(original.message_id)
      );

      await telegram(token, "sendPhoto", body);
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

    try {
      const update = await request.json();
      const message = update.message;

      if (!message?.text) {
        return new Response("OK");
      }

      if (/^\/frame(?:@\w+)?(?:\s|$)/i.test(message.text)) {
        await makeDemotivator(env.BOT_TOKEN, message);
      }

      return new Response("OK");
    } catch (error) {
      console.error(error);
      return new Response("Error", { status: 200 });
    }
  }
};
