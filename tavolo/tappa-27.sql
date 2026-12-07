-- Tavolo virtuale di Avalar — tappa 27: il party si può dividere su più mappe.
-- Il DM, dal pulsante 🔖 di una mappa, sceglie chi portare lì: gli altri restano dove sono.
-- In tavolo_stato.divisi c'è chi non sta sulla mappa del party: { "livion": "<id della scena>", … }.
-- Chi non è nell'elenco sta su tavolo_stato.scena, come prima. Tutti i permessi che guardavano «la mappa dei
-- giocatori» (token, muri, segnalini, effetti, immagine della mappa…) ora guardano la mappa di chi chiede.
-- Da incollare nell'SQL Editor di Supabase (New query › incolla › Run) dopo le tappe precedenti. Si può rieseguire senza danni.

alter table public.tavolo_stato add column if not exists divisi jsonb not null default '{}'::jsonb;

-- la mappa di chi chiede: la sua se il DM l'ha portato altrove (e quella mappa esiste ancora), se no quella del party
create or replace function public.tavolo_scena_attiva() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select s.id from tavolo_scene s
      where s.id::text = st.divisi ->> coalesce(tavolo_mio_giocatore(), '')),
    st.scena)
  from tavolo_stato st where st.id = 1
$$;
create or replace function public.tavolo_mappa_attiva() returns text
language sql stable security definer set search_path = public as $$
  select s.mappa from tavolo_scene s where s.id = tavolo_scena_attiva()
$$;
revoke all on function public.tavolo_scena_attiva(), public.tavolo_mappa_attiva() from public, anon;
grant execute on function public.tavolo_scena_attiva(), public.tavolo_mappa_attiva() to authenticated;
