export const ATTRIBUTE_KEYS = Object.freeze([
  "pace", "acceleration", "stamina", "strength", "agility",
  "ballControl", "dribbling", "passing", "vision", "shooting", "shotPower", "finishing", "longShots", "crossing",
  "tackling", "marking", "positioning", "interceptions",
  "composure", "decisions", "aggression", "awareness",
  "goalkeeping", "reflexes", "diving", "handling", "keeperPositioning", "distribution",
]);

const BASE_ATTRIBUTES = Object.freeze(Object.fromEntries(ATTRIBUTE_KEYS.map((key) => [key, 70])));

const roleTemplate = (overrides) => Object.freeze({
  ...BASE_ATTRIBUTES,
  ...overrides,
});

export const ROLE_ATTRIBUTE_TEMPLATES = Object.freeze({
  GK: roleTemplate({
    pace: 50, acceleration: 55, stamina: 65, strength: 70, agility: 65,
    ballControl: 45, dribbling: 35, passing: 55, vision: 60, shooting: 20, shotPower: 35, finishing: 18, longShots: 20, crossing: 30,
    tackling: 25, marking: 35, positioning: 75, interceptions: 45,
    composure: 76, decisions: 78, aggression: 42, awareness: 86,
    goalkeeping: 85, reflexes: 85, diving: 80, handling: 82, keeperPositioning: 85, distribution: 70,
  }),
  CB: roleTemplate({
    pace: 64, acceleration: 60, stamina: 75, strength: 82, agility: 58,
    ballControl: 57, dribbling: 38, passing: 65, vision: 58, shooting: 28, shotPower: 55, finishing: 25, longShots: 30, crossing: 25,
    tackling: 84, marking: 86, positioning: 87, interceptions: 84,
    composure: 72, decisions: 70, aggression: 72, awareness: 82,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 42,
  }),
  FB: roleTemplate({
    pace: 78, acceleration: 78, stamina: 82, strength: 62, agility: 78,
    ballControl: 68, dribbling: 62, passing: 72, vision: 66, shooting: 38, shotPower: 55, finishing: 30, longShots: 36, crossing: 78,
    tackling: 74, marking: 72, positioning: 72, interceptions: 68,
    composure: 65, decisions: 69, aggression: 68, awareness: 76,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 52,
  }),
  CM: roleTemplate({
    pace: 70, acceleration: 72, stamina: 86, strength: 62, agility: 74,
    ballControl: 80, dribbling: 68, passing: 84, vision: 82, shooting: 54, shotPower: 58, finishing: 45, longShots: 62, crossing: 55,
    tackling: 63, marking: 62, positioning: 72, interceptions: 58,
    composure: 78, decisions: 82, aggression: 58, awareness: 84,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 62,
  }),
  AM: roleTemplate({
    pace: 76, acceleration: 80, stamina: 76, strength: 48, agility: 86,
    ballControl: 88, dribbling: 84, passing: 88, vision: 91, shooting: 72, shotPower: 68, finishing: 68, longShots: 73, crossing: 65,
    tackling: 38, marking: 35, positioning: 68, interceptions: 30,
    composure: 84, decisions: 86, aggression: 42, awareness: 84,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 58,
  }),
  WM: roleTemplate({
    pace: 86, acceleration: 88, stamina: 80, strength: 48, agility: 88,
    ballControl: 82, dribbling: 86, passing: 78, vision: 76, shooting: 64, shotPower: 62, finishing: 56, longShots: 57, crossing: 84,
    tackling: 37, marking: 42, positioning: 61, interceptions: 32,
    composure: 70, decisions: 73, aggression: 48, awareness: 78,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 50,
  }),
  ST: roleTemplate({
    pace: 84, acceleration: 86, stamina: 75, strength: 70, agility: 78,
    ballControl: 78, dribbling: 74, passing: 68, vision: 65, shooting: 88, shotPower: 84, finishing: 91, longShots: 72, crossing: 35,
    tackling: 30, marking: 32, positioning: 88, interceptions: 25,
    composure: 86, decisions: 77, aggression: 64, awareness: 80,
    goalkeeping: 8, reflexes: 8, diving: 8, handling: 8, keeperPositioning: 8, distribution: 45,
  }),
});

export const SQUAD_SHAPE = Object.freeze([
  { number: 1, role: "GK", side: "central", x: 48, y: 350 },
  { number: 2, role: "FB", side: "right", x: 170, y: 130 },
  { number: 3, role: "CB", side: "central", x: 170, y: 280 },
  { number: 4, role: "CB", side: "central", x: 170, y: 420 },
  { number: 5, role: "FB", side: "left", x: 170, y: 570 },
  { number: 6, role: "CM", side: "central", x: 350, y: 255 },
  { number: 8, role: "CM", side: "central", x: 350, y: 445 },
  { number: 7, role: "WM", side: "right", x: 530, y: 145 },
  { number: 10, role: "AM", side: "central", x: 500, y: 350 },
  { number: 11, role: "WM", side: "left", x: 530, y: 555 },
  { number: 9, role: "ST", side: "central", x: 660, y: 350 },
]);

export const TEAM_DEFINITIONS = Object.freeze([
  { id: "blue", name: "Blue FC", color: "blue", primaryColor: "#55a9ff", secondaryColor: "#bce0ff" },
  { id: "red", name: "Red United", color: "red", primaryColor: "#ff6b6b", secondaryColor: "#ffd0c9" },
  { id: "green", name: "Green Athletic", color: "green", primaryColor: "#4ed08b", secondaryColor: "#baf3d1" },
  { id: "yellow", name: "Yellow City", color: "yellow", primaryColor: "#e8c95a", secondaryColor: "#fff2a5" },
  { id: "orange", name: "Orange Rovers", color: "orange", primaryColor: "#f28f55", secondaryColor: "#ffd0ae" },
  { id: "pink", name: "Pink Town", color: "pink", primaryColor: "#e883c8", secondaryColor: "#ffd1ed" },
  { id: "black", name: "Black Athletic", color: "black", primaryColor: "#27343a", secondaryColor: "#d3e2e0" },
  { id: "white", name: "White Albion", color: "white", primaryColor: "#e8f1ec", secondaryColor: "#78968c" },
]);

export const MATCH_STAT_KEYS = Object.freeze([
  "goals", "assists", "shots", "shotsOnTarget", "passesAttempted", "passesCompleted", "keyPasses",
  "crossesAttempted", "crossesCompleted", "tacklesAttempted", "tacklesWon", "interceptions",
  "foulsCommitted", "foulsWon", "yellowCards", "redCards", "saves", "goalsConceded", "cleanSheet",
  "distanceCovered", "sprints", "possessionTouches", "turnovers", "missedShots", "badPasses", "rating",
]);

export const CAREER_STAT_KEYS = Object.freeze([
  "matchesPlayed", "goals", "assists", "shots", "shotsOnTarget", "passesAttempted", "passesCompleted",
  "keyPasses", "crossesAttempted", "crossesCompleted", "tacklesAttempted", "tacklesWon", "interceptions",
  "foulsCommitted", "foulsWon", "yellowCards", "redCards", "saves", "goalsConceded", "cleanSheets",
  "distanceCovered", "sprints", "possessionTouches", "turnovers", "missedShots", "badPasses", "averageRating",
]);

export function createEmptyMatchStats() {
  return Object.fromEntries(MATCH_STAT_KEYS.map((key) => [key, key === "rating" ? 6 : key === "cleanSheet" ? false : 0]));
}

export function createEmptyCareerStats() {
  return Object.fromEntries(CAREER_STAT_KEYS.map((key) => [key, key === "averageRating" ? 6 : 0]));
}
