begin;

create schema notes_private;
create schema notes_api;
revoke all on schema notes_private, notes_api from public, anon, authenticated;
grant usage on schema notes_private, notes_api to authenticated;

create table notes_private.profiles (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  timezone text
);

create table notes_private.spaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references notes_private.profiles (owner_id) on delete cascade,
  kind text not null check (kind in ('work', 'personal')),
  unique (owner_id, kind)
);

create table notes_private.notes (
  id uuid primary key,
  space_id uuid not null references notes_private.spaces (id) on delete cascade,
  body text not null check (body ~ '[^[:space:]]'),
  activity_date date not null check (activity_date between date '0001-01-01' and date '9999-12-31'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1,
  trashed_at timestamptz
);

create index notes_day on notes_private.notes (space_id, activity_date, created_at desc, id desc)
  where trashed_at is null;
create index notes_trash on notes_private.notes (space_id, created_at desc, id desc)
  where trashed_at is not null;

alter table notes_private.profiles enable row level security;
alter table notes_private.spaces enable row level security;
alter table notes_private.notes enable row level security;

create policy owner_profile on notes_private.profiles for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy owner_space on notes_private.spaces for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()) and exists (
    select 1 from notes_private.profiles p where p.owner_id = spaces.owner_id
  ));

create policy owner_note on notes_private.notes for all to authenticated
  using (exists (select 1 from notes_private.spaces s where s.id = notes.space_id))
  with check (exists (select 1 from notes_private.spaces s where s.id = notes.space_id));

grant select, update (timezone) on notes_private.profiles to authenticated;
grant select, insert (owner_id, kind) on notes_private.spaces to authenticated;
grant select, insert (id, space_id, body, activity_date),
  update (body, activity_date, updated_at, version, trashed_at) on notes_private.notes to authenticated;

create function notes_api.workspace(p_timezone text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  saved_timezone text;
begin
  select p.timezone into saved_timezone
  from notes_private.profiles p where p.owner_id = owner;

  if not found then
    raise exception using errcode = '42501', message = 'This account has not been enrolled.';
  end if;

  if saved_timezone is null and p_timezone is not null then
    if not exists (select 1 from pg_catalog.pg_timezone_names t where t.name = p_timezone) then
      raise exception using errcode = '22023', message = 'Choose a valid IANA timezone.';
    end if;
    update notes_private.profiles p set timezone = p_timezone
    where p.owner_id = owner and p.timezone is null;

    select p.timezone into saved_timezone
    from notes_private.profiles p where p.owner_id = owner;
  end if;

  if saved_timezone is not null then
    insert into notes_private.spaces (owner_id, kind)
    values (owner, 'work'), (owner, 'personal')
    on conflict (owner_id, kind) do nothing;
  end if;

  return jsonb_build_object(
    'timezone', saved_timezone,
    'today', (statement_timestamp() at time zone saved_timezone)::date,
    'spaces', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind) order by s.kind desc)
      from notes_private.spaces s where s.owner_id = owner
    ), '[]'::jsonb)
  );
end;
$$;

create function notes_api.list_notes(
  p_space uuid, p_day date, p_trash boolean default false,
  p_before_time timestamptz default null, p_before_id uuid default null
)
returns setof notes_private.notes
language sql stable
security invoker
set search_path = ''
as $$
  select n.* from notes_private.notes n
  where n.space_id = p_space
    and ((p_trash and n.trashed_at is not null)
      or (not p_trash and n.trashed_at is null and n.activity_date = p_day))
    and (p_before_time is null or (n.created_at, n.id) < (p_before_time, p_before_id))
  order by n.created_at desc, n.id desc
  limit 31
$$;

create function notes_api.get_note(p_space uuid, p_id uuid)
returns setof notes_private.notes
language sql stable
security invoker
set search_path = ''
as $$
  select n.* from notes_private.notes n where n.space_id = p_space and n.id = p_id
$$;

create function notes_api.create_note(p_space uuid, p_id uuid, p_body text, p_day date)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved notes_private.notes;
begin
  insert into notes_private.notes (space_id, id, body, activity_date)
  values (p_space, p_id, p_body, p_day)
  on conflict (id) do nothing;

  select n.* into saved from notes_private.notes n where n.space_id = p_space and n.id = p_id;
  if not found then
    raise exception using errcode = '23505', message = 'Note ID conflict.';
  end if;
  return to_jsonb(saved);
end;
$$;

create function notes_api.change_note(
  p_space uuid, p_id uuid, p_version integer, p_action text,
  p_body text default null, p_day date default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved notes_private.notes;
begin
  if p_action is null or p_action not in ('edit', 'trash', 'restore') then
    raise exception using errcode = '22023', message = 'Unknown note action.';
  end if;

  update notes_private.notes n
  set body = case when p_action = 'edit' then p_body else n.body end,
      activity_date = case when p_action = 'edit' then p_day else n.activity_date end,
      trashed_at = case p_action when 'trash' then now() when 'restore' then null else n.trashed_at end,
      version = n.version + 1,
      updated_at = now()
  where n.space_id = p_space and n.id = p_id and n.version = p_version
    and ((p_action = 'restore' and n.trashed_at is not null)
      or (p_action in ('edit', 'trash') and n.trashed_at is null))
  returning n.* into saved;

  if not found then
    return null;
  end if;
  return to_jsonb(saved);
end;
$$;

revoke execute on all functions in schema notes_api from public, anon, authenticated;
grant execute on function
  notes_api.workspace(text),
  notes_api.list_notes(uuid, date, boolean, timestamptz, uuid),
  notes_api.get_note(uuid, uuid),
  notes_api.create_note(uuid, uuid, text, date),
  notes_api.change_note(uuid, uuid, integer, text, text, date)
to authenticated;

commit;
