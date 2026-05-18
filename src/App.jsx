import { useEffect, useMemo, useState } from "react";
import {
  clearStoredApiKey,
  fetchDashboardData,
  getSession,
  getStoredApiKey,
  listBooks,
  listSources,
  onAuthStateChange,
  saveApprovedContent,
  saveSource,
  saveStoredApiKey,
  signIn,
  signOut,
  upsertBooks,
} from "./lib/api";
import { parsePdfFromFile, parsePdfFromUrl } from "./lib/pdfParser";
import { runChapterSummary, runQuestionGeneration, runSectionDetection, runSectionSummary } from "./lib/llmPipeline";
import { scrapeBooks } from "./scrapers";

const pages = [
  { id: "dashboard", label: "Dashboard" },
  { id: "generate", label: "Generate Content" },
  { id: "review", label: "Review Content" },
  { id: "sources", label: "Settings > Curriculum Sources" },
  { id: "api", label: "Settings > API Keys" },
];

const stageTemplate = [
  { id: 1, label: "Section Detection", status: "pending", error: "" },
  { id: 2, label: "Section Summaries", status: "pending", error: "" },
  { id: 3, label: "Chapter Summary", status: "pending", error: "" },
  { id: 4, label: "Question Generation", status: "pending", error: "" },
];

const emptySource = {
  id: "",
  source_name: "",
  portal_url: "",
  scraper_type: "ncert",
  notes: "",
};

const emptyManualBook = {
  class: "",
  subject: "",
  book_title: "",
  pdf_url: "",
};

const emptyGenerator = {
  sourceMode: "curriculum",
  selectedSourceId: "",
  selectedBookId: "",
  pastedUrl: "",
  uploadedFile: null,
  chapterTitle: "",
};

function updateStage(stages, id, patch) {
  return stages.map((stage) => (stage.id === id ? { ...stage, ...patch } : stage));
}

function levelCounts(questions) {
  return ["L1", "L2", "L3", "L4"].map((level) => ({
    level,
    count: questions.filter((question) => question.level === level).length,
  }));
}

function groupedQuestions(questions) {
  return ["L1", "L2", "L3", "L4"].map((level) => ({
    level,
    questions: questions.filter((question) => question.level === level),
  }));
}

function buildDraft({ rawText, sections, summariesBySection, chapterSummary }) {
  return {
    raw_text: rawText,
    chapter_summary: chapterSummary,
    sections: sections.map((section) => ({
      ...section,
      local_id: crypto.randomUUID(),
      ...summariesBySection[section.section_number],
      questions: [],
    })),
  };
}

function Shell({ children, currentPage, onNavigate, onSignOut, userEmail }) {
  return (
    <div className="min-h-screen bg-panda-cream">
      <div className="mx-auto grid min-h-screen max-w-[1600px] lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="border-b border-panda-sand bg-white/70 px-4 py-6 backdrop-blur lg:min-h-screen lg:border-b-0 lg:border-r lg:px-6">
          <div className="mb-6">
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Tutor Panda</p>
            <h1 className="mt-2 text-2xl font-extrabold text-panda-ink">Admin App</h1>
            <p className="mt-2 text-sm text-slate-500">Generate, review, and publish adaptive learning content.</p>
          </div>

          <nav className="grid gap-3">
            {pages.map((page) => (
              <button
                key={page.id}
                className={`nav-button ${currentPage === page.id ? "nav-button-active" : "nav-button-idle"}`}
                onClick={() => onNavigate(page.id)}
                type="button"
              >
                {page.label}
              </button>
            ))}
          </nav>

          <div className="mt-6 rounded-3xl border border-panda-sand bg-white p-4 text-sm text-slate-500">
            <p className="font-semibold text-panda-ink">{userEmail}</p>
            <button className="secondary-button mt-4 w-full" onClick={onSignOut} type="button">
              Sign Out
            </button>
          </div>
        </aside>

        <main className="px-4 py-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}

function LoginView({ busy, error, onSubmit }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  return (
    <div className="flex min-h-screen items-center justify-center bg-panda-cream px-4 py-10">
      <div className="card w-full max-w-xl p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Tutor Panda</p>
        <h1 className="mt-3 text-3xl font-extrabold text-panda-ink">Admin Login</h1>
        <p className="mt-3 text-sm leading-7 text-slate-500">
          Use your Supabase email and password to manage curriculum sources, generate chapter content, and publish reviewed sections.
        </p>

        <div className="mt-6 grid gap-4">
          <label className="grid gap-2">
            <span className="text-sm font-semibold text-slate-600">Email</span>
            <input className="field-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>

          <label className="grid gap-2">
            <span className="text-sm font-semibold text-slate-600">Password</span>
            <input className="field-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
        </div>

        {error ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}

        <button className="primary-button mt-6 w-full" disabled={busy} onClick={() => onSubmit({ email, password })} type="button">
          {busy ? "Signing in..." : "Sign In"}
        </button>
      </div>
    </div>
  );
}

function DashboardView({ data, loading }) {
  const metrics = [
    ["Curriculum Sources", data.totalSources || 0],
    ["Synced Books", data.totalBooks || 0],
    ["Saved Chapters", data.totalChapters || 0],
    ["Approved Sections", data.approvedSections || 0],
  ];

  return (
    <section className="grid gap-6">
      <header className="card p-6">
        <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Dashboard</p>
        <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">Content status across books</h2>
      </header>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {metrics.map(([label, value]) => (
          <article className="card p-5" key={label}>
            <p className="text-sm text-slate-500">{label}</p>
            <strong className="mt-3 block text-4xl font-extrabold text-orange-700">{loading ? "..." : value}</strong>
          </article>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <article className="card p-6">
          <h3 className="text-lg font-bold text-panda-ink">Pipeline Status</h3>
          <div className="mt-4 grid gap-3">
            {Object.entries(data.statusCounts || {}).length ? (
              Object.entries(data.statusCounts).map(([status, count]) => (
                <div className="flex items-center justify-between rounded-2xl border border-panda-sand bg-panda-cream px-4 py-3" key={status}>
                  <span className="capitalize text-slate-600">{status}</span>
                  <strong className="text-panda-ink">{count}</strong>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">No published data yet.</p>
            )}
          </div>
        </article>

        <article className="card p-6">
          <h3 className="text-lg font-bold text-panda-ink">Recent Chapters</h3>
          <div className="mt-4 grid gap-3">
            {(data.recentChapters || []).length ? (
              data.recentChapters.map((chapter) => (
                <div className="rounded-2xl border border-panda-sand bg-panda-cream px-4 py-3" key={chapter.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-panda-ink">{chapter.book_title}</p>
                      <p className="text-sm text-slate-500">
                        {chapter.class_label} • {chapter.subject}
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold capitalize text-orange-700">
                      {chapter.pipeline_status}
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-slate-500">Generated chapters will show up here after save.</p>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}

function ApiKeyView({ apiKey, feedback, onChange, onClear, onSave, showKey, setShowKey }) {
  return (
    <section className="grid gap-6">
      <header className="card p-6">
        <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Settings</p>
        <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">API Keys</h2>
      </header>

      <article className="card p-6">
        <p className="text-sm leading-7 text-slate-500">
          Store the LLM API key in <code>localStorage</code> only. It is used client-side and never written to Supabase.
        </p>

        <div className="mt-5 flex flex-col gap-4 md:flex-row">
          <label className="grid flex-1 gap-2">
            <span className="text-sm font-semibold text-slate-600">LLM API Key</span>
            <input
              className="field-input"
              type={showKey ? "text" : "password"}
              value={apiKey}
              onChange={(event) => onChange(event.target.value)}
              placeholder="sk-..."
            />
          </label>
          <button className="secondary-button md:self-end" onClick={() => setShowKey((value) => !value)} type="button">
            {showKey ? "Hide" : "Show"}
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3 md:flex-row">
          <button className="primary-button" onClick={onSave} type="button">
            Save Key
          </button>
          <button className="secondary-button" onClick={onClear} type="button">
            Clear Key
          </button>
        </div>

        {feedback ? <p className="mt-4 rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{feedback}</p> : null}
      </article>
    </section>
  );
}

function SourcesView({
  books,
  manualBook,
  onEditSource,
  onManualBookChange,
  onManualBookSave,
  onSaveSource,
  onSourceChange,
  onUpdateBooks,
  selectedSource,
  sourceForm,
  sourceMessage,
  sources,
}) {
  return (
    <section className="grid gap-6">
      <header className="card p-6">
        <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Settings</p>
        <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">Curriculum Sources</h2>
      </header>

      <div className="grid gap-4 xl:grid-cols-2">
        <article className="card p-6">
          <h3 className="text-lg font-bold text-panda-ink">Add a Source</h3>
          <div className="mt-5 grid gap-4">
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Source Name</span>
              <input className="field-input" value={sourceForm.source_name} onChange={(event) => onSourceChange("source_name", event.target.value)} />
            </label>
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Portal URL</span>
              <input className="field-input" value={sourceForm.portal_url} onChange={(event) => onSourceChange("portal_url", event.target.value)} />
            </label>
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Scraper Type</span>
              <select className="field-input" value={sourceForm.scraper_type} onChange={(event) => onSourceChange("scraper_type", event.target.value)}>
                <option value="ncert">ncert</option>
                <option value="custom">custom</option>
              </select>
            </label>
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Notes</span>
              <textarea className="field-input min-h-28" value={sourceForm.notes} onChange={(event) => onSourceChange("notes", event.target.value)} />
            </label>
          </div>

          <button className="primary-button mt-5" onClick={onSaveSource} type="button">
            {sourceForm.id ? "Update Source" : "Save Source"}
          </button>

          {sourceMessage ? <p className="mt-4 rounded-2xl bg-orange-50 px-4 py-3 text-sm text-orange-700">{sourceMessage}</p> : null}
        </article>

        <article className="card p-6">
          <h3 className="text-lg font-bold text-panda-ink">Available Sources</h3>
          <div className="mt-5 grid gap-3">
            {sources.map((source) => (
              <button
                className="flex items-center justify-between rounded-2xl border border-panda-sand bg-panda-cream px-4 py-3 text-left"
                key={source.id}
                onClick={() => onEditSource(source)}
                type="button"
              >
                <div>
                  <p className="font-semibold text-panda-ink">{source.source_name}</p>
                  <p className="text-sm text-slate-500">{source.portal_url}</p>
                </div>
                <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-orange-700">
                  {source.scraper_type}
                </span>
              </button>
            ))}
          </div>
        </article>
      </div>

      {selectedSource ? (
        <article className="card p-6">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h3 className="text-lg font-bold text-panda-ink">{selectedSource.source_name}</h3>
              <p className="text-sm text-slate-500">{selectedSource.portal_url}</p>
            </div>
            <button className="secondary-button" onClick={() => onUpdateBooks(selectedSource)} type="button">
              Update Books
            </button>
          </div>

          {selectedSource.scraper_type === "custom" ? (
            <div className="mt-5 rounded-3xl border border-panda-sand bg-panda-cream p-5">
              <p className="text-sm text-slate-500">
                Custom scraper not yet configured for this source. Add PDF entries manually below.
              </p>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {[
                  ["class", "Class"],
                  ["subject", "Subject"],
                  ["book_title", "Book Title"],
                  ["pdf_url", "PDF URL"],
                ].map(([field, label]) => (
                  <label className="grid gap-2" key={field}>
                    <span className="text-sm font-semibold text-slate-600">{label}</span>
                    <input className="field-input" value={manualBook[field]} onChange={(event) => onManualBookChange(field, event.target.value)} />
                  </label>
                ))}
              </div>
              <button className="primary-button mt-4" onClick={() => onManualBookSave(selectedSource)} type="button">
                Save Manual Book
              </button>
            </div>
          ) : null}

          <div className="mt-5 overflow-hidden rounded-3xl border border-panda-sand">
            <div className="grid gap-3 bg-panda-cream px-4 py-3 text-xs font-bold uppercase tracking-[0.18em] text-slate-500 md:grid-cols-[0.8fr_1fr_1.5fr_1fr_0.8fr]">
              <span>Class</span>
              <span>Subject</span>
              <span>Book Title</span>
              <span>PDF URL</span>
              <span>Last Updated</span>
            </div>
            <div className="grid gap-px bg-panda-sand">
              {books.length ? (
                books.map((book) => (
                  <div className="grid gap-3 bg-white px-4 py-4 text-sm text-slate-600 md:grid-cols-[0.8fr_1fr_1.5fr_1fr_0.8fr]" key={book.id}>
                    <span>{book.class_label}</span>
                    <span>{book.subject}</span>
                    <span>{book.book_title}</span>
                    <a className="text-orange-700 underline" href={book.pdf_url} rel="noreferrer" target="_blank">
                      Open PDF
                    </a>
                    <span>{new Date(book.updated_at).toLocaleDateString()}</span>
                  </div>
                ))
              ) : (
                <div className="bg-white px-4 py-4 text-sm text-slate-500">No books saved for this source yet.</div>
              )}
            </div>
          </div>
        </article>
      ) : null}
    </section>
  );
}

function GenerateView({
  books,
  generator,
  onChange,
  onParse,
  onRunPipeline,
  parseBusy,
  parseError,
  parsedText,
  pipelineBusy,
  stages,
  sources,
}) {
  const filteredBooks = books.filter((book) => !generator.selectedSourceId || book.source_id === generator.selectedSourceId);
  const selectedBook = filteredBooks.find((book) => book.id === generator.selectedBookId);

  return (
    <section className="grid gap-6">
      <header className="card p-6">
        <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Generate Content</p>
        <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">Parse a PDF and run the 4-stage pipeline</h2>
      </header>

      <article className="card p-6">
        <h3 className="text-lg font-bold text-panda-ink">Step 1: Choose PDF Source</h3>
        <div className="mt-4 flex flex-wrap gap-3">
          {[
            ["curriculum", "Select from Curriculum"],
            ["url", "Paste URL"],
            ["upload", "Upload PDF"],
          ].map(([mode, label]) => (
            <button
              className={generator.sourceMode === mode ? "primary-button" : "secondary-button"}
              key={mode}
              onClick={() => onChange("sourceMode", mode)}
              type="button"
            >
              {label}
            </button>
          ))}
        </div>

        {generator.sourceMode === "curriculum" ? (
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Source</span>
              <select
                className="field-input"
                value={generator.selectedSourceId}
                onChange={(event) => {
                  onChange("selectedSourceId", event.target.value);
                  onChange("selectedBookId", "");
                }}
              >
                <option value="">Select source</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.source_name}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-2">
              <span className="text-sm font-semibold text-slate-600">Book</span>
              <select className="field-input" value={generator.selectedBookId} onChange={(event) => onChange("selectedBookId", event.target.value)}>
                <option value="">Select book</option>
                {filteredBooks.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.class_label} • {book.subject} • {book.book_title}
                  </option>
                ))}
              </select>
            </label>

            <label className="grid gap-2 md:col-span-2">
              <span className="text-sm font-semibold text-slate-600">PDF URL</span>
              <input className="field-input" readOnly value={selectedBook?.pdf_url || ""} />
            </label>
          </div>
        ) : null}

        {generator.sourceMode === "url" ? (
          <label className="mt-5 grid gap-2">
            <span className="text-sm font-semibold text-slate-600">PDF URL</span>
            <input className="field-input" value={generator.pastedUrl} onChange={(event) => onChange("pastedUrl", event.target.value)} />
          </label>
        ) : null}

        {generator.sourceMode === "upload" ? (
          <label className="mt-5 grid gap-2">
            <span className="text-sm font-semibold text-slate-600">Upload PDF</span>
            <input className="field-input" accept=".pdf,application/pdf" onChange={(event) => onChange("uploadedFile", event.target.files?.[0] || null)} type="file" />
          </label>
        ) : null}

        <label className="mt-5 grid gap-2">
          <span className="text-sm font-semibold text-slate-600">Chapter Title</span>
          <input className="field-input" value={generator.chapterTitle} onChange={(event) => onChange("chapterTitle", event.target.value)} />
        </label>

        <div className="mt-5 flex flex-col gap-3 md:flex-row">
          <button className="primary-button" disabled={parseBusy} onClick={onParse} type="button">
            {parseBusy ? "Parsing..." : "Parse PDF"}
          </button>
          <button className="secondary-button" disabled={!parsedText || pipelineBusy} onClick={onRunPipeline} type="button">
            {pipelineBusy ? "Running Pipeline..." : "Run LLM Pipeline"}
          </button>
        </div>

        {parseError ? <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{parseError}</p> : null}

        <details className="mt-5 rounded-3xl border border-panda-sand bg-panda-cream p-4" open={Boolean(parsedText)}>
          <summary className="cursor-pointer text-sm font-semibold text-panda-ink">Extracted text preview</summary>
          <pre className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-slate-600">
            {parsedText ? parsedText.slice(0, 2000) : "Parse a PDF first to inspect the extracted text."}
          </pre>
        </details>
      </article>

      <article className="card p-6">
        <h3 className="text-lg font-bold text-panda-ink">Step 2: LLM Pipeline</h3>
        <div className="mt-4 grid gap-3">
          {stages.map((stage) => (
            <div className="rounded-2xl border border-panda-sand bg-panda-cream px-4 py-4" key={stage.id}>
              <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="font-semibold text-panda-ink">{stage.label}</p>
                  <p className="text-sm capitalize text-slate-500">Status: {stage.status}</p>
                </div>
                {stage.error ? <span className="text-sm text-rose-700">{stage.error}</span> : null}
              </div>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

function ReviewView({
  approvedSectionIds,
  draft,
  language,
  onApproveAll,
  onLanguageChange,
  onSave,
  onToggleApprove,
  onUpdateChapterSummary,
  onUpdateQuestion,
  onUpdateSection,
  saveBusy,
  saveError,
}) {
  if (!draft) {
    return (
      <section className="grid gap-6">
        <header className="card p-6">
          <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Review Content</p>
          <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">Review and publish</h2>
        </header>
        <article className="card p-6 text-sm text-slate-500">
          Complete the 4 stages on the Generate Content page and the review screen will populate here.
        </article>
      </section>
    );
  }

  return (
    <section className="grid gap-6">
      <header className="card p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-panda-teal">Review Content</p>
            <h2 className="mt-2 text-3xl font-extrabold text-panda-ink">Teacher review and approval</h2>
          </div>
          <span className="rounded-full bg-panda-cream px-4 py-2 text-sm font-semibold text-orange-700">
            {approvedSectionIds.length} of {draft.sections.length} approved
          </span>
        </div>
      </header>

      <article className="card p-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h3 className="text-lg font-bold text-panda-ink">Chapter Summary</h3>
          <div className="flex flex-wrap gap-2">
            {["english", "hinglish", "hindi"].map((option) => (
              <button
                className={language === option ? "primary-button px-4 py-2 text-xs" : "secondary-button px-4 py-2 text-xs"}
                key={option}
                onClick={() => onLanguageChange(option)}
                type="button"
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        <textarea
          className="field-input mt-4 min-h-40"
          value={draft.chapter_summary[`chapter_summary_${language}`] || ""}
          onChange={(event) => onUpdateChapterSummary(`chapter_summary_${language}`, event.target.value)}
        />
      </article>

      <div className="grid gap-4">
        {draft.sections.map((section) => {
          const warnings = levelCounts(section.questions).filter((item) => item.count < 10);
          return (
            <article className="card p-6" key={section.local_id}>
              <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-panda-cream px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] text-panda-teal">
                      {section.content_type}
                    </span>
                    <h3 className="text-lg font-bold text-panda-ink">
                      Section {section.section_number}: {section.title}
                    </h3>
                  </div>
                  <p className="mt-2 text-sm text-slate-500">Raw text kept for teacher verification before publishing.</p>
                </div>
                <button className={approvedSectionIds.includes(section.local_id) ? "primary-button" : "secondary-button"} onClick={() => onToggleApprove(section.local_id)} type="button">
                  {approvedSectionIds.includes(section.local_id) ? "Approved" : "Approve Section"}
                </button>
              </div>

              {warnings.length ? (
                <p className="mt-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-700">
                  Warning: {warnings.map((item) => `${item.level} has ${item.count} questions`).join(", ")}.
                </p>
              ) : null}

              <label className="mt-5 grid gap-2">
                <span className="text-sm font-semibold text-slate-600">Summary ({language})</span>
                <textarea
                  className="field-input min-h-36"
                  value={section[`summary_${language}`] || ""}
                  onChange={(event) => onUpdateSection(section.local_id, `summary_${language}`, event.target.value)}
                />
              </label>

              <div className="mt-5 grid gap-4">
                {groupedQuestions(section.questions).map((group) => (
                  <details className="rounded-3xl border border-panda-sand bg-panda-cream p-4" key={`${section.local_id}-${group.level}`} open>
                    <summary className="cursor-pointer text-sm font-semibold text-panda-ink">
                      {group.level} • {group.questions.length} questions
                    </summary>
                    <div className="mt-4 grid gap-4">
                      {group.questions.map((question) => (
                        <div className="rounded-3xl border border-panda-sand bg-white p-4" key={question.local_id}>
                          <label className="grid gap-2">
                            <span className="text-sm font-semibold text-slate-600">Question ({language})</span>
                            <textarea
                              className="field-input min-h-24"
                              value={question[`question_${language}`] || ""}
                              onChange={(event) => onUpdateQuestion(section.local_id, question.local_id, `question_${language}`, event.target.value)}
                            />
                          </label>

                          <div className="mt-4 grid gap-4 md:grid-cols-2">
                            {["a", "b", "c", "d"].map((option) => (
                              <label className="grid gap-2" key={`${question.local_id}-${option}`}>
                                <span className="text-sm font-semibold text-slate-600">Option {option.toUpperCase()} ({language})</span>
                                <input
                                  className="field-input"
                                  value={question[`option_${option}_${language}`] || ""}
                                  onChange={(event) => onUpdateQuestion(section.local_id, question.local_id, `option_${option}_${language}`, event.target.value)}
                                />
                              </label>
                            ))}
                          </div>

                          <div className="mt-4 grid gap-4 md:grid-cols-[220px_1fr_1fr]">
                            <label className="grid gap-2">
                              <span className="text-sm font-semibold text-slate-600">Correct Option</span>
                              <select className="field-input" value={question.correct_option} onChange={(event) => onUpdateQuestion(section.local_id, question.local_id, "correct_option", event.target.value)}>
                                {["A", "B", "C", "D"].map((option) => (
                                  <option key={option} value={option}>
                                    {option}
                                  </option>
                                ))}
                              </select>
                            </label>

                            {["a", "b", "c", "d"].map((option) => (
                              <label className="grid gap-2 md:col-span-2" key={`${question.local_id}-exp-${option}`}>
                                <span className="text-sm font-semibold text-slate-600">Explanation {option.toUpperCase()} ({language})</span>
                                <textarea
                                  className="field-input min-h-20"
                                  value={question[`explanation_${option}_${language}`] || ""}
                                  onChange={(event) => onUpdateQuestion(section.local_id, question.local_id, `explanation_${option}_${language}`, event.target.value)}
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            </article>
          );
        })}
      </div>

      {saveError ? <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{saveError}</p> : null}

      <div className="flex flex-col gap-3 md:flex-row">
        <button className="secondary-button" onClick={onApproveAll} type="button">
          Approve All Sections
        </button>
        <button className="primary-button" disabled={saveBusy} onClick={onSave} type="button">
          {saveBusy ? "Saving..." : "Save to Supabase"}
        </button>
      </div>
    </section>
  );
}

export default function App() {
  const [page, setPage] = useState("dashboard");
  const [session, setSession] = useState(null);
  const [authBusy, setAuthBusy] = useState(true);
  const [authError, setAuthError] = useState("");
  const [dashboardData, setDashboardData] = useState({});
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [sources, setSources] = useState([]);
  const [books, setBooks] = useState([]);
  const [sourceForm, setSourceForm] = useState(emptySource);
  const [sourceMessage, setSourceMessage] = useState("");
  const [manualBook, setManualBook] = useState(emptyManualBook);
  const [apiKey, setApiKey] = useState(getStoredApiKey());
  const [apiFeedback, setApiFeedback] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [generator, setGenerator] = useState(emptyGenerator);
  const [parseBusy, setParseBusy] = useState(false);
  const [parseError, setParseError] = useState("");
  const [parsedText, setParsedText] = useState("");
  const [stages, setStages] = useState(stageTemplate);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  const [draft, setDraft] = useState(null);
  const [pipelineCache, setPipelineCache] = useState({});
  const [reviewLanguage, setReviewLanguage] = useState("english");
  const [approvedSectionIds, setApprovedSectionIds] = useState([]);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState("");

  const selectedSource = useMemo(
    () => sources.find((source) => source.id === sourceForm.id) || null,
    [sourceForm.id, sources]
  );

  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        const nextSession = await getSession();
        if (mounted) {
          setSession(nextSession);
        }
      } catch (error) {
        if (mounted) {
          setAuthError(error.message || "Could not restore session.");
        }
      } finally {
        if (mounted) {
          setAuthBusy(false);
        }
      }
    }

    bootstrap();
    const unsubscribe = onAuthStateChange((nextSession) => setSession(nextSession));

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    loadInitialData();
  }, [session]);

  async function loadInitialData() {
    const [sourcesResult, booksResult] = await Promise.all([listSources(), listBooks()]);
    setSources(sourcesResult);
    setBooks(booksResult);
    await refreshDashboard();
  }

  async function refreshDashboard() {
    setDashboardLoading(true);
    try {
      const data = await fetchDashboardData();
      setDashboardData(data);
    } finally {
      setDashboardLoading(false);
    }
  }

  async function handleSignIn(credentials) {
    setAuthBusy(true);
    setAuthError("");
    try {
      await signIn(credentials);
    } catch (error) {
      setAuthError(error.message || "Sign in failed.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut();
  }

  async function handleSaveSource() {
    const saved = await saveSource(sourceForm, session?.user?.id);
    setSourceMessage(`${saved.source_name} saved.`);
    setSourceForm({
      id: saved.id,
      source_name: saved.source_name,
      portal_url: saved.portal_url,
      scraper_type: saved.scraper_type,
      notes: saved.notes || "",
    });
    const [sourcesResult, booksResult] = await Promise.all([listSources(), listBooks()]);
    setSources(sourcesResult);
    setBooks(booksResult);
  }

  async function handleUpdateBooks(source) {
    setSourceMessage("Updating books...");

    if (source.scraper_type === "custom") {
      setSourceMessage("Custom scraper not yet configured for this source. Add PDF entries manually below.");
      return;
    }

    try {
      const scraped = await scrapeBooks({
        portalUrl: source.portal_url,
        scraperType: source.scraper_type,
      });
      await upsertBooks(source.id, scraped);
      setBooks(await listBooks());
      setSourceMessage(`Updated ${scraped.length} books for ${source.source_name}.`);
    } catch (error) {
      setSourceMessage(error.message || "Could not reach portal. Check URL or try again.");
    }
  }

  async function handleSaveManualBook(source) {
    await upsertBooks(source.id, [manualBook]);
    setManualBook(emptyManualBook);
    setBooks(await listBooks());
    setSourceMessage("Manual book entry saved.");
  }

  async function handleParse() {
    setParseBusy(true);
    setParseError("");
    setParsedText("");

    try {
      let text = "";
      if (generator.sourceMode === "curriculum") {
        const selectedBook = books.find((book) => book.id === generator.selectedBookId);
        if (!selectedBook?.pdf_url) {
          throw new Error("Select a curriculum book first.");
        }
        text = await parsePdfFromUrl(selectedBook.pdf_url);
      } else if (generator.sourceMode === "url") {
        if (!generator.pastedUrl.trim()) {
          throw new Error("Paste a PDF URL first.");
        }
        text = await parsePdfFromUrl(generator.pastedUrl.trim());
      } else {
        if (!generator.uploadedFile) {
          throw new Error("Upload a PDF file first.");
        }
        text = await parsePdfFromFile(generator.uploadedFile);
      }

      setParsedText(text);
      setStages(stageTemplate);
      setDraft(null);
      setPipelineCache({});
      setApprovedSectionIds([]);
    } catch (error) {
      setParseError(error.message || "PDF parse failure.");
    } finally {
      setParseBusy(false);
    }
  }

  async function handleRunPipeline() {
    if (!apiKey.trim()) {
      setParseError("Save an API key in Settings > API Keys first.");
      return;
    }
    if (!parsedText.trim()) {
      setParseError("Parse a PDF before running the pipeline.");
      return;
    }

    let nextStages = stageTemplate;
    setPipelineBusy(true);
    setSaveError("");

    try {
      nextStages = updateStage(nextStages, 1, { status: "running", error: "" });
      setStages(nextStages);
      const sections = await runSectionDetection(apiKey, parsedText);
      nextStages = updateStage(nextStages, 1, { status: "done" });
      setStages(nextStages);

      nextStages = updateStage(nextStages, 2, { status: "running", error: "" });
      setStages(nextStages);
      const summariesBySection = {};
      for (const section of sections) {
        summariesBySection[section.section_number] = await runSectionSummary(apiKey, section);
      }
      nextStages = updateStage(nextStages, 2, { status: "done" });
      setStages(nextStages);

      nextStages = updateStage(nextStages, 3, { status: "running", error: "" });
      setStages(nextStages);
      const chapterSummary = await runChapterSummary(apiKey, generator.chapterTitle || "Untitled Chapter", parsedText);
      nextStages = updateStage(nextStages, 3, { status: "done" });
      setStages(nextStages);

      nextStages = updateStage(nextStages, 4, { status: "running", error: "" });
      setStages(nextStages);
      const nextDraft = buildDraft({
        rawText: parsedText,
        sections,
        summariesBySection,
        chapterSummary,
      });

      const sectionsWithQuestions = [];
      for (const section of nextDraft.sections) {
        const questions = await runQuestionGeneration(apiKey, section, summariesBySection[section.section_number]);
        sectionsWithQuestions.push({
          ...section,
          questions: questions.map((question) => ({
            ...question,
            local_id: crypto.randomUUID(),
          })),
        });
      }

      setDraft({
        ...nextDraft,
        sections: sectionsWithQuestions,
      });
      setPipelineCache({
        sections,
        summariesBySection,
        chapterSummary,
      });
      setApprovedSectionIds([]);
      setPage("review");
      nextStages = updateStage(nextStages, 4, { status: "done" });
      setStages(nextStages);
    } catch (error) {
      const runningStage = nextStages.find((stage) => stage.status === "running");
      if (runningStage) {
        nextStages = updateStage(nextStages, runningStage.id, { status: "error", error: error.message || "Stage failed." });
        setStages(nextStages);
      }
    } finally {
      setPipelineBusy(false);
    }
  }

  function updateSection(sectionId, field, value) {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.local_id === sectionId ? { ...section, [field]: value } : section
      ),
    }));
  }

  function updateQuestion(sectionId, questionId, field, value) {
    setDraft((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.local_id === sectionId
          ? {
              ...section,
              questions: section.questions.map((question) =>
                question.local_id === questionId ? { ...question, [field]: value } : question
              ),
            }
          : section
      ),
    }));
  }

  async function handleSaveApprovedContent() {
    setSaveBusy(true);
    setSaveError("");

    try {
      const selectedBook = books.find((book) => book.id === generator.selectedBookId);
      await saveApprovedContent({
        draft,
        approvedSectionIds,
        sourceMeta: {
          source_id: selectedBook?.source_id || null,
          source_book_id: selectedBook?.id || null,
          class_label: selectedBook?.class_label || "Class Unknown",
          subject: selectedBook?.subject || "Unknown Subject",
          book_title: selectedBook?.book_title || generator.chapterTitle || "Uploaded Book",
          chapter_title: generator.chapterTitle || selectedBook?.book_title || "Untitled Chapter",
          pdf_url:
            selectedBook?.pdf_url ||
            (generator.sourceMode === "url" ? generator.pastedUrl : generator.uploadedFile?.name || null),
          source_mode: generator.sourceMode,
        },
        userId: session?.user?.id,
      });
      await refreshDashboard();
    } catch (error) {
      setSaveError(error.message || "Supabase save failure.");
    } finally {
      setSaveBusy(false);
    }
  }

  if (authBusy) {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Loading...</div>;
  }

  if (!session) {
    return <LoginView busy={authBusy} error={authError} onSubmit={handleSignIn} />;
  }

  return (
    <Shell currentPage={page} onNavigate={setPage} onSignOut={handleSignOut} userEmail={session.user.email}>
      {page === "dashboard" ? <DashboardView data={dashboardData} loading={dashboardLoading} /> : null}

      {page === "api" ? (
        <ApiKeyView
          apiKey={apiKey}
          feedback={apiFeedback}
          onChange={setApiKey}
          onClear={() => {
            clearStoredApiKey();
            setApiKey("");
            setApiFeedback("API key cleared from localStorage.");
          }}
          onSave={() => {
            saveStoredApiKey(apiKey);
            setApiFeedback("API key saved in localStorage.");
          }}
          setShowKey={setShowApiKey}
          showKey={showApiKey}
        />
      ) : null}

      {page === "sources" ? (
        <SourcesView
          books={books.filter((book) => book.source_id === selectedSource?.id)}
          manualBook={manualBook}
          onEditSource={(source) =>
            setSourceForm({
              id: source.id,
              source_name: source.source_name,
              portal_url: source.portal_url,
              scraper_type: source.scraper_type,
              notes: source.notes || "",
            })
          }
          onManualBookChange={(field, value) => setManualBook((current) => ({ ...current, [field]: value }))}
          onManualBookSave={handleSaveManualBook}
          onSaveSource={handleSaveSource}
          onSourceChange={(field, value) => setSourceForm((current) => ({ ...current, [field]: value }))}
          onUpdateBooks={handleUpdateBooks}
          selectedSource={selectedSource}
          sourceForm={sourceForm}
          sourceMessage={sourceMessage}
          sources={sources}
        />
      ) : null}

      {page === "generate" ? (
        <GenerateView
          books={books}
          generator={generator}
          onChange={(field, value) => setGenerator((current) => ({ ...current, [field]: value }))}
          onParse={handleParse}
          onRunPipeline={handleRunPipeline}
          parseBusy={parseBusy}
          parseError={parseError}
          parsedText={parsedText}
          pipelineBusy={pipelineBusy}
          stages={stages}
          sources={sources}
        />
      ) : null}

      {page === "review" ? (
        <ReviewView
          approvedSectionIds={approvedSectionIds}
          draft={draft}
          language={reviewLanguage}
          onApproveAll={() => setApprovedSectionIds(draft.sections.map((section) => section.local_id))}
          onLanguageChange={setReviewLanguage}
          onSave={handleSaveApprovedContent}
          onToggleApprove={(sectionId) =>
            setApprovedSectionIds((current) =>
              current.includes(sectionId)
                ? current.filter((item) => item !== sectionId)
                : [...current, sectionId]
            )
          }
          onUpdateChapterSummary={(field, value) =>
            setDraft((current) => ({
              ...current,
              chapter_summary: {
                ...current.chapter_summary,
                [field]: value,
              },
            }))
          }
          onUpdateQuestion={updateQuestion}
          onUpdateSection={updateSection}
          saveBusy={saveBusy}
          saveError={saveError}
        />
      ) : null}
    </Shell>
  );
}
