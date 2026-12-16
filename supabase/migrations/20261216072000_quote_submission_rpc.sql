begin;

create or replace function public.create_swift_quote_request(
  p_company_name text,
  p_contact_name text,
  p_email text,
  p_quantity integer,
  p_design_id uuid,
  p_customization jsonb
)
returns table (id uuid, quote_reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner_id uuid := (select auth.uid());
  v_quote_id uuid;
  v_quote_reference text;
begin
  if v_owner_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if pg_catalog.length(pg_catalog.btrim(coalesce(p_company_name, ''))) = 0
    or pg_catalog.length(pg_catalog.btrim(coalesce(p_contact_name, ''))) = 0
    or pg_catalog.length(pg_catalog.btrim(coalesce(p_email, ''))) = 0 then
    raise exception 'Company, contact, and email are required' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity < 20 then
    raise exception 'The minimum order is 20 mugs' using errcode = '22023';
  end if;
  if p_customization is null or pg_catalog.jsonb_typeof(p_customization) <> 'object' then
    raise exception 'A design customization snapshot is required' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.designs d
    where d.id = p_design_id and d.owner_id = v_owner_id
  ) then
    raise exception 'Design not found' using errcode = 'P0002';
  end if;

  insert into public.quote_requests (owner_id, company_name, contact_name, email, status)
  values (v_owner_id, pg_catalog.btrim(p_company_name), pg_catalog.btrim(p_contact_name), pg_catalog.btrim(p_email), 'pending_review')
  returning quote_requests.id, quote_requests.quote_reference into v_quote_id, v_quote_reference;

  insert into public.quote_items (
    quote_request_id, design_id, product_id, product_name, quantity, minimum_quantity, customization, model_version
  ) values (
    v_quote_id, p_design_id, 'everyday-ceramic-mug', 'Everyday ceramic mug', p_quantity, 20, p_customization, 'swift-cup-uv-v1'
  );

  return query select v_quote_id, v_quote_reference;
end;
$$;

revoke all on function public.create_swift_quote_request(text, text, text, integer, uuid, jsonb) from public;
grant execute on function public.create_swift_quote_request(text, text, text, integer, uuid, jsonb) to authenticated;

commit;

