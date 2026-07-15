import { MATCH_STATES, TEAMS, otherTeam, teamLabel } from "./constants.js";
import { clamp, distance, goalMouthContains, isInPenaltyArea, penaltySpotFor, PITCH } from "./physics.js";
import { captureOffsideSnapshot, isPromisingAttack } from "./rules.js";

const STATE_FOR_RESTART = {
  kickoff: MATCH_STATES.KICKOFF,
  throw_in: MATCH_STATES.THROW_IN,
  goal_kick: MATCH_STATES.GOAL_KICK,
  corner_kick: MATCH_STATES.CORNER_KICK,
  free_kick: MATCH_STATES.FREE_KICK,
  indirect_free_kick: MATCH_STATES.FREE_KICK,
  penalty_kick: MATCH_STATES.PENALTY_KICK,
};

export class Referee {
  constructor(game) {
    this.game = game;
    this.reset();
  }

  reset() {
    this.lastCall = `Match ready — kickoff ${this.game.teamLabel?.(TEAMS.BLUE) || "Blue"}`;
    this.lastCallAt = 0;
    this.lastRestart = null;
    this.events = [];
    this.advantage = null;
    this.offsideLine = null;
    this.offsideSnapshot = null;
    this.periodCalls = [];
  }

  announce(message, { log = true } = {}) {
    this.lastCall = message;
    this.lastCallAt = this.game.matchClock;
    if (log) {
      this.events.unshift({ time: this.game.matchClock, message });
      this.events = this.events.slice(0, 7);
    }
  }

  displayTeam(team) {
    return this.game.teamLabel?.(team) || teamLabel(team);
  }

  registerPass(passer, position) {
    this.offsideSnapshot = captureOffsideSnapshot(passer, position, this.game.players);
    this.offsideLine = this.offsideSnapshot.offsideLine;
    this.game.pendingOffside = this.offsideSnapshot;
  }

  checkReceiverOffside(player) {
    const snapshot = this.game.pendingOffside;
    if (!snapshot || snapshot.team !== player.team) return false;
    const candidate = snapshot.candidates.find((item) => item.playerId === player.id);
    if (!candidate) return false;

    this.announce(`Offside — Indirect free kick ${this.displayTeam(otherTeam(player.team))}`);
    this.game.beginRestart("indirect_free_kick", otherTeam(player.team), { x: player.x, y: player.y }, {
      canScoreDirectly: false,
      reason: "offside",
    });
    this.game.pendingOffside = null;
    return true;
  }

  handleContact({ offender, victim, strength, position }) {
    if (this.game.state !== MATCH_STATES.IN_PLAY || !offender.active || !victim.active) return;

    offender.foulsCommitted += 1;
    offender.addMatchStat?.("foulsCommitted", 1);
    victim.addMatchStat?.("foulsWon", 1);
    const severe = strength >= 335;
    const repeated = offender.foulsCommitted >= 3;
    const card = this.issueCard(offender, severe || repeated ? "red" : strength >= 205 ? "yellow" : null);
    const defendingArea = isInPenaltyArea(position, offender.team);
    const restartType = defendingArea ? "penalty_kick" : "free_kick";
    const foulMessage = `Foul by ${this.displayTeam(offender.team)} ${offender.number}`;

    if (isPromisingAttack(this.game, victim.team) && !severe) {
      this.advantage = {
        team: victim.team,
        offenderId: offender.id,
        victimId: victim.id,
        position: { ...position },
        remaining: 2.5,
        materialized: false,
        restartType,
      };
      this.announce(`Advantage ${this.displayTeam(victim.team)}`);
      return;
    }

    const suffix = card ? ` — ${card}` : "";
    this.announce(`${foulMessage}${suffix} — ${defendingArea ? "Penalty" : "Free kick"} ${this.displayTeam(victim.team)}`);
    this.game.beginRestart(restartType, victim.team, defendingArea ? penaltySpotFor(offender.team) : position, {
      canScoreDirectly: restartType !== "penalty_kick",
      reason: "foul",
    });
  }

  issueCard(player, requestedCard) {
    if (!requestedCard) return null;
    if (requestedCard === "red") {
      player.redCard = true;
      player.addMatchStat?.("redCards", 1);
      this.announce(`Red card — ${this.displayTeam(player.team)} ${player.number}`, { log: true });
      if (this.game.ball.carrierId === player.id) this.game.ball.clearCarrier();
      return "Red card";
    }

    player.yellowCards += 1;
    player.addMatchStat?.("yellowCards", 1);
    if (player.yellowCards >= 2) {
      player.redCard = true;
      player.addMatchStat?.("redCards", 1);
      this.announce(`Second yellow / red — ${this.displayTeam(player.team)} ${player.number}`, { log: true });
      if (this.game.ball.carrierId === player.id) this.game.ball.clearCarrier();
      return "Second yellow / red";
    }
    return "Yellow card";
  }

  update(dt) {
    if (this.advantage) {
      this.advantage.remaining -= dt;
      const carrier = this.game.getPlayerById(this.game.ball.carrierId);
      if (carrier?.team === this.advantage.team && isPromisingAttack(this.game, this.advantage.team)) {
        this.advantage.materialized = true;
        if (this.advantage.remaining < 1) {
          this.announce(`Advantage played — ${this.displayTeam(this.advantage.team)}`, { log: false });
          this.advantage = null;
        }
      } else if (!carrier || carrier.team !== this.advantage.team || this.advantage.remaining <= 0) {
        const pending = this.advantage;
        this.advantage = null;
        this.announce(`Foul recalled — Free kick ${this.displayTeam(pending.team)}`);
        this.game.beginRestart(pending.restartType, pending.team, pending.position, {
          canScoreDirectly: pending.restartType !== "penalty_kick",
          reason: "advantage expired",
        });
        return;
      }
    }

    if (this.game.state !== MATCH_STATES.IN_PLAY) return;
    const ball = this.game.ball;

    const goalLineOutside = ball.x < 0 || ball.x > PITCH.width;
    const touchlineOutside = ball.y < 0 || ball.y > PITCH.height;
    const goalLineFirst = goalLineOutside && (!touchlineOutside || goalLineCrossedFirst(ball));

    if (goalLineFirst && goalMouthContains(ball.y)) {
      const scoringTeam = ball.x > PITCH.width ? TEAMS.BLUE : TEAMS.RED;
      if (ball.directGoalAllowed) {
        this.announce(`Goal ${this.displayTeam(scoringTeam)}`);
        this.game.handleGoal(scoringTeam);
      } else {
        this.announce(`Indirect kick cannot score directly — Goal kick ${this.displayTeam(otherTeam(scoringTeam))}`);
        this.game.beginRestart("goal_kick", otherTeam(scoringTeam), { x: ball.x, y: ball.y }, {
          reason: "indirect goal",
          ballExitPoint: { x: ball.x, y: ball.y },
        });
      }
      return;
    }

    if (touchlineOutside && !goalLineFirst) {
      this.game.recordShotOutcome(false);
      const restartTeam = otherTeam(ball.lastTouchTeam || TEAMS.BLUE);
      const y = ball.y < 0 ? PITCH.touchlineInset : PITCH.height - PITCH.touchlineInset;
      this.announce(`Throw-in to ${this.displayTeam(restartTeam)}`);
      this.game.beginRestart("throw_in", restartTeam, { x: clamp(ball.x, 18, PITCH.width - 18), y }, {
        reason: "touchline",
        requiredDistance: 45,
        ballExitPoint: { x: ball.x, y: ball.y },
      });
      return;
    }

    if (goalLineFirst) {
      this.game.recordShotOutcome(false);
      const defendingTeam = ball.x < 0 ? TEAMS.BLUE : TEAMS.RED;
      const restartTeam = ball.lastTouchTeam === defendingTeam ? otherTeam(defendingTeam) : defendingTeam;
      const type = restartTeam === defendingTeam ? "goal_kick" : "corner_kick";
      const restartPoint = type === "corner_kick"
        ? { x: ball.x, y: ball.y }
        : { x: ball.x, y: clamp(ball.y, 220, 480) };
      this.announce(`${type === "corner_kick" ? "Corner kick to" : "Goal kick to"} ${this.displayTeam(restartTeam)}`);
      this.game.beginRestart(type, restartTeam, restartPoint, {
        reason: "goal line",
        ballExitPoint: { x: ball.x, y: ball.y },
      });
    }
  }
}

export function stateForRestart(type) {
  return STATE_FOR_RESTART[type] || MATCH_STATES.FREE_KICK;
}

function crossingFraction(previous, current, boundary) {
  const delta = current - previous;
  if (Math.abs(delta) < 0.0001) return Number.POSITIVE_INFINITY;
  const fraction = (boundary - previous) / delta;
  return fraction >= 0 && fraction <= 1 ? fraction : Number.POSITIVE_INFINITY;
}

function goalLineCrossedFirst(ball) {
  const previousX = Number.isFinite(ball.previousX) ? ball.previousX : ball.x;
  const previousY = Number.isFinite(ball.previousY) ? ball.previousY : ball.y;
  const xBoundary = ball.x < 0 ? 0 : PITCH.width;
  const yBoundary = ball.y < 0 ? 0 : PITCH.height;
  const xFraction = crossingFraction(previousX, ball.x, xBoundary);
  const yFraction = crossingFraction(previousY, ball.y, yBoundary);
  if (Number.isFinite(xFraction) && Number.isFinite(yFraction)) return xFraction <= yFraction;
  return Number.isFinite(xFraction);
}
