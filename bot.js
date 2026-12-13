// aternos-afk-bot/bot.js
'use strict';

const fs = require('fs');
const path = require('path');
const mc = require('minecraft-protocol');
const md = require('minecraft-data');
const mfVersion = require('mineflayer/lib/version');
const mineflayer = require('mineflayer');
const startHealthServer = require('./health');

const CONFIG_FILE = path.join(__dirname, 'config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    console.error('[config] config.json nao encontrado na pasta do bot');
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  if (!cfg.host || !cfg.port || !cfg.username) {
    console.error('[config] preencha host, port e username no config.json');
    process.exit(1);
  }
  return cfg;
}

const cfg = loadConfig();

// username permite override por env — teste local com outro nome sem
// brigar com o bot que ja esta na nuvem (mesmo nome = kick war)
const USERNAME = process.env.BOT_USERNAME || cfg.username;

// buffer dos ultimos 200 eventos — o endpoint /logs expoe sem precisar
// entrar no dashboard do Render
const LOG_LINES = [];
const MAX_LOG_LINES = 200;
function log(msg) {
  const line = `[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`;
  LOG_LINES.push(line);
  if (LOG_LINES.length > MAX_LOG_LINES) LOG_LINES.shift();
  console.log(line);
}

// contadores pro / : quantas vezes entrou, quantas foi chutado, ultimo erro
const stats = {
  connects: 0,
  spawns: 0,
  kicks: 0,
  lastKick: null,
  lastError: null,
  lastDisconnectAt: null,
  version: null
};

const MIN_DELAY = cfg.reconnect?.minDelayMs ?? 5000;
const MAX_DELAY = cfg.reconnect?.maxDelayMs ?? 120000;

let bot = null;
let connecting = false;
let antiAfkTimer = null;
let reconnectTimer = null;
let reconnectDelay = MIN_DELAY;
let shuttingDown = false;
// plantão do bot: onde ele ta de guarda. anti-tp devolve ele pra ca
let post = null;
// trava anti ping-pong: no máximo uma tentativa de volta por minuto
let tpReturnUntil = 0;
// ultima morte — depois de morrer o respawn vira o novo plantão
let diedAt = 0;
// feed do chat do servidor (o painel mostra em tempo real)
const CHAT_LINES = [];
const MAX_CHAT_LINES = 50;
function pushChat(line) {
  const stamp = new Date().toLocaleTimeString('pt-BR');
  CHAT_LINES.push(`[${stamp}] ${line}`);
  if (CHAT_LINES.length > MAX_CHAT_LINES) CHAT_LINES.shift();
}
// teclas que o painel ta segurando (pra anti-afk nao soltar o que o
// usuario esta segurando na tela)
const panelKeys = new Set();
// ponto salvo pelo painel (só memória — zera se o processo reiniciar)
let savedPos = null;

function stopAntiAfk() {
  clearInterval(antiAfkTimer);
  antiAfkTimer = null;
}

function startAntiAfk(instance) {
  stopAntiAfk();
  const afk = cfg.antiAfk ?? {};
  if (!afk.enabled) {
    log('[anti-afk] desligado no config');
    return;
  }
  const intervalMs = Math.max(5, afk.intervalSeconds ?? 30) * 1000;
  const jitterRad = ((afk.jitterDegrees ?? 5) * Math.PI) / 180;
  const base = { yaw: instance.entity?.yaw ?? 0, pitch: instance.entity?.pitch ?? 0 };
  let tick = 0;

  antiAfkTimer = setInterval(() => {
    tick += 1;
    try {
      instance.look(
        base.yaw + (Math.random() * 2 - 1) * jitterRad,
        base.pitch + (Math.random() * 2 - 1) * (jitterRad / 2),
        true
      );
      if (afk.jump && !panelKeys.has('jump')) {
        instance.setControlState('jump', true);
        setTimeout(() => {
          try {
            instance.setControlState('jump', false);
          } catch (_) {}
        }, 250);
      }
      // agachar e soltar braço: mandam pacote de movimento e de animacao sem
      // transladar o bot — sem risco de andar pra fora de um penhasco
      if (afk.sneak && !panelKeys.has('sneak')) {
        try {
          instance.setControlState('sneak', true);
          setTimeout(() => {
            try {
              instance.setControlState('sneak', false);
            } catch (_) {}
          }, 400);
        } catch (_) {}
      }
      if (afk.swing && tick % 2 === 1) {
        try {
          instance.swingArm('right');
        } catch (_) {}
      }
      // walk opcional (default off): so com chao embaixo e so 1x em 6 ciclos
      if (afk.walk && instance.entity?.onGround && tick % 6 === 0) {
        try {
          instance.setControlState('forward', true);
          setTimeout(() => {
            try {
              instance.setControlState('forward', false);
            } catch (_) {}
          }, 600);
        } catch (_) {}
      }
      if (afk.chatMessage) instance.chat(String(afk.chatMessage));
    } catch (err) {
      log(`[anti-afk] pulo: ${err.message}`);
    }
  }, intervalMs);

  log(`[anti-afk] ligado — a cada ${intervalMs / 1000}s`);
}

function scheduleReconnect(reason) {
  if (shuttingDown || reconnectTimer) return;
  stopAntiAfk();
  bot = null;
  stats.lastDisconnectAt = new Date().toISOString();
  log(`[reconexao] ${reason} — tento de novo em ${Math.ceil(reconnectDelay / 1000)}s`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, MAX_DELAY);
}

function pingServer(opts) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, res) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(res);
    };
    try {
      const maybe = mc.ping(opts, done);
      if (maybe && typeof maybe.then === 'function') maybe.then((res) => done(null, res), done);
    } catch (err) {
      done(err);
    }
  });
}

async function detectVersion() {
  if (cfg.version) {
    if (!mfVersion.testedVersions.includes(cfg.version)) {
      throw new Error(`version "${cfg.version}" nao suportada pelo mineflayer`);
    }
    return cfg.version;
  }
  const res = await pingServer({ host: cfg.host, port: cfg.port });
  const name = String(res?.version?.name ?? '');
  const proto = Number(res?.version?.protocol ?? -1);
  if (proto < 0 || /offline/i.test(name)) throw new Error('Aternos fora do ar');
  let candidate = (md.postNettyVersionsByProtocolVersion.pc[proto] || [])[0]?.minecraftVersion;
  if (!candidate) {
    for (const hit of name.match(/((\d+\.)+\d+)/g) || []) {
      if (md.versionsByMinecraftVersion.pc[hit]) {
        candidate = hit;
        break;
      }
    }
  }
  if (!candidate || !md(candidate)) {
    // servidor mais novo que os dados locais — entra na versao mais nova que
    // o mineflayer fala (ViaBackwards no server traduz o resto)
    const fallback = mfVersion.latestSupportedVersion;
    log(`[ping] servidor em MC ${proto >= 0 ? proto : '?'} sem dados locais — entrando como ${fallback} (ViaBackwards)`);
    return fallback;
  }
  return candidate;
}

async function connect() {
  if (shuttingDown || connecting) return;
  connecting = true;

  try {
    let version;
    try {
      version = await detectVersion();
      log(`[ping] ${cfg.host}:${cfg.port} online — ${version}`);
    } catch (err) {
      scheduleReconnect(`servidor fechado (${err.message})`);
      return;
    }

    // instância antiga viva? derruba antes de abrir outra — dois bots com o
    // mesmo nome ficam se chutando pra sempre (kick war)
    if (bot) {
      const stale = bot;
      bot = null;
      try {
        stale.quit('substituida');
      } catch (_) {}
    }

    let instance;
    try {
      const options = {
        host: cfg.host,
        port: cfg.port,
        username: USERNAME,
        version,
        hideErrors: false
      };
      if (cfg.onlineMode) options.auth = 'microsoft';
      instance = mineflayer.createBot(options);
    } catch (err) {
      scheduleReconnect(`falha ao abrir conexao (${err.message})`);
      return;
    }

    stats.connects += 1;
    bot = instance;
    wire(instance);

    // login pendurado (o Aternos aceita o socket e nunca responde): sem este
    // gatilho o bot fica pra sempre "conectando" sem nunca entrar nem sair
    const loginTimer = setTimeout(() => {
      if (bot === instance && !instance.entity) {
        log('[timeout] login sem spawn em 60s — derrubando conexao');
        try {
          instance.end('loginTimeout');
        } catch (_) {
          scheduleReconnect('login pendurado');
        }
      }
    }, 60000);
    instance.once('spawn', () => clearTimeout(loginTimer));
    instance.once('end', () => clearTimeout(loginTimer));
  } finally {
    connecting = false;
  }
}

// 26.3 exige um `client_tick_end` depois de cada pacote de movimento — sem ele
// o server chuta com invalid_player_movement em ~1.5s (issue mineflayer#4189).
// O ViaBackwards repassa o pacote do 26.1 adiante, então aqui ele é só costurado.
const MOVE_PACKETS = new Set(['position', 'position_look', 'look', 'flying']);
function attachTickEnd(instance) {
  const client = instance?._client;
  if (!client || client.__tickEndPatched) return;
  const origWrite = client.write.bind(client);
  client.write = (name, ...args) => {
    const result = origWrite(name, ...args);
    if (MOVE_PACKETS.has(name)) {
      try {
        origWrite('tick_end', {});
      } catch (_) {
        // servidor sem o pacote: segue sem ele, o kick vira reconexão
      }
    }
    return result;
  };
  client.__tickEndPatched = true;
}

function wire(instance) {
  attachTickEnd(instance);

  // eventos de uma instância morta não podem derrubar a conexao atual
  const isCurrent = () => bot === instance;

  instance.once('spawn', () => {
    if (!isCurrent()) return;
    reconnectDelay = MIN_DELAY;
    stats.spawns += 1;
    stats.version = instance.version;
    if (instance.entity) post = instance.entity.position.clone();
    log(`[bot] entrou como ${instance.username} — MC ${instance.version} — servidor acordado`);
    startAntiAfk(instance);
  });

  // anti-tp: se o servidor ou um player puxar o bot do plantão com /tp,
  // ele tenta voltar. Uma tentativa por minuto e só até 60 blocos — nunca
  // briga de ping-pong com o servidor, nunca arrisca kick por movimento
  instance.on('forcedMove', () => {
    if (!isCurrent() || cfg.antiTp === false || !post || !instance.entity) return;
    const p = instance.entity.position;
    const dist = Math.hypot(p.x - post.x, p.y - post.y, p.z - post.z);
    if (dist < 4) return;
    log(`[tp] saiu ${dist.toFixed(1)} blocos do plantão`);
    if (Date.now() < tpReturnUntil) {
      log('[tp] ja tentei voltar — aceito o lugar');
      return;
    }
    if (dist > 60) {
      // morte recente? o respawn nao tem como voltar andando — o lugar novo
      // vira o plantão e o anti-tp continua valendo la
      if (Date.now() - diedAt < 15000) {
        post = p.clone();
        log('[tp] morte recente — novo plantao marcado aqui');
      } else {
        log('[tp] longe demais pra voltar sem risco de kick — aceito');
      }
      return;
    }
    tpReturnUntil = Date.now() + 60000;
    try {
      instance.entity.position.set(post.x, post.y, post.z);
      instance._client.write('position', {
        x: post.x,
        y: post.y,
        z: post.z,
        yaw: instance.entity.yaw,
        pitch: instance.entity.pitch,
        onGround: false
      });
      log('[tp] voltando pro plantão');
    } catch (err) {
      log(`[tp] ${err.message}`);
    }
  });

  instance.on('messagestr', (msg) => {
    if (!isCurrent()) return;
    const line = String(msg).trim();
    if (line) {
      log(`< ${line}`);
      pushChat(line);
    }
  });

  instance.on('death', () => {
    if (!isCurrent()) return;
    diedAt = Date.now();
    log('[bot] morreu — pedindo respawn');
    try {
      instance._client.write('client_command', { actionId: 0 });
    } catch (err) {
      log(`[respawn] ${err.message}`);
    }
  });

  instance.on('kicked', (reason) => {
    if (!isCurrent()) return;
    stats.kicks += 1;
    stats.lastKick = typeof reason === 'string' ? reason : JSON.stringify(reason);
    log(`[kick] ${JSON.stringify(reason)}`);
  });

  instance.on('error', (err) => {
    if (!isCurrent()) return;
    stats.lastError = String(err?.message ?? err);
    log(`[erro] ${stats.lastError}`);
  });

  if (instance._client) {
    instance._client.on('error', (err) => {
      if (!isCurrent()) return;
      stats.lastError = String(err?.message ?? err);
      log(`[socket] ${stats.lastError}`);
    });
  }

  instance.on('end', (reason) => {
    if (!isCurrent()) return;
    scheduleReconnect(`desconectado${reason ? `: ${reason}` : ''}`);
  });
}

// rede de segurança: se o processo ficar sem bot e sem timer de reconexão
// (exceção no meio do caminho, por exemplo), religa em até 30s. Nunca fica
// órfão — é o que garante o 24/7 de verdade.
setInterval(() => {
  if (shuttingDown || connecting || bot || reconnectTimer) return;
  log('[watchdog] sem conexao e sem timer — religando');
  reconnectDelay = MIN_DELAY;
  connect().catch((err) => scheduleReconnect(`watchdog: ${err.message}`));
}, 30000);

const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const text = line.trim();
  if (!text || !bot) return;
  try {
    bot.chat(text);
  } catch (err) {
    log(`[chat] ${err.message}`);
  }
});
rl.on('SIGINT', () => {
  if (rl.line.length === 0) shutdown();
  else rl.write(null, { ctrl: true, name: 'u' });
});

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (err) => log(`[fatal] ${err.stack ?? err}`));
process.on('unhandledRejection', (err) => log(`[rejeicao] ${err?.stack ?? err}`));

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  stopAntiAfk();
  clearTimeout(reconnectTimer);
  log('[bot] desligando');
  try {
    if (bot) bot.quit('afk bot off');
  } catch (_) {}
  try {
    rl.close();
  } catch (_) {}
  setTimeout(() => process.exit(0), 500);
}

// falar no chat do servidor pelo endpoint /say — prova visivel de que o
// bot esta vivo la dentro
function sayInGame(text) {
  if (!bot) return { ok: false, error: 'bot offline' };
  try {
    bot.chat(text);
    log(`[say] > ${text}`);
    return { ok: true };
  } catch (err) {
    log(`[say] ${err.message}`);
    return { ok: false, error: err.message };
  }
}

// inventário do bot: o que ta vestido e o que ta na mochila — o painel lê
// daqui pra mostrar igual um inventário de jogo
function inventoryDump() {
  if (!bot || !bot.inventory) return { armor: [], items: [] };
  const armorSlots = [
    [5, 'cabeça', 'head'],
    [6, 'peito', 'torso'],
    [7, 'pernas', 'legs'],
    [8, 'pés', 'feet'],
    [45, 'mão esq.', 'off-hand']
  ];
  const armor = armorSlots.map(([id, label, dest]) => {
    const it = bot.inventory.slots[id];
    return {
      slot: id,
      label,
      dest,
      name: it ? (it.displayName || it.name) : null,
      count: it ? it.count : 0
    };
  });
  const items = bot.inventory
    .items()
    .filter((i) => i.slot >= 9 && i.slot !== 45)
    .slice(0, 54)
    .map((i) => ({
      slot: i.slot,
      name: i.displayName || i.name,
      id: i.name,
      count: i.count
    }));
  return { armor, items };
}

// onde um item vai quando "vestir": peças de armadura caem no lugar certo,
// o resto vira mão
function destForItem(name) {
  const n = String(name || '');
  if (n.endsWith('_helmet') || n === 'turtle_helmet' || n === 'carved_pumpkin' || n === 'pumpkin' || n.endsWith('_head')) return 'head';
  if (n.endsWith('_chestplate') || n === 'elytra') return 'torso';
  if (n.endsWith('_leggings')) return 'legs';
  if (n.endsWith('_boots')) return 'feet';
  return 'hand';
}

function findItemBySlot(slotNum) {
  if (!bot || !bot.inventory) return null;
  return bot.inventory.items().find((i) => i.slot === slotNum) || null;
}

// painel manda ordens aqui — mesma chave do /say, mesma proteção
async function control(name, value) {
  const v = String(value ?? '').slice(0, 256);
  switch (name) {
    case 'reconnect': {
      if (!bot) return { ok: false, error: 'bot offline' };
      reconnectDelay = MIN_DELAY;
      log('[manual] reconexao forcada pelo painel');
      try {
        bot.end('reconexao manual');
      } catch (_) {}
      return { ok: true };
    }
    case 'antiafk': {
      const on = v !== '0';
      cfg.antiAfk.enabled = on;
      if (on) {
        if (!bot) return { ok: false, error: 'bot offline' };
        startAntiAfk(bot);
      } else {
        stopAntiAfk();
      }
      log(`[painel] anti-afk ${on ? 'ligado' : 'desligado'}`);
      return { ok: true, antiAfkOn: on };
    }
    case 'antiTp': {
      const on = v !== '0';
      cfg.antiTp = on;
      log(`[painel] anti-tp ${on ? 'ligado' : 'desligado'}`);
      return { ok: true, antiTpOn: on };
    }
    case 'recado': {
      cfg.antiAfk.chatMessage = v;
      log(`[painel] recado ${v ? `: ${v}` : '(limpo)'}`);
      return { ok: true };
    }
    case 'cmd': {
      if (!bot) return { ok: false, error: 'bot offline' };
      if (!v) return { ok: false, error: 'comando vazio' };
      try {
        bot.chat(v);
        log(`[painel] cmd > ${v}`);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'equip':
    case 'hold': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const slotNum = Number.parseInt(v, 10);
      if (!Number.isInteger(slotNum)) return { ok: false, error: 'slot invalido' };
      const item = findItemBySlot(slotNum);
      if (!item) return { ok: false, error: 'item nao encontrado na mochila' };
      const dest = name === 'hold' ? 'hand' : destForItem(item.name);
      try {
        await bot.equip(item, dest);
        log(`[painel] ${dest === 'hand' ? 'segurou' : 'vestiu'} ${item.name}`);
        return { ok: true, dest };
      } catch (err) {
        log(`[painel] equip: ${err.message}`);
        return { ok: false, error: err.message };
      }
    }
    case 'unequip': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const dests = ['head', 'torso', 'legs', 'feet', 'off-hand', 'hand'];
      if (!dests.includes(v)) return { ok: false, error: 'destino invalido' };
      try {
        await bot.unequip(v);
        log(`[painel] tirou de ${v}`);
        return { ok: true };
      } catch (err) {
        log(`[painel] unequip: ${err.message}`);
        return { ok: false, error: err.message };
      }
    }
    case 'drop': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const slotNum = Number.parseInt(v, 10);
      if (!Number.isInteger(slotNum)) return { ok: false, error: 'slot invalido' };
      const item = findItemBySlot(slotNum);
      if (!item) return { ok: false, error: 'item nao encontrado na mochila' };
      try {
        await bot.tossStack(item);
        log(`[painel] largou ${item.name} x${item.count}`);
        return { ok: true };
      } catch (err) {
        log(`[painel] drop: ${err.message}`);
        return { ok: false, error: err.message };
      }
    }
    case 'jump': {
      if (!bot) return { ok: false, error: 'bot offline' };
      try {
        bot.setControlState('jump', true);
        setTimeout(() => {
          try {
            bot.setControlState('jump', false);
          } catch (_) {}
        }, 250);
        log('[painel] pulou na hora');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'afkinterval': {
      const secs = Number.parseInt(v, 10);
      if (!Number.isInteger(secs) || secs < 5 || secs > 600) {
        return { ok: false, error: 'intervalo entre 5 e 600 segundos' };
      }
      cfg.antiAfk.intervalSeconds = secs;
      if (antiAfkTimer) {
        stopAntiAfk();
        if (bot) startAntiAfk(bot);
      }
      log(`[painel] anti-afk agora a cada ${secs}s`);
      return { ok: true, seconds: secs };
    }
    case 'tp': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const target = String(v).trim();
      if (!/^[A-Za-z0-9_]{1,16}$/.test(target)) return { ok: false, error: 'nome invalido' };
      try {
        bot.chat('/tp ' + target);
        log(`[painel] pediu tp ate ${target}`);
        return { ok: true, note: 'só funciona se o bot for op' };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    // ——— controle direto do personagem (o painel segura/solta a tecla) ———
    case 'press': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const states = ['forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint'];
      if (!states.includes(v)) return { ok: false, error: 'tecla invalida' };
      try {
        bot.setControlState(v, true);
        panelKeys.add(v);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'release': {
      if (!bot) return { ok: false, error: 'bot offline' };
      panelKeys.delete(v);
      try {
        bot.setControlState(v, false);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'look': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const [yawStr, pitchStr] = v.split(',');
      const yaw = Number(yawStr);
      const pitch = Number(pitchStr);
      if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) {
        return { ok: false, error: 'look invalido' };
      }
      try {
        bot.look(yaw, Math.max(-1.55, Math.min(1.55, pitch)), true);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'attack': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const me = bot.entity?.position;
      if (!me) return { ok: false, error: 'sem entidade' };
      let best = null;
      let bestDist = 6;
      for (const e of Object.values(bot.entities || {})) {
        if (!e || e === bot.entity || e.username || !e.position) continue;
        if (!['hostile', 'mob', 'animal', 'passive'].includes(e.type)) continue;
        const d = Math.hypot(e.position.x - me.x, e.position.y - me.y, e.position.z - me.z);
        if (d < bestDist) {
          bestDist = d;
          best = e;
        }
      }
      if (!best) return { ok: false, error: 'nenhum bicho a até 6 blocos' };
      try {
        await bot.attack(best);
        log(`[painel] atacou ${best.name || best.type} a ${bestDist.toFixed(1)}m`);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'use': {
      if (!bot) return { ok: false, error: 'bot offline' };
      try {
        await bot.activateItem();
        log('[painel] botao direito (usar item)');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'swing': {
      if (!bot) return { ok: false, error: 'bot offline' };
      try {
        bot.swingArm('right');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    case 'hotbar': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const slotNum = Number.parseInt(v, 10);
      if (!Number.isInteger(slotNum) || slotNum < 0 || slotNum > 8) {
        return { ok: false, error: 'slot da hotbar entre 0 e 8' };
      }
      try {
        bot.setQuickBarSlot(slotNum);
        log(`[painel] hotbar ${slotNum + 1}`);
        return { ok: true, slot: slotNum };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    // ——— comandos de servidor (quase todos precisam do bot ser op) ———
    case 'gamemode': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const modes = ['creative', 'survival', 'adventure', 'spectator'];
      if (!modes.includes(v)) return { ok: false, error: 'modo invalido' };
      bot.chat(`/gamemode ${v} ${bot.username}`);
      log(`[painel] pediu gamemode ${v}`);
      return { ok: true, note: 'precisa do bot op' };
    }
    case 'time': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const t = v === 'night' ? 'night' : 'day';
      bot.chat(`/time set ${t}`);
      log(`[painel] pediu ${t}`);
      return { ok: true, note: 'precisa do bot op' };
    }
    case 'weather': {
      if (!bot) return { ok: false, error: 'bot offline' };
      const w = ['clear', 'rain', 'thunder'].includes(v) ? v : 'clear';
      bot.chat(`/weather ${w}`);
      log(`[painel] pediu tempo ${w}`);
      return { ok: true, note: 'precisa do bot op' };
    }
    case 'heal': {
      if (!bot) return { ok: false, error: 'bot offline' };
      bot.chat(`/effect give ${bot.username} minecraft:instant_health 1 20 false`);
      log('[painel] pediu cura total');
      return { ok: true, note: 'precisa do bot op' };
    }
    case 'feed': {
      if (!bot) return { ok: false, error: 'bot offline' };
      bot.chat(`/effect give ${bot.username} minecraft:saturation 5 10 false`);
      log('[painel] pediu fome cheia');
      return { ok: true, note: 'precisa do bot op' };
    }
    case 'savepos': {
      if (!bot?.entity) return { ok: false, error: 'bot offline' };
      savedPos = bot.entity.position.clone();
      log(`[painel] posicao salva em ${Math.round(savedPos.x)}, ${Math.round(savedPos.y)}, ${Math.round(savedPos.z)}`);
      return { ok: true, pos: { x: Math.round(savedPos.x), y: Math.round(savedPos.y), z: Math.round(savedPos.z) } };
    }
    case 'gotopos': {
      if (!bot) return { ok: false, error: 'bot offline' };
      if (!savedPos) return { ok: false, error: 'nenhuma posicao salva' };
      bot.chat(`/tp ${bot.username} ${Math.round(savedPos.x)} ${Math.round(savedPos.y)} ${Math.round(savedPos.z)}`);
      log('[painel] pediu voltar pra posicao salva');
      return { ok: true, note: 'precisa do bot op' };
    }
    default:
      return { ok: false, error: 'acao desconhecida' };
  }
}

startHealthServer({
  getStatus: () => {
    const online = !!bot;
    const players = online
      ? Object.values(bot.players || {})
          .map((p) => p.username)
          .filter((u) => u && u !== bot.username)
          .slice(0, 40)
      : [];
    const ent = online ? bot.entity : null;
    return {
      status: online ? 'online' : 'offline',
      username: USERNAME,
      server: `${cfg.host}:${cfg.port}`,
      version: stats.version,
      connects: stats.connects,
      spawns: stats.spawns,
      kicks: stats.kicks,
      lastKick: stats.lastKick,
      lastError: stats.lastError,
      lastDisconnectAt: stats.lastDisconnectAt,
      nextReconnectInMs: reconnectTimer ? reconnectDelay : null,
      players,
      pos: ent?.position
        ? {
            x: Math.round(ent.position.x),
            y: Math.round(ent.position.y),
            z: Math.round(ent.position.z)
          }
        : null,
      health: online && bot.health != null ? Math.round(bot.health) : null,
      food: online && bot.food != null ? Math.round(bot.food) : null,
      dimension: online ? (bot.game?.dimension ?? null) : null,
      gameMode: online ? (bot.game?.gameMode ?? null) : null,
      timeOfDay: online && bot.time ? (bot.time.day ? 'dia' : 'noite') : null,
      held: online && bot.heldItem ? (bot.heldItem.displayName || bot.heldItem.name) : null,
      xp: online && bot.experience ? bot.experience.level : null,
      look: ent ? { yaw: Number((ent.yaw ?? 0).toFixed(3)), pitch: Number((ent.pitch ?? 0).toFixed(3)) } : null,
      savedPos: savedPos
        ? { x: Math.round(savedPos.x), y: Math.round(savedPos.y), z: Math.round(savedPos.z) }
        : null,
      antiAfkOn: !!antiAfkTimer,
      antiTpOn: cfg.antiTp !== false,
      recado: cfg.antiAfk.chatMessage || '',
      afkInterval: cfg.antiAfk.intervalSeconds ?? 30,
      inventory: inventoryDump()
    };
  },
  getLogs: () => LOG_LINES.slice(-100),
  getChat: () => CHAT_LINES.slice(-50),
  say: sayInGame,
  control,
  controlKey: cfg.controlKey || '',
  sitePassword: cfg.sitePassword || ''
});
connect().catch((err) => scheduleReconnect(`boot: ${err.message}`));
