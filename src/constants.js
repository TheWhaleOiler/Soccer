export const TEAMS = Object.freeze({
  BLUE: "blue",
  RED: "red",
});

export const MATCH_STATES = Object.freeze({
  PRE_MATCH: "pre_match",
  KICKOFF: "kickoff",
  IN_PLAY: "in_play",
  STOPPAGE: "stoppage",
  THROW_IN: "throw_in",
  GOAL_KICK: "goal_kick",
  CORNER_KICK: "corner_kick",
  FREE_KICK: "free_kick",
  PENALTY_KICK: "penalty_kick",
  GOAL_SCORED: "goal_scored",
  HALFTIME: "halftime",
  FULL_TIME: "full_time",
});

export const MATCH = Object.freeze({
  halfDuration: 90,
  halftimeDuration: 5,
  preMatchDuration: 1.4,
  goalPauseDuration: 2.8,
  restartDelay: 1.15,
});

export const TEAM_LABELS = Object.freeze({
  blue: "Blue",
  red: "Red",
});

export function otherTeam(team) {
  return team === TEAMS.BLUE ? TEAMS.RED : TEAMS.BLUE;
}

export function teamLabel(team) {
  return TEAM_LABELS[team] || "—";
}
