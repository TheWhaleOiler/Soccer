import { clamp, normalize } from "./physics.js";

function gaussian() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * v);
}

function attribute(player, key, fallback = 50) {
  return Number(player?.attributes?.[key] ?? fallback);
}

export function relevantSkill(player, action, context = {}) {
  const a = player?.attributes || {};
  if (action === "shot") {
    const close = Number(context.distance || 0) < 300;
    return close
      ? a.finishing * 0.42 + a.shooting * 0.28 + a.composure * 0.2 + a.decisions * 0.1
      : a.longShots * 0.35 + a.shooting * 0.3 + a.shotPower * 0.15 + a.composure * 0.1 + a.decisions * 0.1;
  }
  if (action === "cross" || action === "corner_kick") return a.crossing * 0.5 + a.passing * 0.24 + a.vision * 0.14 + a.composure * 0.12;
  if (action === "throw_in") return a.passing * 0.42 + a.vision * 0.22 + a.composure * 0.2 + a.strength * 0.16;
  if (action === "goalkeeper_distribution") return a.distribution * 0.48 + a.passing * 0.2 + a.vision * 0.18 + a.composure * 0.14;
  if (action === "clearance") return a.passing * 0.38 + a.strength * 0.24 + a.composure * 0.2 + a.decisions * 0.18;
  return a.passing * 0.46 + a.vision * 0.2 + a.composure * 0.18 + a.decisions * 0.16;
}

export function calculateAccuracyError(player, action, context = {}) {
  const skill = relevantSkill(player, action, context);
  const pressurePenalty = clamp(Number(context.pressure || 0), 0, 100) * 0.25;
  const distancePenalty = clamp(Number(context.distance || 0) / 20, 0, 22) * 0.85;
  const speedPenalty = clamp(Number(context.speed || 0) / 100, 0, 1.5) * 8;
  const sprintPenalty = player?.isSprinting ? 8 : 0;
  const fatiguePenalty = (100 - clamp(Number(player?.sprintEnergy ?? 100), 0, 100)) * 0.05;
  const composureBonus = attribute(player, "composure") * 0.08;
  const decisionPenalty = context.badDecision ? 5 : 0;
  const baseError = 35 - skill * 0.25 + pressurePenalty + distancePenalty + speedPenalty + sprintPenalty + fatiguePenalty + decisionPenalty - composureBonus;
  return clamp(baseError, 1, 45);
}

export function applyAccuracyError(direction, errorDegrees) {
  const base = normalize(direction.x, direction.y);
  const radians = gaussian() * errorDegrees * (Math.PI / 180);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return normalize(base.x * cos - base.y * sin, base.x * sin + base.y * cos, base.x, base.y);
}

export function pressureFor(game, player) {
  const nearest = game.players
    .filter((candidate) => candidate.active && candidate.team !== player.team)
    .reduce((best, candidate) => Math.min(best, Math.hypot(candidate.x - player.x, candidate.y - player.y)), Infinity);
  return clamp((110 - nearest) / 110 * 100, 0, 100);
}
