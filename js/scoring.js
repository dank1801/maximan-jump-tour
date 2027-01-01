"use strict";

(function (root, factory) {
    if (typeof module !== "undefined" && module.exports) module.exports = factory();
    else root.MSCScoring = factory();
})(typeof window !== "undefined" ? window : globalThis, function () {
    const TEAM_INDIVIDUAL_POINTS = Object.freeze([100, 70, 50, 40, 30, 25, 20]);
    function number(value, label) {
        if (value === null || value === undefined || (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) {
            throw new Error(`${label} fehlt oder ist keine gültige Zahl.`);
        }
        return Number(value);
    }

    function round(value) {
        return Math.round((value + Number.EPSILON) * 1000) / 1000;
    }

    function sameData(a, b) {
        if (a === b) return true;
        if (Array.isArray(a) || Array.isArray(b)) {
            return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
                a.every((value, index) => sameData(value, b[index]));
        }
        if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
        const keys = Object.keys(a).sort();
        return sameData(keys, Object.keys(b).sort()) && keys.every((key) => sameData(a[key], b[key]));
    }

    function jumpPoints(jump, hill) {
        if (jump.mode === "manual") return number(jump.points, "Sprungpunktzahl");
        if (jump.mode !== "components") throw new Error("Unbekannte Eingabeart für den Sprung.");
        const distance = number(jump.distance, "Weite");
        const kPoint = number(hill?.kPoint, "K-Punkt");
        const base = number(hill?.base, "Punkte am K-Punkt");
        const perMeter = number(hill?.perMeter, "Punkte pro Meter");
        const marks = jump.marks;
        if (distance < 0 || kPoint <= 0 || perMeter <= 0 || !Array.isArray(marks) || marks.length !== 5) {
            throw new Error("Schanzenwerte, Weite oder fünf Haltungsnoten fehlen.");
        }
        const judges = marks.map((mark) => number(mark, "Haltungsnote"));
        if (judges.some((mark) => mark < 0 || mark > 20 || mark * 2 !== Math.round(mark * 2))) {
            throw new Error("Haltungsnoten müssen zwischen 0 und 20 in halben Punkten liegen.");
        }
        judges.sort((a, b) => a - b);
        const style = judges.slice(1, 4).reduce((sum, mark) => sum + mark, 0);
        return round(base + (distance - kPoint) * perMeter + style +
            number(jump.wind, "Windkompensation") + number(jump.gate, "Gatekompensation"));
    }

    function rank(entries) {
        const sorted = entries.slice().sort((a, b) => b.points - a.points);
        return sorted.map((entry, index) => ({
            ...entry,
            rank: index > 0 && entry.points === sorted[index - 1].points
                ? sorted.findIndex((other) => other.points === entry.points) + 1 : index + 1
        }));
    }

    function isTeamEvent(event) {
        const type = event.resultType || event.format;
        return type === "Team" || type === "Super-Team";
    }

    function eventResults(event, jumps) {
        const teamEvent = isTeamEvent(event);
        const participants = new Map();
        const seen = new Set();
        for (const jump of jumps) {
            if (jump.event !== event.id) continue;
            if (!jump.athlete || (teamEvent && !jump.team)) throw new Error("Athlet oder Team im Sprung fehlt.");
            const roundNumber = number(jump.round, "Durchgang");
            if (!Number.isInteger(roundNumber) || roundNumber < 0) throw new Error("Ungültiger Durchgang.");
            const key = `${jump.athlete}:${roundNumber}`;
            if (seen.has(key)) throw new Error("Für denselben Athleten und Durchgang gibt es mehrere Sprünge.");
            seen.add(key);
            const prior = participants.get(jump.athlete);
            if (prior && prior.team !== jump.team) throw new Error("Ein Athlet kann im selben Wettbewerb nicht für mehrere Teams springen.");
            const item = prior || { athlete: jump.athlete, team: jump.team, points: 0, jumps: [] };
            const points = jumpPoints(jump, event.hill);
            item.points = round(item.points + points);
            item.jumps.push({ ...jump, calculatedPoints: points });
            participants.set(jump.athlete, item);
        }
        if (!teamEvent) return { entries: rank([...participants.values()].map((item) => ({ id: item.athlete, ...item }))), participants };
        const teams = new Map();
        for (const item of participants.values()) {
            const team = teams.get(item.team) || { id: item.team, points: 0, members: [] };
            team.points = round(team.points + item.points);
            team.members.push(item.athlete);
            teams.set(item.team, team);
        }
        return { entries: rank([...teams.values()]), participants };
    }

    function pointsForRank(table, placement) {
        if (!Array.isArray(table)) throw new Error("Punktetabelle fehlt.");
        if (!Number.isInteger(placement) || placement < 1) throw new Error("Ungültiger Rang.");
        if (placement > table.length) return 0;
        const points = number(table[placement - 1], `Punkte für Rang ${placement}`);
        if (points < 0) throw new Error("Punkte dürfen nicht negativ sein.");
        return points;
    }

    function nominationsForEvent(records, rules, eventId) {
        const event = records.find((item) => item.kind === "events" && item.id === eventId);
        if (!event) return [];
        const tour = event.data.tour;
        const tourRule = rules.find((item) => item.scope === "tour" && item.target_id === tour);
        const eventRule = rules.find((item) => item.scope === "event" && item.target_id === eventId);
        const resultType = event.data.format === "Sonstiges" ? eventRule?.data.resultType || "Einzel" : event.data.format;
        const automatic = !["Team", "Super-Team"].includes(resultType) && tour &&
            tourRule?.data.nominationMode === "automatic";
        const selected = new Map();
        for (const nomination of records.filter((item) => item.kind === "nominations")) {
            const data = nomination.data;
            const direct = data.target === "event" && data.event === eventId;
            const inherited = automatic && data.target === "tour" && data.tour === tour;
            if (!direct && !inherited) continue;
            if (!selected.has(data.athlete) || direct) {
                selected.set(data.athlete, { athlete: data.athlete, team: data.team, order: data.order || "",
                    note: data.note || "", source: direct ? "event" : "tour" });
            }
        }
        return [...selected.values()];
    }

    function knockoutResults(event, jumps, nominations) {
        if (event.format !== "Einzel") throw new Error("K.-o.-Duelle werden nur für Einzelwettbewerbe unterstützt.");
        const uniqueNominations = new Map(nominations.map((entry) => [entry.athlete, entry]));
        const qualificationJumps = jumps.filter((jump) => jump.event === event.id && Number(jump.round) === 0);
        const qualification = eventResults({ ...event, rankingMode: "standard" }, qualificationJumps);
        const errors = [];
        if (uniqueNominations.size !== 30 || uniqueNominations.size !== nominations.length) {
            errors.push("Die Mädzn-Qualifikation benötigt genau 30 verschiedene gemeldete Athleten.");
        }
        if (qualification.participants.size !== 30 ||
            [...uniqueNominations.keys()].some((athlete) => !qualification.participants.has(athlete))) {
            errors.push("Für alle 30 Gemeldeten muss genau ein Qualifikationssprung erfasst sein.");
        }
        const qualifiers = rank([...qualification.participants.values()].map((item) => ({
            id: item.athlete, points: item.points, athlete: item.athlete
        })));
        const qualificationBasis = qualifiers.length === 30 ? {
            kind: "qualification-cut", participants: qualifiers.map((entry) => ({
                id: entry.id, points: entry.points,
                revision: qualification.participants.get(entry.id).jumps[0]?.revision ?? null
            }))
        } : null;
        const cutScore = qualifiers[19]?.points;
        const mandatory = qualifiers.filter((entry) => entry.points > cutScore).map((entry) => entry.id);
        const eligible = qualifiers.filter((entry) => entry.points >= cutScore).map((entry) => entry.id);
        const needsQualificationDecision = qualifiers.length === 30 &&
            (new Set(qualifiers.slice(0, 20).map((entry) => entry.points)).size !== 20 ||
                qualifiers[19].points === qualifiers[20].points);
        let advancingOrder = [];
        if (qualifiers.length === 30) {
            const decision = event.qualificationDecision;
            const chosen = decision?.order;
            const validDecision = needsQualificationDecision && sameData(decision?.basis, qualificationBasis) &&
                Array.isArray(chosen) && chosen.length === 20 && new Set(chosen).size === 20 &&
                chosen.every((id) => eligible.includes(id)) && mandatory.every((id) => chosen.includes(id));
            if (needsQualificationDecision && validDecision) {
                advancingOrder = chosen.slice();
            } else if (needsQualificationDecision) {
                errors.push("Gleichstand in den besten 20 der Qualifikation: Reihenfolge und eventuellen Stichentscheid des Veranstalters festhalten.");
            } else {
                advancingOrder = qualifiers.slice(0, 20).map((entry) => entry.id);
            }
        }
        const advancingIds = new Set(advancingOrder);
        const otherJumps = jumps.filter((jump) => jump.event === event.id && Number(jump.round) > 0);
        if (otherJumps.some((jump) => !advancingIds.has(jump.athlete))) {
            errors.push("Nur die 20 Qualifizierten dürfen in den K.-o.-Durchgängen springen.");
        }
        const raw = eventResults({ ...event, rankingMode: "standard" }, otherJumps);
        const seeds = new Map();
        const athleteSeeds = new Map();
        if (advancingOrder.length === 20) {
            advancingOrder.forEach((athlete, index) => {
                const seed = 20 - index;
                seeds.set(seed, athlete);
                athleteSeeds.set(athlete, seed);
            });
        }
        if (seeds.size !== 20) errors.push("Für die K.-o.-Duellbildung sind Startnummern 1 bis 20 erforderlich.");
        const duels = [];
        const winners = new Set();
        const eliminated = new Set();
        if (!errors.length) {
            for (let low = 11; low <= 20; low++) {
                const high = 21 - low;
                const a = seeds.get(low), b = seeds.get(high);
                const aJump = raw.participants.get(a)?.jumps.find((jump) => Number(jump.round) === 1);
                const bJump = raw.participants.get(b)?.jumps.find((jump) => Number(jump.round) === 1);
                const basis = aJump && bJump
                    ? [a, b, aJump.revision ?? null, bJump.revision ?? null, aJump.calculatedPoints,
                        bJump.calculatedPoints,
                        qualification.participants.get(a)?.points, qualification.participants.get(b)?.points]
                    : null;
                let winner = null;
                if (aJump && bJump && aJump.calculatedPoints !== bJump.calculatedPoints) {
                    winner = aJump.calculatedPoints > bJump.calculatedPoints ? a : b;
                    winners.add(winner);
                    eliminated.add(winner === a ? b : a);
                } else if (aJump && bJump) {
                    const decision = event.knockoutWinners?.[low];
                    if ((decision?.winner === a || decision?.winner === b) &&
                        sameData(decision.basis, basis)) {
                        winner = decision.winner;
                        winners.add(winner);
                        eliminated.add(winner === a ? b : a);
                    } else {
                        errors.push(`Duell ${low} gegen ${high}: Gleichstand ist noch zu entscheiden.`);
                    }
                }
                duels.push({ seeds: [low, high], athletes: [a, b], winner, basis,
                    tied: Boolean(aJump && bJump && aJump.calculatedPoints === bJump.calculatedPoints) });
            }
        }
        for (const participant of raw.participants.values()) {
            if (!athleteSeeds.has(participant.athlete)) errors.push("Es gibt Sprünge ohne gültige K.-o.-Startnummer.");
            if (participant.jumps.some((jump) => Number(jump.round) > 2)) errors.push("Für K.-o. sind nur zwei Wettkampfdurchgänge vorgesehen.");
            if (participant.jumps.some((jump) => Number(jump.round) === 2) && !winners.has(participant.athlete)) {
                errors.push("Ein Sprung im zweiten Durchgang ist keinem feststehenden Duellsieger zugeordnet.");
            }
        }
        const allDuelsDecided = duels.length === 10 && winners.size === 10;
        const complete = !errors.length && allDuelsDecided && [...winners].every((athlete) =>
            raw.participants.get(athlete)?.jumps.some((jump) => Number(jump.round) === 2));
        if (!complete) return { ...raw, complete: false, duels, errors: [...new Set(errors)],
            qualification: qualifiers, advancing: advancingOrder, needsQualificationDecision, mandatory,
            eligible, qualificationBasis };
        const finalists = rank(raw.entries.filter((entry) => winners.has(entry.id)));
        const others = rank(raw.entries.filter((entry) => eliminated.has(entry.id)))
            .map((entry) => ({ ...entry, rank: entry.rank + finalists.length }));
        return { ...raw, entries: [...finalists, ...others], complete: true, duels, errors: [],
            qualification: qualifiers, advancing: advancingOrder, needsQualificationDecision,
            mandatory, eligible, qualificationBasis };
    }

    function projectedKnockout(result) {
        if (result.complete || result.duels.length !== 10 || result.errors.length) return result;
        const finalists = new Set(), eliminated = new Set();
        for (const duel of result.duels) {
            const jumped = duel.athletes.filter((id) =>
                result.participants.get(id)?.jumps.some((jump) => Number(jump.round) === 1));
            if (duel.winner) {
                finalists.add(duel.winner);
                eliminated.add(duel.athletes.find((id) => id !== duel.winner));
            } else if (jumped.length === 1) {
                finalists.add(jumped[0]);
            }
        }
        const leaders = rank(result.entries.filter((entry) => finalists.has(entry.id)));
        const others = rank(result.entries.filter((entry) => eliminated.has(entry.id)))
            .map((entry) => ({ ...entry, rank: entry.rank + leaders.length }));
        return { ...result, entries: [...leaders, ...others], complete: true, projected: true };
    }

    function rankSeason(entries, events, results, warnings, label, decisions = [], pendingTies = [], canResolve = false) {
        const eventResultsFor = events.filter((event) => !isTeamEvent(event) &&
            results.get(event.id)?.complete !== false && results.get(event.id)?.entries.length);
        const ordered = rank(entries);
        const groups = [];
        for (const entry of ordered) {
            const last = groups[groups.length - 1];
            if (last && last[0].points === entry.points) last.push(entry);
            else groups.push([entry]);
        }
        function placement(event, athlete) {
            return results.get(event.id).entries.find((entry) => entry.id === athlete)?.rank;
        }
        const criteria = [
            { score: (id) => -eventResultsFor.filter((event) => placement(event, id) === 1).length },
            { score: (id) => -eventResultsFor.filter((event) => placement(event, id) <= 3).length },
            { score: (id) => -eventResultsFor.filter((event) => placement(event, id) <= 10).length },
            { field: "finalissimo", value: true },
            { field: "hillType", value: "flying" },
            { field: "hillType", value: "large" },
            { field: "hillType", value: "normal" }
        ];
        let nextRank = 1;
        const ranked = [];
        function resolve(group, index) {
            if (group.length === 1) {
                ranked.push({ ...group[0], rank: nextRank++ });
                return;
            }
            if (index >= criteria.length) {
                const members = group.map((entry) => entry.id).sort();
                const basis = {
                    members, points: group[0].points,
                    events: eventResultsFor.map((event) => ({
                        id: event.id, finalissimo: event.finalissimo ?? null, hillType: event.hillType || null,
                        ranks: members.map((id) => placement(event, id) ?? null)
                    })).sort((a, b) => a.id.localeCompare(b.id))
                };
                const decision = decisions.find((item) => sameData(item.basis, basis));
                if (canResolve && decision && Array.isArray(decision.order) && decision.order.length === members.length &&
                    new Set(decision.order).size === members.length && decision.order.every((id) => members.includes(id))) {
                    for (const id of decision.order) ranked.push({ ...group.find((entry) => entry.id === id), rank: nextRank++ });
                    return;
                }
                warnings.push(`${label}: Gleichstand nach allen Kriterien; Losentscheid erforderlich.`);
                if (canResolve) pendingTies.push({ type: "standings", label, members, basis });
                for (const entry of group) ranked.push({ ...entry, rank: nextRank });
                nextRank += group.length;
                return;
            }
            const criterion = criteria[index];
            if (criterion.field && eventResultsFor.some((event) =>
                (event[criterion.field] === null || event[criterion.field] === undefined || event[criterion.field] === "") &&
                group.some((entry) => placement(event, entry.id) !== undefined))) {
                warnings.push(`${label}: Gleichstand offen; Finalissimo- oder Schanzentyp-Angaben fehlen.`);
                for (const entry of group) ranked.push({ ...entry, rank: nextRank });
                nextRank += group.length;
                return;
            }
            const score = criterion.score || ((id) => {
                const positions = eventResultsFor.filter((event) => event[criterion.field] === criterion.value)
                    .map((event) => placement(event, id)).filter((value) => value !== undefined);
                return positions.length ? Math.min(...positions) : Infinity;
            });
            const partitions = new Map();
            for (const entry of group) {
                const value = score(entry.id);
                if (!partitions.has(value)) partitions.set(value, []);
                partitions.get(value).push(entry);
            }
            for (const value of [...partitions.keys()].sort((a, b) => a - b)) resolve(partitions.get(value), index + 1);
        }
        for (const group of groups) resolve(group, 0);
        return ranked;
    }

    function calculateStandings({ events, tours, jumps, nominations = [], season = {},
        projectedTourBonuses = false, provisionalEventId = null }) {
        const individual = new Map();
        const team = new Map();
        const series = new Map(tours.map((tour) => [tour.id, new Map()]));
        const seriesTeams = new Map(tours.map((tour) => [tour.id, new Map()]));
        const blocks = new Map();
        const results = new Map();
        const warnings = [];
        const pendingTies = [];
        function add(map, id, amount) {
            map.set(id, round((map.get(id) || 0) + amount));
        }
        for (const event of events) {
            let result = event.rankingMode === "knockout"
                ? knockoutResults(event, jumps, nominations.filter((entry) => entry.event === event.id))
                : eventResults(event, jumps.filter((jump) => Number(jump.round) !== 0));
            if (projectedTourBonuses && event.id === provisionalEventId && event.rankingMode === "knockout") {
                result = projectedKnockout(result);
                if (result.projected && result.entries.length) {
                    warnings.push(`${event.id}: K.-o.-Hochrechnung: Bei noch nicht vollständigen Duellen gilt der bisher gesprungene Athlet vorläufig als Sieger.`);
                }
            }
            results.set(event.id, result);
            const isTeam = isTeamEvent(event);
            const tour = tours.find((item) => item.id === event.tour);
            if (event.tour && !tour) throw new Error("Die Serie eines Wettbewerbs fehlt.");
            const worldCupEvent = event.worldCup !== false && tour?.worldCup !== false;
            if (event.rankingMode === "knockout" && !result.complete) {
                if (result.entries.length || result.qualification?.length) {
                    warnings.push(`${event.id}: K.-o.-Ergebnis unvollständig; keine Wertungspunkte vergeben. ${result.errors.join(" ")}`);
                }
                continue;
            }
            const multiplier = number(event.multiplier, "Punktemultiplikator");
            if (multiplier < 0) throw new Error("Punktemultiplikator darf nicht negativ sein.");
            if (event.block && !blocks.has(event.block)) {
                blocks.set(event.block, { individual: new Map(), team: new Map() });
            }
            for (const entry of result.entries) {
                const award = round(pointsForRank(event.pointsTable, entry.rank) * multiplier +
                    (entry.rank === 1 ? number(event.winnerBonus, "Siegerbonus") : 0));
                if (event.block) add(blocks.get(event.block)[isTeam ? "team" : "individual"], entry.id, award);
                if (isTeam) {
                    if (worldCupEvent && event.countTeam) add(team, entry.id, award);
                    if (tour?.teamSeries) add(seriesTeams.get(tour.id), entry.id, award);
                    if (!entry.members.length) throw new Error("Teilnehmende Athleten für die Punkteverteilung fehlen.");
                    const individualAward = pointsForRank(event.teamIndividualTable || season.teamIndividual || TEAM_INDIVIDUAL_POINTS, entry.rank);
                    for (const athlete of entry.members) {
                        if (event.block) add(blocks.get(event.block).individual, athlete, individualAward);
                        if (worldCupEvent) add(individual, athlete, individualAward);
                        if (tour) add(series.get(tour.id), athlete, individualAward);
                    }
                } else {
                    if (worldCupEvent && event.countWorldCup) add(individual, entry.id, award);
                    if (tour) add(series.get(tour.id), entry.id, tour.individualMode === "jump" ? entry.points : award);
                }
            }
        }
        const tourStandings = new Map();
        for (const tour of tours) {
            if (!["jump", "rank"].includes(tour.individualMode)) {
                throw new Error("Ungültige Serienregel.");
            }
            const tourEvents = events.filter((event) => event.tour === tour.id);
            const worldCupTour = tour.worldCup !== false && tourEvents.every((event) => event.worldCup !== false);
            if (tour.worldCup !== false && tourEvents.some((event) => event.worldCup === false)) {
                warnings.push(`${tour.id}: Weltcup-Serienboni werden nicht vergeben, solange die Tour unabhängige Wettbewerbe enthält.`);
            }
            const complete = tourEvents.length > 0 && tourEvents.every((event) =>
                event.final && event.id !== provisionalEventId &&
                results.get(event.id).complete !== false && results.get(event.id).entries.length > 0);
            const completedSoFar = tourEvents.filter((event) =>
                results.get(event.id).complete !== false && results.get(event.id).entries.length > 0);
            const projectable = projectedTourBonuses && completedSoFar.length > 0;
            const bonusEvents = complete ? tourEvents : completedSoFar;
            if (projectable && !complete && (tour.momentum || tour.mastery || tour.power || tour.bonusTable.length)) {
                warnings.push(`${tour.id}: Serienboni sind eine Hochrechnung anhand der bisherigen Ergebnisse; ausstehende Wettbewerbe und Sprünge können sie verändern.`);
            }
            if (tourEvents.some((event) => event.final && !results.get(event.id).entries.length)) {
                warnings.push(`${tour.id}: Ein als endgültig markierter Wettbewerb enthält keine Sprünge; Serienboni bleiben offen.`);
            }
            const points = series.get(tour.id);
            if (tour.individualMode === "jump" && tourEvents.some((event) => isTeamEvent(event) && results.get(event.id).entries.length)) {
                warnings.push(`${tour.id}: Einzel-Sprungpunkte und Team-Platzierungspunkte werden gemeinsam in der Serien-Einzelwertung geführt.`);
            }
            if ((complete || projectable) && tour.momentum) {
                const final = results.get(tour.momentum.event);
                if (!final || !tourEvents.some((event) => event.id === tour.momentum.event)) throw new Error("Das Serienfinale fehlt.");
                const winners = final.complete === false ? [] : final.entries.filter((entry) => entry.rank === 1);
                if (winners.length === 1) {
                    const bonus = number(tour.momentum.points, "Finalbonus");
                    add(points, winners[0].id, bonus);
                    if (worldCupTour) add(individual, winners[0].id, bonus);
                } else if (winners.length > 1) warnings.push(`${tour.id}: Finalbonus bei Gleichstand offen.`);
            }
            if ((complete || projectable) && tour.mastery) {
                const threshold = number(tour.mastery.rank, "Mastery-Grenze");
                const eligible = new Set(results.get(bonusEvents[0].id).participants.keys());
                for (const event of bonusEvents) {
                    const result = results.get(event.id);
                    for (const athlete of eligible) {
                        const participant = result.participants.get(athlete);
                        const id = isTeamEvent(event) ? participant?.team : athlete;
                        if (!participant || !result.entries.some((entry) => entry.id === id && entry.rank <= threshold)) eligible.delete(athlete);
                    }
                }
                for (const athlete of eligible) {
                    const bonus = number(tour.mastery.points, "Mastery-Bonus");
                    add(points, athlete, bonus);
                    if (worldCupTour) add(individual, athlete, bonus);
                }
            }
            if ((complete || projectable) && tour.power) {
                const eligible = new Set(results.get(bonusEvents[0].id).participants.keys());
                const candidates = [];
                for (const event of bonusEvents) {
                    for (const athlete of eligible) {
                        if (!results.get(event.id).participants.has(athlete)) eligible.delete(athlete);
                    }
                }
                for (const athlete of eligible) {
                    let total = 0;
                    let jumpCount = 0;
                    let distance = 0;
                    let distanceCount = 0;
                    let missingDistance = false;
                    let placements = 0;
                    for (const event of bonusEvents) {
                        const result = results.get(event.id);
                        const participant = result.participants.get(athlete);
                        total += participant.points;
                        jumpCount += participant.jumps.length;
                        const entryId = isTeamEvent(event) ? participant.team : athlete;
                        const entry = result.entries.find((item) => item.id === entryId);
                        if (!entry) throw new Error("Platzierung für Pünki Power fehlt.");
                        placements += entry.rank;
                        for (const jump of participant.jumps) {
                            if (jump.distance === "" || jump.distance === null || jump.distance === undefined ||
                                !Number.isFinite(Number(jump.distance))) missingDistance = true;
                            else { distance += Number(jump.distance); distanceCount++; }
                        }
                    }
                    candidates.push({ id: athlete, average: round(total / jumpCount),
                        distance: missingDistance || !distanceCount ? null : round(distance / distanceCount),
                        placement: round(placements / bonusEvents.length) });
                }
                candidates.sort((a, b) => b.average - a.average);
                let winners = candidates.filter((candidate) => candidate.average === candidates[0]?.average);
                if (winners.length > 1) {
                    if (winners.some((candidate) => candidate.distance === null)) {
                        warnings.push(`${tour.id}: Pünki Power bei Gleichstand ohne Weiten offen.`);
                        winners = [];
                    } else {
                        const maxDistance = Math.max(...winners.map((candidate) => candidate.distance));
                        winners = winners.filter((candidate) => candidate.distance === maxDistance);
                        if (winners.length > 1) {
                            const bestPlacement = Math.min(...winners.map((candidate) => candidate.placement));
                            winners = winners.filter((candidate) => candidate.placement === bestPlacement);
                        }
                    }
                }
                if (winners.length > 1) {
                    const members = winners.map((winner) => winner.id).sort();
                    const basis = { kind: "power", members,
                        candidates: candidates.filter((candidate) => members.includes(candidate.id))
                            .sort((a, b) => a.id.localeCompare(b.id)) };
                    const decision = tour.power.decision;
                    if (decision && sameData(decision.basis, basis) &&
                        members.includes(decision.winner)) {
                        winners = winners.filter((winner) => winner.id === decision.winner);
                    } else if (complete) {
                        pendingTies.push({ type: "power", label: tour.id, members, basis });
                    }
                }
                if (winners.length === 1) {
                    const bonus = number(tour.power.points, "Pünki-Power-Bonus");
                    if (tour.power.series) add(points, winners[0].id, bonus);
                    if (tour.power.worldCup && worldCupTour) add(individual, winners[0].id, bonus);
                } else if (winners.length > 1) warnings.push(`${tour.id}: Pünki Power nach Gleichstand offen; Losentscheid erforderlich.`);
            }
            const ranked = rankSeason([...points].map(([id, value]) => ({ id, points: value })),
                tourEvents, results, warnings, tour.id, tour.tieDecisions || [], pendingTies, complete);
            tourStandings.set(tour.id, ranked);
            if ((complete || projectable) && worldCupTour) {
                for (const entry of ranked) {
                    if (ranked.filter((other) => other.rank === entry.rank).length > 1) {
                        warnings.push(`${tour.id}: Serienbonus für einen ungeklärten Gleichstand bleibt offen.`);
                        continue;
                    }
                    const bonus = pointsForRank(tour.bonusTable, entry.rank);
                    if (bonus) add(individual, entry.id, bonus);
                }
            }
        }
        const worldCupEvents = events.filter((event) => event.worldCup !== false && event.countWorldCup &&
            tours.find((tour) => tour.id === event.tour)?.worldCup !== false);
        return {
            results, tourStandings,
            tourTeamStandings: new Map([...seriesTeams].map(([id, points]) =>
                [id, rank([...points].map(([teamId, value]) => ({ id: teamId, points: value })))])),
            blockStandings: new Map([...blocks].map(([label, standings]) => [label, {
                individual: rank([...standings.individual].map(([id, points]) => ({ id, points }))),
                team: rank([...standings.team].map(([id, points]) => ({ id, points })))
            }])),
            individual: rankSeason([...individual].map(([id, points]) => ({ id, points })), worldCupEvents, results, warnings,
                "Weltcup", season.tieDecisions || [], pendingTies,
                worldCupEvents.length > 0 && worldCupEvents.every((event) => event.final && results.get(event.id).complete !== false &&
                    results.get(event.id).entries.length > 0)),
            team: rank([...team].map(([id, points]) => ({ id, points }))),
            provisional: events.some((event) => !event.final),
            warnings, pendingTies
        };
    }

    return { TEAM_INDIVIDUAL_POINTS, jumpPoints, rank, eventResults, knockoutResults, pointsForRank, nominationsForEvent, calculateStandings };
});
