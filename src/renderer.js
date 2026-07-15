import { MATCH_STATES, TEAMS } from "./constants.js";
import { PITCH, PITCH_GEOMETRY, clamp, distance, normalize } from "./physics.js";

const COLORS = {
  blue: "#55a9ff",
  blueLight: "#bce0ff",
  red: "#ff6b6b",
  redLight: "#ffd0c9",
  grass: "#287d53",
  grassAlt: "#2d8659",
  line: "rgba(230, 255, 239, 0.72)",
  dark: "#07141a",
  ball: "#f4f8e9",
};

export class Renderer {
  constructor(canvas, ui) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ui = ui;
    this.debug = false;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  }

  render(game) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawPitch(ctx);
    this.drawRestartMarker(ctx, game);
    if (this.debug) this.drawDebug(ctx, game);
    this.drawAim(ctx, game);
    for (const player of game.players) this.drawPlayer(ctx, player, game);
    this.drawBall(ctx, game);
    this.drawCanvasStatus(ctx, game);
    this.updatePanel(game);
  }

  drawPitch(ctx) {
    const stripeWidth = PITCH.width / 10;
    for (let i = 0; i < 10; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? COLORS.grass : COLORS.grassAlt;
      ctx.fillRect(i * stripeWidth, 0, stripeWidth + 1, PITCH.height);
    }

    const line = COLORS.line;
    ctx.save();
    ctx.strokeStyle = line;
    ctx.lineWidth = 3;
    ctx.strokeRect(2, 2, PITCH.width - 4, PITCH.height - 4);
    ctx.beginPath();
    ctx.moveTo(PITCH.centerX, 2);
    ctx.lineTo(PITCH.centerX, PITCH.height - 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH.centerX, PITCH.centerY, 93, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(PITCH.centerX, PITCH.centerY, 4, 0, Math.PI * 2);
    ctx.fillStyle = line;
    ctx.fill();

    this.drawPenaltyArea(ctx, "left");
    this.drawPenaltyArea(ctx, "right");
    this.drawGoal(ctx, "left");
    this.drawGoal(ctx, "right");

    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.45;
    for (const x of [0, PITCH.width]) {
      for (const y of [0, PITCH.height]) {
        ctx.beginPath();
        ctx.arc(x, y, 24, x === 0 ? (y === 0 ? 0 : -Math.PI / 2) : (y === 0 ? Math.PI / 2 : Math.PI), x === 0 ? (y === 0 ? Math.PI / 2 : 0) : (y === 0 ? Math.PI : Math.PI * 1.5));
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  drawPenaltyArea(ctx, side) {
    const area = PITCH_GEOMETRY.penaltyAreas[side];
    const goalArea = PITCH_GEOMETRY.goalAreas[side];
    const spotX = side === "right" ? PITCH_GEOMETRY.penaltySpots.right : PITCH_GEOMETRY.penaltySpots.left;
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.direction * area.depth, area.width);
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(goalArea.x, goalArea.y, goalArea.direction * goalArea.depth, goalArea.width);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(spotX, PITCH.centerY, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    const right = side === "right";
    ctx.arc(spotX, PITCH.centerY, 72, right ? Math.PI / 2 : -Math.PI / 2, right ? Math.PI * 1.5 : Math.PI / 2);
    ctx.stroke();
  }

  drawGoal(ctx, side) {
    const goal = PITCH_GEOMETRY.goals[side];
    ctx.save();
    ctx.fillStyle = "rgba(230, 247, 235, 0.1)";
    ctx.strokeStyle = "rgba(236, 255, 242, 0.7)";
    ctx.lineWidth = 2;
    ctx.fillRect(goal.lineX, goal.y, goal.direction * goal.depth, goal.width);
    ctx.strokeRect(goal.lineX, goal.y, goal.direction * goal.depth, goal.width);
    ctx.restore();
  }

  drawAim(ctx, game) {
    const player = game.userPlayer;
    if (!player || !player.active || game.state === MATCH_STATES.FULL_TIME) return;
    const aim = game.input.mouse;
    const dx = aim.x - player.x;
    const dy = aim.y - player.y;
    const direction = normalize(dx, dy, player.facing.x, player.facing.y);
    const length = clamp(Math.hypot(dx, dy), 32, 220);
    const power = clamp(Math.hypot(dx, dy) / 260, 0.12, 1);
    ctx.save();
    ctx.globalAlpha = game.state === MATCH_STATES.IN_PLAY ? 0.5 : 0.18;
    ctx.strokeStyle = game.teamSecondaryColor(TEAMS.BLUE);
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 8]);
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(player.x + direction.x * length, player.y + direction.y * length);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = `rgba(255, 242, 164, ${0.28 + power * 0.45})`;
    ctx.beginPath();
    ctx.arc(player.x + direction.x * length, player.y + direction.y * length, 3 + power * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawRestartMarker(ctx, game) {
    if (!game.restart) return;
    const point = game.restart.point;
    const target = game.restartTarget || game.restart.targetPosition;
    ctx.save();
    ctx.strokeStyle = game.restart.type === "corner_kick" ? "rgba(255, 232, 133, 0.9)" : "rgba(191, 239, 210, 0.8)";
    ctx.fillStyle = "rgba(255, 239, 154, 0.16)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(point.x, point.y, game.restart.type === "corner_kick" ? 14 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (target) {
      ctx.strokeStyle = "rgba(255, 238, 166, 0.62)";
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(target.x, target.y);
      ctx.stroke();
      const direction = normalize(target.x - point.x, target.y - point.y);
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255, 238, 166, 0.8)";
      ctx.beginPath();
      ctx.moveTo(target.x, target.y);
      ctx.lineTo(target.x - direction.x * 12 + direction.y * 5, target.y - direction.y * 12 - direction.x * 5);
      ctx.lineTo(target.x - direction.x * 12 - direction.y * 5, target.y - direction.y * 12 + direction.x * 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawPlayer(ctx, player, game) {
    if (!player.active) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = game.teamColor(player.team);
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#d6e7df";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(player.x - 7, player.y - 7);
      ctx.lineTo(player.x + 7, player.y + 7);
      ctx.moveTo(player.x + 7, player.y - 7);
      ctx.lineTo(player.x - 7, player.y + 7);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const color = game.teamColor(player.team);
    const light = game.teamSecondaryColor(player.team);
    const facing = normalize(player.facing.x, player.facing.y);
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#041014";
    ctx.beginPath();
    ctx.ellipse(player.x + 2, player.y + 4, player.radius + 3, player.radius * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    if (player.isSprinting) {
      const sprintFacing = normalize(player.facing.x, player.facing.y);
      ctx.strokeStyle = game.teamSecondaryColor(player.team);
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius + 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.moveTo(player.x - sprintFacing.x * (player.radius + 5), player.y - sprintFacing.y * (player.radius + 5));
      ctx.lineTo(player.x - sprintFacing.x * (player.radius + 18), player.y - sprintFacing.y * (player.radius + 18));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = light;
    ctx.lineWidth = player.controlled ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(player.x + facing.x * (player.radius + 2), player.y + facing.y * (player.radius + 2));
    ctx.lineTo(player.x + facing.x * (player.radius + 13), player.y + facing.y * (player.radius + 13));
    ctx.stroke();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.moveTo(player.x + facing.x * (player.radius + 17), player.y + facing.y * (player.radius + 17));
    ctx.lineTo(player.x + facing.x * (player.radius + 8) + facing.y * 4, player.y + facing.y * (player.radius + 8) - facing.x * 4);
    ctx.lineTo(player.x + facing.x * (player.radius + 8) - facing.y * 4, player.y + facing.y * (player.radius + 8) + facing.x * 4);
    ctx.closePath();
    ctx.fill();

    if (player.controlled) {
      ctx.strokeStyle = "rgba(255, 235, 157, 0.95)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(player.x, player.y, player.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(player.x, player.y, player.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = light;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#07141a";
    ctx.font = "700 9px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(player.number, player.x, player.y + 0.5);

    if (player.yellowCards > 0 || player.redCard) {
      ctx.fillStyle = player.redCard ? "#f6e8e1" : "#f2d369";
      ctx.fillRect(player.x + player.radius - 1, player.y - player.radius - 7, 5, 7);
    }
    ctx.restore();
  }

  drawBall(ctx, game) {
    const ball = game.ball;
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.beginPath();
    ctx.ellipse(ball.x + 2, ball.y + 4, ball.radius + 2, ball.radius * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.ball;
    ctx.strokeStyle = "#233d38";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6a8375";
    ctx.beginPath();
    ctx.arc(ball.x - 1.5, ball.y - 1, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawDebug(ctx, game) {
    const carrier = game.getPlayerById(game.ball.carrierId);
    const possession = carrier ? game.teamLabel(carrier.team) : (game.getPossessionTeam?.() ? game.teamLabel(game.getPossessionTeam()) : "loose");
    ctx.save();
    ctx.fillStyle = "rgba(4, 17, 20, 0.78)";
    ctx.fillRect(12, 12, 315, 42);
    ctx.fillStyle = "#eafff0";
    ctx.font = "700 11px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`POS ${possession}  ·  BLUE ${game.tacticalModes?.blue || "—"}`, 22, 21);
    ctx.fillStyle = "#a8c5b5";
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillText(`RED ${game.tacticalModes?.red || "—"}  ·  line ${game.defensiveLines?.blue?.toFixed?.(0) || "—"}/${game.defensiveLines?.red?.toFixed?.(0) || "—"}`, 22, 37);
    ctx.restore();

    for (const team of [TEAMS.BLUE, TEAMS.RED]) {
      const line = game.defensiveLines?.[team];
      if (line === null || line === undefined) continue;
      ctx.save();
      ctx.strokeStyle = team === TEAMS.BLUE ? "rgba(116, 197, 255, 0.72)" : "rgba(255, 157, 151, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(line, 0);
      ctx.lineTo(line, PITCH.height);
      ctx.stroke();
      ctx.restore();
    }

    if (game.referee.offsideLine !== null && game.state === MATCH_STATES.IN_PLAY) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 226, 133, 0.85)";
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(game.referee.offsideLine, 0);
      ctx.lineTo(game.referee.offsideLine, PITCH.height);
      ctx.stroke();
      ctx.restore();
    }
    for (const player of game.players) {
      if (!player.active) continue;
      ctx.save();
      if (player.targetPosition) {
        ctx.strokeStyle = "rgba(224, 255, 235, 0.22)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(player.x, player.y);
        ctx.lineTo(player.targetPosition.x, player.targetPosition.y);
        ctx.stroke();
      }
      if (player.markingTarget) this.drawDebugLink(ctx, player, player.markingTarget, "rgba(255, 194, 123, 0.7)");
      if (player.supportTarget) this.drawDebugLink(ctx, player, player.supportTarget, "rgba(151, 237, 189, 0.7)");
      if (player.passingTarget) this.drawDebugLink(ctx, player, player.passingTarget, "rgba(255, 233, 135, 0.85)");
      ctx.fillStyle = "rgba(5, 20, 24, 0.68)";
      ctx.font = "9px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const attributes = player.attributes || {};
      const stats = player.matchStats || {};
      const detail = `${player.role} · ${player.currentIntent}${player.isSprinting ? " · SPRINT" : ""} · P${Math.round(attributes.pace || 0)} PA${Math.round(attributes.passing || 0)} SH${Math.round(attributes.shooting || 0)} · G${stats.goals || 0} P${stats.passesCompleted || 0}/${stats.passesAttempted || 0} R${(game.calculatePlayerRating?.(player) || 6).toFixed(1)}${player.lastAccuracyError ? ` E${player.lastAccuracyError.toFixed(0)}` : ""}`;
      ctx.fillText(detail, player.x, Math.max(12, player.y - player.radius - 12));
      ctx.restore();
    }

    if (carrier?.passingOptions?.length) {
      ctx.save();
      ctx.font = "10px ui-monospace, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "rgba(4, 17, 20, 0.78)";
      ctx.fillRect(12, PITCH.height - 84, 245, 66);
      ctx.fillStyle = "#ffe987";
      ctx.fillText(`PASS OPTIONS · ${carrier.role} ${carrier.number}`, 22, PITCH.height - 75);
      carrier.passingOptions.slice(0, 4).forEach((option, index) => {
        ctx.fillStyle = option.offside ? "#ff9e96" : "#c3ddcf";
        ctx.fillText(`${option.player.number} ${option.score.toFixed(1)}${option.offside ? " OFFSIDE" : ""}`, 22, PITCH.height - 59 + index * 12);
      });
      ctx.restore();
    }
  }

  drawDebugLink(ctx, from, to, color) {
    if (!to) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  drawCanvasStatus(ctx, game) {
    if (game.state === MATCH_STATES.IN_PLAY) return;
    const labels = {
      pre_match: "MATCH READY",
      kickoff: "KICKOFF",
      throw_in: "THROW-IN",
      goal_kick: "GOAL KICK",
      corner_kick: "CORNER",
      free_kick: "FREE KICK",
      penalty_kick: "PENALTY",
      goal_scored: "GOAL",
      halftime: "HALFTIME",
      full_time: "FULL TIME",
      stoppage: "STOPPAGE TIME",
    };
    ctx.save();
    ctx.fillStyle = "rgba(4, 17, 20, 0.62)";
    ctx.fillRect(PITCH.centerX - 155, PITCH.centerY - 44, 310, 88);
    ctx.fillStyle = "#edfff3";
    ctx.font = "800 22px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(labels[game.state] || game.state.toUpperCase(), PITCH.centerX, PITCH.centerY - 9);
    ctx.fillStyle = "#9fb9aa";
    ctx.font = "12px Inter, system-ui, sans-serif";
    ctx.fillText(game.referee.lastCall, PITCH.centerX, PITCH.centerY + 19);
    ctx.restore();
  }

  updatePanel(game) {
    const ui = this.ui;
    ui.blueScore.textContent = game.score.blue;
    ui.redScore.textContent = game.score.red;
    if (ui.homeTeamName) ui.homeTeamName.textContent = game.teamLabel(TEAMS.BLUE);
    if (ui.awayTeamName) ui.awayTeamName.textContent = game.teamLabel(TEAMS.RED);
    if (ui.homeTeamDot) ui.homeTeamDot.style.backgroundColor = game.teamColor(TEAMS.BLUE);
    if (ui.awayTeamDot) ui.awayTeamDot.style.backgroundColor = game.teamColor(TEAMS.RED);
    ui.matchClock.textContent = game.formatClock();
    ui.periodLabel.textContent = game.periodLabel();
    ui.gameStatus.textContent = game.statusText();
    ui.lastCall.textContent = game.referee.lastCall;
    ui.refereeState.textContent = game.state;

    const sprintPlayer = game.userPlayer;
    const sprintPercent = sprintPlayer ? clamp((sprintPlayer.sprintEnergy / sprintPlayer.maxSprintEnergy) * 100, 0, 100) : 0;
    if (ui.sprintEnergyFill) ui.sprintEnergyFill.style.width = `${sprintPercent}%`;
    if (ui.sprintEnergyText) ui.sprintEnergyText.textContent = `${Math.round(sprintPercent)}%`;
    if (ui.sprintMeter) {
      ui.sprintMeter.classList.toggle("is-sprinting", Boolean(sprintPlayer?.isSprinting));
      ui.sprintMeter.classList.toggle("is-empty", sprintPercent <= 10);
    }

    const controlled = game.userPlayer;
    if (controlled) {
      if (ui.controlledPlayerName) ui.controlledPlayerName.textContent = controlled.name;
      if (ui.controlledPlayerRole) ui.controlledPlayerRole.textContent = controlled.role;
      if (ui.controlledPlayerRating) ui.controlledPlayerRating.textContent = `${game.calculatePlayerRating(controlled).toFixed(1)} rating`;
      if (ui.controlledPlayerGoals) ui.controlledPlayerGoals.textContent = controlled.matchStats.goals || 0;
      if (ui.controlledPlayerPasses) ui.controlledPlayerPasses.textContent = controlled.matchStats.passesCompleted || 0;
      if (ui.controlledPlayerSprints) ui.controlledPlayerSprints.textContent = controlled.matchStats.sprints || 0;
    }

    const carrier = game.getPlayerById(game.ball.carrierId);
    ui.possession.textContent = carrier ? `${game.teamLabel(carrier.team)} ${carrier.number}` : "Loose ball";
    ui.restartInfo.textContent = game.restart ? `${game.restart.type.replaceAll("_", " ")} · ${game.teamLabel(game.restart.team)}` : "—";
    ui.advantageInfo.textContent = game.referee.advantage ? `${game.teamLabel(game.referee.advantage.team)} (${game.referee.advantage.remaining.toFixed(1)}s)` : "None";

    const blue = game.discipline(TEAMS.BLUE);
    const red = game.discipline(TEAMS.RED);
    if (ui.homeDisciplineTeam) {
      ui.homeDisciplineTeam.style.color = game.teamSecondaryColor(TEAMS.BLUE);
    }
    if (ui.awayDisciplineTeam) {
      ui.awayDisciplineTeam.style.color = game.teamSecondaryColor(TEAMS.RED);
    }
    if (ui.homeDisciplineLabel) ui.homeDisciplineLabel.textContent = game.teamLabel(TEAMS.BLUE);
    if (ui.awayDisciplineLabel) ui.awayDisciplineLabel.textContent = game.teamLabel(TEAMS.RED);
    if (ui.homeDisciplineDot) ui.homeDisciplineDot.style.backgroundColor = game.teamColor(TEAMS.BLUE);
    if (ui.awayDisciplineDot) ui.awayDisciplineDot.style.backgroundColor = game.teamColor(TEAMS.RED);
    ui.blueDiscipline.textContent = `${blue.yellow}Y · ${blue.red}R · ${blue.fouls}F`;
    ui.redDiscipline.textContent = `${red.yellow}Y · ${red.red}R · ${red.fouls}F`;
    ui.eventLog.replaceChildren(...game.referee.events.slice(0, 6).map((event) => {
      const li = document.createElement("li");
      const time = document.createElement("span");
      time.className = "event-time";
      time.textContent = `${game.formatClock(event.time)} `;
      li.append(time, document.createTextNode(event.message));
      return li;
    }));
    this.updateLeaderboard(game);
  }

  updateLeaderboard(game) {
    const overlay = this.ui.leaderboardOverlay;
    if (!overlay) return;
    overlay.hidden = !game.leaderboardOpen;
    if (!game.leaderboardOpen || !this.ui.leaderboardBody) return;
    const scope = this.ui.leaderboardScope?.value || "match";
    const metric = this.ui.leaderboardMetric?.value || "goals";
    const rows = game.leaderboard(scope, metric);
    this.ui.leaderboardBody.replaceChildren(...rows.map((entry) => {
      const row = document.createElement("tr");
      const values = [entry.rank, entry.name, entry.teamName, entry.role, entry.displayValue, entry.rating.toFixed(2)];
      values.forEach((value, index) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        if (index === 2) cell.style.color = game.teams.find((team) => team.id === entry.teamId)?.primaryColor || "";
        row.append(cell);
      });
      return row;
    }));
  }
}
