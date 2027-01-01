-- Align older descriptive text with the organizer's team-individual scoring decision.
begin;
select pg_advisory_xact_lock(615982017);

update public.tour_records
set data = jsonb_set(data, '{rules}', to_jsonb(replace(data->>'rules',
  'Team- und Super-Team-Punkte werden gleichmäßig auf die teilnehmenden Athleten verteilt und der Tour-Einzelwertung zugerechnet.',
  'Jeder tatsächlich eingesetzte Athlet erhält für den Teamrang die vollen Einzelpunkte; diese zählen zur Tour-Einzelwertung.'))),
  revision = revision + 1
where season_id = '2026/27' and kind = 'tours' and data->>'name' = 'Mädzn Tour – Forever Fly 2026/27'
  and data->>'rules' like '%Team- und Super-Team-Punkte werden gleichmäßig auf die teilnehmenden Athleten verteilt und der Tour-Einzelwertung zugerechnet.%';

update public.tour_records
set data = jsonb_set(data, '{rules}', to_jsonb(replace(data->>'rules',
  'Der Teamwettbewerb zählt zur Serien-Team- und Gesamt-Teamwertung und vergibt regulär keine Einzelpunkte.',
  'Der Teamwettbewerb zählt zur Serien-Team- und Gesamt-Teamwertung. Jeder tatsächlich eingesetzte Athlet erhält für den Teamrang die vollen Einzelpunkte.'))),
  revision = revision + 1
where season_id = '2026/27' and kind = 'tours' and data->>'name' = 'MicroJump Series 2026/27'
  and data->>'rules' like '%Der Teamwettbewerb zählt zur Serien-Team- und Gesamt-Teamwertung und vergibt regulär keine Einzelpunkte.%';

update public.tour_records
set data = jsonb_set(data, '{rules}', to_jsonb(replace(data->>'rules',
  'Team- und Super-Team-Punkte werden gleichmäßig auf die teilnehmenden Athleten verteilt und der Pünki-Seven-Einzelwertung zugerechnet.',
  'Jeder tatsächlich eingesetzte Athlet erhält für den Teamrang die vollen Einzelpunkte; diese zählen zur Pünki-Seven-Einzelwertung.'))),
  revision = revision + 1
where season_id = '2026/27' and kind = 'tours' and data->>'name' = 'Pünki Seven 2026/27'
  and data->>'rules' like '%Team- und Super-Team-Punkte werden gleichmäßig auf die teilnehmenden Athleten verteilt und der Pünki-Seven-Einzelwertung zugerechnet.%';

update public.tour_records
set data = jsonb_set(data, '{rules}', to_jsonb(replace(data->>'rules',
  'Zusätzliche 20 Teampunkte für das Siegerteam; keine Einzelpunkte.',
  'Zusätzliche 20 Punkte für das Siegerteam in der Teamwertung; dieser Bonus erhöht nicht die Einzelpunkte.'))),
  revision = revision + 1
where season_id = '2026/27' and kind = 'events' and data->>'name' = '29. Finalissimo – Kaiser-Maximus Super-Team'
  and data->>'rules' like '%Zusätzliche 20 Teampunkte für das Siegerteam; keine Einzelpunkte.%';

update public.msc_rules
set data = data - 'teamMode', revision = revision + 1
where season_id = '2026/27' and scope = 'tour' and data->>'teamMode' in ('split', 'none')
  and target_id in (select id from public.tour_records where season_id = '2026/27' and kind = 'tours'
    and data->>'name' in ('Mädzn Tour – Forever Fly 2026/27', 'MicroJump Series 2026/27', 'Pünki Seven 2026/27'));
commit;
