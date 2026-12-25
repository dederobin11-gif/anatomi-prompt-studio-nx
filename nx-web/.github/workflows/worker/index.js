export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/api/generate") {
      return Response.json({ error: "Gunakan POST /api/generate" }, { status: 404, headers: corsHeaders });
    }

    try {
      const body = await request.json();
      const instruction = String(body?.instruction || "").trim();
      const preferred = body?.provider === "openrouter-fallback" ? "openrouter" : "gemini";
      const imageBase64 = body?.imageBase64 || "";
      const mimeType = body?.mimeType || "image/jpeg";

      if (!instruction) {
        return Response.json({ error: "instruction wajib diisi" }, { status: 400, headers: corsHeaders });
      }

      const order = preferred === "openrouter" ? ["openrouter", "gemini"] : ["gemini", "openrouter"];
      let lastError = "Semua provider gagal";

      for (const provider of order) {
        try {
          if (provider === "gemini" && env.GEMINI_API_KEY) {
            const text = await callGemini(env.GEMINI_API_KEY, instruction, imageBase64, mimeType);
            return Response.json({ promptText: text, providerUsed: "gemini" }, { headers: corsHeaders });
          }
          if (provider === "openrouter" && env.OPENROUTER_API_KEY) {
            const model = env.OPENROUTER_MODEL || "openrouter/free";
            const text = await callOpenRouter(env.OPENROUTER_API_KEY, model, instruction);
            return Response.json({ promptText: text, providerUsed: "openrouter" }, { headers: corsHeaders });
          }
        } catch (err) {
          lastError = `${provider}: ${err.message}`;
        }
      }

      return Response.json({ error: lastError }, { status: 502, headers: corsHeaders });
    } catch (err) {
      return Response.json({ error: err.message || "Request tidak valid" }, { status: 400, headers: corsHeaders });
    }
  },
};

async function callGemini(apiKey, instruction, imageBase64, mimeType) {
  const parts = [{ text: instruction }];
  if (imageBase64) {
    parts.push({ inline_data: { mime_type: mimeType, data: imageBase64 } });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ role: "user", parts }] }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
  if (!text) throw new Error("Respons Gemini kosong");
  return text;
}

async function callOpenRouter(apiKey, model, instruction) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: instruction }],
    }),
  });

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Respons OpenRouter kosong");
  return text;
}
