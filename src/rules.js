import { TEAMS, otherTeam } from "./constants.js";
import { PITCH, isInPenaltyArea } from "./physics.js";

export function isInOpponentHalf(x, attackingTeam) {
  return attackingTeam === TEAMS.BLUE ? x > PITCH.centerX : x < PITCH.centerX;
}

export function goalXFor(attackingTeam) {
  return attackingTeam === TEAMS.BLUE ? PITCH.width : 0;
}

export function isCloserToGoal(x, referenceX, attackingTeam) {
  return attackingTeam === TEAMS.BLUE ? x > referenceX : x < referenceX;
}

export function getSecondLastDefender(players, attackingTeam) {
  const defenders = players
    .filter((player) => player.active && player.team === otherTeam(attackingTeam))
    .sort((a, b) => attackingTeam === TEAMS.BLUE ? b.x - a.x : a.x - b.x);
  return defenders[1] || defenders[0] || null;
}

export function isPotentiallyOffside(player, ballPosition, players, attackingTeam = player.team) {
  if (!player || !player.active || player.team !== attackingTeam) return false;
  if (!isInOpponentHalf(player.x, attackingTeam)) return false;

  const secondLastDefender = getSecondLastDefender(players, attackingTeam);
  if (!secondLastDefender) return false;

  return isCloserToGoal(player.x, ballPosition.x, attackingTeam)
    && isCloserToGoal(player.x, secondLastDefender.x, attackingTeam);
}

export function captureOffsideSnapshot(passer, ballPosition, players) {
  const secondLastDefender = getSecondLastDefender(players, passer.team);
  const candidates = players
    .filter((player) => player.team === passer.team && player.id !== passer.id)
    .filter((player) => isPotentiallyOffside(player, ballPosition, players, passer.team))
    .map((player) => ({
      playerId: player.id,
      x: player.x,
      y: player.y,
      ballX: ballPosition.x,
      team: passer.team,
    }));

  return {
    passerId: passer.id,
    team: passer.team,
    ballPosition: { ...ballPosition },
    secondLastDefenderId: secondLastDefender?.id || null,
    offsideLine: secondLastDefender?.x ?? null,
    candidates,
    createdAt: Date.now(),
  };
}

export function isInDefendingPenaltyArea(point, defendingTeam) {
  return isInPenaltyArea(point, defendingTeam);
}

export function isPromisingAttack(game, team) {
  const ball = game.ball;
  const carrier = game.getPlayerById(ball.carrierId);
  if (!carrier || carrier.team !== team) return false;
  const goalX = goalXFor(team);
  const distanceToGoal = Math.abs(goalX - ball.x);
  const movingTowardGoal = team === TEAMS.BLUE ? carrier.facing.x > -0.1 : carrier.facing.x < 0.1;
  return movingTowardGoal && distanceToGoal < PITCH.width * 0.48;
}

export function restartDirection(team, fromPoint, targetPoint) {
  const dx = targetPoint.x - fromPoint.x;
  const dy = targetPoint.y - fromPoint.y;
  if (Math.hypot(dx, dy) > 0.01) return { x: dx, y: dy };
  return team === TEAMS.BLUE ? { x: 1, y: 0 } : { x: -1, y: 0 };
}
