-- Tavolo virtuale di Avalar — tappa 26: ritirare un tiro salvezza fallito con un punto ispirazione.
-- In chat, sotto un tiro salvezza fallito, il giocatore (o il DM) trova «✨ Usa un punto ispirazione e ritira»:
-- il punto si scala dalla scheda, il d20 si ritira e, se ora riesce, i danni presi in più tornano indietro.
-- Da incollare nell'SQL Editor di Supabase (New query › incolla › Run) dopo le tappe precedenti. Si può rieseguire senza danni.

alter table public.tavolo_salvezze add column if not exists ritirato boolean not null default false;

create or replace function public.tavolo_salva_ritira(p_tiro bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t tavolo_tiri; m text[]; r tavolo_salvezze; b tavolo_token; sb tavolo_schede; isp int; bonus int; dado text;
        nt tavolo_tiri; ok boolean; dmg int; ridai int := 0; mx int; npf int;
begin
  if not tavolo_e_membro() then raise exception 'Non fai parte del tavolo'; end if;
  select * into t from tavolo_tiri where id = p_tiro;
  if t.id is null then raise exception 'Tiro non trovato'; end if;
  -- vale finché nessuno tira di nuovo (i tiri nascosti degli altri non contano)
  if exists (select 1 from tavolo_tiri u where u.id > t.id and (not u.privato or u.autore = t.autore)) then
    raise exception 'Dopo questo tiro qualcuno ha già tirato: non si può più ritirare';
  end if;
  m := regexp_match(coalesce(t.motivo, ''), ' · TS ([A-Z]{3}) CD (\d+)');
  if m is null then raise exception 'Questo non è un tiro salvezza chiesto dal tavolo'; end if;
  -- la richiesta a cui risponde quel tiro: stessa caratteristica, stessa CD, stesso risultato, fallita e non ancora ritirata
  select s.* into r from tavolo_salvezze s left join tavolo_token k on k.id = s.token
   where s.car = lower(m[1]) and s.cd = m[2]::int and s.esito = false and not s.ritirato and s.tiro = t.totale
     and left(t.motivo, length(coalesce(k.nome, s.nome)) + 6) = coalesce(k.nome, s.nome) || ' · TS '
   order by s.creato desc limit 1 for update of s;
  if r.id is null then raise exception 'Questo tiro salvezza è già stato ritirato (o non è fallito)'; end if;
  if not tavolo_e_dm() and (r.giocatore is null or r.giocatore <> tavolo_mio_giocatore()) then raise exception 'Questo tiro salvezza non è tuo'; end if;
  select * into b from tavolo_token where id = r.token;
  sb := tavolo_scheda_di(b);
  isp := case when (sb.dati ->> 'ispirazione') ~ '^\d+$' then (sb.dati ->> 'ispirazione')::int when sb.dati ->> 'ispirazione' = 'true' then 1 else 0 end;
  if sb.id is null or isp < 1 then raise exception 'Non ci sono punti ispirazione sulla scheda'; end if;
  update tavolo_schede set dati = jsonb_set(dati, '{ispirazione}', to_jsonb(isp - 1)), aggiornata = now() where id = sb.id;
  -- stesso dado di prima (con vantaggio o svantaggio, se c'era) e stesso bonus
  dado := coalesce(substring(t.formula from '^(2d20k[hl]1|1d20)'), '1d20');
  bonus := floor((coalesce(case when (sb.dati ->> r.car) ~ '^-?\d+(\.\d+)?$' then (sb.dati ->> r.car)::numeric end, 10) - 10) / 2)::int
         + case when (sb.dati ->> ('ts_' || r.car)) in ('true', '1') then tavolo_comp(sb) else 0 end;
  nt := tavolo_tira(dado || case when bonus < 0 then bonus::text else '+' || bonus end, t.motivo || ' · ✨ ritirato con ispirazione', t.privato);
  ok := nt.totale >= r.cd;
  dmg := case when ok then case when r.dimezza then r.danni / 2 else 0 end else r.danni end;
  ridai := greatest(coalesce(r.fatti, 0) - dmg, 0);
  -- i danni presi in più tornano come punti ferita (i PF temporanei già persi non tornano)
  if ridai > 0 and b.id is not null then
    perform set_config('tavolo.attacco', '1', true);
    if b.pf_max is not null then
      npf := least(coalesce(b.pf, b.pf_max) + ridai, b.pf_max);
      update tavolo_token set pf = npf, condizioni = case when npf > 0 then coalesce(condizioni, '[]'::jsonb) - 'Morto' else condizioni end where id = b.id;
    elsif sb.id is not null and (sb.dati ->> 'pf_max') ~ '^\d+$' then
      mx := (sb.dati ->> 'pf_max')::int;
      npf := least(coalesce(nullif(sb.dati ->> 'pf', '')::numeric::int, mx) + ridai, mx);
      update tavolo_schede set dati = dati || jsonb_build_object('pf', npf), aggiornata = now() where id = sb.id;
    end if;
    perform set_config('tavolo.attacco', '0', true);
  end if;
  update tavolo_salvezze set esito = ok, tiro = nt.totale, fatti = dmg, ritirato = true where id = r.id;
  return jsonb_build_object('id', r.id, 'token', r.token, 'nome', coalesce(b.nome, r.nome), 'salvo', ok, 'prima', t.totale, 'tiro', nt.totale,
    'tiro_id', nt.id, 'danni', dmg, 'ridati', ridai, 'ispirazione', isp - 1);
end $$;

revoke execute on function public.tavolo_salva_ritira(bigint) from anon, public;
grant execute on function public.tavolo_salva_ritira(bigint) to authenticated;
