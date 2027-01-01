// @ts-nocheck
import "../../../js/scoring.js";
import "../../../js/public-model.js";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (request.method !== "GET") return Response.json({ error: "Nur GET ist erlaubt." }, { status: 405, headers: cors });
  const url = new URL(request.url), season = url.searchParams.get("season"), event = url.searchParams.get("event");
  if (!season || !/^[A-Za-z0-9/_-]{1,80}$/.test(season) ||
      (event && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(event))) {
    return Response.json({ error: "Gültige season und optionale event-ID angeben." }, { status: 400, headers: cors });
  }
  const base = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!base || !key) return Response.json({ error: "Öffentliche Datenquelle nicht konfiguriert." }, { status: 503, headers: cors });
  try {
    const params = new URLSearchParams({ p_season: season });
    if (event) params.set("p_event", event);
    const response = await fetch(`${base}/rest/v1/rpc/msc_public_season_snapshot?${params}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store"
    });
    if (!response.ok) return Response.json({ error: "Saison oder Wettbewerb konnte nicht geladen werden." },
      { status: response.status >= 500 ? 502 : 400, headers: cors });
    const snapshot = await response.json();
    if (!snapshot || (snapshot.archived_at && !snapshot.archive_report))
      throw new Error("Archivstatus konnte nicht geladen werden.");
    const model = globalThis.MSCPublicModel.calculate(snapshot);
    return Response.json({ version: 1, season, updated_at: snapshot.updated_at, event: snapshot.event,
      archived_at: snapshot.archived_at,
      competition: model.competition, rankings: model.rankings, historical: model.historical,
      manual_results: model.manualResults, warnings: model.warnings }, { headers: cors });
  } catch (error) {
    console.error("Live-Wertungen konnten nicht berechnet werden:", error);
    return Response.json({ error: "Live-Wertungen konnten nicht berechnet werden." }, { status: 502, headers: cors });
  }
});
