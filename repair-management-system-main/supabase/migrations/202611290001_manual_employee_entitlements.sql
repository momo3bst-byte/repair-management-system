-- Manual per-device employee entitlement: the owner/manager-entered device amount
-- is the employee entitlement. The original migration is intentionally untouched.

alter table public.profiles add column if not exists username text;
create unique index if not exists profiles_username_lower_uidx
  on public.profiles (lower(username)) where username is not null;
alter table public.profiles add constraint profiles_username_format_check
  check (username is null or username ~ '^[A-Za-z0-9_.-]{3,32}$');

alter table public.system_settings alter column business_name set default 'مركز صيانة الزيني';
update public.system_settings set business_name='مركز صيانة الزيني'
where singleton=true and (business_name is null or btrim(business_name)='');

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
      from public.devices d group by d.employee_profile_id
    ), payment_totals as (
      select p.employee_profile_id, coalesce(sum(p.amount),0)::numeric as paid
      from public.employee_payments p group by p.employee_profile_id
    ), base as (
      select e.profile_id, pr.full_name,
        coalesce(dt.device_count,0) as device_count,
        coalesce(dt.screen_count,0) as screen_count,
        coalesce(dt.receiver_count,0) as receiver_count,
        coalesce(dt.total_cost,0)::numeric as total_cost,
        coalesce(pt.paid,0)::numeric as paid
      from public.employees e join public.profiles pr on pr.id=e.profile_id
      left join device_totals dt on dt.employee_profile_id=e.profile_id
      left join payment_totals pt on pt.employee_profile_id=e.profile_id
      where (v_target is null or e.profile_id=v_target)
    )
    select b.profile_id, b.full_name, 0::numeric, b.device_count, b.screen_count,
      b.receiver_count, b.total_cost, b.total_cost, 0::numeric, b.paid,
      (b.total_cost-b.paid)::numeric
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
  ), payments as (select coalesce(sum(amount),0)::numeric as total_paid from public.employee_payments)
  select jsonb_build_object(
    'device_count',totals.device_count,'screen_count',totals.screen_count,'receiver_count',totals.receiver_count,
    'total_cost',totals.total_cost,'total_entitlement',totals.total_cost,
    'shop_share',0,'total_paid',payments.total_paid,
    'outstanding',totals.total_cost-payments.total_paid,
    'employee_count',(select count(*) from public.employees e join public.profiles p on p.id=e.profile_id where p.is_active),
    'admin_count',(select count(*) from public.profiles where role='admin' and is_active),
    'written_off_count',totals.written_off_count
  ) into v_result from totals,payments;
  return v_result;
end;
$$;

create or replace function public.delete_device_record(p_device_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.current_profile_role(),'') not in ('owner','admin') then
    raise exception 'Only owner or manager can delete a device.' using errcode='42501';
  end if;
  delete from public.devices where id=p_device_id;
  if not found then raise exception 'Device not found.' using errcode='P0002'; end if;
end;
$$;

create or replace function public.delete_employee_device_records(p_employee_id uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_deleted bigint;
begin
  if coalesce(public.current_profile_role(),'') not in ('owner','admin') then
    raise exception 'Only owner or manager can delete employee device records.' using errcode='42501';
  end if;
  if not exists(select 1 from public.employees where profile_id=p_employee_id) then
    raise exception 'Employee not found.' using errcode='P0002';
  end if;
  delete from public.devices where employee_profile_id=p_employee_id;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.delete_device_record(uuid) from public, anon;
revoke all on function public.delete_employee_device_records(uuid) from public, anon;
grant execute on function public.delete_device_record(uuid) to authenticated;
grant execute on function public.delete_employee_device_records(uuid) to authenticated;

create or replace function public.list_employee_accounts()
returns table(id uuid, full_name text, role text, is_active boolean, commission_rate numeric)
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := public.current_profile_role();
begin
  if coalesce(v_role,'') not in ('owner','admin') then
    raise exception 'Owner or manager access required.' using errcode='42501';
  end if;
  return query select p.id,p.full_name,p.role,p.is_active,0::numeric
    from public.employees e join public.profiles p on p.id=e.profile_id
    where p.role='employee' order by p.full_name;
end;
$$;
