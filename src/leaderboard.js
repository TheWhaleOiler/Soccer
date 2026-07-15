export const LEADERBOARD_METRICS = Object.freeze([
  { id: "goals", label: "Goals" },
  { id: "assists", label: "Assists" },
  { id: "shots", label: "Shots" },
  { id: "shotsOnTarget", label: "Shots on target" },
  { id: "passCompletion", label: "Pass completion %" },
  { id: "tacklesWon", label: "Tackles won" },
  { id: "interceptions", label: "Interceptions" },
  { id: "saves", label: "Saves" },
  { id: "cleanSheets", label: "Clean sheets" },
  { id: "yellowCards", label: "Yellow cards" },
  { id: "redCards", label: "Red cards" },
  { id: "distanceCovered", label: "Distance covered" },
  { id: "sprints", label: "Sprints" },
  { id: "rating", label: "Average rating" },
]);

function metricValue(stats, metric) {
  if (metric === "passCompletion") {
    return stats.passesAttempted ? (stats.passesCompleted / stats.passesAttempted) * 100 : 0;
  }
  if (metric === "cleanSheets") return stats.cleanSheets ?? (stats.cleanSheet ? 1 : 0);
  if (metric === "rating") return stats.averageRating ?? stats.rating ?? 6;
  return Number(stats[metric] || 0);
}

export function buildLeaderboard(game, scope = "match", metric = "goals") {
  const players = scope === "match"
    ? game.players
    : game.teams.flatMap((team) => team.players.map((record) => ({
      record,
      name: record.name,
      teamId: record.teamId,
      teamName: team.name,
      role: record.role,
      number: record.number,
      matchStats: record.matchStats,
      careerStats: record.careerStats,
    })));

  const scoped = scope === "team"
    ? players.filter((player) => (player.teamId || player.record?.teamId) === game.homeTeamId)
    : scope === "goalkeeper"
      ? players.filter((player) => player.role === "GK")
      : players;

  return scoped
    .map((player) => {
      const stats = scope === "match" ? player.matchStats : player.careerStats;
      const liveRating = scope === "match" && typeof game.calculatePlayerRating === "function" ? game.calculatePlayerRating(player) : null;
      const value = metric === "rating" && liveRating !== null ? liveRating : metricValue(stats, metric);
      return {
        player,
        name: player.name,
        teamId: player.teamId || player.record?.teamId,
        teamName: player.teamName || player.record?.teamId || "—",
        role: player.role,
        number: player.number,
        value,
        displayValue: metric === "passCompletion" ? `${value.toFixed(1)}%` : metric === "rating" ? value.toFixed(2) : metric === "distanceCovered" ? `${Math.round(value)}m` : `${Math.round(value)}`,
        rating: Number((liveRating ?? (scope === "match" ? player.matchStats.rating : player.careerStats.averageRating)) || 6),
      };
    })
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, 20)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}
