function connectionStatus(player) {
  if (!player.connected) return 'Disconnected';
  if (player.inputAge > 300) return 'Inputs delayed';
  if (player.loss >= 2) return 'Packet loss';
  if (player.jitter >= 20) return 'Unstable ping';
  if (player.ping >= 180) return 'High ping';
  return 'Good';
}

export class MatchPlayers {
  constructor(network, localPerformance, onOpen, onClose) {
    this.network = network;
    this.localPerformance = localPerformance;
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.enabled = false;
    this.isOpen = false;
    this.panel = document.createElement('div');
    this.panel.id = 'match-players';
    this.panel.hidden = true;
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'match-players-title');
    this.panel.innerHTML = '<section class="match-players-card"><div class="players-heading"><h2 id="match-players-title">PLAYERS & CONNECTION</h2><button id="match-players-close" aria-label="Close player list">×</button></div><p id="connection-summary" role="status"></p><div class="players-table-wrap"><table><thead><tr><th>Player</th><th>Ping</th><th>Jitter</th><th>Loss</th><th>Connection</th></tr></thead><tbody></tbody></table></div><div class="connection-local"><span id="connection-server"></span><span id="connection-render"></span><span id="connection-delivery"></span></div><p class="players-measurement-note">Ping and packet loss are measured between each player and the server. Jitter shows variation in ping.</p><p class="ui-navigation-hint">Hold Tab / LB to view · Esc closes</p></section>';
    this.panel.querySelector('.players-measurement-note').textContent = 'Ping is round-trip time. Loss measures packets sent from the server to each player. Jitter shows variation in ping.';
    this.alert = document.createElement('button');
    this.alert.id = 'connection-alert';
    this.alert.hidden = true;
    this.alert.onclick = () => this.show(true);
    this.button = document.createElement('button');
    this.button.id = 'players-button';
    this.button.hidden = true;
    this.button.textContent = 'Players';
    this.button.title = 'Players and connection (hold Tab / LB)';
    this.button.onclick = () => this.show(true);
    document.querySelector('.top-actions').prepend(this.button);
    const settingsButton = document.createElement('button');
    settingsButton.id = 'players-settings-button';
    settingsButton.className = 'secondary';
    settingsButton.textContent = 'Players & connection';
    settingsButton.hidden = true;
    settingsButton.onclick = () => this.show(true);
    document.querySelector('.settings-actions').prepend(settingsButton);
    this.settingsButton = settingsButton;
    document.body.append(this.panel, this.alert);
    this.panel.querySelector('#match-players-close').onclick = () => this.hide();
    network.addEventListener('connection-health', () => this.update(performance.now(), true));
    network.addEventListener('matched', () => this.setEnabled(true));
    network.addEventListener('ended', () => this.hide());
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.button.hidden = this.settingsButton.hidden = !enabled;
    if (!enabled) { this.hide(); this.alert.hidden = true; }
  }

  toggle(interactive = false) {
    if (this.isOpen) this.hide();
    else this.show(interactive);
  }

  show(interactive = false) {
    if (!this.enabled || this.isOpen) return;
    this.isOpen = true;
    this.interactive = interactive;
    this.panel.hidden = false;
    this.panel.dataset.interactive = String(interactive);
    this.panel.setAttribute('aria-modal', String(interactive));
    this.panel.querySelector('.ui-navigation-hint').textContent = interactive ? 'B / Esc returns · LB closes this list' : 'Hold Tab / LB to view · Esc closes';
    if (interactive) {
      this.onOpen();
      this.panel.querySelector('button').focus();
    }
    this.update(performance.now(), true);
  }

  hide() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.panel.hidden = true;
    if (this.interactive) this.onClose();
    this.interactive = false;
  }

  update(now, force = false) {
    if (!this.enabled || !force && now - (this.updatedAt || 0) < 500) return;
    this.updatedAt = now;
    const health = this.network.health;
    const stale = !health || now - health.arrival > 3500;
    const players = health?.players || this.network.roster;
    const server = health?.server;
    const local = this.localPerformance();
    const snapshotAge = this.network.latest ? now - this.network.latest.arrival : 0;
    const issues = [];
    if (server && (server.tickRate < 110 || server.tickMs > 8.34)) issues.push('Server simulation is running behind');
    if (snapshotAge > 250) issues.push('Your match updates are delayed');
    else if (this.network.clock.jitter > 30) issues.push('Your match updates are arriving unevenly');
    if (local.fps > 0 && local.fps < Math.min(local.target || 60, 60) * 0.8) issues.push('Your rendering frame rate is low');
    if (!stale) {
      for (const player of players) {
        const status = connectionStatus(player);
        if (status !== 'Good') issues.push((player.index === this.network.playerIndex ? 'You' : player.name) + ' — ' + status.toLowerCase());
      }
    }
    this.alert.hidden = !issues.length || this.network.status !== 'matched';
    this.alert.textContent = issues[0] || '';
    if (!this.isOpen) return;
    this.panel.querySelector('#connection-summary').textContent = issues.length ? issues.join(' · ') : stale ? 'Waiting for connection measurements…' : 'Player connections and server timing look good';
    const body = this.panel.querySelector('tbody');
    body.replaceChildren();
    for (const team of [0, 1]) {
      const heading = document.createElement('tr'), title = document.createElement('th');
      title.colSpan = 5;title.textContent = team === 0 ? 'BLUE TEAM' : 'ORANGE TEAM';
      heading.dataset.team = String(team);heading.className = 'players-team';heading.append(title);body.append(heading);
      for (const player of players.filter(player => player.team === team)) {
        const row = document.createElement('tr');
        const you = player.index === this.network.playerIndex;
        const status = stale ? 'Measuring…' : connectionStatus(player);
        const cells = [player.name + (you ? ' (you)' : ''), stale ? '—' : Math.round(player.ping) + ' ms', stale ? '—' : player.jitter.toFixed(1) + ' ms', stale ? '—' : player.loss.toFixed(1) + '%', status];
        for (const text of cells) { const cell = document.createElement('td');cell.textContent = text;row.append(cell); }
        row.dataset.issue = String(!stale && status !== 'Good');body.append(row);
      }
    }
    this.panel.querySelector('#connection-server').textContent = server ? 'Server ' + Math.round(server.tickRate) + ' / 120 ticks/s · ' + server.tickMs.toFixed(1) + ' ms processing' : 'Server measurements pending';
    this.panel.querySelector('#connection-render').textContent = 'Your rendering ' + Math.round(local.fps) + ' FPS';
    this.panel.querySelector('#connection-delivery').textContent = 'Your update jitter ' + Math.round(this.network.clock.jitter) + ' ms';
  }
}
