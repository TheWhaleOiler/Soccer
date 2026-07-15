import { MATCH_STATES, TEAMS, otherTeam } from "./constants.js";
import {
  GOAL_BOTTOM,
  GOAL_TOP,
  PITCH,
  clamp,
  distance,
  isInPenaltyArea,
  normalize,
} from "./physics.js";
import { getSecondLastDefender, isPotentiallyOffside } from "./rules.js";

const INTENTS = Object.freeze({
  HOLD_SHAPE: "hold_shape",
  PRESS: "press_ball",
  COVER: "cover_space",
  MARK: "mark_opponent",
  SUPPORT: "support_carrier",
  CREATE_SPACE: "create_space",
  RUN: "make_forward_run",
  RECEIVE: "receive_pass",
  DRIBBLE: "dribble",
  PASS: "pass",
  SHOOT: "shoot",
  CLEAR: "clear_ball",
  HOLD: "hold_possession",
  DISTRIBUTE: "distribute_ball",
  RECOVER: "recover_defensively",
  GK: "goalkeeper_defend",
});

const FORWARD_ROLES = new Set(["WM", "AM", "ST"]);
const DEFENSIVE_ROLES = new Set(["GK", "CB", "FB"]);

function attackDirection(team) {
  return team === TEAMS.BLUE ? 1 : -1;
}

function ownGoal(team) {
  return { x: team === TEAMS.BLUE ? 35 : PITCH.width - 35, y: PITCH.centerY };
}

function opponentGoal(team) {
  return { x: team === TEAMS.BLUE ? PITCH.width + 35 : -35, y: PITCH.centerY };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

function pointToSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared < 0.0001) return distance(point, start);
  const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1);
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

function zoneForBall(ball, team) {
  const progress = (ball.x - PITCH.centerX) * attackDirection(team);
  if (progress < -PITCH.width / 6) return "defensive_third";
  if (progress > PITCH.width / 6) return "attacking_third";
  return "middle_third";
}

function nearestOpponent(game, player) {
  return game.players
    .filter((candidate) => candidate.active && candidate.team !== player.team)
    .sort((a, b) => distance(a, player) - distance(b, player))[0] || null;
}

function nearestOpponentDistance(game, player) {
  const opponent = nearestOpponent(game, player);
  return opponent ? distance(opponent, player) : 999;
}

function sameSide(a, b) {
  return (a.y - PITCH.centerY) * (b.y - PITCH.centerY) > 0;
}

function isThreat(player, team) {
  if (!player.active || player.team === team || player.role === "GK") return false;
  return FORWARD_ROLES.has(player.role) || player.role === "CM";
}

function average(values, fallback = 0) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : fallback;
}

export class MatchAI {
  constructor() {
    this.reset();
  }

  reset() {
    this.tacticalModes = { blue: "recover_shape", red: "recover_shape" };
    this.defensiveLines = { blue: null, red: null };
    this.lastPossessionTeam = null;
    this.previousPossessionTeam = null;
    this.turnoverTeam = null;
    this.turnoverAt = -Infinity;
  }

  update(game, dt) {
    if (game.state !== MATCH_STATES.IN_PLAY) return;

    const possessionTeam = game.getPossessionTeam();
    if (possessionTeam && possessionTeam !== this.lastPossessionTeam) {
      this.previousPossessionTeam = this.lastPossessionTeam;
      this.turnoverTeam = possessionTeam;
      this.turnoverAt = game.matchClock;
      this.lastPossessionTeam = possessionTeam;
    }

    const contexts = {
      [TEAMS.BLUE]: this.teamContext(game, TEAMS.BLUE, possessionTeam, this.previousPossessionTeam),
      [TEAMS.RED]: this.teamContext(game, TEAMS.RED, possessionTeam, this.previousPossessionTeam),
    };
    this.tacticalModes = {
      blue: contexts[TEAMS.BLUE].mode,
      red: contexts[TEAMS.RED].mode,
    };
    this.defensiveLines = {
      blue: this.defensiveLine(game, TEAMS.BLUE),
      red: this.defensiveLine(game, TEAMS.RED),
    };
    game.tacticalModes = this.tacticalModes;
    game.defensiveLines = this.defensiveLines;

    for (const player of game.players) {
      if (!player.active || player.controlled) continue;
      player.kickCooldown = Math.max(0, player.kickCooldown - dt);
      player.contactCooldown = Math.max(0, player.contactCooldown - dt);
      player.saveCooldown = Math.max(0, player.saveCooldown - dt);
      player.kickDecisionCooldown = Math.max(0, player.kickDecisionCooldown - dt);
      player.decisionCooldown -= dt;

      const context = contexts[player.team];
      const situationChanged = this.situationChanged(game, player, context);
      if (player.decisionCooldown <= 0 || situationChanged) {
        this.decidePlayer(game, player, context);
        player.decisionCooldown = this.nextDecisionDelay(player);
        player.lastDecisionAt = game.matchClock;
      }
      this.steer(game, player, context, dt);
    }
  }

  teamContext(game, team, possessionTeam, previousPossessionTeam = this.previousPossessionTeam) {
    const carrier = game.getPlayerById(game.ball.carrierId);
    const teamPlayers = game.players.filter((player) => player.active && player.team === team);
    const opponents = game.players.filter((player) => player.active && player.team !== team);
    const scoreDiff = team === TEAMS.BLUE ? game.score.blue - game.score.red : game.score.red - game.score.blue;
    const timeRemaining = Math.max(0, game.periodLimit() - game.matchClock);
    const zone = zoneForBall(game.ball, team);
    const hasPossession = carrier?.team === team || possessionTeam === team;
    const recentTurnover = this.turnoverTeam === team && game.matchClock - this.turnoverAt < 1.7;
    const lostInAttackingThird = possessionTeam && possessionTeam !== team && previousPossessionTeam === team && zone === "attacking_third";

    let mode = "recover_shape";
    if (!possessionTeam) {
      mode = "recover_shape";
    } else if (hasPossession) {
      if (scoreDiff > 0 && timeRemaining < 18) mode = "protect_lead";
      else if (recentTurnover && zone !== "defensive_third") mode = "counterattack";
      else if (zone === "attacking_third") mode = "attack";
      else mode = "build_up";
    } else if (scoreDiff < 0 && timeRemaining < 25) {
      mode = "chase_game";
    } else if (lostInAttackingThird) {
      mode = "press";
    } else if (zone === "attacking_third") {
      mode = "defend";
    } else {
      mode = "recover_shape";
    }

    return {
      team,
      teamPlayers,
      opponents,
      carrier,
      hasPossession,
      possessionTeam,
      scoreDiff,
      timeRemaining,
      zone,
      mode,
      ballSide: game.ball.y < PITCH.centerY ? "top" : "bottom",
    };
  }

  situationChanged(game, player, context) {
    const carrier = context.carrier;
    if (carrier?.id === player.id) return false;
    if (player.currentIntent === INTENTS.PRESS) return !carrier;
    if (player.currentIntent === INTENTS.SUPPORT) return !carrier || carrier.team !== player.team;
    return false;
  }

  nextDecisionDelay(player) {
    const awarenessBonus = player.awareness * 0.16;
    const roleJitter = (player.aiDecisionJitter * 0.14) + Math.random() * 0.1;
    return Math.max(0.11, 0.18 + player.reactionDelay - awarenessBonus + roleJitter);
  }

  decidePlayer(game, player, context) {
    player.markingTarget = null;
    player.supportTarget = null;
    player.passingTarget = null;

    const carrier = game.getPlayerById(game.ball.carrierId);
    if (player.role === "GK" && carrier?.id !== player.id) {
      this.decideGoalkeeper(game, player, context, carrier);
    } else if (carrier?.id === player.id) {
      this.decideCarrier(game, player, context);
    } else if (!carrier) {
      this.decideLooseBall(game, player, context);
    } else if (carrier.team === player.team) {
      this.decideAttackingOffBall(game, player, context, carrier);
    } else {
      this.decideDefending(game, player, context, carrier);
    }
  }

  decideLooseBall(game, player, context) {
    if (player.role === "GK") {
      player.setIntent(INTENTS.GK);
      this.setTarget(game, player, this.goalkeeperTarget(game, player), game.ball);
      return;
    }
    const closest = game.closestPlayerToBall(player.team);
    if (closest?.id === player.id) {
      player.setIntent(INTENTS.PRESS);
      this.setTarget(game, player, { x: game.ball.x, y: game.ball.y }, game.ball);
    } else if (player.role === "CB" || player.role === "FB") {
      player.setIntent(INTENTS.COVER);
      this.setTarget(game, player, this.coverLooseBallTarget(game, player), game.ball);
    } else {
      player.setIntent(context.mode === "press" ? INTENTS.PRESS : INTENTS.RECOVER);
      this.setTarget(game, player, this.shapeTarget(game, player, context), game.ball);
    }
  }

  decideGoalkeeper(game, player, context, carrier) {
    const ballInBox = isInPenaltyArea(game.ball, player.team);
    const ballDistance = distance(game.ball, { x: player.team === TEAMS.BLUE ? 35 : PITCH.width - 35, y: PITCH.centerY });
    const shot = game.ball.lastKick?.type === "shot";
    if (carrier && carrier.team !== player.team && ballInBox && distance(carrier, player) < 210) {
      player.keeperIntent = "come_out_for_through_ball";
      player.setIntent("come_out_for_through_ball");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, true), carrier);
    } else if (shot && ballInBox) {
      player.keeperIntent = "set_for_shot";
      player.setIntent("set_for_shot");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, false), game.ball);
    } else if (ballInBox && ballDistance < 260 && !carrier) {
      player.keeperIntent = "sweep_behind_defense";
      player.setIntent("sweep_behind_defense");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, true), game.ball);
    } else if (carrier?.team === player.team) {
      player.keeperIntent = "recover_position";
      player.setIntent("recover_position");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, false), carrier);
    } else if (!ballInBox && !carrier && ballDistance > 300) {
      player.keeperIntent = "hold_goal_position";
      player.setIntent("hold_goal_position");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, false), game.ball);
    } else {
      player.keeperIntent = "track_ball_angle";
      player.setIntent("track_ball_angle");
      this.setTarget(game, player, this.goalkeeperTarget(game, player, false), game.ball);
    }
    if (context.mode === "defend" || context.mode === "recover_shape") player.keeperIntent ||= "hold_goal_position";
  }

  decideAttackingOffBall(game, player, context, carrier) {
    if (player.role === "GK") {
      player.setIntent(INTENTS.HOLD_SHAPE);
      this.setTarget(game, player, this.shapeTarget(game, player, context), game.ball);
      return;
    }

    const supportPlayers = context.teamPlayers
      .filter((candidate) => candidate.id !== carrier.id && candidate.role !== "GK")
      .sort((a, b) => distance(a, carrier) - distance(b, carrier));
    const nearestSupport = supportPlayers[0];
    const base = this.shapeTarget(game, player, context);
    const pressure = nearestOpponentDistance(game, carrier);
    const ballWide = Math.abs(game.ball.y - PITCH.centerY) > 135;
    const carrierOnSameSide = sameSide(player, carrier);

    if ((player.role === "CB" && context.zone === "defensive_third") || (player.role === "FB" && context.mode === "build_up" && !carrierOnSameSide)) {
      player.setIntent(INTENTS.SUPPORT);
      player.supportTarget = carrier;
      this.setTarget(game, player, this.supportPoint(carrier, player, true), carrier);
      return;
    }

    if (player.role === "FB") {
      if (context.mode === "attack" && (carrierOnSameSide || !ballWide)) {
        player.setIntent(INTENTS.RUN);
        player.supportTarget = carrier;
        this.setTarget(game, player, this.forwardRunTarget(game, player, carrier, 58), carrier);
      } else {
        player.setIntent(INTENTS.CREATE_SPACE);
        this.setTarget(game, player, this.wideSpaceTarget(game, player, base), carrier);
      }
      return;
    }

    if (player.role === "CM" || player.role === "AM") {
      if (nearestSupport?.id === player.id) {
        player.setIntent(INTENTS.SUPPORT);
        player.supportTarget = carrier;
        this.setTarget(game, player, this.supportPoint(carrier, player, false), carrier);
      } else if (pressure < 62 || context.mode === "build_up") {
        player.setIntent(INTENTS.RECEIVE);
        this.setTarget(game, player, this.receivePassTarget(game, player, base, carrier), carrier);
      } else {
        player.setIntent(INTENTS.COVER);
        this.setTarget(game, player, base, carrier);
      }
      return;
    }

    if (player.role === "WM") {
      if (context.mode === "attack" && (!carrierOnSameSide || ballWide)) {
        player.setIntent(INTENTS.CREATE_SPACE);
        this.setTarget(game, player, this.wideSpaceTarget(game, player, base), carrier);
      } else {
        player.setIntent(INTENTS.RUN);
        player.supportTarget = carrier;
        this.setTarget(game, player, this.forwardRunTarget(game, player, carrier, 70), carrier);
      }
      return;
    }

    if (player.role === "ST") {
      if (pressure < 58) {
        player.setIntent(INTENTS.RECEIVE);
        this.setTarget(game, player, this.receivePassTarget(game, player, base, carrier), carrier);
      } else {
        player.setIntent(INTENTS.RUN);
        this.setTarget(game, player, this.forwardRunTarget(game, player, carrier, 105), carrier);
      }
      return;
    }

    player.setIntent(INTENTS.HOLD_SHAPE);
    this.setTarget(game, player, base, carrier);
  }

  decideDefending(game, player, context, carrier) {
    if (player.role === "GK") {
      player.setIntent(INTENTS.GK);
      this.setTarget(game, player, this.goalkeeperTarget(game, player), carrier);
      return;
    }

    const outfield = context.teamPlayers.filter((candidate) => candidate.role !== "GK" && !candidate.controlled);
    const pressers = [...outfield].sort((a, b) => this.pressScore(a, carrier) - this.pressScore(b, carrier));
    const firstPresser = pressers[0];
    const secondDefender = pressers[1] || pressers[0];
    const mark = this.chooseMarkingTarget(game, player, context, carrier);

    if (player.id === firstPresser?.id || (context.mode === "press" && player.id === secondDefender?.id && distance(player, carrier) < 220)) {
      player.setIntent(INTENTS.PRESS);
      player.markingTarget = carrier;
      this.setTarget(game, player, this.pressTarget(game, player, carrier), carrier);
      return;
    }

    if (player.id === secondDefender?.id || (player.role === "CB" && distance(player, carrier) < 250)) {
      player.setIntent(INTENTS.COVER);
      player.markingTarget = carrier;
      this.setTarget(game, player, this.coverCarrierTarget(game, player, carrier), carrier);
      return;
    }

    if (mark && (player.role === "CB" || player.role === "FB" || player.role === "CM")) {
      player.setIntent(INTENTS.MARK);
      player.markingTarget = mark;
      this.setTarget(game, player, this.markTarget(game, player, mark), mark);
      return;
    }

    if (player.role === "ST" || player.role === "WM") {
      if (context.mode === "press" && distance(player, carrier) < 260) {
        player.setIntent(INTENTS.PRESS);
        this.setTarget(game, player, this.pressTarget(game, player, carrier), carrier);
      } else {
        player.setIntent(INTENTS.RECOVER);
        this.setTarget(game, player, this.shapeTarget(game, player, context), carrier);
      }
      return;
    }

    player.setIntent(INTENTS.COVER);
    this.setTarget(game, player, this.coverCarrierTarget(game, player, carrier), carrier);
  }

  decideCarrier(game, player, context) {
    const pressure = nearestOpponentDistance(game, player);
    const options = this.evaluatePasses(game, player);
    player.passingOptions = options.slice(0, 6);
    const shot = this.evaluateShot(game, player, pressure);
    const ownGoalDistance = distance(player, ownGoal(player.team));
    const underPressure = pressure < 70;
    const inOwnDanger = ownGoalDistance < 235 && isInPenaltyArea(player, player.team);
    const bestPass = options.find((option) => !option.offside) || null;
    const leadLate = context.mode === "protect_lead";

    if (player.kickDecisionCooldown > 0) {
      if (underPressure && bestPass) {
        player.setIntent(INTENTS.HOLD);
        player.passingTarget = bestPass.player;
        this.setTarget(game, player, { x: player.x, y: player.y }, bestPass.player);
      } else {
        player.setIntent(pressure > 75 ? INTENTS.DRIBBLE : INTENTS.HOLD);
        this.setTarget(game, player, this.dribbleTarget(game, player, context), opponentGoal(player.team));
      }
      return;
    }

    let action = INTENTS.HOLD;
    if (player.role === "GK" && inOwnDanger) {
      action = bestPass ? INTENTS.DISTRIBUTE : INTENTS.CLEAR;
    } else if (inOwnDanger && underPressure) {
      action = bestPass ? INTENTS.PASS : INTENTS.CLEAR;
    } else if (shot.score > 0.68 && (!underPressure || shot.laneScore > 0.18 || player.shootingSkill > 0.72)) {
      action = INTENTS.SHOOT;
    } else if (pressure > 78 && Math.random() < 0.34 && context.mode !== "protect_lead") {
      action = INTENTS.DRIBBLE;
    } else if (bestPass && (underPressure || bestPass.score > 2.5 || leadLate)) {
      action = INTENTS.PASS;
    } else if (pressure > 82 && context.mode !== "protect_lead") {
      action = INTENTS.DRIBBLE;
    } else if (bestPass && Math.random() < 0.35 + player.passingSkill * 0.28) {
      action = INTENTS.PASS;
    } else if (context.mode === "protect_lead" || pressure < 42) {
      action = INTENTS.HOLD;
    } else {
      action = INTENTS.DRIBBLE;
    }

    player.setIntent(action);
    if ((action === INTENTS.PASS || action === INTENTS.DISTRIBUTE) && bestPass) {
      player.passingTarget = bestPass.player;
      this.setTarget(game, player, { x: player.x, y: player.y }, bestPass.player);
    } else if (action === INTENTS.SHOOT) {
      this.setTarget(game, player, { x: player.x, y: player.y }, shot.target);
    } else {
      this.setTarget(game, player, this.dribbleTarget(game, player, context), opponentGoal(player.team));
    }

    this.executeCarrierAction(game, player, { action, bestPass, shot, pressure });
  }

  executeCarrierAction(game, player, decision = null) {
    if (!player?.active || game.state !== MATCH_STATES.IN_PLAY || game.ball.carrierId !== player.id) return false;
    const data = decision || {
      action: player.currentIntent,
      bestPass: this.evaluatePasses(game, player).find((option) => !option.offside),
      shot: this.evaluateShot(game, player, nearestOpponentDistance(game, player)),
    };
    let kicked = false;

    if (data.action === INTENTS.SHOOT && data.shot?.target) {
      const target = { x: data.shot.target.x, y: data.shot.target.y };
      kicked = game.kickBall(player, normalize(target.x - player.x, target.y - player.y), 0.64 + player.shootingSkill * 0.3, "shot", {
        accuracyAction: "shot",
        accuracyContext: { distance: data.shot.shotDistance, pressure: data.pressure || nearestOpponentDistance(game, player), speed: Math.hypot(player.vx, player.vy) },
      });
      player.lastAction = kicked ? "shot" : "hold";
    } else if ((data.action === INTENTS.PASS || data.action === INTENTS.DISTRIBUTE || data.action === INTENTS.CLEAR) && data.bestPass?.player) {
      const receiver = data.bestPass.player;
      const lead = data.action === INTENTS.CLEAR ? 80 : 26;
      const target = {
        x: receiver.x + attackDirection(player.team) * lead,
        y: receiver.y + (Math.random() - 0.5) * (data.action === INTENTS.CLEAR ? 90 : 24),
      };
      kicked = game.kickBall(player, normalize(target.x - player.x, target.y - player.y), data.action === INTENTS.CLEAR ? 0.7 : 0.25 + player.passingSkill * 0.45, "pass", {
        accuracyAction: data.action === INTENTS.CLEAR ? "clearance" : data.action === INTENTS.DISTRIBUTE ? "goalkeeper_distribution" : "pass",
        accuracyContext: { distance: distance(player, target), pressure: data.pressure || nearestOpponentDistance(game, player), speed: Math.hypot(player.vx, player.vy) },
      });
      player.lastAction = kicked ? (data.action === INTENTS.CLEAR ? "clear" : data.action === INTENTS.DISTRIBUTE ? "distribute" : "pass") : "hold";
    }

    player.kickDecisionCooldown = kicked
      ? (data.action === INTENTS.SHOOT ? 0.72 : 0.48) + player.reactionDelay * 0.45 + Math.random() * 0.28
      : 0.22 + player.reactionDelay;
    return kicked;
  }

  evaluatePasses(game, passer) {
    const passPoint = { x: game.ball.x, y: game.ball.y };
    const goal = opponentGoal(passer.team);
    return game.players
      .filter((candidate) => candidate.active && candidate.team === passer.team && candidate.id !== passer.id)
      .map((candidate) => {
        const passVector = normalize(candidate.x - passer.x, candidate.y - passer.y, attackDirection(passer.team), 0);
        const passDistance = distance(passer, candidate);
        const nearestOpponent = nearestOpponentDistance(game, candidate);
        const opennessScore = clamp(nearestOpponent / 150, 0, 1);
        const teammateSpaceScore = clamp(nearestOpponent / 190, 0, 1);
        const forwardDelta = (candidate.x - passer.x) * attackDirection(passer.team);
        const forwardProgressScore = clamp((forwardDelta + 35) / 285, 0, 1);
        const passDistancePenalty = clamp(passDistance / 600, 0, 1);
        const alignmentScore = clamp((dot(passer.facing, passVector) + 1) / 2, 0, 1);
        const minLineGap = Math.min(...game.players
          .filter((opponent) => opponent.active && opponent.team !== passer.team)
          .map((opponent) => pointToSegmentDistance(opponent, passer, candidate)));
        const interceptionRisk = 1 - clamp((minLineGap - 8) / 92, 0, 1);
        const offside = isPotentiallyOffside(candidate, passPoint, game.players, passer.team);
        const shootingThreatScore = 1 - clamp(distance(candidate, goal) / PITCH.width, 0, 1);
        const switchPlayBonus = Math.abs(candidate.y - passer.y) > 190 && nearestOpponentDistance(game, passer) < 80 ? 0.35 : 0;
        const vision = Number(passer.attributes?.vision || 50) / 100;
        const decisionQuality = Number(passer.attributes?.decisions || 50) / 100;
        const score = opennessScore * 2
          + forwardProgressScore * 1.5
          + teammateSpaceScore * 1.5
          + shootingThreatScore * 1.2
          + alignmentScore * 0.4
          + switchPlayBonus
          + vision * (forwardProgressScore * 0.55 + opennessScore * 0.35)
          + decisionQuality * 0.3
          - interceptionRisk * 3
          - passDistancePenalty * 0.4
          - (offside ? 10 : 0);

        return {
          player: candidate,
          score,
          normalizedScore: clamp((score + 4) / 8, 0, 1),
          opennessScore,
          forwardProgressScore,
          teammateSpaceScore,
          interceptionRisk,
          offside,
          passDistance,
          switchPlayBonus,
        };
      })
      .sort((a, b) => b.score - a.score);
  }

  bestPassTarget(game, passer) {
    return this.evaluatePasses(game, passer).find((option) => !option.offside) || null;
  }

  evaluateShot(game, player, pressure) {
    const goal = opponentGoal(player.team);
    const target = { x: goal.x, y: clamp(player.y, GOAL_TOP + 14, GOAL_BOTTOM - 14) };
    const shotDistance = distance(player, target);
    const minLineGap = Math.min(...game.players
      .filter((opponent) => opponent.active && opponent.team !== player.team)
      .map((opponent) => pointToSegmentDistance(opponent, player, target)));
    const laneScore = clamp((minLineGap - 8) / 95, 0, 1);
    const rangeScore = 1 - clamp((shotDistance - 105) / 360, 0, 1);
    const goalWidthScore = clamp(PITCH.goalWidth / (shotDistance + 90), 0, 1);
    const pressureScore = clamp(pressure / 135, 0, 1);
    const score = player.shootingSkill * 0.45 + rangeScore * 0.3 + laneScore * 0.32 + goalWidthScore * 0.25 + pressureScore * 0.12;
    return { score: clamp(score, 0, 1), laneScore, target, shotDistance };
  }

  pressScore(player, carrier) {
    const rolePenalty = player.role === "ST" ? 44 : player.role === "WM" ? 17 : player.role === "GK" ? 500 : 0;
    return distance(player, carrier) + rolePenalty;
  }

  shouldSprint(game, player, context) {
    if (game.state !== MATCH_STATES.IN_PLAY) return false;
    if (player.sprintEnergy <= 10 || player.sprintCooldown > 0) return false;
    const gap = distance(player, player.targetPosition || player.homePosition);
    const ballInDangerousArea = isInPenaltyArea(game.ball, player.team)
      || isInPenaltyArea(game.ball, otherTeam(player.team));
    const carrier = context.carrier;
    const carrierNearGoal = carrier && distance(carrier, ownGoal(player.team)) < 390;

    if (player.currentIntent === INTENTS.RUN) return gap > 48;
    if (player.currentIntent === INTENTS.PRESS) return ballInDangerousArea || carrierNearGoal || gap > 90;
    if (player.currentIntent === INTENTS.RECOVER) return gap > 55 && distance(player, ownGoal(player.team)) > 90;
    if (player.currentIntent === INTENTS.RECEIVE) return Math.hypot(game.ball.vx, game.ball.vy) > 250 && gap > 52;
    if (player.currentIntent === INTENTS.DRIBBLE) return gap > 55 && nearestOpponentDistance(game, player) > 76;
    if (player.currentIntent === INTENTS.COVER) return ballInDangerousArea && gap > 70;
    if (player.currentIntent === "come_out_for_through_ball" || player.currentIntent === "sweep_behind_defense") return gap > 45 && ballInDangerousArea;
    return false;
  }

  chooseMarkingTarget(game, player, context, carrier) {
    const threats = context.opponents
      .filter((opponent) => isThreat(opponent, player.team))
      .sort((a, b) => {
        const aScore = Math.abs(a.y - player.homePosition.y) * 0.35 + distance(a, ownGoal(player.team)) * 0.2;
        const bScore = Math.abs(b.y - player.homePosition.y) * 0.35 + distance(b, ownGoal(player.team)) * 0.2;
        return aScore - bScore;
      });
    return threats.find((threat) => threat.id !== carrier?.id) || threats[0] || null;
  }

  shapeTarget(game, player, context) {
    const shiftFactor = context.mode === "defend" || context.mode === "press" ? 0.2 : context.mode === "protect_lead" ? 0.08 : 0.13;
    const yFactor = player.role === "WM" || player.role === "FB" ? 0.04 : player.role === "GK" ? 0.16 : 0.12;
    const target = {
      x: player.homePosition.x + (game.ball.x - PITCH.centerX) * shiftFactor,
      y: player.homePosition.y + (game.ball.y - player.homePosition.y) * yFactor,
    };
    if (player.role === "GK") return this.goalkeeperTarget(game, player);
    if (player.role === "WM") target.y = player.homePosition.y;
    if (context.mode === "attack" && player.role === "FB") target.x += attackDirection(player.team) * 32;
    if (context.mode === "protect_lead" && (player.role === "CB" || player.role === "FB")) target.x -= attackDirection(player.team) * 20;
    return target;
  }

  supportPoint(carrier, player, deep) {
    const direction = attackDirection(player.team);
    const side = player.homePosition.y < PITCH.centerY ? -1 : 1;
    return {
      x: carrier.x - direction * (deep ? 38 : 24),
      y: carrier.y + side * (deep ? 52 : 42),
    };
  }

  receivePassTarget(game, player, base, carrier) {
    const direction = attackDirection(player.team);
    const openSide = player.homePosition.y < PITCH.centerY ? -1 : 1;
    const target = {
      x: base.x + direction * 24,
      y: base.y + openSide * (Math.abs(player.y - carrier.y) < 35 ? 28 : 0),
    };
    return this.applyOnsideLimit(game, player, target);
  }

  forwardRunTarget(game, player, carrier, distanceAhead) {
    const direction = attackDirection(player.team);
    const diagonal = player.role === "ST" ? (carrier.y - PITCH.centerY) * 0.18 : (player.homePosition.y - PITCH.centerY) * 0.08;
    return this.applyOnsideLimit(game, player, {
      x: player.homePosition.x + direction * distanceAhead + (game.ball.x - PITCH.centerX) * 0.08,
      y: clamp(carrier.y + diagonal, 35, PITCH.height - 35),
    });
  }

  wideSpaceTarget(game, player, base) {
    const direction = attackDirection(player.team);
    return {
      x: base.x + direction * 18,
      y: player.homePosition.y < PITCH.centerY ? 52 : PITCH.height - 52,
    };
  }

  dribbleTarget(game, player, context) {
    const direction = attackDirection(player.team);
    const pressure = nearestOpponentDistance(game, player);
    const lateral = pressure < 72 ? (player.y < PITCH.centerY ? 1 : -1) * 45 : 0;
    return {
      x: player.x + direction * (context.mode === "protect_lead" ? 32 : 74),
      y: clamp(player.y + lateral, 25, PITCH.height - 25),
    };
  }

  coverLooseBallTarget(game, player) {
    const goal = ownGoal(player.team);
    return {
      x: (game.ball.x + goal.x) * 0.5,
      y: game.ball.y + (player.homePosition.y - game.ball.y) * 0.28,
    };
  }

  coverCarrierTarget(game, player, carrier) {
    const goal = ownGoal(player.team);
    const cover = normalize(goal.x - carrier.x, goal.y - carrier.y, -attackDirection(player.team), 0);
    return {
      x: carrier.x + cover.x * 62,
      y: carrier.y + cover.y * 62 + (player.homePosition.y - carrier.y) * 0.18,
    };
  }

  markTarget(game, player, opponent) {
    const goal = ownGoal(player.team);
    const goalSide = normalize(goal.x - opponent.x, goal.y - opponent.y, -attackDirection(player.team), 0);
    return { x: opponent.x + goalSide.x * 24, y: opponent.y + goalSide.y * 24 };
  }

  pressTarget(game, player, carrier) {
    const goal = ownGoal(player.team);
    const goalSide = normalize(carrier.x - goal.x, carrier.y - goal.y, attackDirection(player.team), 0);
    const forceWide = carrier.y < PITCH.centerY ? -16 : 16;
    return {
      x: carrier.x - goalSide.x * 14,
      y: carrier.y - goalSide.y * 14 + forceWide,
    };
  }

  goalkeeperTarget(game, player, aggressive = false) {
    const direction = attackDirection(player.team);
    const goal = ownGoal(player.team);
    const inBox = isInPenaltyArea(game.ball, player.team);
    const distanceFromGoal = Math.abs(game.ball.x - goal.x);
    const positioning = Number(player.attributes.keeperPositioning || 50) / 100;
    const advance = aggressive
      ? clamp(distanceFromGoal * (0.2 + positioning * 0.1), 12, 105)
      : inBox ? clamp(distanceFromGoal * (0.12 + positioning * 0.08), 8, 72) : clamp(distanceFromGoal * 0.025, 4, 22);
    return {
      x: goal.x + direction * advance,
      y: clamp(game.ball.y + game.ball.vy * 0.16, GOAL_TOP + 13, GOAL_BOTTOM - 13),
    };
  }

  applyOnsideLimit(game, player, target) {
    if (!FORWARD_ROLES.has(player.role)) return target;
    const secondLast = getSecondLastDefender(game.players, player.team);
    if (!secondLast) return target;
    const direction = attackDirection(player.team);
    const onsideX = player.team === TEAMS.BLUE
      ? Math.min(game.ball.x, secondLast.x) - 12
      : Math.max(game.ball.x, secondLast.x) + 12;
    return { ...target, x: direction > 0 ? Math.min(target.x, onsideX) : Math.max(target.x, onsideX) };
  }

  setTarget(game, player, target, faceTarget = null) {
    player.targetPosition = this.clampRoleTarget(player, target);
    const facingTarget = faceTarget || player.targetPosition;
    player.targetFacing = normalize(facingTarget.x - player.x, facingTarget.y - player.y, player.facing.x, player.facing.y);
  }

  clampRoleTarget(player, target) {
    const direction = attackDirection(player.team);
    const ownX = player.team === TEAMS.BLUE ? 48 : PITCH.width - 48;
    let minProgress = 20;
    let maxProgress = 760;
    if (player.role === "GK") [minProgress, maxProgress] = [0, 85];
    if (player.role === "CB") [minProgress, maxProgress] = [18, 345];
    if (player.role === "FB") [minProgress, maxProgress] = [18, 470];
    if (player.role === "CM") [minProgress, maxProgress] = [75, 650];
    if (player.role === "AM") [minProgress, maxProgress] = [180, 770];
    if (player.role === "WM") [minProgress, maxProgress] = [180, 820];
    if (player.role === "ST") [minProgress, maxProgress] = [300, 950];
    const minX = Math.min(ownX + direction * minProgress, ownX + direction * maxProgress);
    const maxX = Math.max(ownX + direction * minProgress, ownX + direction * maxProgress);
    return {
      x: clamp(target.x, minX, maxX),
      y: clamp(target.y, 24, PITCH.height - 24),
    };
  }

  steer(game, player, context, dt) {
    const target = player.targetPosition || player.homePosition;
    player.updateSprint(this.shouldSprint(game, player, context), dt);
    const toTarget = normalize(target.x - player.x, target.y - player.y, player.facing.x, player.facing.y);
    const gap = distance(player, target);
    const separation = this.separationVector(game, player);
    const avoidance = this.avoidanceVector(game, player);
    const steering = normalize(toTarget.x + separation.x * 0.72 + avoidance.x * 0.42, toTarget.y + separation.y * 0.72 + avoidance.y * 0.42, toTarget.x, toTarget.y);
    const urgency = [INTENTS.PRESS, INTENTS.RUN, INTENTS.DRIBBLE].includes(player.currentIntent) ? 1 : 0.82;
    const staminaFactor = 0.72 + player.stamina / 360;
    const speedLimit = player.currentSpeedLimit();
    const desiredSpeed = gap < 6 ? 0 : speedLimit * urgency * staminaFactor * Math.min(1, gap / 50);
    player.desiredVelocity = { x: steering.x * desiredSpeed, y: steering.y * desiredSpeed };

    const acceleration = player.acceleration * (player.isSprinting ? 1.16 : 1) * (player.stamina < 30 ? 0.7 : 1);
    player.vx = this.approach(player.vx, player.desiredVelocity.x, acceleration * dt);
    player.vy = this.approach(player.vy, player.desiredVelocity.y, acceleration * dt);
    const velocityLength = Math.hypot(player.vx, player.vy);
    const maxSpeed = speedLimit * staminaFactor;
    if (velocityLength > maxSpeed) {
      player.vx = (player.vx / velocityLength) * maxSpeed;
      player.vy = (player.vy / velocityLength) * maxSpeed;
    }

    if (velocityLength > 9) {
      player.targetFacing = normalize(player.vx, player.vy, player.targetFacing.x, player.targetFacing.y);
    }
    const turn = clamp(player.turnRate * dt, 0, 1);
    player.facing = normalize(
      player.facing.x + (player.targetFacing.x - player.facing.x) * turn,
      player.facing.y + (player.targetFacing.y - player.facing.y) * turn,
      player.targetFacing.x,
      player.targetFacing.y,
    );

    if (velocityLength > player.maxSpeed * 0.58 && [INTENTS.PRESS, INTENTS.RUN, INTENTS.DRIBBLE].includes(player.currentIntent)) {
      player.stamina = Math.max(15, player.stamina - dt * (0.85 + velocityLength / player.maxSpeed));
    } else {
      player.stamina = Math.min(100, player.stamina + dt * (0.35 + (1 - velocityLength / Math.max(1, player.maxSpeed)) * 0.45));
    }
  }

  approach(current, target, amount) {
    if (current < target) return Math.min(current + amount, target);
    return Math.max(current - amount, target);
  }

  separationVector(game, player) {
    let x = 0;
    let y = 0;
    for (const teammate of game.players) {
      if (!teammate.active || teammate.id === player.id || teammate.team !== player.team) continue;
      const gap = distance(player, teammate);
      if (gap > 52 || gap < 0.01) continue;
      const away = normalize(player.x - teammate.x, player.y - teammate.y);
      const weight = (52 - gap) / 52;
      x += away.x * weight;
      y += away.y * weight;
    }
    return normalize(x, y, 0, 0);
  }

  avoidanceVector(game, player) {
    let x = 0;
    let y = 0;
    for (const opponent of game.players) {
      if (!opponent.active || opponent.team === player.team) continue;
      const gap = distance(player, opponent);
      if (gap > 34 || gap < 0.01) continue;
      const away = normalize(player.x - opponent.x, player.y - opponent.y);
      const weight = (34 - gap) / 34;
      x += away.x * weight;
      y += away.y * weight;
    }
    return normalize(x, y, 0, 0);
  }

  defensiveLine(game, team) {
    const defenders = game.players.filter((player) => player.active && player.team === team && (player.role === "CB" || player.role === "FB"));
    if (!defenders.length) return null;
    return average(defenders.map((player) => player.x));
  }
}

export { INTENTS };
