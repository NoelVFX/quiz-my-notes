// Turns an uploaded PDF of notes (in the private "notes" bucket) into a quiz,
// saves it to the quizzes table and returns its id.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import OpenAI from "npm:openai";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

// Set an OPENAI_MODEL secret to use a different model.
const MODEL = Deno.env.get("OPENAI_MODEL") ?? "gpt-5-mini";
const IS_REASONING_MODEL = /^(gpt-5|o\d)/.test(MODEL);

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
  const numQuestions = Math.min(10, Math.max(1, Math.round(Number(count)) || 8));

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return json({ error: "The server is missing its OPENAI_API_KEY secret" }, 500);
  }

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const { data: file, error: dlError } = await admin.storage.from("notes").download(path);
  if (dlError || !file) return json({ error: "Couldn't find that upload" }, 404);
  const pdfBase64 = encodeBase64(new Uint8Array(await file.arrayBuffer()));

  const openai = new OpenAI({ apiKey });

  let response;
  try {
    // deno-lint-ignore no-explicit-any
    response = await openai.responses.create({
      model: MODEL,
      instructions: SYSTEM,
      max_output_tokens: 16000,
      // Reasoning models think before answering; keep it light so quizzes come back fast.
      ...(IS_REASONING_MODEL ? { reasoning: { effort: "low" } } : {}),
      text: {
        format: { type: "json_schema", name: "quiz", schema: quizSchema, strict: true },
      },
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_file",
              filename: "notes.pdf",
              file_data: `data:application/pdf;base64,${pdfBase64}`,
            },
            { type: "input_text", text: `Write a ${numQuestions}-question quiz on these notes.` },
          ],
        },
      ],
    } as any);
  } catch (err) {
    if (err instanceof OpenAI.AuthenticationError) {
      return json({ error: "The server's OpenAI API key was rejected" }, 500);
    }
    if (err instanceof OpenAI.RateLimitError) {
      // deno-lint-ignore no-explicit-any
      if ((err as any).code === "insufficient_quota") {
        return json({ error: "The OpenAI account is out of credits" }, 500);
      }
      return json({ error: "Too many quizzes at once. Try again in a moment." }, 429);
    }
    if (err instanceof OpenAI.APIError) {
      console.error("OpenAI API error", err.status, err.message);
      return json({ error: "Couldn't read those notes. Try a smaller PDF." }, 502);
    }
    throw err;
  }

  if (response.status === "incomplete") {
    const tooLong = response.incomplete_details?.reason === "max_output_tokens";
    return json(
      { error: tooLong ? "Those notes are too long. Try fewer pages." : "Couldn't make a quiz from those notes." },
      422,
    );
  }
  // deno-lint-ignore no-explicit-any
  const refused = response.output?.some((item: any) =>
    // deno-lint-ignore no-explicit-any
    item.type === "message" && item.content?.some((c: any) => c.type === "refusal")
  );
  if (refused) return json({ error: "Couldn't make a quiz from those notes." }, 422);

  let parsed: { title: string; questions: Question[] };
  try {
    parsed = JSON.parse(response.output_text ?? "");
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
