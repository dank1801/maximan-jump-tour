"use strict";

(function (root, factory) {
    if (typeof module !== "undefined" && module.exports) module.exports = factory(require("./scoring.js"));
    else root.MSCPublicModel = factory(root.MSCScoring);
})(typeof window !== "undefined" ? window : globalThis, function (scoring) {
    function calculate(snapshot) {
        if (snapshot.archive_report) {
            const { competitions, version, ...report } = snapshot.archive_report;
            if (version !== 1 || !competitions) throw new Error("Ungültiger Archivstand.");
            return { ...report, competition: snapshot.event ? competitions[snapshot.event.id] || null : null };
        }
        const records = snapshot.records, rules = snapshot.rules, jumps = snapshot.season_jumps;
        const byKind = (kind) => records.filter((record) => record.kind === kind);
        const rule = (scope, target = null) => rules.find((item) => item.scope === scope && item.target_id === target)?.data || {};
        const names = new Map(records.filter((item) => ["teams", "athletes", "tours"].includes(item.kind))
            .map((item) => [item.id, item.data.name]));
        const named = (rows) => rows.map((row) => ({ id: row.id, name: names.get(row.id) || "Unbekannt",
            rank: row.rank, points: row.points }));
        const season = rules.find((item) => item.scope === "season")?.data;
        const historical = byKind("standings").map((record) => ({
            classification: record.data.classification, participant: record.data.participant,
            rank: Number(record.data.rank), points: Number(record.data.points), note: record.data.note || ""
        })).sort((a, b) => a.classification.localeCompare(b.classification, "de") || a.rank - b.rank);
        const manualResults = byKind("results").map((record) => ({ event_id: record.data.event,
            participant: record.data.participant, rank: Number(record.data.rank), points: Number(record.data.points),
            note: record.data.note || "" }));
        if (!season) return { historical, manualResults, rankings: null, competition: null, warnings: [] };
        const active = snapshot.event?.id || "";
        const events = byKind("events").map((record) => {
            const own = rule("event", record.id), tour = rule("tour", record.data.tour);
            const resultType = record.data.format === "Sonstiges" ? own.resultType || "Einzel" : record.data.format;
            const isTeam = ["Team", "Super-Team"].includes(resultType);
            const worldCup = own.worldCup !== false && tour.worldCup !== false;
            return { id: record.id, tour: record.data.tour, format: record.data.format, resultType, worldCup,
                countWorldCup: worldCup && (own.countWorldCup ?? (!isTeam && record.data.format !== "Sonstiges")),
                countTeam: worldCup && (own.countTeam ?? (isTeam && tour.teamOverall !== false)),
                multiplier: own.multiplier ?? 1, winnerBonus: own.winnerBonus ?? 0,
                final: own.final === true || (record.id === active && jumps.some((jump) => jump.event_id === record.id)),
                pointsTable: own.pointsTable || (resultType === "Team" ? season.team :
                    resultType === "Super-Team" ? season.superTeam : season.worldCup),
                teamIndividualTable: own.teamIndividualTable || null, hill: own.hill || {},
                block: own.block || "", rankingMode: own.rankingMode || "standard",
                knockoutWinners: own.knockoutWinners || {}, qualificationDecision: own.qualificationDecision || null,
                finalissimo: own.finalissimo ?? null, hillType: own.hillType || "" };
        });
        const tours = byKind("tours").map((record) => {
            const config = rule("tour", record.id);
            return { id: record.id, worldCup: config.worldCup !== false, individualMode: config.individualMode || "rank",
                bonusTable: config.bonusTable || [], momentum: config.momentum || null,
                mastery: config.mastery || null, power: config.power || null,
                tieDecisions: config.tieDecisions || [], teamSeries: Boolean(config.teamSeries) };
        });
        const nominations = events.flatMap((event) => scoring.nominationsForEvent(records, rules, event.id)
            .map((item) => ({ ...item, event: event.id })));
        const includedJumps = jumps.filter((jump) => jump.event_id === active || rule("event", jump.event_id).final === true)
            .map((jump) => ({ ...jump.data, id: jump.id, revision: jump.revision, event: jump.event_id,
                athlete: jump.athlete_id, team: jump.team_id || "", round: jump.round_number }));
        const result = scoring.calculateStandings({ events, tours, jumps: includedJumps, nominations, season,
            projectedTourBonuses: true, provisionalEventId: active && !rule("event", active).final ? active : null });
        const event = events.find((entry) => entry.id === active);
        let competition = null;
        if (event) {
            const eventJumps = includedJumps.filter((jump) => jump.event === active);
            const qualification = scoring.eventResults({ ...event, resultType: "Einzel" },
                eventJumps.filter((jump) => Number(jump.round) === 0));
            const current = event.rankingMode === "knockout"
                ? scoring.knockoutResults(event, eventJumps, nominations.filter((entry) => entry.event === active))
                : scoring.eventResults(event, eventJumps.filter((jump) => Number(jump.round) > 0));
            const incompleteKnockout = event.rankingMode === "knockout" && !current.complete;
            competition = { qualification: named(qualification.entries),
                results: named(current.entries).map((entry) => ({ ...entry, rank: incompleteKnockout ? null : entry.rank })),
                final: rule("event", active).final === true, incompleteKnockout,
                warnings: current.errors || [] };
        }
        return { historical, manualResults, competition, warnings: result.warnings, rankings: {
            individual: named(result.individual), team: named(result.team),
            tours: tours.map((tour) => ({ id: tour.id, name: names.get(tour.id),
                individual: named(result.tourStandings.get(tour.id) || []),
                team: named(result.tourTeamStandings.get(tour.id) || []) })),
            blocks: [...result.blockStandings].map(([name, block]) => ({
                name, individual: named(block.individual), team: named(block.team)
            }))
        } };
    }
    function archive(snapshot) {
        const base = calculate({ ...snapshot, event: null, archive_report: null });
        const competitions = {};
        for (const event of snapshot.records.filter((record) => record.kind === "events")) {
            competitions[event.id] = calculate({ ...snapshot, event: { id: event.id }, archive_report: null }).competition;
        }
        const { competition, ...report } = base;
        return { version: 1, ...report, competitions };
    }
    return { calculate, archive };
});
