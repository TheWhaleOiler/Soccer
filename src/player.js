import { TEAMS } from "./constants.js";
import { ROLE_ATTRIBUTE_TEMPLATES, SQUAD_SHAPE } from "./data.js";
import { getTeam, loadTeams } from "./storage.js";
import { PITCH, clamp } from "./physics.js";

function average(...values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export class Player {
  constructor({ team, teamId, teamRecord, record, number, role, side = "central", x, y, controlled = false }) {
    const attributes = record?.attributes || ROLE_ATTRIBUTE_TEMPLATES[role] || ROLE_ATTRIBUTE_TEMPLATES.CM;
    this.record = record;
    this.id = record?.id || `${teamId || team}_${String(number).padStart(2, "0")}`;
    this.name = record?.name || `${teamRecord?.name || team} ${number}`;
    this.team = team;
    this.teamId = teamId || team;
    this.teamRecord = teamRecord;
    this.teamName = teamRecord?.name || team;
    this.teamColor = teamRecord?.primaryColor || null;
    this.teamSecondaryColor = teamRecord?.secondaryColor || null;
    this.number = number;
    this.role = role;
    this.side = side;
    this.attributes = { ...attributes };
    this.matchStats = record?.matchStats || {};
    this.careerStats = record?.careerStats || {};
    this.x = x;
    this.y = y;
    this.homePosition = { x, y };
    // `formation` remains as a compatibility alias for the original game loop.
    this.formation = { x, y };
    this.vx = 0;
    this.vy = 0;
    this.desiredVelocity = { x: 0, y: 0 };
    this.targetPosition = { x, y };
    this.targetFacing = team === TEAMS.BLUE ? { x: 1, y: 0 } : { x: -1, y: 0 };
    this.facing = { ...this.targetFacing };
    this.radius = role === "GK" ? 12 : 10;
    this.controlled = controlled;
    this.syncDerivedAttributes();

    this.sprintEnergy = this.maxSprintEnergy;
    this.isSprinting = false;
    this.sprintCooldown = 0;
    this.sprintBurstTimer = 0;

    this.currentIntent = controlled ? "user_control" : "hold_shape";
    this.aiState = this.currentIntent;
    this.keeperIntent = role === "GK" ? "hold_goal_position" : null;
    this.markingTarget = null;
    this.supportTarget = null;
    this.passingTarget = null;
    this.passingOptions = [];
    this.decisionCooldown = controlled ? 0 : 0.16 + Math.random() * 0.24;
    this.kickDecisionCooldown = 0.35 + Math.random() * 0.45;
    this.reactionDelay = 0.12 + (1 - this.awareness) * 0.42;
    this.lastDecisionAt = 0;
    this.lastAction = "hold";
    this.lastAccuracyError = 0;
    this.aiDecisionJitter = Math.random();

    this.stamina = 100;
    this.kickCooldown = 0;
    this.contactCooldown = 0;
    this.saveCooldown = 0;
    this.yellowCards = Number(this.matchStats.yellowCards || 0);
    this.redCard = Boolean(this.matchStats.redCard || false);
    this.foulsCommitted = Number(this.matchStats.foulsCommitted || 0);
  }

  get active() {
    return !this.redCard;
  }

  syncDerivedAttributes() {
    const a = this.attributes;
    this.baseSpeed = 74 + a.pace;
    this.speed = this.baseSpeed;
    this.maxSpeed = this.baseSpeed;
    this.acceleration = 220 + a.acceleration * 4;
    this.turnRate = 4.2 + a.agility / 20;
    this.awareness = clamp(a.awareness / 100, 0.08, 0.98);
    this.aggression = clamp(a.aggression / 100, 0.08, 0.98);
    this.passingSkill = clamp(a.passing / 100, 0.08, 0.98);
    this.shootingSkill = clamp(a.shooting / 100, 0.08, 0.98);
    this.defendingSkill = clamp(average(a.tackling, a.marking, a.positioning) / 100, 0.08, 0.98);
    this.maxSprintEnergy = clamp(a.stamina, 45, 100);
    this.sprintRegenRate = 10 + a.stamina * 0.1;
    this.sprintDrainRate = 27 + (100 - a.stamina) * 0.12;
    this.maxSprintBurstDuration = 1.1 + a.stamina / 250;
    this.sprintSpeedMultiplier = 1.34 + a.pace / 500;
  }

  // Older code uses aiDecisionTimer; keep it synchronized with the new
  // decision cooldown so the game loop remains modular and backwards-safe.
  get aiDecisionTimer() {
    return this.decisionCooldown;
  }

  set aiDecisionTimer(value) {
    this.decisionCooldown = value;
  }

  setIntent(intent) {
    this.currentIntent = intent;
    this.aiState = intent;
  }

  currentSpeedLimit() {
    return this.baseSpeed * (this.isSprinting ? this.sprintSpeedMultiplier : 1);
  }

  addMatchStat(key, amount = 1) {
    this.matchStats[key] = Number(this.matchStats[key] || 0) + amount;
  }

  setMatchStat(key, value) {
    this.matchStats[key] = value;
  }

  resetMatchStats() {
    const keys = [
      "goals", "assists", "shots", "shotsOnTarget", "passesAttempted", "passesCompleted", "keyPasses",
      "crossesAttempted", "crossesCompleted", "tacklesAttempted", "tacklesWon", "interceptions",
      "foulsCommitted", "foulsWon", "yellowCards", "redCards", "saves", "goalsConceded", "cleanSheet",
      "distanceCovered", "sprints", "possessionTouches", "turnovers", "missedShots", "badPasses", "rating",
    ];
    this.matchStats = Object.fromEntries(keys.map((key) => [key, key === "rating" ? 6 : key === "cleanSheet" ? false : 0]));
    this.yellowCards = 0;
    this.redCard = false;
    this.foulsCommitted = 0;
    if (this.record) this.record.matchStats = this.matchStats;
  }

  updateSprint(wantsSprint, dt) {
    this.sprintCooldown = Math.max(0, this.sprintCooldown - dt);
    const canStart = wantsSprint && this.sprintCooldown <= 0 && this.sprintEnergy > 10;

    if (!this.isSprinting && canStart) {
      this.isSprinting = true;
      this.sprintBurstTimer = 0;
      this.addMatchStat("sprints", 1);
    }

    if (this.isSprinting) {
      this.sprintBurstTimer += dt;
      this.sprintEnergy = Math.max(0, this.sprintEnergy - this.sprintDrainRate * dt);
      if (!canStart || this.sprintEnergy <= 0 || this.sprintBurstTimer >= this.maxSprintBurstDuration) {
        this.isSprinting = false;
        this.sprintCooldown = Math.max(this.sprintCooldown, 0.75);
        this.sprintBurstTimer = 0;
      }
    } else {
      this.sprintEnergy = Math.min(this.maxSprintEnergy, this.sprintEnergy + this.sprintRegenRate * dt);
      if (!wantsSprint) this.sprintBurstTimer = 0;
    }
  }

  resetPosition() {
    this.x = this.homePosition.x;
    this.y = this.homePosition.y;
    this.vx = 0;
    this.vy = 0;
    this.desiredVelocity = { x: 0, y: 0 };
    this.targetPosition = { ...this.homePosition };
    this.targetFacing = this.team === TEAMS.BLUE ? { x: 1, y: 0 } : { x: -1, y: 0 };
    this.facing = { ...this.targetFacing };
    this.sprintEnergy = this.maxSprintEnergy;
    this.isSprinting = false;
    this.sprintCooldown = 0;
    this.sprintBurstTimer = 0;
    this.markingTarget = null;
    this.supportTarget = null;
    this.passingTarget = null;
    this.passingOptions = [];
    this.decisionCooldown = this.controlled ? 0 : 0.2 + Math.random() * 0.3;
    this.kickDecisionCooldown = 0.4 + Math.random() * 0.45;
    this.saveCooldown = 0;
    this.stamina = 100;
    this.setIntent(this.controlled ? "user_control" : "hold_shape");
  }

  setFormation(x, y) {
    this.homePosition = { x, y };
    this.formation = { x, y };
    this.x = x;
    this.y = y;
    this.targetPosition = { x, y };
  }
}

export function createTeams({ homeTeamId = "blue", awayTeamId = "red", teams = loadTeams() } = {}) {
  const home = getTeam(teams, homeTeamId);
  const away = getTeam(teams, awayTeamId === home.id ? (teams.find((team) => team.id !== home.id)?.id || awayTeamId) : awayTeamId);
  const build = (slot, teamRecord, mirror) => SQUAD_SHAPE.map((shape) => {
    const record = teamRecord.players.find((player) => player.number === shape.number);
    return new Player({
      ...shape,
      team: slot,
      teamId: teamRecord.id,
      teamRecord,
      record,
      x: mirror ? PITCH.width - shape.x : shape.x,
      controlled: slot === TEAMS.BLUE && shape.number === 10,
    });
  });
  return [...build(TEAMS.BLUE, home, false), ...build(TEAMS.RED, away, true)];
}
