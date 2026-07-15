import assert from "node:assert/strict";
import { Game } from "../src/game.js";
import { MATCH_STATES, TEAMS } from "../src/constants.js";
import { captureOffsideSnapshot, isPotentiallyOffside } from "../src/rules.js";
import { createTeams } from "../src/player.js";
import { PITCH, PITCH_GEOMETRY } from "../src/physics.js";
import { calculateAccuracyError } from "../src/accuracy.js";
import { loadTeams } from "../src/storage.js";

// Game's browser dependencies are intentionally tiny; these fakes let the
// state machine and referee run in Node without requiring a browser package.
globalThis.window = { addEventListener() {} };

const canvas = { addEventListener() {}, setPointerCapture() {} };
const ui = { pauseButton: { textContent: "" } };
const renderer = { render() {} };
const game = new Game(canvas, renderer, ui);

assert.equal(game.players.length, 22, "two complete teams are created");
assert.equal(game.userPlayer.id, "blue_10", "Blue 10 is the human player");
assert.equal(loadTeams().length, 8, "eight persistent teams are available");
assert.equal(new Set(game.players.map((player) => player.id)).size, 22, "players have unique persistent identities");
assert.equal(new Set(game.players.map((player) => player.attributes.pace)).size > 1, true, "player attributes vary");
const lowAccuracyPlayer = game.players.find((player) => player.role === "ST");
const lowAccuracyError = calculateAccuracyError({ ...lowAccuracyPlayer, attributes: { ...lowAccuracyPlayer.attributes, shooting: 20, finishing: 20, composure: 20 } }, "shot", { distance: 300, pressure: 30 });
const highAccuracyError = calculateAccuracyError({ ...lowAccuracyPlayer, attributes: { ...lowAccuracyPlayer.attributes, shooting: 95, finishing: 95, composure: 95 } }, "shot", { distance: 300, pressure: 30 });
assert.equal(highAccuracyError < lowAccuracyError, true, "skill improves accuracy");
assert.equal(PITCH_GEOMETRY.goals.left.y, PITCH_GEOMETRY.goals.right.y, "both goal mouths share the pitch centerline");
assert.equal(PITCH_GEOMETRY.penaltyAreas.left.y, PITCH_GEOMETRY.penaltyAreas.right.y, "penalty boxes are vertically symmetrical");
assert.equal(PITCH_GEOMETRY.goalAreas.left.y, PITCH_GEOMETRY.goalAreas.right.y, "six-yard boxes are vertically symmetrical");
assert.equal(PITCH_GEOMETRY.penaltyAreas.left.x, PITCH.width - PITCH_GEOMETRY.penaltyAreas.right.x, "penalty box origins mirror across the pitch");
assert.equal(PITCH_GEOMETRY.goalAreas.left.x, PITCH.width - PITCH_GEOMETRY.goalAreas.right.x, "six-yard box origins mirror across the pitch");
assert.equal(PITCH_GEOMETRY.goals.left.lineX, 0, "Blue goal uses the left goal line");
assert.equal(PITCH_GEOMETRY.goals.right.lineX, PITCH.width, "Red goal uses the right goal line");

const sprintPlayer = game.userPlayer;
const startingEnergy = sprintPlayer.sprintEnergy;
sprintPlayer.updateSprint(true, 0.5);
assert.equal(sprintPlayer.isSprinting, true, "players can enter a sprint burst");
assert.equal(sprintPlayer.currentSpeedLimit() > sprintPlayer.baseSpeed, true, "sprinting raises the speed limit");
assert.equal(sprintPlayer.sprintEnergy < startingEnergy, true, "sprinting drains energy");
sprintPlayer.updateSprint(true, 1.2);
assert.equal(sprintPlayer.isSprinting, false, "a burst stops at its duration limit");
assert.equal(sprintPlayer.sprintCooldown > 0, true, "a completed burst starts a cooldown");
const depletedEnergy = sprintPlayer.sprintEnergy;
sprintPlayer.updateSprint(false, 1);
assert.equal(sprintPlayer.sprintEnergy > depletedEnergy, true, "sprint energy regenerates after the burst");

const controlGame = new Game(canvas, renderer, ui);
controlGame.state = MATCH_STATES.IN_PLAY;
controlGame.input.keys.add("d");
controlGame.input.keys.add("shift");
controlGame.update(0.05);
assert.equal(controlGame.userPlayer.isSprinting, true, "Shift activates sprint for the controlled player");
controlGame.input.keys.delete("shift");
controlGame.input.keys.delete("d");
controlGame.update(0.05);
assert.equal(controlGame.userPlayer.isSprinting, false, "releasing Shift stops the controlled sprint burst");

const aiSprintGame = new Game(canvas, renderer, ui);
aiSprintGame.state = MATCH_STATES.IN_PLAY;
const runner = aiSprintGame.getPlayerById("blue_07");
runner.setIntent("make_forward_run");
runner.targetPosition = { x: 850, y: runner.y };
runner.decisionCooldown = 10;
aiSprintGame.ai.update(aiSprintGame, 0.05);
assert.equal(runner.isSprinting, true, "AI uses sprint for a forward run with space to cover");

for (let index = 0; index < 80; index += 1) game.update(0.05);
assert.equal(game.state, MATCH_STATES.IN_PLAY, "pre-match and kickoff advance into live play");

const roleNames = new Set(game.players.map((player) => player.role));
assert.deepEqual([...roleNames].sort(), ["AM", "CB", "CM", "FB", "GK", "ST", "WM"], "teams expose distinct soccer roles");
assert.equal(game.players.every((player) => Number.isFinite(player.awareness) && Number.isFinite(player.passingSkill)), true, "players carry decision skills");

const blueStriker = game.getPlayerById("blue_09");
game.ball.reset(760, 350);
game.matchClock = 12;
game.ball.setCarrier(blueStriker, game.matchClock);
blueStriker.decisionCooldown = 0;
blueStriker.kickDecisionCooldown = 10;
game.ai.update(game, 0.05);
assert.equal(game.getPossessionTeam(), TEAMS.BLUE, "possession follows the controlled ball carrier team");
assert.equal(blueStriker.passingOptions.length > 0, true, "carrier evaluates multiple passing options");
assert.equal(typeof blueStriker.passingOptions[0].interceptionRisk, "number", "pass scoring includes interception risk");

const redStriker = game.getPlayerById("red_09");
game.ball.reset(440, 350);
game.ball.setCarrier(redStriker, game.matchClock);
for (const player of game.players) {
  if (!player.controlled) player.decisionCooldown = 0;
}
redStriker.kickDecisionCooldown = 10;
game.ai.update(game, 0.05);
const blueDefensiveIntents = new Set(game.players.filter((player) => player.team === TEAMS.BLUE).map((player) => player.currentIntent));
assert.equal(blueDefensiveIntents.has("press_ball"), true, "nearest defender presses the carrier");
assert.equal(blueDefensiveIntents.has("cover_space") || blueDefensiveIntents.has("mark_opponent"), true, "other defenders cover or mark instead of all chasing");
assert.equal(typeof game.tacticalModes.blue, "string", "team tactical modes are exposed for debug");
assert.equal(Number.isFinite(game.defensiveLines.blue), true, "defensive line telemetry is exposed");

const selectedGame = new Game(canvas, renderer, ui);
assert.equal(selectedGame.setTeamSelection("green", "orange"), true, "different saved teams can be selected");
assert.equal(selectedGame.userPlayer.teamId, "green", "selected home team supplies persistent players");
assert.equal(selectedGame.teamLabel(TEAMS.RED), "Orange Rovers", "selected away team is displayed by name");

const careerGame = new Game(canvas, renderer, ui);
careerGame.userPlayer.matchStats.goals = 2;
careerGame.finalizeMatchStats();
assert.equal(careerGame.userPlayer.careerStats.matchesPlayed >= 1, true, "career stats update at full-time finalization");
assert.equal(careerGame.leaderboard("career", "goals").length >= 20, true, "leaderboard returns persistent players");

const saveGame = new Game(canvas, renderer, ui);
saveGame.state = MATCH_STATES.IN_PLAY;
const blueKeeper = saveGame.getPlayerById("blue_01");
saveGame.ball.reset(70, 350);
saveGame.ball.vx = -520;
saveGame.ball.vy = 0;
saveGame.resolvePossession();
assert.equal(["save", "parry_ball", "catch_ball"].includes(blueKeeper.lastAction), true, "the goalkeeper reacts to a fast shot near its goal");

game.ball.x = 1101;
game.ball.y = 350;
game.ball.vx = 0;
game.ball.vy = 0;
game.ball.lastTouchTeam = TEAMS.RED;
game.referee.update(0.016);
assert.equal(game.score.blue, 1, "ball crossing the right goal line scores for Blue");
assert.equal(game.state, MATCH_STATES.GOAL_SCORED, "a goal stops play");

game.state = MATCH_STATES.IN_PLAY;
game.referee.advantage = null;
game.ball.reset(600, -2);
game.ball.lastTouchTeam = TEAMS.BLUE;
game.referee.update(0.016);
assert.equal(game.state, MATCH_STATES.THROW_IN, "touchline exit awards a throw-in");
assert.equal(game.restart.team, TEAMS.RED, "throw-in goes to the team that did not touch last");
assert.equal(game.restart.canScoreDirectly, false, "a throw-in cannot score directly");
assert.equal(game.restart.point.y, PITCH.touchlineInset, "throw-in ball is placed on the correct touchline");
assert.equal(game.restart.targetPosition.y > game.restart.point.y, true, "throw-in setup offers an inward target");
assert.equal(game.referee.lastRestart.teamTakingRestart, TEAMS.RED, "restart metadata records the taking team");
game.executeRestart(false);
assert.equal(game.state, MATCH_STATES.IN_PLAY, "throw-in returns the match to live play");
assert.equal(Math.hypot(game.ball.vx, game.ball.vy) > 0, true, "throw-in puts the ball back into play");

game.state = MATCH_STATES.IN_PLAY;
game.ball.reset(-2, 120);
game.ball.lastTouchTeam = TEAMS.BLUE;
game.referee.update(0.016);
assert.equal(game.state, MATCH_STATES.CORNER_KICK, "defender touch beyond the goal line awards a corner");
assert.equal(game.restart.team, TEAMS.RED, "the attacking team takes the corner");
assert.equal(game.restart.point.x, PITCH.cornerInset, "corner uses the nearest left corner arc");
assert.equal(game.restart.targetPosition.x > game.restart.point.x, true, "corner setup targets the penalty area");
assert.equal(["short", "back_pass", "cross_into_box"].includes(game.restart.strategy), true, "corner restart selects a deliberate delivery option");
assert.equal(game.referee.lastRestart.restartType, "corner_kick", "restart metadata records the corner");
game.executeRestart(false);
assert.equal(game.state, MATCH_STATES.IN_PLAY, "corner returns the match to live play");
assert.equal(Math.hypot(game.ball.vx, game.ball.vy) > 0, true, "corner kick puts the ball back into play");

game.state = MATCH_STATES.IN_PLAY;
game.ball.reset(-2, 120);
game.ball.lastTouchTeam = TEAMS.RED;
game.referee.update(0.016);
assert.equal(game.state, MATCH_STATES.GOAL_KICK, "attacker touch beyond the goal line awards a goal kick");
assert.equal(game.restart.team, TEAMS.BLUE, "the defending team takes the goal kick");

const redGoalGame = new Game(canvas, renderer, ui);
redGoalGame.state = MATCH_STATES.IN_PLAY;
redGoalGame.ball.reset(-2, PITCH.centerY);
redGoalGame.ball.lastTouchTeam = TEAMS.BLUE;
redGoalGame.referee.update(0.016);
assert.equal(redGoalGame.score.red, 1, "ball crossing the left goal line scores for Red");

game.state = MATCH_STATES.IN_PLAY;
const blueAttacker = game.getPlayerById("blue_09");
const redDefender = game.getPlayerById("red_03");
game.referee.handleContact({
  offender: redDefender,
  victim: blueAttacker,
  strength: 240,
  position: { x: 600, y: 350 },
});
assert.equal(game.state, MATCH_STATES.FREE_KICK, "a reckless contact stops play");
assert.equal(game.restart.team, TEAMS.BLUE, "the fouled team receives the free kick");
assert.equal(redDefender.yellowCards, 1, "reckless contact issues a yellow card");

game.state = MATCH_STATES.IN_PLAY;
game.referee.advantage = null;
game.referee.handleContact({
  offender: redDefender,
  victim: blueAttacker,
  strength: 240,
  position: { x: 1000, y: 350 },
});
assert.equal(game.state, MATCH_STATES.PENALTY_KICK, "a foul inside the defending penalty area awards a penalty");
assert.equal(redDefender.redCard, true, "a second yellow removes the player with a red card");

const teams = createTeams();
const passer = teams.find((player) => player.id === "blue_06");
const receiver = teams.find((player) => player.id === "blue_09");
const offsideBall = { x: 700, y: 350 };
receiver.x = 980;
assert.equal(isPotentiallyOffside(receiver, offsideBall, teams, TEAMS.BLUE), true, "receiver is beyond the ball and second-last defender");
assert.equal(captureOffsideSnapshot(passer, offsideBall, teams).candidates.some((item) => item.playerId === receiver.id), true, "offside is captured at pass time");

console.log("smoke test passed: match loop, referee rules, role-aware AI, passing, defending, and goalkeeper behavior");
