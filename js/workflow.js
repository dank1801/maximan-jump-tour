"use strict";

(function (root, factory) {
    if (typeof module !== "undefined" && module.exports) module.exports = factory(require("./scoring.js"));
    else root.MSCWorkflow = factory(root.MSCScoring);
})(typeof window !== "undefined" ? window : globalThis, function (scoring) {
    function defaults(event, config = {}) {
        const type = event.resultType || event.format;
        const knockout = event.rankingMode === "knockout";
        const team = type === "Team" || type === "Super-Team";
        return {
            qualification: !team && (knockout || config.qualification !== false),
            rounds: knockout ? 2 : config.rounds ?? (type === "Super-Team" ? 3 : 2),
            seeded: knockout ? 0 : config.seeded ?? 10,
            qualifiers: knockout ? 20 : config.qualifiers ?? 30,
            finalists: knockout ? 10 : config.finalists ?? (team ? 0 : 25),
            qualificationMax: knockout ? 30 : config.qualificationMax ?? 60
        };
    }

    function stages(event, config) {
        const settings = defaults(event, config);
        if (!Number.isInteger(settings.rounds) || settings.rounds < 1 || settings.rounds > 20 ||
            !Number.isInteger(settings.seeded) || settings.seeded < 0 || settings.seeded > 200 ||
            !Number.isInteger(settings.qualifiers) || settings.qualifiers < 1 || settings.qualifiers > 200 ||
            !Number.isInteger(settings.finalists) || settings.finalists < 0 || settings.finalists > 200 ||
            !Number.isInteger(settings.qualificationMax) || settings.qualificationMax < 0 || settings.qualificationMax > 200) {
            throw new Error("Ungültige Einstellungen für Qualifikation oder Durchgänge.");
        }
        const result = [];
        if (settings.qualification) result.push(0);
        for (let round = 1; round <= settings.rounds; round++) result.push(round);
        return result;
    }

    function validateNominations(event, nominations) {
        const warnings = [];
        const ids = new Set(nominations.map((entry) => entry.athlete));
        if (!ids.size) warnings.push("Noch keine Athleten nominiert.");
        if (ids.size !== nominations.length) warnings.push("Ein Athlet ist mehrfach nominiert.");
        const type = event.resultType || event.format;
        if (type === "Team" || type === "Super-Team") {
            const limit = type === "Team" ? 4 : 2;
            const counts = new Map();
            for (const entry of nominations) {
                if (!entry.team) warnings.push("Mindestens eine Meldung hat kein Team.");
                else counts.set(entry.team, (counts.get(entry.team) || 0) + 1);
            }
            if ([...counts.values()].some((count) => count !== limit)) {
                warnings.push(`Aufstellung prüfen: ${type} benötigt normalerweise ${limit} Athleten pro Team.`);
            }
        }
        if (event.rankingMode === "knockout" && ids.size !== 30) {
            warnings.push("Für das Mädzn-K.-o. werden 30 unterschiedliche Athleten benötigt.");
        }
        if (event.rankingMode === "knockout") {
            const wildcards = nominations.filter((entry) => /\bwildcard\b/i.test(entry.note || ""));
            if (wildcards.length !== 2) warnings.push("Zwei Wildcards anhand der Meldehinweise prüfen und als „Wildcard“ kennzeichnen.");
            const counts = new Map();
            for (const entry of nominations.filter((item) => !wildcards.includes(item))) {
                if (!entry.team) warnings.push("Mindestens eine reguläre Mädzn-Meldung hat kein Team.");
                else counts.set(entry.team, (counts.get(entry.team) || 0) + 1);
            }
            if ([...counts.values()].some((count) => count > 4)) warnings.push("Bei Mädzn sind normalerweise höchstens vier reguläre Meldungen pro Team vorgesehen.");
        }
        return [...new Set(warnings)];
    }

    function rankMap(rows) {
        return new Map((rows || []).map((row) => [row.id, row.rank]));
    }

    function nominationOrder(nominations, standings, teamEvent, names = {}) {
        const ranks = rankMap(standings);
        return nominations.slice().sort((a, b) => {
            const aRank = ranks.get(teamEvent ? a.team : a.athlete) ?? Infinity;
            const bRank = ranks.get(teamEvent ? b.team : b.athlete) ?? Infinity;
            if (aRank !== bRank) return bRank - aRank;
            if (teamEvent && a.team !== b.team) {
                return (names[a.team] || a.team || "").localeCompare(names[b.team] || b.team || "", "de");
            }
            const aOrder = Number(a.order) || Infinity, bOrder = Number(b.order) || Infinity;
            if (teamEvent && aOrder !== bOrder) return aOrder - bOrder;
            return (names[a.athlete] || a.athlete).localeCompare(names[b.athlete] || b.athlete, "de");
        }).map((entry) => entry.athlete);
    }

    function qualify(entries, limit) {
        if (limit <= 0 || entries.length <= limit) return { entries, tied: false };
        const cutoff = entries[limit - 1].points;
        const tied = entries[limit]?.points === cutoff;
        return { entries: entries.filter((entry) => entry.points >= cutoff), tied };
    }

    function plan({ event, config = {}, nominations, jumps, stage, standings = [], names = {} }) {
        const settings = defaults(event, config);
        if (!stages(event, config).includes(stage)) throw new Error("Dieser Durchgang ist nicht eingerichtet.");
        const teamEvent = ["Team", "Super-Team"].includes(event.resultType || event.format);
        const byId = new Map(nominations.map((entry) => [entry.athlete, entry]));
        const relevant = jumps.filter((jump) => jump.event === event.id);
        const notices = validateNominations(event, nominations);
        const rankById = rankMap(standings);
        const baseOrder = nominationOrder(nominations, standings, teamEvent, names);
        const seeded = !teamEvent && event.rankingMode !== "knockout"
            ? nominations.filter((entry) => (rankById.get(entry.athlete) ?? Infinity) <= settings.seeded)
                .map((entry) => entry.athlete) : [];
        let suggested = baseOrder;
        let blocked = false;
        if (!standings.length) notices.push(`Keine abgeschlossene ${teamEvent ? "Team-" : ""}Setzliste vorhanden; Reihenfolge bitte prüfen.`);
        if (standings.some((entry, index) => standings.some((other, otherIndex) => index !== otherIndex && entry.rank === other.rank))) {
            notices.push("Gleichstände in der Setzliste: Reihenfolge bei Bedarf manuell festlegen.");
        }
        if (stage === 0 && event.rankingMode !== "knockout") {
            suggested = baseOrder.filter((id) => !seeded.includes(id));
            if (settings.qualificationMax && suggested.length > settings.qualificationMax) {
                blocked = true;
                notices.push(`Für die Qualifikation sind höchstens ${settings.qualificationMax} Startplätze eingestellt. Auswahl manuell festlegen.`);
            }
            if (seeded.length > settings.seeded) {
                blocked = true;
                notices.push("Gleichstand an der Grenze der gesetzten Springer: Qualifikationsliste manuell festlegen.");
            }
        } else if (stage === 1 && event.rankingMode === "knockout") {
            const result = scoring.knockoutResults(event, relevant, nominations);
            suggested = result.duels.flatMap((duel) => duel.athletes);
            if (suggested.length !== 20) {
                blocked = true;
                notices.push("Zuerst die Qualifikation abschließen und Gleichstände entscheiden.");
            }
        } else if (stage === 1 && settings.qualification && !teamEvent) {
            const previous = plan({ event, config, nominations, jumps, stage: 0, standings, names });
            const entrants = previous.order;
            const qualification = scoring.eventResults(event, relevant.filter((jump) => Number(jump.round) === 0));
            const ranks = qualification.entries.filter((entry) => entrants.includes(entry.id));
            if (previous.blocked || entrants.some((id) => !qualification.participants.has(id))) {
                blocked = true;
                notices.push("Qualifikation unvollständig: Nicht alle Qualifikationsteilnehmer haben einen Sprung.");
            }
            const cutoff = qualify(ranks, settings.qualifiers);
            if (cutoff.tied) {
                blocked = true;
                notices.push("Gleichstand am Qualifikationsschnitt: Startliste manuell entscheiden.");
            }
            const qualified = new Set([...cutoff.entries.map((entry) => entry.id),
                ...seeded.filter((id) => !entrants.includes(id))]);
            suggested = baseOrder.filter((id) => qualified.has(id));
        } else if (stage > 1 && event.rankingMode === "knockout") {
            const result = scoring.knockoutResults(event, relevant, nominations);
            if (result.duels.length !== 10 || result.duels.some((duel) => !duel.winner)) {
                suggested = [];
                blocked = true;
                notices.push("Zuerst alle K.-o.-Duelle abschließen oder Gleichstände entscheiden.");
            } else {
                suggested = result.duels.map((duel) => duel.winner).sort((a, b) => {
                    const jumpA = relevant.find((jump) => jump.athlete === a && Number(jump.round) === 1);
                    const jumpB = relevant.find((jump) => jump.athlete === b && Number(jump.round) === 1);
                    return scoring.jumpPoints(jumpA, event.hill) - scoring.jumpPoints(jumpB, event.hill);
                });
            }
        } else if (stage > 1) {
            const previous = plan({ event, config, nominations, jumps, stage: stage - 1, standings, names });
            if (previous.blocked || previous.order.some((id) => !previous.done.includes(id))) {
                blocked = true;
                notices.push("Der vorherige Durchgang ist noch nicht vollständig erfasst.");
            }
            const prior = relevant.filter((jump) => Number(jump.round) > 0 && Number(jump.round) < stage);
            const result = scoring.eventResults(event, prior);
            const participants = teamEvent ? result.entries : result.entries.filter((entry) => byId.has(entry.id));
            const cutoff = qualify(participants, settings.finalists);
            if (cutoff.tied) {
                blocked = true;
                notices.push("Gleichstand am Finalschnitt: Startliste manuell entscheiden.");
            }
            const ranked = cutoff.entries.slice().reverse();
            suggested = teamEvent && (event.resultType || event.format) === "Super-Team" && stage === 2 && settings.finalists === 0
                ? baseOrder.filter((id) => previous.order.includes(id))
                : teamEvent
                ? ranked.flatMap((entry) => baseOrder.filter((id) => byId.get(id)?.team === entry.id))
                : ranked.map((entry) => entry.id);
            if (!suggested.length) {
                blocked = true;
                notices.push("Für den vorherigen Durchgang liegen noch keine Sprünge vor.");
            }
        }
        const basis = JSON.stringify({
            nominations: nominations.map((entry) => [entry.athlete, entry.team, entry.order]).sort(),
            prior: relevant.filter((jump) => Number(jump.round) < stage)
                .map((jump) => [jump.id, jump.revision, jump.athlete, jump.round, jump.points, jump.distance]).sort(),
            standings: standings.map((entry) => [entry.id, entry.rank]),
            settings, qualificationDecision: event.qualificationDecision, knockoutWinners: event.knockoutWinners
        });
        const override = config.orders?.[String(stage)];
        const valid = override && override.basis === basis && Array.isArray(override.order) &&
            override.order.length > 0 && new Set(override.order).size === override.order.length &&
            override.order.every((id) => byId.has(id));
        if (override && !valid) notices.push("Die gespeicherte Startliste ist veraltet. Bitte erneut prüfen und speichern.");
        const order = valid ? override.order : suggested;
        if (valid) blocked = false;
        const done = new Set(relevant.filter((jump) => Number(jump.round) === stage).map((jump) => jump.athlete));
        return { order, basis, blocked, notices, overridden: Boolean(valid), done: [...done],
            next: order.find((id) => !done.has(id)) || "", settings };
    }

    return { defaults, stages, validateNominations, nominationOrder, plan };
});
