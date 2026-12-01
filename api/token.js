const crypto = require("node:crypto");

const MODEL = "models/gemini-3.5-live-translate-preview";
const LANGUAGES = new Set([
  "en", "tr", "de", "fr", "es", "it", "ru", "ar", "ja", "ko", "zh", "pl",
]);

function reply(res, status, payload) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(status).json(payload);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return reply(res, 405, { error: "Yalnızca POST isteği kabul edilir." });
  }

  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      if (new URL(origin).host !== host) {
        return reply(res, 403, { error: "Bu istek bu siteden gelmiyor." });
      }
    } catch {
      return reply(res, 403, { error: "Geçersiz istek kaynağı." });
    }
  }

  // Accept the freshly added key name as well as the original documented name.
  const apiKey = process.env.GEMINI_API_KEY2 || process.env.GEMINI_API_KEY;
  const appPassword = process.env.APP_PASSWORD;
  if (!apiKey || !appPassword) {
    return reply(res, 503, { error: "Vercel'de Gemini API anahtarı ve APP_PASSWORD tanımlanmalı." });
  }

  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const language = typeof req.body?.language === "string" ? req.body.language : "";
  const suppliedHash = crypto.createHash("sha256").update(password).digest();
  const expectedHash = crypto.createHash("sha256").update(appPassword).digest();
  if (!password || password.length > 256 || !crypto.timingSafeEqual(suppliedHash, expectedHash)) {
    return reply(res, 401, { error: "Uygulama şifresi yanlış." });
  }
  if (!LANGUAGES.has(language)) {
    return reply(res, 400, { error: "Desteklenmeyen hedef dil." });
  }

  try {
    const now = Date.now();
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
        bidiGenerateContentSetup: {
          model: MODEL,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          generationConfig: {
            responseModalities: ["AUDIO"],
            translationConfig: {
              targetLanguageCode: language,
              echoTargetLanguage: false,
            },
          },
        },
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || typeof data.name !== "string") {
      console.error("Gemini token provisioning failed:", response.status, data.error?.status || "unknown");
      return reply(res, 502, { error: "Gemini oturumu açılamadı. API anahtarını ve Gemini erişimini kontrol et." });
    }

    return reply(res, 200, { token: data.name });
  } catch (error) {
    console.error("Gemini token provisioning request failed:", error.message);
    return reply(res, 502, { error: "Gemini hizmetine şu anda ulaşılamıyor." });
  }
};
