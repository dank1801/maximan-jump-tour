"use strict";

(() => {
    const $ = (id) => document.getElementById(id);
    const config = window.MSC_SUPABASE;
    const headers = { apikey: config.key };
    const scoring = window.MSCScoring;
    let generation = 0;
    let refreshing = false;

    async function read(path) {
        const response = await fetch(`${config.url}/rest/v1/${path}`, { headers, cache: "no-store" });
        if (!response.ok) throw new Error(`Daten konnten nicht geladen werden (HTTP ${response.status}).`);
        return response.json();
    }

    function options(select, rows, current) {
        select.replaceChildren();
        for (const [value, name] of rows) {
            const option = document.createElement("option"); option.value = value; option.textContent = name;
            select.appendChild(option);
        }
        select.value = rows.some(([value]) => value === current) ? current : rows[0]?.[0] || "";
    }

    function table(id, emptyId, entries, names, showRank = true) {
        const body = $(id); body.replaceChildren();
        $(emptyId).hidden = entries.length > 0;
        rows(body, entries, names, showRank);
    }

    function rows(body, entries, names, showRank = true) {
        for (const entry of entries) {
            const row = document.createElement("tr");
            for (const value of [showRank ? entry.rank : "–", names.get(entry.id) || "Unbekannt",
                Number(entry.points).toLocaleString("de-DE", { maximumFractionDigits: 3 })]) {
                const cell = document.createElement("td"); cell.textContent = value; row.appendChild(cell);
            }
            body.appendChild(row);
        }
    }

    function display(snapshot) {
        const model = window.MSCPublicModel.calculate(snapshot);
        const rankingNames = new Map((model.rankings?.individual || []).concat(model.rankings?.team || [])
            .map((item) => [item.id, item.name]));
        table("individual-ranking", "individual-empty", model.rankings?.individual || [], rankingNames);
        table("team-ranking", "team-empty", model.rankings?.team || [], rankingNames);
        function renderGroups(containerId, groups) {
            const container = $(containerId); container.replaceChildren();
            for (const group of groups) {
                for (const [label, entries] of [["Einzel", group.individual], ["Team", group.team]]) {
                    if (!entries.length) continue;
                    const card = document.createElement("section"); card.className = "card";
                    const title = document.createElement("h3"); title.textContent = `${group.name} · ${label}`;
                    const tableElement = document.createElement("table"), body = document.createElement("tbody");
                    rows(body, entries, new Map(entries.map((item) => [item.id, item.name])));
                    tableElement.appendChild(body); card.append(title, tableElement); container.appendChild(card);
                }
            }
        }
        renderGroups("tour-rankings", model.rankings?.tours || []);
        renderGroups("block-rankings", model.rankings?.blocks || []);
        const historical = $("historical-rankings"); historical.replaceChildren();
        $("historical").hidden = !model.historical.length;
        for (const classification of [...new Set(model.historical.map((item) => item.classification))]) {
            const title = document.createElement("h4"); title.textContent = classification;
            const tableElement = document.createElement("table"), body = document.createElement("tbody");
            const entries = model.historical.filter((item) => item.classification === classification)
                .map((item) => ({ id: item.participant, rank: item.rank, points: item.points }));
            rows(body, entries, new Map(entries.map((item) => [item.id, item.id])));
            tableElement.appendChild(body); historical.append(title, tableElement);
        }
        const manualContainer = $("manual-results-list"); manualContainer.replaceChildren();
        $("manual-results").hidden = !model.manualResults.length;
        const eventNames = new Map(snapshot.records.filter((item) => item.kind === "events")
            .map((item) => [item.id, item.data.name]));
        for (const eventId of [...new Set(model.manualResults.map((item) => item.event_id))]) {
            const title = document.createElement("h4"); title.textContent = eventNames.get(eventId) || "Wettbewerb";
            const tableElement = document.createElement("table"), body = document.createElement("tbody");
            const entries = model.manualResults.filter((item) => item.event_id === eventId)
                .sort((a, b) => a.rank - b.rank)
                .map((item) => ({ id: item.participant, rank: item.rank, points: item.points }));
            rows(body, entries, new Map(entries.map((item) => [item.id, item.id])));
            tableElement.appendChild(body); manualContainer.append(title, tableElement);
        }
        const record = snapshot.event;
        if (!record) {
            $("event-name").textContent = "Kein Wettbewerb in dieser Saison";
            $("event-details").textContent = "";
            $("event-state").textContent = "ARCHIV";
            table("results", "result-empty", [], new Map());
            table("qualification", "qualification-empty", [], new Map());
            $("warning").hidden = !model.warnings.length;
            $("warning").textContent = model.warnings.join(" ");
            return;
        }
        const rule = record.rules || {};
        const resultType = record.format === "Sonstiges" ? rule.resultType || "Einzel" : record.format;
        const event = { id: record.id, format: record.format, resultType, hill: rule.hill || {},
            rankingMode: rule.rankingMode || "standard", qualificationDecision: rule.qualificationDecision,
            knockoutWinners: rule.knockoutWinners || {} };
        const jumps = snapshot.jumps.map((jump) => ({ ...jump.input, id: jump.id, revision: jump.revision,
            event: record.id, athlete: jump.athlete.id, team: jump.team?.id || "", round: jump.round }));
        const nominations = snapshot.nominations.map((entry) => ({ athlete: entry.athlete_id,
            team: entry.team_id || "", note: entry.note || "" }));
        const names = new Map();
        for (const jump of snapshot.jumps) {
            names.set(jump.athlete.id, jump.athlete.name);
            if (jump.team) names.set(jump.team.id, jump.team.name);
        }
        $("event-name").textContent = record.name;
        $("event-details").textContent = [resultType, record.hill, record.date].filter(Boolean).join(" · ");
        $("event-state").textContent = rule.final ? "ENDGÜLTIG" : "VORLÄUFIG";
        const qualifying = scoring.eventResults({ ...event, resultType: "Einzel" }, jumps.filter((jump) => jump.round === 0));
        table("qualification", "qualification-empty", qualifying.entries, names);
        const result = event.rankingMode === "knockout"
            ? scoring.knockoutResults(event, jumps, nominations)
            : scoring.eventResults(event, jumps.filter((jump) => jump.round > 0));
        const unresolved = event.rankingMode === "knockout" && !result.complete;
        $("result-label").textContent = unresolved ? "K.-o.: Punkte ohne endgültige Platzierung" : rule.final ? "Endergebnis" : "Zwischenstand";
        table("results", "result-empty", result.entries, names, !unresolved);
        const warnings = [...model.warnings, ...(result.errors || [])];
        $("warning").hidden = !warnings.length;
        $("warning").textContent = warnings.join(" ");
    }

    async function refresh() {
        if (refreshing || !$("season").value) return;
        refreshing = true;
        const version = generation, season = $("season").value, event = $("event").value;
        const path = `rpc/msc_public_live?p_season=${encodeURIComponent(season)}${event ? `&p_event=${encodeURIComponent(event)}` : ""}`;
        $("api-url").textContent = `${config.url}/rest/v1/${path}`;
        const computedUrl = `${config.url}/functions/v1/live-standings?season=${encodeURIComponent(season)}${event ? `&event=${encodeURIComponent(event)}` : ""}`;
        $("ranking-api-url").href = computedUrl;
        $("ranking-api-url").textContent = computedUrl;
        try {
            const data = await read(path);
            if (version !== generation) return;
            display(data);
            $("status").textContent = `Aktualisiert ${new Date().toLocaleTimeString("de-DE")} · alle 3 Sekunden`;
        } catch (error) {
            if (version === generation) $("status").textContent = `${error.message} Der letzte Stand bleibt sichtbar.`;
        } finally {
            refreshing = false;
            if (version !== generation) refresh();
        }
    }

    async function loadEvents() {
        const version = ++generation;
        $("status").textContent = "Wettbewerbe werden geladen …";
        try {
            const records = await read(`tour_records?kind=eq.events&season_id=eq.${encodeURIComponent($("season").value)}&select=id,data`);
            if (version !== generation) return;
            records.sort((a, b) => a.data.name.localeCompare(b.data.name, "de", { numeric: true }));
            options($("event"), records.map((entry) => [entry.id, entry.data.name]), new URLSearchParams(location.search).get("event"));
            await refresh();
        } catch (error) { if (version === generation) $("status").textContent = error.message; }
    }

    $("season").addEventListener("change", loadEvents);
    $("event").addEventListener("change", () => { generation++; refresh(); });
    $("api-key").textContent = config.key;
    read("msc_seasons?select=id,name&order=id.desc").then((seasons) => {
        const seasonRows = seasons.map((item) => [item.id, item.name]);
        const defaultSeason = seasons.find((item) => /^\d{4}\/\d{2}$/.test(item.id))?.id;
        options($("season"), seasonRows, new URLSearchParams(location.search).get("season") || defaultSeason);
        if (!$("season").value) { $("status").textContent = "Noch keine Saison vorhanden."; return; }
        return loadEvents();
    }).catch((error) => { $("status").textContent = error.message; });
    setInterval(refresh, 3000);
})();
