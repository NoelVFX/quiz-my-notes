// Turns an uploaded PDF of notes (in the private "notes" bucket) into a quiz,
// saves it to the quizzes table and returns its id.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const SYSTEM = `You write multiple-choice quizzes that help a student study their own course notes.
Every question must be answerable from the notes they gave you. Test the important ideas and how they connect, not trivia such as the document's title, author, course code or dates.
Each question has exactly 4 options and exactly one correct answer. Make the wrong options plausible to someone who skimmed the notes. Vary which position holds the correct answer.
For each question also give: a one-sentence explanation of why the answer is right; source_quote, the sentence or phrase from the notes that supports the answer, copied word for word and under 30 words; and page, the PDF page number where that quote appears.
The title names the topic of the notes in 2 to 5 words.`;

const quizSchema = {
  type: "object",
  properties: {
    title: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          answer_index: { type: "integer" },
          explanation: { type: "string" },
          source_quote: { type: "string" },
          page: { type: "integer" },
        },
        required: ["question", "options", "answer_index", "explanation", "source_quote", "page"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "questions"],
  additionalProperties: false,
};

type Question = {
  question: string;
  options: string[];
  answer_index: number;
  explanation: string;
  source_quote: string;
  page: number;
};

// Shuffle options so the correct answer isn't always in the same spot.
function shuffleOptions(q: Question): Question {
  const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
  return {
    ...q,
    options: order.map((i) => q.options[i]),
    answer_index: order.indexOf(q.answer_index),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);

  let path: unknown;
  let count: unknown;
  try {
    ({ path, count } = await req.json());
  } catch {
    return json({ error: "Send JSON with the uploaded file's path" }, 400);
  }
  if (
    typeof path !== "string" ||
    !/^uploads\/[A-Za-z0-9._-]+\.pdf$/.test(path)
  ) {
    return json({ error: "That file path isn't valid" }, 400);
  }
  const numQuestions = Math.min(10, Math.max(3, Number(count) || 8));

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return json({ error: "The server is missing its ANTHROPIC_API_KEY secret" }, 500);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: file, error: dlError } = await admin.storage.from("notes").download(path);
  if (dlError || !file) return json({ error: "Couldn't find that upload" }, 404);
  const pdfBase64 = encodeBase64(new Uint8Array(await file.arrayBuffer()));

  const anthropic = new Anthropic({ apiKey });

  let response;
  try {
    // deno-lint-ignore no-explicit-any
    response = await (anthropic.beta.messages.create as any)({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // If a safety classifier declines, the API retries on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: quizSchema },
      },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: pdfBase64 },
            },
            { type: "text", text: `Write a ${numQuestions}-question quiz on these notes.` },
          ],
        },
      ],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return json({ error: "The server's Anthropic API key was rejected" }, 500);
    }
    if (err instanceof Anthropic.RateLimitError) {
      return json({ error: "Too many quizzes at once. Try again in a moment." }, 429);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("Anthropic API error", err.status, err.message);
      return json({ error: "Couldn't read those notes. Try a smaller PDF." }, 502);
    }
    throw err;
  }

  if (response.stop_reason === "refusal") {
    return json({ error: "Couldn't make a quiz from those notes." }, 422);
  }
  if (response.stop_reason === "max_tokens") {
    return json({ error: "Those notes are too long. Try fewer pages." }, 422);
  }

  // deno-lint-ignore no-explicit-any
  const textBlock = [...response.content].reverse().find((b: any) => b.type === "text");
  let parsed: { title: string; questions: Question[] };
  try {
    parsed = JSON.parse(textBlock?.text ?? "");
  } catch {
    return json({ error: "The quiz came back malformed. Try again." }, 502);
  }

  const questions = parsed.questions
    .filter(
      (q) =>
        Array.isArray(q.options) && q.options.length === 4 &&
        Number.isInteger(q.answer_index) && q.answer_index >= 0 && q.answer_index < 4,
    )
    .map(shuffleOptions);
  if (questions.length === 0) {
    return json({ error: "Couldn't find enough in those notes to quiz you on." }, 422);
  }

  const { data: quiz, error: insertError } = await admin
    .from("quizzes")
    .insert({ title: parsed.title || "Your notes", file_path: path, questions })
    .select("id")
    .single();
  if (insertError) {
    console.error("Insert failed", insertError);
    return json({ error: "Couldn't save the quiz" }, 500);
  }

  return json({ id: quiz.id });
});
