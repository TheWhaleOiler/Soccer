import {
  ATTRIBUTE_KEYS,
  CAREER_STAT_KEYS,
  MATCH_STAT_KEYS,
  ROLE_ATTRIBUTE_TEMPLATES,
  SQUAD_SHAPE,
  TEAM_DEFINITIONS,
  createEmptyCareerStats,
  createEmptyMatchStats,
} from "./data.js";

const STORAGE_KEY = "sunday-league-teams-v2";
let memoryTeams = null;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function browserStorage() {
  try {
    return typeof window === "undefined" || typeof window.localStorage === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function bounded(value) {
  return Math.max(1, Math.min(100, Math.round(Number(value) || 1)));
}

function variedAttributes(role) {
  const template = ROLE_ATTRIBUTE_TEMPLATES[role] || ROLE_ATTRIBUTE_TEMPLATES.CM;
  return Object.fromEntries(ATTRIBUTE_KEYS.map((key) => [key, bounded(template[key] + (Math.random() - 0.5) * 16)]));
}

export function generatePlayerRecord(team, shape) {
  return {
    id: `${team.id}_${String(shape.number).padStart(2, "0")}`,
    name: `${team.name.replace(/ FC$| United$| Athletic$| City$| Rovers$| Town$| Albion$/, "")} ${shape.number}`,
    teamId: team.id,
    role: shape.role,
    number: shape.number,
    attributes: variedAttributes(shape.role),
    matchStats: createEmptyMatchStats(),
    careerStats: createEmptyCareerStats(),
  };
}

export function generateDefaultTeams() {
  return TEAM_DEFINITIONS.map((definition) => ({
    ...definition,
    formation: "4-2-3-1",
    players: SQUAD_SHAPE.map((shape) => generatePlayerRecord(definition, shape)),
    teamStats: { matches: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 },
  }));
}

function normalizePlayer(record, team, shape) {
  const template = ROLE_ATTRIBUTE_TEMPLATES[shape.role] || ROLE_ATTRIBUTE_TEMPLATES.CM;
  const attributes = Object.fromEntries(ATTRIBUTE_KEYS.map((key) => [key, bounded(record?.attributes?.[key] ?? template[key])]));
  const matchStats = { ...createEmptyMatchStats(), ...(record?.matchStats || {}) };
  const careerStats = { ...createEmptyCareerStats(), ...(record?.careerStats || {}) };
  return {
    id: record?.id || `${team.id}_${String(shape.number).padStart(2, "0")}`,
    name: record?.name || `${team.name} ${shape.number}`,
    teamId: team.id,
    role: shape.role,
    number: shape.number,
    attributes,
    matchStats,
    careerStats,
  };
}

function normalizeTeams(teams) {
  const source = Array.isArray(teams) ? teams : [];
  return TEAM_DEFINITIONS.map((definition) => {
    const existing = source.find((team) => team.id === definition.id) || {};
    return {
      ...definition,
      ...existing,
      formation: existing.formation || "4-2-3-1",
      players: SQUAD_SHAPE.map((shape) => normalizePlayer(existing.players?.find((player) => player.number === shape.number), definition, shape)),
      teamStats: { matches: 0, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, ...(existing.teamStats || {}) },
    };
  });
}

export function loadTeams() {
  if (memoryTeams) return memoryTeams;
  const storage = browserStorage();
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
      if (parsed) {
        memoryTeams = normalizeTeams(parsed);
        return memoryTeams;
      }
    } catch {
      // Corrupt local data is replaced with a valid default season.
    }
  }
  memoryTeams = generateDefaultTeams();
  saveTeams(memoryTeams);
  return memoryTeams;
}

export function saveTeams(teams) {
  memoryTeams = teams;
  const storage = browserStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(teams));
    } catch {
      // The in-memory copy still keeps the current session functional.
    }
  }
  return memoryTeams;
}

export function resetTeams() {
  memoryTeams = generateDefaultTeams();
  saveTeams(memoryTeams);
  return memoryTeams;
}

export function getTeam(teams, teamId) {
  return teams.find((team) => team.id === teamId) || teams[0];
}

export function resetRecordMatchStats(record) {
  record.matchStats = createEmptyMatchStats();
  return record;
}

export function addCareerFromMatch(record) {
  const match = record.matchStats || createEmptyMatchStats();
  const career = { ...createEmptyCareerStats(), ...(record.careerStats || {}) };
  career.matchesPlayed += 1;
  for (const key of ["goals", "assists", "shots", "shotsOnTarget", "passesAttempted", "passesCompleted", "keyPasses", "crossesAttempted", "crossesCompleted", "tacklesAttempted", "tacklesWon", "interceptions", "foulsCommitted", "foulsWon", "yellowCards", "redCards", "saves", "goalsConceded", "distanceCovered", "sprints", "possessionTouches", "turnovers", "missedShots", "badPasses"]) {
    career[key] += Number(match[key] || 0);
  }
  if (match.cleanSheet) career.cleanSheets += 1;
  const previousMatches = career.matchesPlayed - 1;
  career.averageRating = ((career.averageRating * previousMatches) + Number(match.rating || 6)) / career.matchesPlayed;
  record.careerStats = career;
  return record;
}

export { STORAGE_KEY, MATCH_STAT_KEYS, CAREER_STAT_KEYS };
