-- Optional peak and route ids for a partner request.
-- Apply this in the Supabase SQL editor. The app keeps working without it:
-- a request is still stored by its display name, and a missing column is retried without the id.

alter table public.partner_requests
  add column if not exists objective_id text not null default '',
  add column if not exists peak_id text not null default '';

alter table public.partner_requests
  drop constraint if exists partner_requests_objective_id_len,
  drop constraint if exists partner_requests_peak_id_len;

alter table public.partner_requests
  add constraint partner_requests_objective_id_len check (char_length(objective_id) <= 80),
  add constraint partner_requests_peak_id_len check (char_length(peak_id) <= 80);

alter table public.conversations
  add column if not exists objective_id text not null default '',
  add column if not exists peak_id text not null default '';

alter table public.conversations
  drop constraint if exists conversations_objective_id_len,
  drop constraint if exists conversations_peak_id_len;

alter table public.conversations
  add constraint conversations_objective_id_len check (char_length(objective_id) <= 80),
  add constraint conversations_peak_id_len check (char_length(peak_id) <= 80);

create or replace function public.accept_partner_request(request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  req public.partner_requests%rowtype;
  conv uuid;
begin
  if auth.uid() is null then
    raise exception 'not allowed';
  end if;
  select * into req from public.partner_requests where id = request_id;
  if req.id is null or req.to_user is distinct from auth.uid() or req.status is distinct from 'pending' then
    raise exception 'not allowed';
  end if;
  if private.users_are_blocked(req.from_user, req.to_user) then
    raise exception 'blocked';
  end if;
  update public.partner_requests
    set status = 'accepted', responded_at = now(), updated_at = now()
    where id = req.id and status = 'pending' and to_user = auth.uid();
  if not found then
    raise exception 'not allowed';
  end if;
  insert into public.conversations (
    type, plan_id, request_id, objective_name, route_name, dates, stage, created_by, objective_id, peak_id
  ) values (
    'direct', req.plan_id, req.id, req.objective_name, req.route_name, req.dates, req.stage, auth.uid(),
    req.objective_id, req.peak_id
  ) returning id into conv;
  insert into public.conversation_members (conversation_id, user_id, role) values
    (conv, req.from_user, 'member'),
    (conv, req.to_user, 'member');
  return conv;
end;
$$;
