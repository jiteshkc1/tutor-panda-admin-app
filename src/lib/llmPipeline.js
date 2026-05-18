const OPENAI_ENDPOINT = "https://api.openai.com/v1/chat/completions";
const MODEL = "gpt-4.1-mini";

function parseJsonResponse(content) {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = fenced ? fenced[1].trim() : content.trim();
  return JSON.parse(jsonText);
}

async function callLlm(apiKey, prompt) {
  const response = await fetch(OPENAI_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "Return valid JSON only. No markdown or prose.",
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error?.message || "LLM request failed.");
  }

  const content = payload?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("LLM returned an empty response.");
  }

  return parseJsonResponse(content);
}

export async function runSectionDetection(apiKey, chapterText) {
  const prompt = `Read the following chapter text and identify all distinct sections. For each section return a JSON object with a "sections" array and no markdown:

{
  "sections": [
    {
      "section_number": 1,
      "title": "Section title",
      "content_type": "poem | story | factual | concept | maths",
      "raw_text": "exact text of this section"
    }
  ]
}

content_type rules:
- poem - verse or poetry
- story - narrative prose or fiction
- factual - history, geography, civics, social science explanations
- concept - science concepts and explanations
- maths - any mathematical content including word problems

Detection is at section level. A single chapter may contain mixed content types.

Chapter text:
${chapterText.slice(0, 16000)}`;

  const result = await callLlm(apiKey, prompt);
  return result.sections || [];
}

export async function runSectionSummary(apiKey, section) {
  const prompt = `For the section below, generate a summary in all three languages in one JSON object.

Rules by content_type:
- poem -> return the poem as-is in all three languages (translated, not summarised). Preserve line breaks.
- story -> simplified retelling, preserve moral/theme. Plain language.
- factual -> concise explanation, key facts retained. Simple language.
- concept -> simple explanation + one real-world example relevant to Indian students.
- maths -> concept explanation + one fully worked step-by-step example + key formula or rule called out at the end.

Language rules:
- Hindi - Devanagari script, natural Hindi a Class 6 student speaks
- Hinglish - Roman script, mix of Hindi and English as commonly spoken
- English - Simple English, Class 6 reading level, no complex idioms

Length: 100-200 words per language per section.

Output schema:
{
  "section_id": ${section.section_number},
  "summary_hindi": "...",
  "summary_hinglish": "...",
  "summary_english": "..."
}

Section title: ${section.title}
Content type: ${section.content_type}
Section text:
${section.raw_text.slice(0, 12000)}`;

  return callLlm(apiKey, prompt);
}

export async function runChapterSummary(apiKey, chapterTitle, chapterText) {
  const prompt = `One overall chapter summary in all three languages covering the full arc of the chapter.

150-250 words per language.

Return:
{
  "chapter_summary_hindi": "...",
  "chapter_summary_hinglish": "...",
  "chapter_summary_english": "..."
}

Chapter title: ${chapterTitle}
Chapter text:
${chapterText.slice(0, 16000)}`;

  return callLlm(apiKey, prompt);
}

export async function runQuestionGeneration(apiKey, section, summaries) {
  const prompt = `For the section below, generate 10 MCQ questions per level across 4 levels. Generate in all three languages in one JSON object with a "questions" array.

Levels:
- L1 - Recall: directly retrievable from the summary, zero inference
- L2 - Understand: requires comprehension of concept or story
- L3 - Apply: use the concept in a new simple scenario
- L4 - Think Deeper: inference, implication, connecting ideas

Rules:
- All 4 options (A/B/C/D) must be plausible
- For maths: distractors must be common calculation mistakes
- For poem/story: L3/L4 use implication framing
- L1 must never be answerable without reading the summary

Schema per question:
{
  "section_id": ${section.section_number},
  "level": "L1",
  "question_hindi": "...",
  "question_hinglish": "...",
  "question_english": "...",
  "option_a_hindi": "...",
  "option_a_hinglish": "...",
  "option_a_english": "...",
  "option_b_hindi": "...",
  "option_b_hinglish": "...",
  "option_b_english": "...",
  "option_c_hindi": "...",
  "option_c_hinglish": "...",
  "option_c_english": "...",
  "option_d_hindi": "...",
  "option_d_hinglish": "...",
  "option_d_english": "...",
  "correct_option": "A",
  "explanation_a_hindi": "...",
  "explanation_a_hinglish": "...",
  "explanation_a_english": "...",
  "explanation_b_hindi": "...",
  "explanation_b_hinglish": "...",
  "explanation_b_english": "...",
  "explanation_c_hindi": "...",
  "explanation_c_hinglish": "...",
  "explanation_c_english": "...",
  "explanation_d_hindi": "...",
  "explanation_d_hinglish": "...",
  "explanation_d_english": "..."
}

Section title: ${section.title}
Content type: ${section.content_type}
Hindi summary:
${summaries.summary_hindi}

Hinglish summary:
${summaries.summary_hinglish}

English summary:
${summaries.summary_english}`;

  const result = await callLlm(apiKey, prompt);
  return result.questions || [];
}
