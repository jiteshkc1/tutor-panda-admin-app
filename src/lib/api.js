import { assertSupabase } from "./supabaseClient";

const API_KEY_STORAGE = "tutor-panda-admin-api-key";

export function getStoredApiKey() {
  return localStorage.getItem(API_KEY_STORAGE) || "";
}

export function saveStoredApiKey(value) {
  localStorage.setItem(API_KEY_STORAGE, value);
}

export function clearStoredApiKey() {
  localStorage.removeItem(API_KEY_STORAGE);
}

export async function signIn({ email, password }) {
  const supabase = assertSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const supabase = assertSupabase();
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const supabase = assertSupabase();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export function onAuthStateChange(callback) {
  const supabase = assertSupabase();
  const { data } = supabase.auth.onAuthStateChange((_event, session) => callback(session));
  return () => data.subscription.unsubscribe();
}

export async function listSources() {
  const supabase = assertSupabase();
  const { data, error } = await supabase.from("curriculum_sources").select("*").order("source_name");
  if (error) throw error;
  return data || [];
}

export async function saveSource(source, userId) {
  const supabase = assertSupabase();
  const payload = {
    source_name: source.source_name.trim(),
    portal_url: source.portal_url.trim(),
    scraper_type: source.scraper_type,
    notes: source.notes.trim() || null,
    created_by: userId || null,
  };

  const query = supabase.from("curriculum_sources");
  const { data, error } = source.id
    ? await query.update(payload).eq("id", source.id).select("*").single()
    : await query.insert(payload).select("*").single();

  if (error) throw error;
  return data;
}

export async function listBooks(sourceId) {
  const supabase = assertSupabase();
  let query = supabase.from("curriculum_books").select("*").order("class_label").order("subject").order("book_title");
  if (sourceId) {
    query = query.eq("source_id", sourceId);
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function upsertBooks(sourceId, books) {
  const supabase = assertSupabase();
  const payload = books.map((book) => ({
    source_id: sourceId,
    class_label: book.class,
    subject: book.subject,
    book_title: book.book_title,
    pdf_url: book.pdf_url,
    metadata: book.metadata || {},
    last_synced_at: new Date().toISOString(),
  }));

  const { data, error } = await supabase
    .from("curriculum_books")
    .upsert(payload, {
      onConflict: "source_id,class_label,subject,book_title,pdf_url",
    })
    .select("*");

  if (error) throw error;
  return data || [];
}

export async function fetchDashboardData() {
  const supabase = assertSupabase();
  const [sources, books, chapters, sections] = await Promise.all([
    supabase.from("curriculum_sources").select("id", { count: "exact", head: true }),
    supabase.from("curriculum_books").select("id", { count: "exact", head: true }),
    supabase.from("content_chapters").select("id,book_title,subject,class_label,pipeline_status,created_at").order("created_at", { ascending: false }),
    supabase.from("content_sections").select("id,status"),
  ]);

  if (sources.error) throw sources.error;
  if (books.error) throw books.error;
  if (chapters.error) throw chapters.error;
  if (sections.error) throw sections.error;

  const statusCounts = (chapters.data || []).reduce((acc, chapter) => {
    acc[chapter.pipeline_status] = (acc[chapter.pipeline_status] || 0) + 1;
    return acc;
  }, {});

  return {
    totalSources: sources.count || 0,
    totalBooks: books.count || 0,
    totalChapters: chapters.data?.length || 0,
    approvedSections: (sections.data || []).filter((section) => section.status === "approved").length,
    recentChapters: (chapters.data || []).slice(0, 8),
    statusCounts,
  };
}

export async function saveApprovedContent({ draft, sourceMeta, approvedSectionIds, userId }) {
  const supabase = assertSupabase();
  const approvedSections = draft.sections.filter((section) => approvedSectionIds.includes(section.local_id));
  if (!approvedSections.length) {
    throw new Error("Cannot save if zero sections are approved.");
  }

  const { data: chapter, error: chapterError } = await supabase
    .from("content_chapters")
    .insert({
      source_id: sourceMeta.source_id || null,
      source_book_id: sourceMeta.source_book_id || null,
      class_label: sourceMeta.class_label,
      subject: sourceMeta.subject,
      book_title: sourceMeta.book_title,
      chapter_title: sourceMeta.chapter_title,
      pdf_url: sourceMeta.pdf_url || null,
      source_mode: sourceMeta.source_mode,
      parse_status: "parsed",
      pipeline_status: approvedSections.length === draft.sections.length ? "published" : "review",
      chapter_summary_hindi: draft.chapter_summary.chapter_summary_hindi,
      chapter_summary_hinglish: draft.chapter_summary.chapter_summary_hinglish,
      chapter_summary_english: draft.chapter_summary.chapter_summary_english,
      parsed_text_preview: draft.raw_text.slice(0, 12000),
      created_by: userId || null,
    })
    .select("*")
    .single();

  if (chapterError) throw chapterError;

  for (const section of approvedSections) {
    const { data: savedSection, error: sectionError } = await supabase
      .from("content_sections")
      .insert({
        chapter_id: chapter.id,
        section_number: section.section_number,
        title: section.title,
        content_type: section.content_type,
        raw_text: section.raw_text,
        summary_hindi: section.summary_hindi,
        summary_hinglish: section.summary_hinglish,
        summary_english: section.summary_english,
        status: "approved",
      })
      .select("*")
      .single();

    if (sectionError) throw sectionError;

    const questionPayload = section.questions.map((question, index) => ({
      section_id: savedSection.id,
      level: question.level,
      question_index: index + 1,
      question_hindi: question.question_hindi,
      question_hinglish: question.question_hinglish,
      question_english: question.question_english,
      option_a_hindi: question.option_a_hindi,
      option_a_hinglish: question.option_a_hinglish,
      option_a_english: question.option_a_english,
      option_b_hindi: question.option_b_hindi,
      option_b_hinglish: question.option_b_hinglish,
      option_b_english: question.option_b_english,
      option_c_hindi: question.option_c_hindi,
      option_c_hinglish: question.option_c_hinglish,
      option_c_english: question.option_c_english,
      option_d_hindi: question.option_d_hindi,
      option_d_hinglish: question.option_d_hinglish,
      option_d_english: question.option_d_english,
      correct_option: question.correct_option,
      explanation_a_hindi: question.explanation_a_hindi,
      explanation_a_hinglish: question.explanation_a_hinglish,
      explanation_a_english: question.explanation_a_english,
      explanation_b_hindi: question.explanation_b_hindi,
      explanation_b_hinglish: question.explanation_b_hinglish,
      explanation_b_english: question.explanation_b_english,
      explanation_c_hindi: question.explanation_c_hindi,
      explanation_c_hinglish: question.explanation_c_hinglish,
      explanation_c_english: question.explanation_c_english,
      explanation_d_hindi: question.explanation_d_hindi,
      explanation_d_hinglish: question.explanation_d_hinglish,
      explanation_d_english: question.explanation_d_english,
      status: "approved",
    }));

    const { error: questionError } = await supabase.from("content_questions").insert(questionPayload);
    if (questionError) throw questionError;
  }
}
