create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.curriculum_sources (
  id uuid primary key default gen_random_uuid(),
  source_name text not null unique,
  portal_url text not null,
  scraper_type text not null check (scraper_type in ('ncert', 'custom')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.curriculum_books (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.curriculum_sources(id) on delete cascade,
  class_label text not null,
  subject text not null,
  book_title text not null,
  pdf_url text not null,
  metadata jsonb not null default '{}'::jsonb,
  last_synced_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (source_id, class_label, subject, book_title, pdf_url)
);

create table if not exists public.content_chapters (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.curriculum_sources(id) on delete set null,
  source_book_id uuid references public.curriculum_books(id) on delete set null,
  class_label text not null,
  subject text not null,
  book_title text not null,
  chapter_title text not null,
  pdf_url text,
  source_mode text not null check (source_mode in ('curriculum', 'url', 'upload')),
  parse_status text not null default 'parsed' check (parse_status in ('parsed', 'parse_error')),
  pipeline_status text not null default 'draft' check (pipeline_status in ('draft', 'review', 'approved', 'published')),
  chapter_summary_hindi text,
  chapter_summary_hinglish text,
  chapter_summary_english text,
  parsed_text_preview text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.content_sections (
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.content_chapters(id) on delete cascade,
  section_number integer not null check (section_number > 0),
  title text not null,
  content_type text not null check (content_type in ('poem', 'story', 'factual', 'concept', 'maths')),
  raw_text text not null,
  summary_hindi text,
  summary_hinglish text,
  summary_english text,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (chapter_id, section_number)
);

create table if not exists public.content_questions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.content_sections(id) on delete cascade,
  level text not null check (level in ('L1', 'L2', 'L3', 'L4')),
  question_index integer not null check (question_index > 0),
  question_hindi text not null,
  question_hinglish text not null,
  question_english text not null,
  option_a_hindi text not null,
  option_a_hinglish text not null,
  option_a_english text not null,
  option_b_hindi text not null,
  option_b_hinglish text not null,
  option_b_english text not null,
  option_c_hindi text not null,
  option_c_hinglish text not null,
  option_c_english text not null,
  option_d_hindi text not null,
  option_d_hinglish text not null,
  option_d_english text not null,
  correct_option text not null check (correct_option in ('A', 'B', 'C', 'D')),
  explanation_a_hindi text not null,
  explanation_a_hinglish text not null,
  explanation_a_english text not null,
  explanation_b_hindi text not null,
  explanation_b_hinglish text not null,
  explanation_b_english text not null,
  explanation_c_hindi text not null,
  explanation_c_hinglish text not null,
  explanation_c_english text not null,
  explanation_d_hindi text not null,
  explanation_d_hinglish text not null,
  explanation_d_english text not null,
  status text not null default 'draft' check (status in ('draft', 'approved')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (section_id, level, question_index)
);

create index if not exists curriculum_books_lookup_idx on public.curriculum_books (source_id, class_label, subject);
create index if not exists content_chapters_status_idx on public.content_chapters (pipeline_status, created_at desc);
create index if not exists content_sections_status_idx on public.content_sections (chapter_id, status);
create index if not exists content_questions_lookup_idx on public.content_questions (section_id, level);

drop trigger if exists curriculum_sources_set_updated_at on public.curriculum_sources;
create trigger curriculum_sources_set_updated_at before update on public.curriculum_sources for each row execute function public.set_updated_at();

drop trigger if exists curriculum_books_set_updated_at on public.curriculum_books;
create trigger curriculum_books_set_updated_at before update on public.curriculum_books for each row execute function public.set_updated_at();

drop trigger if exists content_chapters_set_updated_at on public.content_chapters;
create trigger content_chapters_set_updated_at before update on public.content_chapters for each row execute function public.set_updated_at();

drop trigger if exists content_sections_set_updated_at on public.content_sections;
create trigger content_sections_set_updated_at before update on public.content_sections for each row execute function public.set_updated_at();

drop trigger if exists content_questions_set_updated_at on public.content_questions;
create trigger content_questions_set_updated_at before update on public.content_questions for each row execute function public.set_updated_at();

alter table public.curriculum_sources enable row level security;
alter table public.curriculum_books enable row level security;
alter table public.content_chapters enable row level security;
alter table public.content_sections enable row level security;
alter table public.content_questions enable row level security;

create policy "authenticated manage curriculum sources"
  on public.curriculum_sources
  for all
  to authenticated
  using (true)
  with check (true);

create policy "authenticated manage curriculum books"
  on public.curriculum_books
  for all
  to authenticated
  using (true)
  with check (true);

create policy "authenticated manage content chapters"
  on public.content_chapters
  for all
  to authenticated
  using (true)
  with check (true);

create policy "authenticated manage content sections"
  on public.content_sections
  for all
  to authenticated
  using (true)
  with check (true);

create policy "authenticated manage content questions"
  on public.content_questions
  for all
  to authenticated
  using (true)
  with check (true);
