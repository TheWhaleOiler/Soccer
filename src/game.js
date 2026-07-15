import { MatchAI } from "./ai.js";
import { applyAccuracyError, calculateAccuracyError, pressureFor } from "./accuracy.js";
import { Ball } from "./ball.js";
import { MATCH, MATCH_STATES, TEAMS, otherTeam, teamLabel } from "./constants.js";
import { InputController } from "./input.js";
import { buildLeaderboard } from "./leaderboard.js";
import { createTeams } from "./player.js";
import { approach, clamp, distance, GOAL_BOTTOM, GOAL_TOP, isInPenaltyArea, movePlayer, normalize, PITCH, penaltySpotFor, restartPoint, updateBallMotion } from "./physics.js";
import { Referee, stateForRestart } from "./referee.js";
import { addCareerFromMatch, getTeam, loadTeams, resetTeams as resetPersistentTeams, saveTeams } from "./storage.js";

export class Game {
  constructor(canvas, renderer, ui) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.ui = ui;
    this.input = new InputController(canvas);
    this.ai = new MatchAI();
    this.teams = loadTeams();
    this.homeTeamId = "blue";
    this.awayTeamId = "red";
    this.players = createTeams({ homeTeamId: this.homeTeamId, awayTeamId: this.awayTeamId, teams: this.teams });
    this.userPlayer = this.players.find((player) => player.controlled);
    this.ball = new Ball();
    this.referee = new Referee(this);
    this.score = { blue: 0, red: 0 };
    this.state = MATCH_STATES.PRE_MATCH;
    this.stateTimer = MATCH.preMatchDuration;
    this.matchClock = 0;
    this.stoppageSeconds = 0;
    this.half = 1;
    this.paused = false;
    this.ui.pauseButton.textContent = "Pause";
    this.restart = null;
    this.restartTarget = null;
    this.pendingOffside = null;
    this.contactPairs = new Map();
    this.periodEndPending = false;
    this.lastFrame = 0;
    this.running = false;
    this.leaderboardOpen = false;
    this.matchFinalized = false;
    this.lastCompletedPass = null;
    this.resetMatch();
  }

  resetMatch() {
    this.players = createTeams({ homeTeamId: this.homeTeamId, awayTeamId: this.awayTeamId, teams: this.teams });
    for (const player of this.players) player.resetMatchStats();
    this.userPlayer = this.players.find((player) => player.controlled);
    this.ball.reset();
    this.score = { blue: 0, red: 0 };
    this.state = MATCH_STATES.PRE_MATCH;
    this.stateTimer = MATCH.preMatchDuration;
    this.matchClock = 0;
    this.stoppageSeconds = 0;
    this.half = 1;
    this.restart = null;
    this.restartTarget = null;
    this.pendingOffside = null;
    this.contactPairs.clear();
    this.periodEndPending = false;
    this.paused = false;
    this.matchFinalized = false;
    this.lastCompletedPass = null;
    this.ai.reset();
    this.ui.pauseButton.textContent = "Pause";
    this.referee.reset();
    this.referee.announce(`Match ready — kickoff ${this.teamLabel(TEAMS.BLUE)}`);
    this.renderer.render(this);
  }

  getTeamRecord(slot) {
    return getTeam(this.teams, slot === TEAMS.BLUE ? this.homeTeamId : this.awayTeamId);
  }

  teamLabel(slot) {
    return this.getTeamRecord(slot)?.name || teamLabel(slot);
  }

  teamColor(slot) {
    return this.getTeamRecord(slot)?.primaryColor || (slot === TEAMS.BLUE ? "#55a9ff" : "#ff6b6b");
  }

  teamSecondaryColor(slot) {
    return this.getTeamRecord(slot)?.secondaryColor || (slot === TEAMS.BLUE ? "#bce0ff" : "#ffd0c9");
  }

  setTeamSelection(homeTeamId, awayTeamId) {
    if (!homeTeamId || !awayTeamId || homeTeamId === awayTeamId) return false;
    if (!this.teams.some((team) => team.id === homeTeamId) || !this.teams.some((team) => team.id === awayTeamId)) return false;
    this.homeTeamId = homeTeamId;
    this.awayTeamId = awayTeamId;
    this.resetMatch();
    return true;
  }

  resetSavedTeams() {
    this.teams = resetPersistentTeams();
    this.homeTeamId = "blue";
    this.awayTeamId = "red";
    this.resetMatch();
  }

  toggleLeaderboard() {
    this.leaderboardOpen = !this.leaderboardOpen;
    return this.leaderboardOpen;
  }

  leaderboard(scope, metric) {
    return buildLeaderboard(this, scope, metric);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    requestAnimationFrame((time) => this.frame(time));
  }

  frame(time) {
    if (!this.running) return;
    const dt = Math.min(0.05, Math.max(0, (time - this.lastFrame) / 1000));
    this.lastFrame = time;
    if (!this.paused) this.update(dt);
    this.renderer.render(this);
    requestAnimationFrame((nextTime) => this.frame(nextTime));
  }

  update(dt) {
    if (this.state === MATCH_STATES.FULL_TIME) return;

    if (this.state !== MATCH_STATES.IN_PLAY) {
      for (const player of this.players) {
        if (player.active) player.updateSprint(false, dt);
      }
    }

    if (this.state !== MATCH_STATES.IN_PLAY && this.state !== MATCH_STATES.PRE_MATCH && this.state !== MATCH_STATES.HALFTIME) {
      this.stoppageSeconds = (this.stoppageSeconds || 0) + dt;
    }

    if (this.state === MATCH_STATES.PRE_MATCH) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.beginRestart("kickoff", TEAMS.BLUE, { x: PITCH.centerX, y: PITCH.centerY }, { initial: true });
      return;
    }

    if (this.state === MATCH_STATES.HALFTIME) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.beginRestart("kickoff", TEAMS.RED, { x: PITCH.centerX, y: PITCH.centerY }, { secondHalf: true });
      }
      return;
    }

    if (this.state === MATCH_STATES.GOAL_SCORED) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        if (this.matchClock >= this.periodLimit()) {
          this.finishPeriod();
        } else {
          this.beginRestart("kickoff", this.lastScoringTeam === TEAMS.BLUE ? TEAMS.RED : TEAMS.BLUE, { x: PITCH.centerX, y: PITCH.centerY }, { afterGoal: true });
        }
      }
      return;
    }

    if (this.state === MATCH_STATES.STOPPAGE) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) this.finishPeriod();
      return;
    }

    if (this.state !== MATCH_STATES.IN_PLAY) {
      this.updateRestart(dt);
      return;
    }

    this.updateInPlay(dt);
  }

  updateRestart(dt) {
    if (!this.restart) return;
    this.stateTimer -= dt;
    const click = this.input.consumeShoot();
    if (click && this.restart.playerId === this.userPlayer?.id) {
      this.executeRestart(true);
      return;
    }
    if (this.stateTimer <= 0) this.executeRestart(false);
  }

  updateInPlay(dt) {
    this.matchClock += dt;
    if (this.matchClock >= this.periodLimit()) {
      this.periodEndPending = true;
    }

    const movement = this.input.movement();
    const user = this.userPlayer;
    if (user?.active) {
      user.updateSprint(this.input.sprintHeld() && (movement.x !== 0 || movement.y !== 0), dt);
      const userSpeed = user.currentSpeedLimit();
      const userAcceleration = user.acceleration * (user.isSprinting ? 1.16 : 1);
      user.vx = approach(user.vx, movement.x * userSpeed, userAcceleration * dt);
      user.vy = approach(user.vy, movement.y * userSpeed, userAcceleration * dt);
      const aimDirection = normalize(this.input.mouse.x - user.x, this.input.mouse.y - user.y, user.facing.x, user.facing.y);
      user.facing = aimDirection;
      user.kickCooldown = Math.max(0, user.kickCooldown - dt);
      user.contactCooldown = Math.max(0, user.contactCooldown - dt);
    }

    this.ai.update(this, dt);
    for (const player of this.players) {
      if (!player.active) {
        player.vx = 0;
        player.vy = 0;
        continue;
      }
      const oldX = player.x;
      const oldY = player.y;
      movePlayer(player, dt);
      player.addMatchStat("distanceCovered", Math.hypot(player.x - oldX, player.y - oldY));
    }

    this.resolvePossession();
    if (this.input.consumeShoot()) this.handleUserKick();

    const carrier = this.getPlayerById(this.ball.carrierId);
    if (carrier?.active) {
      this.ball.attachTo(carrier);
    } else {
      this.ball.clearCarrier();
      updateBallMotion(this.ball, dt);
    }

    this.resolvePossession();
    this.detectContacts();
    this.referee.update(dt);

    if (this.state === MATCH_STATES.IN_PLAY && this.periodEndPending) {
      this.state = MATCH_STATES.STOPPAGE;
      this.stateTimer = 1.7;
      this.referee.announce(this.half === 1 ? "Half-time whistle" : "Full-time whistle");
    }
  }

  resolvePossession() {
    if (this.state !== MATCH_STATES.IN_PLAY) return;
    const carrier = this.getPlayerById(this.ball.carrierId);
    if (carrier?.active) {
      this.ball.attachTo(carrier);
      return;
    }
    this.ball.clearCarrier();
    const ballSpeed = Math.hypot(this.ball.vx, this.ball.vy);
    const candidates = this.players
      .filter((player) => player.active
        && !(this.ball.pickupLockPlayerId === player.id && this.matchClock < this.ball.pickupLockUntil)
        && distance(player, this.ball) <= player.radius + this.ball.radius + 8)
      .sort((a, b) => distance(a, this.ball) - distance(b, this.ball));
    const candidate = candidates[0];
    if (!candidate) return;

    if (this.pendingOffside && candidate.team !== this.pendingOffside.team) {
      this.pendingOffside = null;
      this.referee.offsideSnapshot = null;
      this.referee.offsideLine = null;
    }

    if (ballSpeed > 360) {
      if (candidate.role === "GK" && this.tryGoalkeeperAction(candidate, ballSpeed)) return;
      const pending = this.ball.pendingPass;
      if (pending?.team === candidate.team) {
        const attributes = candidate.attributes || {};
        const controlSkill = (Number(attributes.ballControl || 50) + Number(attributes.composure || 50) + Number(attributes.awareness || 50)) / 300;
        const controlChance = clamp(0.18 + controlSkill * 0.62 - ballSpeed / 2200 - pressureFor(this, candidate) / 500, 0.05, 0.9);
        if (Math.random() < controlChance) {
          if (this.referee.checkReceiverOffside(candidate)) return;
          this.completePendingPass(candidate);
          this.ball.setCarrier(candidate, this.matchClock);
          candidate.addMatchStat("possessionTouches", 1);
          candidate.aiDecisionTimer = Math.min(candidate.aiDecisionTimer, 0.45);
          return;
        }
      }
      this.recordInterception(candidate);
      this.ball.vx *= -0.22;
      this.ball.vy *= -0.22;
      this.ball.markTouch(candidate, this.matchClock);
      return;
    }

    if (candidate.role === "GK" && isInPenaltyArea(this.ball, candidate.team)) {
      const keeperAction = this.tryGoalkeeperAction(candidate, ballSpeed);
      if (keeperAction) return;
    }
    if (this.referee.checkReceiverOffside(candidate)) return;
    this.completePendingPass(candidate);
    this.ball.setCarrier(candidate, this.matchClock);
    candidate.addMatchStat("possessionTouches", 1);
    candidate.aiDecisionTimer = Math.min(candidate.aiDecisionTimer, 0.45);
  }

  tryGoalkeeperAction(keeper, ballSpeed) {
    if (keeper.role !== "GK" || !isInPenaltyArea(this.ball, keeper.team)) return false;
    const kick = this.ball.lastKick;
    const untrackedFastBall = !kick && ballSpeed > 300;
    const isCross = Boolean(kick && ["corner_kick", "cross"].includes(kick.action));
    const isShotOrCross = untrackedFastBall || Boolean(kick && (kick.type === "shot" || isCross));
    const pressure = pressureFor(this, keeper);
    const attributes = keeper.attributes;
    if (isShotOrCross) {
      const distanceToGoal = distance(keeper, { x: keeper.team === TEAMS.BLUE ? 35 : PITCH.width - 35, y: PITCH.centerY });
      const positioning = clamp(attributes.keeperPositioning / 100, 0, 1);
      const reaction = (attributes.goalkeeping + attributes.reflexes + attributes.diving) / 300;
      const reachPenalty = clamp(distanceToGoal / 220, 0, 0.35);
      const saveChance = untrackedFastBall ? 1 : clamp(0.12 + reaction * 0.62 + positioning * 0.2 - ballSpeed / 2100 - reachPenalty - pressure / 700, 0.04, 0.9);
      if (Math.random() > saveChance) {
        if (kick?.type === "shot") this.recordShotOutcome(true);
        return false;
      }
      if (kick?.type === "shot") {
        keeper.addMatchStat("saves", 1);
        this.recordShotOutcome(true);
      }
      const catchChance = clamp(0.18 + attributes.handling / 170 - pressure / 300 - ballSpeed / 2600, 0.08, 0.78);
      const claimChance = isCross ? clamp(0.22 + attributes.handling / 190 + attributes.keeperPositioning / 260 - pressure / 320 - ballSpeed / 2400, 0.08, 0.84) : 0;
      if (isCross && Math.random() < claimChance) {
        this.ball.setCarrier(keeper, this.matchClock);
        keeper.lastAction = "claim_cross";
        keeper.keeperIntent = "claim_cross";
        keeper.setIntent("goalkeeper_defend");
        this.ball.pendingPass = null;
        return true;
      }
      if (Math.random() < catchChance) {
        this.ball.setCarrier(keeper, this.matchClock);
        keeper.lastAction = "catch_ball";
        keeper.keeperIntent = "catch_ball";
        keeper.setIntent("goalkeeper_defend");
        this.ball.pendingPass = null;
        return true;
      }
      const goalSide = keeper.team === TEAMS.BLUE ? 1 : -1;
      this.ball.carrierId = null;
      this.ball.vx = -this.ball.vx * 0.36 + goalSide * 38;
      this.ball.vy = this.ball.vy * 0.38 + (this.ball.y - keeper.y) * 1.2;
      this.ball.markTouch(keeper, this.matchClock);
      const divingSave = kick?.type === "shot" && Math.abs(this.ball.y - keeper.y) > 24;
      keeper.lastAction = divingSave ? "dive" : "parry_ball";
      keeper.keeperIntent = divingSave ? "dive" : "parry_ball";
      keeper.setIntent("goalkeeper_defend");
      this.ball.pendingPass = null;
      if (keeper.saveCooldown <= 0) {
        this.referee.announce(`Save — ${this.teamLabel(keeper.team)} goalkeeper`);
        keeper.saveCooldown = 1.2;
      }
      return true;
    }
    if (ballSpeed < 220 && this.ball.carrierId === null) {
      this.ball.setCarrier(keeper, this.matchClock);
      keeper.lastAction = "catch_ball";
      keeper.keeperIntent = "catch_ball";
      this.completePendingPass(keeper);
      return true;
    }
    return false;
  }

  completePendingPass(receiver) {
    const pending = this.ball.pendingPass;
    if (!pending) return;
    const passer = this.getPlayerById(pending.passerId);
    if (passer && receiver.team === pending.team && receiver.id !== passer.id) {
      passer.addMatchStat("passesCompleted", 1);
      if (pending.action === "corner_kick" || pending.action === "cross") passer.addMatchStat("crossesCompleted", 1);
      this.lastCompletedPass = {
        passerId: passer.id,
        receiverId: receiver.id,
        time: this.matchClock,
      };
    } else if (passer && receiver.team !== pending.team) {
      passer.addMatchStat("badPasses", 1);
      passer.addMatchStat("turnovers", 1);
      receiver.addMatchStat("interceptions", 1);
      this.lastCompletedPass = null;
    }
    this.ball.pendingPass = null;
  }

  recordInterception(player) {
    const pending = this.ball.pendingPass;
    if (pending && pending.team !== player.team) {
      const passer = this.getPlayerById(pending.passerId);
      passer?.addMatchStat("badPasses", 1);
      passer?.addMatchStat("turnovers", 1);
      player.addMatchStat("interceptions", 1);
      this.ball.pendingPass = null;
      this.lastCompletedPass = null;
    }
  }

  recordShotOutcome(onTarget) {
    const kick = this.ball.lastKick;
    if (!kick || kick.type !== "shot" || kick.recorded) return;
    const shooter = this.getPlayerById(kick.playerId);
    if (shooter) {
      if (onTarget) shooter.addMatchStat("shotsOnTarget", 1);
      else shooter.addMatchStat("missedShots", 1);
    }
    kick.recorded = true;
  }

  handleUserKick() {
    const player = this.userPlayer;
    if (!player?.active || player.kickCooldown > 0) return;
    const ballDistance = distance(player, this.ball);
    if (this.ball.carrierId !== player.id && ballDistance > player.radius + this.ball.radius + 14) return;
    const dx = this.input.mouse.x - player.x;
    const dy = this.input.mouse.y - player.y;
    const rawDistance = Math.hypot(dx, dy);
    const direction = normalize(dx, dy, player.facing.x, player.facing.y);
    const power = clamp(rawDistance / 260, 0.12, 1);
    this.kickBall(player, direction, power, "shot", {
      accuracyAction: "shot",
      accuracyContext: { distance: rawDistance, pressure: pressureFor(this, player), speed: Math.hypot(player.vx, player.vy) },
    });
  }

  aiKick(player) {
    return this.ai.executeCarrierAction(this, player);
  }

  bestPassTarget(player) {
    return this.ai.bestPassTarget(this, player)?.player || null;
  }

  kickBall(player, direction, power, kind = "pass", { fromRestart = false, accuracyAction = null, accuracyContext = {} } = {}) {
    if (!player?.active || player.kickCooldown > 0) return false;
    const ballDistance = distance(player, this.ball);
    if (!fromRestart && this.ball.carrierId !== player.id && ballDistance > player.radius + this.ball.radius + 15) return false;
    const intendedDirection = normalize(direction.x, direction.y, player.team === TEAMS.BLUE ? 1 : -1, 0);
    const action = accuracyAction || (kind === "shot" ? "shot" : "pass");
    const context = {
      distance: accuracyContext.distance ?? ballDistance,
      pressure: accuracyContext.pressure ?? pressureFor(this, player),
      speed: accuracyContext.speed ?? Math.hypot(player.vx, player.vy),
      badDecision: Boolean(accuracyContext.badDecision),
    };
    const errorDegrees = calculateAccuracyError(player, action, context);
    const dir = applyAccuracyError(intendedDirection, errorDegrees);
    const shotPowerModifier = kind === "shot" ? 0.72 + Number(player.attributes.shotPower || 50) / 100 * 0.42 : 1;
    const adjustedPower = clamp(power * shotPowerModifier, 0.1, 1.15);
    const speedPower = kind === "shot" ? clamp(adjustedPower, 0.1, 1.25) : clamp(adjustedPower, 0.1, 1);
    const speed = (kind === "shot" ? 330 : 255) + speedPower * (kind === "shot" ? 650 : 390);
    this.ball.carrierId = null;
    this.ball.x = player.x + dir.x * (player.radius + this.ball.radius + 4);
    this.ball.y = player.y + dir.y * (player.radius + this.ball.radius + 4);
    this.ball.vx = dir.x * speed;
    this.ball.vy = dir.y * speed;
    this.ball.markTouch(player, this.matchClock);
    this.ball.previousKick = this.ball.lastKick;
    this.ball.lastKick = {
      playerId: player.id,
      team: player.team,
      type: kind,
      action,
      intendedDirection,
      actualDirection: dir,
      errorDegrees,
      distance: context.distance,
      recorded: false,
    };
    this.ball.pendingPass = kind === "pass" ? { passerId: player.id, team: player.team, action } : null;
    player.lastAccuracyError = errorDegrees;
    player.lastActionContext = context;
    if (kind === "shot") player.addMatchStat("shots", 1);
    if (kind === "pass") player.addMatchStat("passesAttempted", 1);
    if (action === "cross" || action === "corner_kick") player.addMatchStat("crossesAttempted", 1);
    if (kind === "shot" && this.lastCompletedPass && this.lastCompletedPass.receiverId === player.id && this.matchClock - this.lastCompletedPass.time < 4) {
      const keyPasser = this.getPlayerById(this.lastCompletedPass.passerId);
      keyPasser?.addMatchStat("keyPasses", 1);
      this.lastCompletedPass = null;
    }
    this.ball.pickupLockPlayerId = player.id;
    this.ball.pickupLockUntil = this.matchClock + (kind === "shot" ? 0.34 : 0.26);
    // An indirect restart may not score until another player touches the ball;
    // every ordinary kick is that second touch and restores normal scoring.
    if (!fromRestart) this.ball.directGoalAllowed = true;
    player.facing = dir;
    player.kickCooldown = 0.26;
    if (kind === "pass" && !fromRestart && !["corner_kick", "throw_in"].includes(action)) this.referee.registerPass(player, { x: player.x, y: player.y });
    if (fromRestart) {
      this.ball.restartType = null;
      this.ball.restartTeam = null;
      this.pendingOffside = null;
    }
    return true;
  }

  beginRestart(type, team, point, options = {}) {
    const normalizedType = type === "indirect_free_kick" ? "indirect_free_kick" : type;
    const state = stateForRestart(normalizedType);
    const placed = normalizedType === "penalty_kick"
      ? penaltySpotFor(team === TEAMS.BLUE ? TEAMS.RED : TEAMS.BLUE)
      : restartPoint(normalizedType, point);
    const player = this.chooseRestartPlayer(team, normalizedType, placed);
    const lastTouch = {
      playerId: this.ball.lastTouchPlayerId,
      team: this.ball.lastTouchTeam,
    };
    const exitPoint = options.ballExitPoint ? { ...options.ballExitPoint } : { ...point };
    this.state = state;
    this.stateTimer = options.initial || options.secondHalf ? MATCH.restartDelay + 0.55 : MATCH.restartDelay;
    this.restart = {
      type: normalizedType,
      team,
      point: placed,
      playerId: player?.id || null,
      restartType: normalizedType,
      teamTakingRestart: team,
      playerTakingRestart: player?.id || null,
      restartPosition: { ...placed },
      ballExitPoint: exitPoint,
      canScoreDirectly: options.canScoreDirectly ?? !["throw_in", "indirect_free_kick"].includes(normalizedType),
      reason: options.reason || "restart",
      requiredDistance: options.requiredDistance || 35,
      strategy: options.strategy || null,
    };
    this.ball.reset(placed.x, placed.y);
    this.ball.exitPoint = exitPoint;
    this.ball.restartType = normalizedType;
    this.ball.restartTeam = team;
    this.ball.directGoalAllowed = this.restart.canScoreDirectly;
    this.pendingOffside = null;
    this.referee.advantage = null;
    this.referee.offsideSnapshot = null;
    this.referee.offsideLine = null;
    this.referee.lastRestart = {
      restartType: normalizedType,
      teamTakingRestart: team,
      playerTakingRestart: player?.id || null,
      restartPosition: { ...placed },
      ballExitPoint: exitPoint,
      lastTouchPlayer: lastTouch.playerId,
      lastTouchTeam: lastTouch.team,
    };
    this.restartTarget = null;
    for (const restartPlayer of this.players) {
      restartPlayer.isSprinting = false;
      restartPlayer.sprintBurstTimer = 0;
      restartPlayer.vx = 0;
      restartPlayer.vy = 0;
    }
    if (player) {
      this.positionRestartPlayer(player, placed, normalizedType);
      if (normalizedType === "corner_kick") this.setupCornerRestart(this.restart, player);
      else if (normalizedType === "throw_in") this.setupThrowInRestart(this.restart, player);
      else this.organizeRestartOpponents(team, placed, this.restart.requiredDistance);
    }
  }

  chooseRestartPlayer(team, type, point) {
    const eligible = this.players.filter((player) => player.active && player.team === team);
    if (!eligible.length) return null;
    if (type === "kickoff") return eligible.find((player) => player.number === 9) || eligible[0];
    if (type === "penalty_kick") return eligible.find((player) => player.number === 9) || eligible[0];
    if (type === "corner_kick") {
      return eligible
        .filter((player) => player.role !== "GK")
        .sort((a, b) => distance(a, point) - distance(b, point))[0] || eligible[0];
    }
    if (type === "throw_in") {
      return eligible
        .filter((player) => player.role !== "GK")
        .sort((a, b) => distance(a, point) - distance(b, point))[0] || eligible[0];
    }
    return eligible.sort((a, b) => distance(a, point) - distance(b, point))[0];
  }

  positionRestartPlayer(player, point, type) {
    if (type === "throw_in") {
      const inwardY = point.y < PITCH.centerY ? 1 : -1;
      this.placeRestartPlayer(player, {
        x: clamp(point.x, 25, PITCH.width - 25),
        y: point.y < PITCH.centerY ? 15 : PITCH.height - 15,
      }, { x: 0, y: inwardY });
    } else if (type === "corner_kick") {
      const inwardX = player.team === TEAMS.BLUE ? -1 : 1;
      const inwardY = point.y < PITCH.centerY ? 1 : -1;
      this.placeRestartPlayer(player, {
        x: clamp(point.x + inwardX * 10, player.radius, PITCH.width - player.radius),
        y: clamp(point.y + inwardY * 10, player.radius, PITCH.height - player.radius),
      }, { x: inwardX, y: inwardY });
    } else {
      this.placeRestartPlayer(player, {
        x: clamp(point.x + (player.team === TEAMS.BLUE ? -10 : 10), player.radius, PITCH.width - player.radius),
        y: clamp(point.y, player.radius, PITCH.height - player.radius),
      }, normalize(PITCH.centerX - point.x, PITCH.centerY - point.y, player.team === TEAMS.BLUE ? 1 : -1, 0));
    }
  }

  placeRestartPlayer(player, point, facing) {
    player.x = point.x;
    player.y = point.y;
    player.vx = 0;
    player.vy = 0;
    player.kickCooldown = 0;
    player.aiDecisionTimer = 0.45;
    player.isSprinting = false;
    player.sprintBurstTimer = 0;
    player.sprintCooldown = 0;
    player.targetPosition = { ...point };
    player.targetFacing = normalize(facing.x, facing.y, player.team === TEAMS.BLUE ? 1 : -1, 0);
    player.facing = { ...player.targetFacing };
  }

  setupCornerRestart(restart, taker) {
    const attackingTeam = restart.team;
    const defendingTeam = otherTeam(attackingTeam);
    const direction = attackingTeam === TEAMS.BLUE ? 1 : -1;
    const goalX = attackingTeam === TEAMS.BLUE ? PITCH.width : 0;
    const boxX = goalX - direction * 118;
    const ySpots = [
      PITCH.centerY,
      GOAL_TOP + 30,
      GOAL_BOTTOM - 30,
      PITCH.centerY - 62,
      PITCH.centerY + 62,
      PITCH.centerY - 110,
    ];
    const attackers = this.players
      .filter((player) => player.active && player.team === attackingTeam && player.id !== taker.id && player.role !== "GK")
      .sort((a, b) => {
        const order = { ST: 0, AM: 1, WM: 2, CM: 3, FB: 4, CB: 5 };
        return (order[a.role] ?? 8) - (order[b.role] ?? 8);
      });
    const setupAttackers = [];
    for (let index = 0; index < Math.min(attackers.length, ySpots.length); index += 1) {
      const player = attackers[index];
      const point = { x: boxX + (index % 2) * direction * 42, y: ySpots[index] };
      this.placeRestartPlayer(player, point, { x: direction, y: (PITCH.centerY - point.y) * 0.01 });
      player.setIntent(index === 0 ? "make_forward_run" : "receive_pass");
      setupAttackers.push(player);
    }

    const defenders = this.players
      .filter((player) => player.active && player.team === defendingTeam && player.role !== "GK")
      .sort((a, b) => distance(a, setupAttackers[0] || restart.point) - distance(b, setupAttackers[0] || restart.point));
    for (let index = 0; index < Math.min(defenders.length, setupAttackers.length); index += 1) {
      const attacker = setupAttackers[index];
      const defender = defenders[index];
      const goalSide = normalize((defendingTeam === TEAMS.BLUE ? 0 : PITCH.width) - attacker.x, PITCH.centerY - attacker.y, -direction, 0);
      this.placeRestartPlayer(defender, {
        x: clamp(attacker.x + goalSide.x * 22, defender.radius, PITCH.width - defender.radius),
        y: clamp(attacker.y + goalSide.y * 22, defender.radius, PITCH.height - defender.radius),
      }, { x: attacker.x - defender.x, y: attacker.y - defender.y });
      defender.markingTarget = attacker;
      defender.setIntent("mark_opponent");
    }

    const goalkeeper = this.players.find((player) => player.active && player.team === defendingTeam && player.role === "GK");
    if (goalkeeper) {
      const ownGoalX = defendingTeam === TEAMS.BLUE ? 30 : PITCH.width - 30;
      this.placeRestartPlayer(goalkeeper, { x: ownGoalX, y: clamp(restart.point.y, GOAL_TOP + 18, GOAL_BOTTOM - 18) }, { x: direction, y: 0 });
      goalkeeper.setIntent("goalkeeper_defend");
    }

    restart.strategy = Math.random() < 0.22 ? "short" : Math.random() < 0.28 ? "back_pass" : "cross_into_box";
    restart.targetPosition = {
      x: boxX,
      y: PITCH.centerY + (Math.random() - 0.5) * 100,
    };
    this.restartTarget = { ...restart.targetPosition };
    taker.setIntent("take_restart");
  }

  setupThrowInRestart(restart, thrower) {
    const direction = thrower.team === TEAMS.BLUE ? 1 : -1;
    const inwardY = restart.point.y < PITCH.centerY ? 1 : -1;
    const teammates = this.players
      .filter((player) => player.active && player.team === thrower.team && player.id !== thrower.id && player.role !== "GK")
      .sort((a, b) => distance(a, restart.point) - distance(b, restart.point));
    const options = [
      { x: thrower.x + direction * 36, y: thrower.y + inwardY * 50 },
      { x: thrower.x - direction * 42, y: thrower.y + inwardY * 72 },
      { x: thrower.x + direction * 105, y: thrower.y + inwardY * 58 },
    ];
    const setupTeammates = [];
    for (let index = 0; index < Math.min(teammates.length, options.length); index += 1) {
      const player = teammates[index];
      const point = {
        x: clamp(options[index].x, player.radius + 8, PITCH.width - player.radius - 8),
        y: clamp(options[index].y, 25, PITCH.height - 25),
      };
      this.placeRestartPlayer(player, point, { x: thrower.x - player.x, y: thrower.y - player.y });
      player.supportTarget = thrower;
      player.setIntent("receive_pass");
      setupTeammates.push(player);
    }
    const opponents = this.players
      .filter((player) => player.active && player.team !== thrower.team && player.role !== "GK")
      .sort((a, b) => distance(a, thrower) - distance(b, thrower));
    for (let index = 0; index < Math.min(opponents.length, setupTeammates.length); index += 1) {
      const receiver = setupTeammates[index];
      const marker = opponents[index];
      this.placeRestartPlayer(marker, {
        x: clamp(receiver.x - direction * 18, marker.radius, PITCH.width - marker.radius),
        y: clamp(receiver.y - inwardY * 18, marker.radius, PITCH.height - marker.radius),
      }, { x: receiver.x - marker.x, y: receiver.y - marker.y });
      marker.markingTarget = receiver;
      marker.setIntent("mark_opponent");
    }
    const strategyRoll = Math.random();
    restart.strategy = strategyRoll < 0.25 ? "down_the_line" : strategyRoll < 0.48 ? "back_pass" : "inward_midfielder";
    const chosenTarget = restart.strategy === "down_the_line"
      ? (setupTeammates[2] || setupTeammates[0])
      : restart.strategy === "back_pass"
        ? (setupTeammates[1] || setupTeammates[0])
        : setupTeammates[0];
    restart.targetPosition = chosenTarget ? { x: chosenTarget.x, y: chosenTarget.y } : {
      x: thrower.x + direction * 100,
      y: thrower.y + inwardY * 60,
    };
    this.restartTarget = { ...restart.targetPosition };
    thrower.setIntent("take_restart");
  }

  organizeRestartOpponents(team, point, requiredDistance) {
    for (const player of this.players) {
      if (!player.active || player.team === team) continue;
      const gap = distance(player, point);
      if (gap >= requiredDistance) continue;
      const direction = normalize(player.x - point.x, player.y - point.y, player.team === TEAMS.BLUE ? 1 : -1, 0);
      player.x = clamp(point.x + direction.x * requiredDistance, player.radius, PITCH.width - player.radius);
      player.y = clamp(point.y + direction.y * requiredDistance, player.radius, PITCH.height - player.radius);
    }
  }

  executeRestart(userInitiated) {
    if (!this.restart) return;
    const restart = this.restart;
    const player = this.getPlayerById(restart.playerId) || this.chooseRestartPlayer(restart.team, restart.type, restart.point);
    if (!player) {
      this.state = MATCH_STATES.IN_PLAY;
      this.restart = null;
      this.restartTarget = null;
      return;
    }

    let target;
    let kind = "pass";
    let power = 0.42;
    if (userInitiated && player.controlled) {
      target = this.input.mouse;
      kind = ["corner_kick", "throw_in"].includes(restart.type)
        ? "pass"
        : restart.type === "penalty_kick" || distance(target, player) > 160 ? "shot" : "pass";
      power = clamp(distance(target, player) / 260, 0.25, 1);
    } else if (restart.type === "penalty_kick") {
      target = { x: player.team === TEAMS.BLUE ? PITCH.width + 30 : -30, y: PITCH.centerY + (Math.random() - 0.5) * 80 };
      kind = "shot";
      power = 0.84;
    } else if (restart.type === "corner_kick") {
      if (restart.strategy === "cross_into_box") {
        target = restart.targetPosition || this.restartTarget || { x: PITCH.centerX, y: PITCH.centerY };
        power = 0.58;
      } else {
        const receiver = this.bestRestartTarget(player, restart.targetPosition);
        target = receiver ? { x: receiver.x, y: receiver.y } : (restart.targetPosition || this.restartTarget);
        power = restart.strategy === "back_pass" ? 0.34 : 0.42;
      }
    } else if (restart.type === "goal_kick") {
      target = { x: player.team === TEAMS.BLUE ? PITCH.width * 0.42 : PITCH.width * 0.58, y: PITCH.centerY + (Math.random() - 0.5) * 190 };
      power = 0.68;
    } else if (restart.type === "throw_in") {
      const receiver = this.bestRestartTarget(player, restart.targetPosition);
      target = restart.targetPosition || (receiver ? { x: receiver.x, y: receiver.y } : {
        x: player.x + (player.team === TEAMS.BLUE ? 120 : -120),
        y: player.y < PITCH.centerY ? player.y + 70 : player.y - 70,
      });
      power = 0.44;
    } else if (restart.type === "kickoff") {
      target = { x: player.team === TEAMS.BLUE ? player.x + 130 : player.x - 130, y: PITCH.centerY + (Math.random() - 0.5) * 100 };
      power = 0.35;
    } else {
      target = this.bestPassTarget(player) || { x: player.team === TEAMS.BLUE ? PITCH.width * 0.68 : PITCH.width * 0.32, y: PITCH.centerY };
      power = 0.4;
    }

    const direction = normalize(target.x - player.x, target.y - player.y, player.team === TEAMS.BLUE ? 1 : -1, 0);
    this.state = MATCH_STATES.IN_PLAY;
    this.restart = null;
    this.restartTarget = null;
    const accuracyAction = restart.type === "corner_kick"
      ? "corner_kick"
      : restart.type === "throw_in" ? "throw_in" : kind === "shot" ? "shot" : "pass";
    this.kickBall(player, direction, power, kind, {
      fromRestart: true,
      accuracyAction,
      accuracyContext: { distance: distance(player, target), pressure: pressureFor(this, player), speed: Math.hypot(player.vx, player.vy) },
    });
  }

  bestRestartTarget(player, point = this.restartTarget || { x: PITCH.centerX, y: PITCH.centerY }) {
    return this.players
      .filter((candidate) => candidate.active && candidate.team === player.team && candidate.id !== player.id && candidate.role !== "GK")
      .sort((a, b) => distance(a, point) - distance(b, point))[0] || null;
  }

  handleGoal(scoringTeam) {
    const kick = this.ball.lastKick;
    this.recordShotOutcome(true);
    this.score[scoringTeam] += 1;
    this.lastScoringTeam = scoringTeam;
    const scorer = this.getPlayerById(kick?.playerId || this.ball.lastTouchPlayerId);
    scorer?.addMatchStat("goals", 1);
    const assistKick = kick?.type === "shot" ? this.ball.previousKick : kick?.type === "pass" ? this.ball.previousKick : null;
    const assister = assistKick && assistKick.type === "pass" ? this.getPlayerById(assistKick.playerId) : null;
    if (assister && assister.id !== scorer?.id && assister.team === scoringTeam) {
      assister.addMatchStat("assists", 1);
    }
    for (const player of this.players) {
      if (player.team !== scoringTeam && player.role === "GK") player.addMatchStat("goalsConceded", 1);
    }
    this.state = MATCH_STATES.GOAL_SCORED;
    this.stateTimer = MATCH.goalPauseDuration;
    this.restart = null;
    this.restartTarget = null;
    this.ball.reset(PITCH.centerX, PITCH.centerY);
    this.lastCompletedPass = null;
    this.pendingOffside = null;
    this.referee.advantage = null;
    this.referee.offsideSnapshot = null;
    this.referee.offsideLine = null;
    for (const player of this.players) {
      player.vx = 0;
      player.vy = 0;
      player.isSprinting = false;
      player.sprintBurstTimer = 0;
    }
  }

  calculatePlayerRating(player) {
    const stats = player.matchStats;
    let rating = 6
      + stats.goals * 0.8
      + stats.assists * 0.4
      + stats.shotsOnTarget * 0.15
      + stats.passesCompleted * 0.025
      + stats.keyPasses * 0.1
      + stats.tacklesWon * 0.12
      + stats.interceptions * 0.1
      + stats.saves * 0.25
      + stats.crossesCompleted * 0.12
      - stats.missedShots * 0.04
      - stats.badPasses * 0.025
      - stats.foulsCommitted * 0.08
      - stats.yellowCards * 0.2
      - stats.redCards * 0.8
      - stats.goalsConceded * 0.2;
    return clamp(rating, 0, 10);
  }

  finalizeMatchStats() {
    if (this.matchFinalized) return;
    const cleanSheet = this.score.red === 0;
    const awayCleanSheet = this.score.blue === 0;
    for (const player of this.players) {
      const isCleanSheetRole = ["GK", "CB", "FB"].includes(player.role);
      player.matchStats.cleanSheet = isCleanSheetRole && (player.team === TEAMS.BLUE ? cleanSheet : awayCleanSheet);
      player.matchStats.rating = this.calculatePlayerRating(player);
      if (player.record) {
        addCareerFromMatch(player.record);
        player.careerStats = player.record.careerStats;
      }
    }
    const home = this.getTeamRecord(TEAMS.BLUE);
    const away = this.getTeamRecord(TEAMS.RED);
    for (const [team, scored, conceded] of [[home, this.score.blue, this.score.red], [away, this.score.red, this.score.blue]]) {
      team.teamStats.matches += 1;
      team.teamStats.goalsFor += scored;
      team.teamStats.goalsAgainst += conceded;
      if (scored > conceded) team.teamStats.wins += 1;
      else if (scored === conceded) team.teamStats.draws += 1;
      else team.teamStats.losses += 1;
    }
    saveTeams(this.teams);
    this.matchFinalized = true;
  }

  detectContacts() {
    if (this.state !== MATCH_STATES.IN_PLAY) return;
    const blue = this.players.filter((player) => player.active && player.team === TEAMS.BLUE);
    const red = this.players.filter((player) => player.active && player.team === TEAMS.RED);
    for (const first of blue) {
      for (const second of red) {
        const gap = distance(first, second);
        if (gap > first.radius + second.radius + 2) continue;
        const pairKey = `${first.id}:${second.id}`;
        const cooldown = this.contactPairs.get(pairKey) || 0;
        if (cooldown > 0) continue;
        const relativeSpeed = Math.hypot(first.vx - second.vx, first.vy - second.vy);
        const ballInvolved = this.ball.carrierId === first.id || this.ball.carrierId === second.id || distance(this.ball, first) < 24 || distance(this.ball, second) < 24;
        if (relativeSpeed < 145 || !ballInvolved) continue;
        const carrier = this.getPlayerById(this.ball.carrierId);
        const offender = carrier?.id === first.id ? second : carrier?.id === second.id ? first : (Math.hypot(first.vx, first.vy) > Math.hypot(second.vx, second.vy) ? first : second);
        const victim = offender.id === first.id ? second : first;
        const isTackleAttempt = Boolean(carrier && offender.team !== carrier.team);
        if (isTackleAttempt) offender.addMatchStat("tacklesAttempted", 1);
        this.contactPairs.set(pairKey, 3.5);
        this.referee.handleContact({
          offender,
          victim,
          strength: relativeSpeed + (carrier ? 80 : 0) + (Number(offender.attributes?.strength || 50) - Number(victim.attributes?.strength || 50)) * 0.35,
          position: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
        });
        if (isTackleAttempt && this.state === MATCH_STATES.IN_PLAY) {
          const tackleQuality = (Number(offender.attributes.tackling || 50) * 0.55
            + Number(offender.attributes.awareness || 50) * 0.2
            + Number(offender.attributes.strength || 50) * 0.15
            + Number(offender.attributes.agility || 50) * 0.1) / 100;
          if (Math.random() < 0.25 + tackleQuality * 0.45) offender.addMatchStat("tacklesWon", 1);
        }
        if (this.state !== MATCH_STATES.IN_PLAY) return;
      }
    }
    for (const [key, value] of this.contactPairs) {
      const next = value - 1 / 60;
      if (next <= 0) this.contactPairs.delete(key);
      else this.contactPairs.set(key, next);
    }
  }

  closestPlayerToBall(team) {
    return this.players
      .filter((player) => player.active && player.team === team)
      .sort((a, b) => distance(a, this.ball) - distance(b, this.ball))[0] || null;
  }

  getPossessionTeam() {
    const carrier = this.getPlayerById(this.ball.carrierId);
    if (carrier?.active) return carrier.team;
    const speed = Math.hypot(this.ball.vx, this.ball.vy);
    const recentTouch = this.ball.lastTouchTeam && this.matchClock - this.ball.lastTouchAt < 1.6;
    if (recentTouch && speed < 175) return this.ball.lastTouchTeam;
    return null;
  }

  getPlayerById(id) {
    return id ? this.players.find((player) => player.id === id) || null : null;
  }

  discipline(team) {
    return this.players.filter((player) => player.team === team).reduce((summary, player) => ({
      yellow: summary.yellow + player.yellowCards,
      red: summary.red + (player.redCard ? 1 : 0),
      fouls: summary.fouls + player.foulsCommitted,
    }), { yellow: 0, red: 0, fouls: 0 });
  }

  periodLimit() {
    return this.half * MATCH.halfDuration;
  }

  finishPeriod() {
    if (this.half === 1) {
      this.half = 2;
      this.state = MATCH_STATES.HALFTIME;
      this.stateTimer = MATCH.halftimeDuration;
      this.restart = null;
      this.restartTarget = null;
      this.ball.reset();
      this.lastCompletedPass = null;
      for (const player of this.players) player.resetPosition();
      this.referee.announce("Half-time whistle");
    } else {
      this.finalizeMatchStats();
      this.state = MATCH_STATES.FULL_TIME;
      this.restart = null;
      this.restartTarget = null;
      this.ball.clearCarrier();
      this.referee.announce("Full-time whistle");
    }
    this.periodEndPending = false;
  }

  togglePause() {
    this.paused = !this.paused;
    this.ui.pauseButton.textContent = this.paused ? "Resume" : "Pause";
  }

  formatClock(value = this.matchClock) {
    const totalSeconds = Math.max(0, Math.floor(value));
    const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
    const seconds = (totalSeconds % 60).toString().padStart(2, "0");
    return `${minutes}:${seconds}`;
  }

  periodLabel() {
    if (this.state === MATCH_STATES.FULL_TIME) return "FULL TIME";
    if (this.state === MATCH_STATES.HALFTIME) return "HALFTIME";
    if (this.state === MATCH_STATES.PRE_MATCH) return "PRE-MATCH";
    const halfLabel = this.half === 1 ? "1ST HALF" : "2ND HALF";
    const added = this.addedTime();
    return added > 0 ? `${halfLabel} +${added}` : halfLabel;
  }

  addedTime() {
    return Math.min(9, Math.floor((this.stoppageSeconds || 0) / 5));
  }

  statusText() {
    if (this.paused) return "Match paused";
    if (this.state === MATCH_STATES.IN_PLAY) return "Live play";
    if (this.state === MATCH_STATES.FULL_TIME) return "Full time";
    if (this.restart) return `${this.teamLabel(this.restart.team)} restart — ${this.restart.type.replaceAll("_", " ")}`;
    return this.referee.lastCall;
  }
}
