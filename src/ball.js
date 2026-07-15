import { PITCH } from "./physics.js";

export class Ball {
  constructor() {
    this.radius = 7;
    this.reset();
  }

  reset(x = PITCH.centerX, y = PITCH.centerY) {
    this.previousX = x;
    this.previousY = y;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.carrierId = null;
    this.lastTouchPlayerId = null;
    this.lastTouchPlayer = null;
    this.lastTouchTeam = null;
    this.lastTouchAt = 0;
    this.restartType = null;
    this.restartTeam = null;
    this.directGoalAllowed = true;
    this.pickupLockPlayerId = null;
    this.pickupLockUntil = 0;
    this.exitPoint = null;
    this.lastKick = null;
    this.previousKick = null;
    this.pendingPass = null;
  }

  clearCarrier() {
    this.carrierId = null;
  }

  setCarrier(player, time = 0) {
    this.carrierId = player.id;
    this.vx = 0;
    this.vy = 0;
    this.markTouch(player, time);
  }

  markTouch(player, time = 0) {
    this.lastTouchPlayerId = player.id;
    this.lastTouchPlayer = player;
    this.lastTouchTeam = player.team;
    this.lastTouchAt = time;
  }

  attachTo(player) {
    const direction = player.facing || { x: player.team === "blue" ? 1 : -1, y: 0 };
    this.previousX = this.x;
    this.previousY = this.y;
    this.x = player.x + direction.x * (player.radius + this.radius + 3);
    this.y = player.y + direction.y * (player.radius + this.radius + 3);
    this.vx = 0;
    this.vy = 0;
  }
}
