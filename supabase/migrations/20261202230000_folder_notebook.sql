begin;

create table notes_private.folders (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references notes_private.spaces (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(name) <= 120 and name ~ '[^[:space:]]'),
  version integer not null default 1,
  unique (space_id, id),
  foreign key (space_id, parent_id) references notes_private.folders (space_id, id),
  check (id <> parent_id)
);

create unique index folder_sibling_name
  on notes_private.folders (space_id, parent_id, lower(name)) nulls not distinct;

alter table notes_private.folders enable row level security;
create policy owner_folder on notes_private.folders for all to authenticated
  using (exists (select 1 from notes_private.spaces s where s.id = folders.space_id))
  with check (exists (select 1 from notes_private.spaces s where s.id = folders.space_id));

grant select, insert (space_id, parent_id, name), update (parent_id, name, version)
  on notes_private.folders to authenticated;

create function notes_private.note_title(p_title text, p_body text)
returns text
language sql immutable strict
set search_path = ''
as $$
  select coalesce(nullif(btrim(p_title), ''),
    left(regexp_replace(split_part(regexp_replace(p_body, '^[[:space:]]+', ''), E'\n', 1),
      '[[:space:]]+$', ''), 200))
$$;

revoke execute on function notes_private.note_title(text, text) from public;
grant execute on function notes_private.note_title(text, text) to authenticated;

alter table notes_private.notes
  add column folder_id uuid,
  add column title text not null default '' check (char_length(title) <= 200),
  add column document jsonb check (document is null or (
    jsonb_typeof(document) = 'object' and document->>'type' = 'doc'
    and jsonb_typeof(document->'content') = 'array'
  ) is true),
  add column search_vector tsvector generated always as (
    setweight(to_tsvector('pg_catalog.simple', notes_private.note_title(title, body)), 'A') ||
    setweight(to_tsvector('pg_catalog.simple', body), 'B')
  ) stored,
  add foreign key (space_id, folder_id) references notes_private.folders (space_id, id);

create index notes_folder_title on notes_private.notes
  (space_id, folder_id, lower(notes_private.note_title(title, body)), id)
  where trashed_at is null;
create index notes_search on notes_private.notes using gin (search_vector) where trashed_at is null;

grant insert (folder_id, title, document), update (folder_id, title, document)
  on notes_private.notes to authenticated;

create function notes_private.protect_formatted_note()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.document is not null and new.document is not distinct from old.document
    and new.body is distinct from old.body then
    raise exception using errcode = '22023', message = 'Reload the notebook before editing a formatted note.';
  end if;
  return new;
end;
$$;

create trigger protect_formatted_note before update of body on notes_private.notes
  for each row execute function notes_private.protect_formatted_note();

create function notes_api.list_folders(p_space uuid)
returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(f) order by lower(f.name), f.id), '[]'::jsonb)
  from notes_private.folders f where f.space_id = p_space
$$;

create function notes_api.add_folder(p_space uuid, p_parent uuid, p_name text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved notes_private.folders;
begin
  insert into notes_private.folders (space_id, parent_id, name)
  values (p_space, p_parent, btrim(p_name))
  returning * into saved;

  return to_jsonb(saved);
end;
$$;

create function notes_api.change_folder(
  p_space uuid, p_id uuid, p_version integer, p_parent uuid, p_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved notes_private.folders;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_space::text, 0));
  if exists (
    with recursive ancestors(id, parent_id) as (
      select f.id, f.parent_id from notes_private.folders f
      where f.id = p_parent and f.space_id = p_space
      union
      select f.id, f.parent_id from ancestors a
      join notes_private.folders f on f.id = a.parent_id and f.space_id = p_space
    )
    select 1 from ancestors a where a.id = p_id
  ) then
    raise exception using errcode = '22023', message = 'The destination is inside this folder.';
  end if;

  update notes_private.folders f
  set parent_id = p_parent, name = btrim(p_name), version = f.version + 1
  where f.id = p_id and f.space_id = p_space and f.version = p_version
  returning f.* into saved;

  if not found then return null; end if;
  return to_jsonb(saved);
end;
$$;

create function notes_api.folder_notes(
  p_space uuid, p_folder uuid, p_trash boolean default false, p_offset integer default 0
)
returns table (id uuid, folder_id uuid, title text, excerpt text, activity_date date)
language sql stable
security invoker
set search_path = ''
as $$
  select n.id, n.folder_id, notes_private.note_title(n.title, n.body), left(n.body, 180), n.activity_date
  from notes_private.notes n
  where n.space_id = p_space and (
    (p_trash and n.trashed_at is not null) or
    (not p_trash and n.trashed_at is null and (
      n.folder_id = p_folder or (n.folder_id is null and p_folder is null)
    ))
  )
  order by lower(notes_private.note_title(n.title, n.body)), n.id
  limit 31 offset greatest(p_offset, 0)
$$;

create function notes_api.search_notes(
  p_space uuid, p_keywords text, p_from date, p_to date, p_offset integer default 0
)
returns table (id uuid, folder_id uuid, title text, excerpt text, activity_date date)
language sql stable
security invoker
set search_path = ''
as $$
  with criteria as (
    select websearch_to_tsquery('pg_catalog.simple', nullif(btrim(p_keywords), '')) as keywords
  )
  select n.id, n.folder_id, notes_private.note_title(n.title, n.body), left(n.body, 180), n.activity_date
  from notes_private.notes n cross join criteria c
  where n.space_id = p_space and n.trashed_at is null
    and (c.keywords is not null or p_from is not null or p_to is not null)
    and (c.keywords is null or n.search_vector @@ c.keywords)
    and (p_from is null or n.activity_date >= p_from)
    and (p_to is null or n.activity_date <= p_to)
  order by ts_rank(n.search_vector, c.keywords) desc nulls last,
    lower(notes_private.note_title(n.title, n.body)), n.id
  limit 31 offset greatest(p_offset, 0)
$$;

create function notes_api.notebook_note(p_space uuid, p_id uuid)
returns jsonb
language sql stable
security invoker
set search_path = ''
as $$
  select to_jsonb(n) - 'search_vector'
  from notes_private.notes n where n.space_id = p_space and n.id = p_id
$$;

create function notes_api.save_notebook_note(
  p_space uuid, p_id uuid, p_folder uuid, p_title text, p_body text,
  p_document jsonb, p_day date, p_version integer default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved notes_private.notes;
begin
  if p_version is null then
    insert into notes_private.notes (space_id, id, folder_id, title, body, document, activity_date)
    values (p_space, p_id, p_folder, btrim(p_title), p_body, p_document, p_day)
    on conflict (id) do nothing;

    select n.* into saved from notes_private.notes n where n.space_id = p_space and n.id = p_id;
    if not found then
      raise exception using errcode = '23505', message = 'Note ID conflict.';
    end if;
  else
    update notes_private.notes n
    set folder_id = p_folder, title = btrim(p_title), body = p_body,
        document = p_document, activity_date = p_day, version = n.version + 1, updated_at = now()
    where n.space_id = p_space and n.id = p_id and n.version = p_version and n.trashed_at is null
    returning n.* into saved;

    if not found then return null; end if;
  end if;

  return to_jsonb(saved) - 'search_vector';
end;
$$;

revoke execute on function
  notes_api.list_folders(uuid),
  notes_api.add_folder(uuid, uuid, text),
  notes_api.change_folder(uuid, uuid, integer, uuid, text),
  notes_api.folder_notes(uuid, uuid, boolean, integer),
  notes_api.search_notes(uuid, text, date, date, integer),
  notes_api.notebook_note(uuid, uuid),
  notes_api.save_notebook_note(uuid, uuid, uuid, text, text, jsonb, date, integer)
from public, anon, authenticated;

grant execute on function
  notes_api.list_folders(uuid),
  notes_api.add_folder(uuid, uuid, text),
  notes_api.change_folder(uuid, uuid, integer, uuid, text),
  notes_api.folder_notes(uuid, uuid, boolean, integer),
  notes_api.search_notes(uuid, text, date, date, integer),
  notes_api.notebook_note(uuid, uuid),
  notes_api.save_notebook_note(uuid, uuid, uuid, text, text, jsonb, date, integer)
to authenticated;

notify pgrst, 'reload schema';
commit;
