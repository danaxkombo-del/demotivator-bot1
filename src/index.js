
import { Resvg } from "@cf-wasm/resvg/workerd";

const captions = [
  "Ожидание было лучше реальности.",
  "Главное — делать вид, что всё нормально.",
  "Планы были хорошие. Жаль, что планы.",
  "Когда хотел как лучше, а получилось как всегда.",
  "Успех где-то рядом. Но не сегодня.",
  "Жизнь — интересная штука. Особенно чужая.",
  "Всё под контролем. Почти.",
  "Зато будет что вспомнить."
];

let fontPromise;

async function getFontBuffer() {
  if (!fontPromise) {
    fontPromise = (async () => {
      const response = await fetch(
        "https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf"
      );

      if (!response.ok) {
        throw new Error("Не удалось загрузить шрифт Roboto");
      }

      return new Uint8Array(await response.arrayBuffer());
    })();
  }

  return fontPromise;
}

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, c => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    "'": "&apos;",
    '"': "&quot;"
  })[c]);
}

function wrapText(text, maxLength = 40) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = "";

  for (const word of words) {
    if (!line) {
      line = word;
    } else if ((line + " " + word).length <= maxLength) {
      line += " " + word;
    } else {
      lines.push(line);
      line = word;
    }
  }

  if (line) lines.push(line);

  if (lines.length > 5) {
    lines.length = 5;
    lines[4] = lines[4].slice(0, 36) + "...";
  }

  return lines;
}

function toBase64(bytes) {
  let binary = "";

  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + 8192)
    );
  }

  return btoa(binary);
}

async function tg(token, method, params = null) {
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    params ? { method: "POST", body: params } : {}
  );

  const data = await response.json();

  if (!response.ok || !data.ok) {
    console.error("TELEGRAM ERROR:", method, data);
    throw new Error(
      `${method}: ${data.description || response.status}`
    );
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

async function makeFrame(token, message, customText) {
  const original = message.reply_to_message;

  if (!original?.photo?.length) {
    await sendText(
      token,
      message.chat.id,
      "Ответь командой /фрейм на фотографию.",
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

  const file = await tg(
    token,
    "getFile",
    new URLSearchParams({
      file_id: photo.file_id
    })
  );

  if (!file.file_path) {
    throw new Error("Не удалось получить фотографию");
  }

  const downloaded = await fetch(
    `https://api.telegram.org/file/bot${token}/${file.file_path}`
  );

  if (!downloaded.ok) {
    throw new Error("Не удалось скачать фотографию");
  }

  const bytes = new Uint8Array(
    await downloaded.arrayBuffer()
  );

  const base64 = toBase64(bytes);

  const captionText = customText ||
    captions[Math.floor(Math.random() * captions.length)];

  const lines = wrapText(captionText);

  const textSvg = lines.map((line, index) => `
    <tspan x="500" dy="${index === 0 ? 0 : 42}">
      ${escapeXml(line)}
    </tspan>
  `).join("");

  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg"
       xmlns:xlink="http://www.w3.org/1999/xlink"
       width="1000"
       height="1250"
       viewBox="0 0 1000 1250">

    <rect width="1000" height="1250" fill="#050505"/>

    <rect x="45" y="45"
          width="910" height="910"
          fill="none"
          stroke="white"
          stroke-width="5"/>

    <image x="60" y="60"
           width="880"
           height="880"
           xlink:href="data:image/jpeg;base64,${base64}"
           preserveAspectRatio="xMidYMid meet"/>

    <text x="500"
          y="990"
          text-anchor="middle"
          fill="#ffffff"
          font-family="Roboto"
          font-size="36"
          font-weight="700">
      ${textSvg}
    </text>

    <text x="500"
          y="1210"
          text-anchor="middle"
          fill="#aaaaaa"
          font-family="Roboto"
          font-size="24">
      DEMOTIVATOR
    </text>

  </svg>`;

  const fontBuffer = await getFontBuffer();

  const resvg = await Resvg.async(svg, {
    font: {
      fontBuffers: [fontBuffer],
      defaultFontFamily: "Roboto",
      sansSerifFamily: "Roboto"
    }
  });

  try {
    const rendered = resvg.render();

    try {
      const png = rendered.asPng();

      const form = new FormData();

      form.append("chat_id", String(message.chat.id));

      form.append(
        "photo",
        new Blob([png], {
          type: "image/png"
        }),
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
      return new Response("Method not allowed", {
        status: 405
      });
    }

    if (!env.BOT_TOKEN) {
      return new Response("BOT_TOKEN is missing", {
        status: 500
      });
    }

    let message;

    try {
      const update = await request.json();
      message = update.message;

      if (!message || !message.text) {
        return new Response("OK");
      }

      const commandText = message.text.trim();

      const match = commandText.match(
        /^\/(?:фрейм|frame)(?:@\w+)?(?:\s+([\s\S]*))?$/i
      );

      if (match) {
        const customText = (match[1] || "").trim();

        await makeFrame(
          env.BOT_TOKEN,
          message,
          customText
        );

      } else if (/^\/start(?:@\w+)?$/i.test(commandText)) {
        await sendText(
          env.BOT_TOKEN,
          message.chat.id,
          "Привет! Ответь на фотографию командой /фрейм.\n\nБез текста — придумаю подпись сам.\nС текстом — использую твою подпись."
        );

      } else if (/^\/help(?:@\w+)?$/i.test(commandText)) {
        await sendText(
          env.BOT_TOKEN,
          message.chat.id,
          "Ответь на фотографию:\n/фрейм — случайная подпись\n/фрейм твой текст — твоя подпись"
        );
      }

      return new Response("OK");

    } catch (error) {
      console.error(
        "BOT ERROR:",
        error?.stack || String(error)
      );

      if (message?.chat?.id) {
        try {
          await sendText(
            env.BOT_TOKEN,
            message.chat.id,
            "Ошибка: " +
              String(error.message || error).slice(0, 300),
            message.message_id
          );
        } catch (sendError) {
          console.error("SEND ERROR:", sendError);
        }
      }

      return new Response("OK");
    }
  }
};
