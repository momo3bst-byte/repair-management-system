-- Internal repair intake and employee accounting. No owner account is created here.
create extension if not exists pgcrypto with schema extensions;
create sequence if not exists public.device_operation_sequence start 1;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 2 and 120),
  role text not null check (role in ('owner', 'admin', 'employee')),
  is_active boolean not null default true,
  can_view_financials boolean not null default false,
  can_manage_payments boolean not null default false,
  can_change_employee_rates boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_single_owner_idx
  on public.profiles (role) where role = 'owner';

create table if not exists public.employees (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  commission_rate numeric(5,2) not null default 0 check (commission_rate between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.devices (
  id uuid primary key default extensions.gen_random_uuid(),
  operation_number text not null unique,
  employee_profile_id uuid not null references public.employees(profile_id),
  created_by uuid not null references public.profiles(id),
  device_type text not null check (device_type in ('screen', 'receiver')),
  customer_name text not null check (length(trim(customer_name)) between 2 and 160),
  model_name text not null check (length(trim(model_name)) between 1 and 160),
  screen_size text,
  fault_description text not null check (length(trim(fault_description)) between 2 and 2000),
  cost numeric(12,2) check (cost is null or (cost > 0 and cost::text not in ('NaN','Infinity','-Infinity'))),
  is_written_off boolean not null default false,
  registered_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cost_set_at timestamptz,
  cost_set_by uuid references public.profiles(id),
  cost_updated_at timestamptz,
  cost_updated_by uuid references public.profiles(id),
  written_off_at timestamptz,
  written_off_by uuid references public.profiles(id),
  constraint devices_screen_size_by_type check (
    (device_type = 'screen' and screen_size is not null and length(trim(screen_size)) between 1 and 40)
    or (device_type = 'receiver' and screen_size is null)
  ),
  constraint devices_written_off_has_no_cost check (not is_written_off or cost is null)
);

create index if not exists devices_employee_registered_idx on public.devices (employee_profile_id, registered_at desc);
create index if not exists devices_operation_number_idx on public.devices (operation_number);
create index if not exists devices_device_type_idx on public.devices (device_type);

create table if not exists public.employee_payments (
  id uuid primary key default extensions.gen_random_uuid(),
  employee_profile_id uuid not null references public.employees(profile_id),
  amount numeric(12,2) not null check (amount > 0 and amount::text not in ('NaN','Infinity','-Infinity')),
  paid_at timestamptz not null default now(),
  notes text not null default '' check (length(notes) <= 1000),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists employee_payments_employee_paid_idx on public.employee_payments (employee_profile_id, paid_at desc);

create table if not exists public.activity_logs (
  id bigint generated always as identity primary key,
  actor_profile_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create index if not exists activity_logs_occurred_idx on public.activity_logs (occurred_at desc);

create table if not exists public.system_settings (
  singleton boolean primary key default true check (singleton),
  business_name text not null default '' check (length(business_name) <= 160),
  currency_code text not null default 'EGP' check (currency_code in ('EGP','USD','SAR','AED','KWD','QAR','BHD','OMR','JOD','MAD','TND','DZD')),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
insert into public.system_settings(singleton) values (true) on conflict (singleton) do nothing;

create or replace function public.current_profile_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select p.role from public.profiles p
  where p.id = (select auth.uid()) and p.is_active
$$;

create or replace function public.current_profile_flag(flag_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case flag_name
    when 'can_view_financials' then p.can_view_financials
    when 'can_manage_payments' then p.can_manage_payments
    when 'can_change_employee_rates' then p.can_change_employee_rates
    else false
  end
  from public.profiles p
  where p.id = (select auth.uid()) and p.role = 'admin' and p.is_active
$$;

revoke all on function public.current_profile_role() from public, anon;
revoke all on function public.current_profile_flag(text) from public, anon;
grant execute on function public.current_profile_role() to authenticated;
grant execute on function public.current_profile_flag(text) to authenticated;

create or replace function public.protect_profile_role()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.role = 'owner' and (new.role <> 'owner' or new.id <> old.id or not new.is_active) then
      raise exception 'The owner role cannot be reassigned.' using errcode = '42501';
    end if;
    if new.role = 'owner' and old.role <> 'owner' then
      raise exception 'A second owner cannot be created.' using errcode = '42501';
    end if;
    new.updated_at := now();
  elsif new.role = 'owner' and (select auth.uid()) is not null then
    raise exception 'Owner accounts must be provisioned manually by the database owner.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger profiles_protect_role before insert or update on public.profiles
for each row execute function public.protect_profile_role();

create or replace function public.track_profile_changes()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare v_changes jsonb := '{}'::jsonb;
begin
  if new.full_name is distinct from old.full_name then v_changes := v_changes || jsonb_build_object('full_name', jsonb_build_object('old',old.full_name,'new',new.full_name)); end if;
  if new.role is distinct from old.role then v_changes := v_changes || jsonb_build_object('role', jsonb_build_object('old',old.role,'new',new.role)); end if;
  if new.is_active is distinct from old.is_active then v_changes := v_changes || jsonb_build_object('is_active', jsonb_build_object('old',old.is_active,'new',new.is_active)); end if;
  if new.can_view_financials is distinct from old.can_view_financials then v_changes := v_changes || jsonb_build_object('can_view_financials', jsonb_build_object('old',old.can_view_financials,'new',new.can_view_financials)); end if;
  if new.can_manage_payments is distinct from old.can_manage_payments then v_changes := v_changes || jsonb_build_object('can_manage_payments', jsonb_build_object('old',old.can_manage_payments,'new',new.can_manage_payments)); end if;
  if new.can_change_employee_rates is distinct from old.can_change_employee_rates then v_changes := v_changes || jsonb_build_object('can_change_employee_rates', jsonb_build_object('old',old.can_change_employee_rates,'new',new.can_change_employee_rates)); end if;
  if v_changes <> '{}'::jsonb then
    insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
    values ((select auth.uid()), 'account_updated', 'profile', new.id::text, v_changes);
  end if;
  return new;
end;
$$;
create trigger profiles_track_changes after update on public.profiles
for each row execute function public.track_profile_changes();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
create trigger employees_touch_updated_at before update on public.employees
for each row execute function public.touch_updated_at();

create or replace function public.prepare_device_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_role text := public.current_profile_role();
begin
  if coalesce(v_role, '') not in ('employee', 'owner') then
    raise exception 'This account cannot register devices.' using errcode = '42501';
  end if;
  if v_role = 'employee' then
    new.employee_profile_id := (select auth.uid());
  elsif new.employee_profile_id is null then
    raise exception 'An employee must be selected.' using errcode = '23502';
  end if;
  if not exists (select 1 from public.employees e join public.profiles p on p.id = e.profile_id where e.profile_id = new.employee_profile_id and p.is_active) then
    raise exception 'The selected employee is not active.' using errcode = '23503';
  end if;
  new.operation_number := 'RM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.device_operation_sequence')::text, 7, '0');
  new.created_by := (select auth.uid());
  new.registered_at := now();
  new.updated_at := now();
  new.cost := null;
  new.is_written_off := false;
  new.cost_set_at := null;
  new.cost_set_by := null;
  new.cost_updated_at := null;
  new.cost_updated_by := null;
  new.written_off_at := null;
  new.written_off_by := null;
  return new;
end;
$$;
create trigger devices_prepare_insert before insert on public.devices
for each row execute function public.prepare_device_insert();

create or replace function public.track_device_changes()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_changes jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
    values (v_actor, 'device_registered', 'device', new.id::text,
      jsonb_build_object('operation_number', new.operation_number, 'employee_profile_id', new.employee_profile_id));
    return new;
  end if;

  if new.id is distinct from old.id or new.operation_number is distinct from old.operation_number or new.employee_profile_id is distinct from old.employee_profile_id
    or new.created_by is distinct from old.created_by or new.registered_at is distinct from old.registered_at then
    raise exception 'Device identity and registration fields are immutable.' using errcode = '42501';
  end if;

  -- The audit metadata is owned by this trigger and cannot be supplied by a client.
  new.cost_set_at := old.cost_set_at; new.cost_set_by := old.cost_set_by;
  new.cost_updated_at := old.cost_updated_at; new.cost_updated_by := old.cost_updated_by;
  new.written_off_at := old.written_off_at; new.written_off_by := old.written_off_by;

  if new.customer_name is distinct from old.customer_name then v_changes := v_changes || jsonb_build_object('customer_name', jsonb_build_object('old', old.customer_name, 'new', new.customer_name)); end if;
  if new.device_type is distinct from old.device_type then v_changes := v_changes || jsonb_build_object('device_type', jsonb_build_object('old', old.device_type, 'new', new.device_type)); end if;
  if new.model_name is distinct from old.model_name then v_changes := v_changes || jsonb_build_object('model_name', jsonb_build_object('old', old.model_name, 'new', new.model_name)); end if;
  if new.screen_size is distinct from old.screen_size then v_changes := v_changes || jsonb_build_object('screen_size', jsonb_build_object('old', old.screen_size, 'new', new.screen_size)); end if;
  if new.fault_description is distinct from old.fault_description then v_changes := v_changes || jsonb_build_object('fault_description', jsonb_build_object('old', old.fault_description, 'new', new.fault_description)); end if;

  new.updated_at := now();
  if new.cost is distinct from old.cost then
    if old.cost_set_at is null and new.cost is not null then
      new.cost_set_at := now(); new.cost_set_by := v_actor;
      insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
      values (v_actor, 'cost_set', 'device', new.id::text, jsonb_build_object('operation_number', new.operation_number, 'cost', new.cost));
    else
      new.cost_updated_at := now(); new.cost_updated_by := v_actor;
      insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
      values (v_actor, 'cost_updated', 'device', new.id::text, jsonb_build_object('operation_number', new.operation_number, 'old_cost', old.cost, 'new_cost', new.cost));
    end if;
  end if;
  if new.is_written_off is distinct from old.is_written_off then
    if new.is_written_off then
      new.written_off_at := now(); new.written_off_by := v_actor;
      insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
      values (v_actor, 'device_written_off', 'device', new.id::text, jsonb_build_object('operation_number', new.operation_number));
    else
      new.written_off_at := null; new.written_off_by := null;
      insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
      values (v_actor, 'device_write_off_cancelled', 'device', new.id::text, jsonb_build_object('operation_number', new.operation_number, 'restored_cost', new.cost));
    end if;
  end if;
  if v_changes <> '{}'::jsonb then
    insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
    values (v_actor, 'device_updated', 'device', new.id::text, jsonb_build_object('operation_number', new.operation_number, 'changes', v_changes));
  end if;
  return new;
end;
$$;
create trigger devices_track_changes before insert or update on public.devices
for each row execute function public.track_device_changes();

create or replace function public.track_employee_rate_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.commission_rate is distinct from old.commission_rate then
    insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
    values ((select auth.uid()), 'employee_rate_changed', 'employee', new.profile_id::text,
      jsonb_build_object('old_rate', old.commission_rate, 'new_rate', new.commission_rate));
  end if;
  return new;
end;
$$;
create trigger employees_track_rate before update on public.employees
for each row execute function public.track_employee_rate_change();

create or replace function public.track_payment_insert()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  insert into public.activity_logs(actor_profile_id, action, entity_type, entity_id, details)
  values (new.created_by, 'employee_payment_recorded', 'payment', new.id::text,
    jsonb_build_object('employee_profile_id', new.employee_profile_id, 'amount', new.amount, 'paid_at', new.paid_at));
  return new;
end;
$$;
create trigger payments_track_insert after insert on public.employee_payments
for each row execute function public.track_payment_insert();

create or replace function public.list_devices(
  p_employee_id uuid default null,
  p_device_type text default null,
  p_search text default null
)
returns table (
  id uuid, operation_number text, employee_profile_id uuid, employee_name text,
  device_type text, customer_name text, model_name text, screen_size text,
  fault_description text, registered_at timestamptz, cost numeric,
  is_written_off boolean, financials_visible boolean
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role text := public.current_profile_role();
  v_financials boolean := v_role = 'owner' or coalesce(public.current_profile_flag('can_view_financials'), false);
begin
  if v_role is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  return query
  select d.id, d.operation_number, d.employee_profile_id, ep.full_name,
    d.device_type, d.customer_name, d.model_name, d.screen_size,
    d.fault_description, d.registered_at,
    case when v_financials or v_role = 'employee' then d.cost else null end,
    d.is_written_off, v_financials or v_role = 'employee'
  from public.devices d
  join public.profiles ep on ep.id = d.employee_profile_id
  where (v_role in ('owner', 'admin') or d.employee_profile_id = (select auth.uid()))
    and (p_employee_id is null or d.employee_profile_id = p_employee_id or v_role = 'employee')
    and (p_device_type is null or d.device_type = p_device_type)
    and (p_search is null or p_search = '' or d.operation_number ilike '%' || p_search || '%'
      or d.customer_name ilike '%' || p_search || '%' or d.model_name ilike '%' || p_search || '%')
  order by d.registered_at desc;
end;
$$;

create or replace function public.device_summary(p_employee_id uuid default null, p_device_type text default null)
returns table(device_count bigint, screen_count bigint, receiver_count bigint, total_cost numeric, written_off_count bigint, awaiting_cost_count bigint)
language plpgsql stable security definer
set search_path = ''
as $$
declare v_role text := public.current_profile_role(); v_visible boolean;
begin
  if v_role is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if v_role not in ('owner','admin','employee') then raise exception 'Permission denied.' using errcode = '42501'; end if;
  v_visible := v_role in ('owner','employee') or coalesce(public.current_profile_flag('can_view_financials'),false);
  return query select count(*)::bigint,
    count(*) filter(where d.device_type='screen')::bigint,
    count(*) filter(where d.device_type='receiver')::bigint,
    case when v_visible then coalesce(sum(d.cost) filter(where not d.is_written_off and d.cost is not null),0)::numeric else null::numeric end,
    count(*) filter(where d.is_written_off)::bigint,
    count(*) filter(where d.cost is null and not d.is_written_off)::bigint
  from public.devices d
  where (v_role in ('owner','admin') or d.employee_profile_id=(select auth.uid()))
    and (p_employee_id is null or d.employee_profile_id=p_employee_id or v_role='employee')
    and (p_device_type is null or d.device_type=p_device_type);
end;
$$;

create or replace function public.set_device_cost(p_device_id uuid, p_cost_input text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_role text := public.current_profile_role();
  v_input text := trim(coalesce(p_cost_input, ''));
  v_cost numeric;
  v_device_id uuid;
begin
  if coalesce(v_role, '') not in ('owner', 'admin') then raise exception 'Only an owner or manager may set costs.' using errcode = '42501'; end if;
  if v_input = '00' then
    update public.devices set cost = null, is_written_off = true where id = p_device_id returning id into v_device_id;
  elsif v_input = '' then
    update public.devices set cost = null, is_written_off = false where id = p_device_id returning id into v_device_id;
  else
    begin v_cost := v_input::numeric;
    exception when invalid_text_representation then raise exception 'Enter a valid cost, leave it blank, or enter 00 to write off the device.' using errcode = '22023'; end;
    if v_cost <= 0 or v_cost::text in ('NaN','Infinity','-Infinity') then raise exception 'Cost must be greater than zero. Enter 00 to write off the device.' using errcode = '22023'; end if;
    update public.devices set cost = v_cost, is_written_off = false where id = p_device_id returning id into v_device_id;
  end if;
  if v_device_id is null then raise exception 'Device not found.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.update_device_details(
  p_device_id uuid,
  p_device_type text,
  p_customer_name text,
  p_model_name text,
  p_screen_size text,
  p_fault_description text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_profile_role(), '') not in ('owner', 'admin') then raise exception 'Only an owner or manager may edit device details.' using errcode = '42501'; end if;
  update public.devices set device_type = p_device_type, customer_name = trim(p_customer_name),
    model_name = trim(p_model_name), screen_size = case when p_device_type = 'screen' then nullif(trim(p_screen_size), '') else null end,
    fault_description = trim(p_fault_description)
  where id = p_device_id;
  if not found then raise exception 'Device not found.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.set_employee_rate(p_employee_id uuid, p_rate numeric)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_role text := public.current_profile_role();
begin
  if not (coalesce(v_role, '') = 'owner' or (coalesce(v_role, '') = 'admin' and coalesce(public.current_profile_flag('can_change_employee_rates'), false))) then
    raise exception 'This account cannot change employee rates.' using errcode = '42501';
  end if;
  if p_rate is null or p_rate < 0 or p_rate > 100 then raise exception 'Rate must be between 0 and 100.' using errcode = '22023'; end if;
  update public.employees set commission_rate = p_rate where profile_id = p_employee_id;
  if not found then raise exception 'Employee not found.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.list_employee_accounts()
returns table(id uuid, full_name text, role text, is_active boolean, commission_rate numeric)
language plpgsql stable security definer
set search_path = ''
as $$
declare v_role text := public.current_profile_role();
begin
  if not (coalesce(v_role,'') = 'owner' or (coalesce(v_role,'') = 'admin' and coalesce(public.current_profile_flag('can_change_employee_rates'),false))) then
    raise exception 'This account cannot view employee rates.' using errcode = '42501';
  end if;
  return query select p.id, p.full_name, p.role, p.is_active, e.commission_rate
    from public.employees e join public.profiles p on p.id=e.profile_id
    where p.role='employee' order by p.full_name;
end;
$$;

create or replace function public.set_admin_permissions(
  p_admin_id uuid, p_can_view_financials boolean, p_can_manage_payments boolean, p_can_change_employee_rates boolean
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_profile_role(), '') <> 'owner' then raise exception 'Only the owner may change manager permissions.' using errcode = '42501'; end if;
  update public.profiles set can_view_financials = p_can_view_financials,
    can_manage_payments = p_can_manage_payments, can_change_employee_rates = p_can_change_employee_rates
  where id = p_admin_id and role = 'admin';
  if not found then raise exception 'Manager account not found.' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.record_employee_payment(p_employee_id uuid, p_amount numeric, p_notes text default '')
returns public.employee_payments
language plpgsql security definer
set search_path = ''
as $$
declare v_role text := public.current_profile_role(); v_payment public.employee_payments;
begin
  if not (coalesce(v_role, '') = 'owner' or (coalesce(v_role, '') = 'admin' and coalesce(public.current_profile_flag('can_manage_payments'), false))) then
    raise exception 'This account cannot record employee payments.' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Payment must be greater than zero.' using errcode = '22023'; end if;
  insert into public.employee_payments(employee_profile_id, amount, notes, created_by)
  values (p_employee_id, p_amount, coalesce(trim(p_notes), ''), (select auth.uid()))
  returning * into v_payment;
  return v_payment;
end;
$$;

create or replace function public.employee_financial_summary(p_employee_id uuid default null)
returns table (
  employee_profile_id uuid, full_name text, commission_rate numeric,
  device_count bigint, screen_count bigint, receiver_count bigint,
  total_cost numeric, employee_entitlement numeric, shop_share numeric,
  paid numeric, outstanding numeric
)
language plpgsql stable security definer
set search_path = ''
as $$
declare v_role text := public.current_profile_role(); v_target uuid := p_employee_id;
begin
  if v_role is null then raise exception 'Authentication required.' using errcode = '42501'; end if;
  if v_role = 'employee' then v_target := (select auth.uid());
  elsif v_role = 'admin' and not coalesce(public.current_profile_flag('can_view_financials'), false) then
    raise exception 'Financial summary permission is required.' using errcode = '42501';
  elsif coalesce(v_role, '') not in ('owner', 'admin') then raise exception 'Permission denied.' using errcode = '42501';
  end if;
  return query
    with device_totals as (
      select d.employee_profile_id,
        count(*) as device_count,
        count(*) filter (where d.device_type = 'screen') as screen_count,
        count(*) filter (where d.device_type = 'receiver') as receiver_count,
        coalesce(sum(d.cost) filter (where not d.is_written_off and d.cost is not null), 0)::numeric as total_cost
      from public.devices d
      group by d.employee_profile_id
    ), payment_totals as (
      select p.employee_profile_id, coalesce(sum(p.amount),0)::numeric as paid
      from public.employee_payments p group by p.employee_profile_id
    ), base as (
      select e.profile_id, pr.full_name, e.commission_rate,
        coalesce(dt.device_count,0) as device_count,
        coalesce(dt.screen_count,0) as screen_count,
        coalesce(dt.receiver_count,0) as receiver_count,
        coalesce(dt.total_cost,0)::numeric as total_cost,
        round(coalesce(dt.total_cost,0) * e.commission_rate / 100, 2)::numeric as entitlement,
        coalesce(pt.paid,0)::numeric as paid
      from public.employees e join public.profiles pr on pr.id=e.profile_id
      left join device_totals dt on dt.employee_profile_id=e.profile_id
      left join payment_totals pt on pt.employee_profile_id=e.profile_id
      where (v_target is null or e.profile_id=v_target)
    )
    select b.profile_id, b.full_name, b.commission_rate, b.device_count, b.screen_count, b.receiver_count,
      b.total_cost, b.entitlement, (b.total_cost-b.entitlement)::numeric, b.paid, (b.entitlement-b.paid)::numeric
    from base b order by b.full_name;
end;
$$;

create or replace function public.owner_dashboard_summary()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if coalesce(public.current_profile_role(), '') <> 'owner' then raise exception 'Owner access required.' using errcode = '42501'; end if;
  with totals as (
    select count(*) as device_count,
      count(*) filter(where device_type='screen') as screen_count,
      count(*) filter(where device_type='receiver') as receiver_count,
      count(*) filter(where is_written_off) as written_off_count,
      coalesce(sum(cost) filter(where not is_written_off and cost is not null),0)::numeric as total_cost
    from public.devices
  ), entitlements as (
    select coalesce(sum(x.entitlement),0)::numeric as total_entitlement
    from (
      select round(coalesce(sum(d.cost) filter(where not d.is_written_off and d.cost is not null),0) * e.commission_rate / 100,2) as entitlement
      from public.employees e left join public.devices d on d.employee_profile_id=e.profile_id
      join public.profiles p on p.id=e.profile_id
      group by e.profile_id,e.commission_rate
    ) x
  ), payments as (select coalesce(sum(amount),0)::numeric as total_paid from public.employee_payments)
  select jsonb_build_object(
    'device_count',totals.device_count,'screen_count',totals.screen_count,'receiver_count',totals.receiver_count,
    'total_cost',totals.total_cost,'total_entitlement',entitlements.total_entitlement,
    'shop_share',totals.total_cost-entitlements.total_entitlement,'total_paid',payments.total_paid,
    'outstanding',entitlements.total_entitlement-payments.total_paid,
    'employee_count',(select count(*) from public.employees e join public.profiles p on p.id=e.profile_id where p.is_active),
    'admin_count',(select count(*) from public.profiles where role='admin' and is_active),
    'written_off_count',totals.written_off_count
  ) into v_result from totals,entitlements,payments;
  return v_result;
end;
$$;

create or replace function public.owner_activity_log(p_limit integer default 100)
returns table(id bigint, actor_name text, action text, entity_type text, entity_id text, details jsonb, occurred_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if coalesce(public.current_profile_role(), '') <> 'owner' then raise exception 'Owner access required.' using errcode = '42501'; end if;
  return query select l.id, coalesce(p.full_name,'حساب محذوف'), l.action, l.entity_type, l.entity_id, l.details, l.occurred_at
  from public.activity_logs l left join public.profiles p on p.id=l.actor_profile_id
  order by l.occurred_at desc limit greatest(1,least(coalesce(p_limit,100),500));
end;
$$;

create or replace function public.update_system_settings(p_business_name text, p_currency_code text)
returns public.system_settings
language plpgsql security definer
set search_path = ''
as $$
declare v_settings public.system_settings;
begin
  if coalesce(public.current_profile_role(),'') <> 'owner' then raise exception 'Owner access required.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_business_name,''))) > 160 then raise exception 'Business name is too long.' using errcode = '22023'; end if;
  update public.system_settings set business_name=trim(coalesce(p_business_name,'')), currency_code=p_currency_code,
    updated_by=(select auth.uid()), updated_at=now() where singleton=true returning * into v_settings;
  if v_settings.singleton is null then raise exception 'Settings row not found.' using errcode = 'P0002'; end if;
  insert into public.activity_logs(actor_profile_id,action,entity_type,entity_id,details)
  values ((select auth.uid()),'system_settings_updated','system_settings','main',jsonb_build_object('business_name',v_settings.business_name,'currency_code',v_settings.currency_code));
  return v_settings;
end;
$$;

alter table public.profiles enable row level security;
alter table public.employees enable row level security;
alter table public.devices enable row level security;
alter table public.employee_payments enable row level security;
alter table public.activity_logs enable row level security;
alter table public.system_settings enable row level security;

create policy profiles_read_self_or_management on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.current_profile_role() = 'owner'
  or (public.current_profile_role() = 'admin' and role = 'employee'));
create policy profiles_owner_update on public.profiles for update to authenticated
using (public.current_profile_role() = 'owner') with check (public.current_profile_role() = 'owner');

create policy employees_read_self_or_management on public.employees for select to authenticated
using (profile_id = (select auth.uid()) or public.current_profile_role() in ('owner','admin'));
create policy employees_owner_update on public.employees for update to authenticated
using (public.current_profile_role() = 'owner') with check (public.current_profile_role() = 'owner');

create policy devices_read_by_role on public.devices for select to authenticated
using (public.current_profile_role() in ('owner','admin')
  or (public.current_profile_role() = 'employee' and employee_profile_id = (select auth.uid())));
create policy devices_employee_insert_own on public.devices for insert to authenticated
with check ((public.current_profile_role() = 'employee' and employee_profile_id = (select auth.uid()) and created_by = (select auth.uid()) and cost is null and not is_written_off)
  or public.current_profile_role() = 'owner');
create policy devices_management_update on public.devices for update to authenticated
using (public.current_profile_role() in ('owner','admin'))
with check (public.current_profile_role() in ('owner','admin'));

create policy payments_read_by_role on public.employee_payments for select to authenticated
using (public.current_profile_role() = 'owner'
  or (public.current_profile_role() = 'employee' and employee_profile_id = (select auth.uid()))
  or (public.current_profile_role() = 'admin' and (coalesce(public.current_profile_flag('can_view_financials'),false) or coalesce(public.current_profile_flag('can_manage_payments'),false))));
create policy payments_owner_or_permitted_admin_insert on public.employee_payments for insert to authenticated
with check (created_by = (select auth.uid()) and (public.current_profile_role() = 'owner'
  or (public.current_profile_role() = 'admin' and coalesce(public.current_profile_flag('can_manage_payments'),false))));

create policy activity_logs_owner_read on public.activity_logs for select to authenticated
using (public.current_profile_role() = 'owner');
create policy system_settings_read_authenticated on public.system_settings for select to authenticated using (public.current_profile_role() is not null);

grant usage on schema public to authenticated;
revoke all on sequence public.device_operation_sequence, public.activity_logs_id_seq
  from public, anon, authenticated;
revoke all on table public.profiles, public.employees, public.devices,
  public.employee_payments, public.activity_logs, public.system_settings
  from public, anon, authenticated;
grant select, update on public.profiles to authenticated;
-- Employee rates are exposed only through a permission-checked RPC.
-- Do not grant row-wide reads: managers without financial access must not be able
-- to bypass list_devices() and read cost/write-off metadata directly.
grant insert, update on public.devices to authenticated;
grant select (operation_number) on public.devices to authenticated;
grant select, insert on public.employee_payments to authenticated;
grant select on public.activity_logs to authenticated;
grant select on public.system_settings to authenticated;

revoke all on function public.list_devices(uuid,text,text) from public, anon;
revoke all on function public.device_summary(uuid,text) from public, anon;
revoke all on function public.set_device_cost(uuid,text) from public, anon;
revoke all on function public.update_device_details(uuid,text,text,text,text,text) from public, anon;
revoke all on function public.set_employee_rate(uuid,numeric) from public, anon;
revoke all on function public.list_employee_accounts() from public, anon;
revoke all on function public.set_admin_permissions(uuid,boolean,boolean,boolean) from public, anon;
revoke all on function public.record_employee_payment(uuid,numeric,text) from public, anon;
revoke all on function public.employee_financial_summary(uuid) from public, anon;
revoke all on function public.owner_dashboard_summary() from public, anon;
revoke all on function public.owner_activity_log(integer) from public, anon;
revoke all on function public.update_system_settings(text,text) from public, anon;
grant execute on function public.list_devices(uuid,text,text) to authenticated;
grant execute on function public.device_summary(uuid,text) to authenticated;
grant execute on function public.set_device_cost(uuid,text) to authenticated;
grant execute on function public.update_device_details(uuid,text,text,text,text,text) to authenticated;
grant execute on function public.set_employee_rate(uuid,numeric) to authenticated;
grant execute on function public.list_employee_accounts() to authenticated;
grant execute on function public.set_admin_permissions(uuid,boolean,boolean,boolean) to authenticated;
grant execute on function public.record_employee_payment(uuid,numeric,text) to authenticated;
grant execute on function public.employee_financial_summary(uuid) to authenticated;
grant execute on function public.owner_dashboard_summary() to authenticated;
grant execute on function public.owner_activity_log(integer) to authenticated;
grant execute on function public.update_system_settings(text,text) to authenticated;

-- Audit rows are produced by database triggers/functions. Authenticated clients receive read-only access via RLS.
revoke insert, update, delete, truncate, references, trigger on public.activity_logs from anon, authenticated;
