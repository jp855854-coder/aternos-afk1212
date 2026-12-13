// aternos-afk-bot/health.js
'use strict';

const http = require('http');
const crypto = require('crypto');

const BODY_LIMIT = 4096;

function sha(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > BODY_LIMIT) {
        reject(new Error('body maior que 4kb'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// tema compartilhado entre login e painel — neon sobre vidro escuro
const THEME_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Orbitron:wght@500;700;900&family=Rajdhani:wght@400;500;600;700&display=swap');
  :root {
    --bg:#07070d; --card:rgba(20,20,34,.72); --line:rgba(120,120,190,.18);
    --neon:#ff2d55; --neon2:#ff7a3d; --cyan:#37e6ff; --ok:#2eff8b;
    --txt:#ececf7; --dim:#8f8fae;
  }
  * { box-sizing:border-box; margin:0; padding:0; }
  html { scroll-behavior:smooth; }
  body {
    background:var(--bg); color:var(--txt); min-height:100vh;
    font-family:'Rajdhani',system-ui,Segoe UI,Roboto,sans-serif;
    font-size:16px; overflow-x:hidden;
  }
  /* fundo animado: orbs flutuando + grade sutil */
  .bg { position:fixed; inset:0; z-index:-2; overflow:hidden;
        background:radial-gradient(1200px 700px at 50% -250px,#1b0f2e,#07070d 70%); }
  .orb { position:absolute; border-radius:50%; filter:blur(90px); opacity:.35; }
  .o1 { width:420px; height:420px; background:#ff2d55; top:-120px; left:-100px;
        animation:float1 22s ease-in-out infinite; }
  .o2 { width:380px; height:380px; background:#37e6ff; bottom:-140px; right:-90px;
        animation:float2 26s ease-in-out infinite; opacity:.22; }
  .o3 { width:300px; height:300px; background:#7a3dff; top:40%; left:55%;
        animation:float1 30s ease-in-out infinite reverse; opacity:.2; }
  @keyframes float1 { 0%,100%{transform:translate(0,0)} 50%{transform:translate(70px,60px)} }
  @keyframes float2 { 0%,100%{transform:translate(0,0)} 50%{transform:translate(-60px,-50px)} }
  .grid { position:fixed; inset:0; z-index:-1; pointer-events:none; opacity:.25;
          background-image:linear-gradient(rgba(120,120,190,.08) 1px,transparent 1px),
                           linear-gradient(90deg,rgba(120,120,190,.08) 1px,transparent 1px);
          background-size:44px 44px;
          mask-image:radial-gradient(900px 700px at 50% 20%,#000,transparent); }
  ::selection { background:rgba(255,45,85,.4); }
  ::-webkit-scrollbar { width:10px; height:10px; }
  ::-webkit-scrollbar-track { background:#0a0a12; }
  ::-webkit-scrollbar-thumb { background:linear-gradient(var(--neon),var(--neon2));
                              border-radius:99px; border:2px solid #0a0a12; }
  h1,h2,h3,.mono { font-family:'Orbitron',monospace; }
  input,button,select,textarea { font-family:inherit; }
`;

const LOGIN_CSS = `
  body { display:flex; align-items:center; justify-content:center; padding:16px; }
  .box { width:100%; max-width:380px; padding:36px 26px; text-align:center;
         background:var(--card); border:1px solid var(--line); border-radius:20px;
         backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px);
         box-shadow:0 30px 80px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.06); }
  .logo { width:74px; height:74px; margin:0 auto 14px; border-radius:18px;
          background:linear-gradient(135deg,#ff2d55,#ff7a3d); display:flex;
          align-items:center; justify-content:center; font-size:38px;
          box-shadow:0 0 34px rgba(255,45,85,.6); animation:pulse 2.4s ease-in-out infinite; }
  @keyframes pulse { 0%,100%{transform:scale(1); box-shadow:0 0 34px rgba(255,45,85,.55)}
                     50%{transform:scale(1.05); box-shadow:0 0 54px rgba(255,45,85,.85)} }
  h1 { font-size:24px; letter-spacing:6px; text-transform:uppercase;
       text-shadow:0 0 18px rgba(255,45,85,.8); }
  .dim { color:var(--dim); font-size:14px; margin:6px 0 22px; letter-spacing:1px; }
  input { width:100%; background:#0c0c16; border:1px solid var(--line); color:var(--txt);
          border-radius:12px; padding:15px; font-size:17px; text-align:center;
          letter-spacing:4px; transition:.2s; }
  input:focus { outline:none; border-color:var(--neon);
                box-shadow:0 0 16px rgba(255,45,85,.35); }
  #msg { color:#ff8080; font-size:14px; margin-top:12px; min-height:18px; }
`;

function loginHtml() {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AFK Bot — Entrar</title>
<style>${THEME_CSS}${LOGIN_CSS}</style>
</head>
<body>
<div class="bg"><div class="orb o1"></div><div class="orb o2"></div><div class="orb o3"></div></div>
<div class="grid"></div>
<div class="box">
  <div class="logo">🤖</div>
  <h1>AFK Bot</h1>
  <div class="dim">painel de controle — acesso restrito</div>
  <input id="pw" type="password" placeholder="senha" autocomplete="current-password">
  <div id="msg"></div>
  <button onclick="login()" style="margin-top:14px">ENTRAR</button>
</div>
<script>
async function login() {
  const m = document.getElementById('msg');
  const pw = document.getElementById('pw').value;
  if (!pw) { m.textContent = 'digita a senha'; return; }
  try {
    const r = await fetch('/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: pw })
    });
    const j = await r.json();
    if (j.ok) location.reload();
    else m.textContent = 'senha errada';
  } catch (e) {
    m.textContent = 'sem conexão';
  }
}
document.getElementById('pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
document.getElementById('pw').focus();
</script>
</body>
</html>`;
}

// ATENCAO: template literal — nada de crase ou ${} dentro do JS do cliente
function dashboardHtml(key) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AFK Bot — Painel</title>
<style>${THEME_CSS}
  .wrap { max-width:860px; margin:0 auto; padding:18px 16px 60px; }
  .head { display:flex; align-items:center; gap:14px; margin-bottom:18px; }
  .ava { width:60px; height:60px; border-radius:16px; flex:none; padding:2px;
         background:conic-gradient(var(--neon),var(--neon2),var(--cyan),var(--neon));
         box-shadow:0 0 26px rgba(255,45,85,.55); }
  .ava img { width:100%; height:100%; border-radius:14px; display:block;
             image-rendering:pixelated; background:#0c0c16; }
  .head .txt { flex:1; min-width:0; }
  h1 { font-size:21px; letter-spacing:5px; text-transform:uppercase;
       text-shadow:0 0 16px rgba(255,45,85,.75); }
  .sub { color:var(--dim); font-size:12.5px; margin-top:3px; word-break:break-all;
         letter-spacing:.5px; }
  .btn { border:0; cursor:pointer; font-weight:700; border-radius:12px;
         position:relative; overflow:hidden; transition:.15s; letter-spacing:.6px; }
  .btn:active { transform:scale(.97); }
  .btn.main { background:linear-gradient(135deg,var(--neon),var(--neon2)); color:#fff;
              padding:14px; width:100%; font-size:16px;
              box-shadow:0 8px 24px rgba(255,45,85,.35); }
  .btn.main:hover { filter:brightness(1.1); box-shadow:0 8px 30px rgba(255,45,85,.55); }
  .btn.main::after { content:''; position:absolute; top:0; left:-80%; width:50%; height:100%;
        background:linear-gradient(105deg,transparent,rgba(255,255,255,.35),transparent);
        transition:.4s; }
  .btn.main:hover::after { left:130%; }
  .btn.ghost { background:rgba(255,255,255,.04); color:var(--dim);
               border:1px solid var(--line); padding:9px 14px; font-size:13.5px;
               font-weight:600; width:auto; }
  .btn.ghost:hover { color:var(--txt); border-color:var(--neon); }
  .btn.warn { background:rgba(255,45,85,.12); color:#ffb3c2;
              border:1px solid rgba(255,45,85,.5); }
  .btn.warn:hover { background:rgba(255,45,85,.24); }
  .btn.on { background:rgba(46,255,139,.14); color:#9dffcb;
            border:1px solid rgba(46,255,139,.5); }
  .tabs { display:flex; gap:8px; margin-bottom:16px; flex-wrap:wrap;
          position:sticky; top:0; z-index:20; padding-top:4px; }
  .tab { flex:1 1 0; min-width:110px; text-align:center; padding:12px 8px;
         background:rgba(20,20,34,.7); border:1px solid var(--line); border-radius:12px;
         cursor:pointer; font-weight:700; font-size:14px; letter-spacing:1.5px;
         text-transform:uppercase; color:var(--dim); backdrop-filter:blur(10px);
         transition:.18s; user-select:none; }
  .tab:hover { color:var(--txt); border-color:rgba(255,45,85,.4); }
  .tab.act { background:linear-gradient(135deg,rgba(255,45,85,.25),rgba(255,122,61,.15));
             color:#fff; border-color:var(--neon);
             box-shadow:0 0 18px rgba(255,45,85,.35); }
  .pane { display:none; animation:up .25s ease; }
  .pane.act { display:block; }
  @keyframes up { from { opacity:0; transform:translateY(8px);} to { opacity:1; transform:none;} }
  .card { background:var(--card); border:1px solid var(--line); border-radius:18px;
          padding:18px; margin-bottom:14px; backdrop-filter:blur(14px);
          -webkit-backdrop-filter:blur(14px);
          box-shadow:inset 0 1px 0 rgba(255,255,255,.05), 0 14px 40px rgba(0,0,0,.35);
          transition:border-color .2s; }
  .card:hover { border-color:rgba(255,45,85,.35); }
  .card b.t { display:flex; align-items:center; gap:9px; margin-bottom:14px;
              font-size:15.5px; letter-spacing:2px; text-transform:uppercase;
              font-family:'Orbitron'; }
  .card b.t .em { filter:drop-shadow(0 0 8px rgba(255,45,85,.7)); }
  .row { display:flex; flex-wrap:wrap; gap:9px; }
  .pill { background:#0c0c16; border:1px solid var(--line); border-radius:999px;
          padding:7px 13px; font-size:13.5px; color:var(--dim);
          display:inline-flex; align-items:center; gap:8px; letter-spacing:.4px; }
  .pill b { color:var(--txt); font-weight:700; }
  .pill.hi { border-color:var(--neon); box-shadow:0 0 12px rgba(255,45,85,.25); }
  .dot { width:10px; height:10px; border-radius:50%; background:var(--dim); flex:none; }
  .dot.on { background:var(--ok); box-shadow:0 0 10px var(--ok); animation:blink 1.6s infinite; }
  .dot.off { background:#ff4d4d; box-shadow:0 0 10px #ff4d4d; }
  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.45} }
  .bars { display:flex; gap:14px; margin-top:14px; flex-wrap:wrap; }
  .bar { flex:1 1 180px; }
  .bar .lbl { font-size:12px; color:var(--dim); letter-spacing:1.5px;
              text-transform:uppercase; margin-bottom:5px; display:flex;
              justify-content:space-between; }
  .track { height:14px; background:#0c0c16; border:1px solid var(--line);
           border-radius:99px; overflow:hidden; }
  .fill { height:100%; border-radius:99px; transition:width .5s ease; position:relative; }
  .fill::after { content:''; position:absolute; inset:0;
        background:repeating-linear-gradient(115deg,transparent 0 8px,rgba(255,255,255,.14) 8px 16px); }
  .fill.hp { background:linear-gradient(90deg,#ff2d55,#ff7a3d);
             box-shadow:0 0 14px rgba(255,45,85,.6); }
  .fill.fp { background:linear-gradient(90deg,#ffb33d,#ffe76b);
             box-shadow:0 0 14px rgba(255,179,61,.5); }
  input[type=text], input[type=number] { width:100%; background:#0c0c16;
        border:1px solid var(--line); color:var(--txt); border-radius:12px;
        padding:14px; font-size:16px; transition:.2s; }
  input:focus { outline:none; border-color:var(--neon);
                box-shadow:0 0 14px rgba(255,45,85,.25); }
  .grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:9px; }
  .grid2 .btn { width:100%; padding:13px 8px; font-size:14.5px; }
  .hint { color:var(--dim); font-size:12.5px; margin-top:8px; letter-spacing:.3px; }
  .err { color:#ffb3c2; font-size:12.5px; margin-top:8px; min-height:15px; word-break:break-all; }
  .item { background:#0c0c16; border:1px solid var(--line); border-radius:12px;
          padding:9px 11px; display:flex; gap:9px; align-items:center;
          font-size:14.5px; margin-bottom:9px; transition:.15s; }
  .item:hover { border-color:rgba(255,45,85,.5); transform:translateX(3px); }
  .item .ic { font-size:19px; flex:none; filter:drop-shadow(0 0 6px rgba(55,230,255,.5)); }
  .item .n { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
             color:var(--txt); font-weight:600; }
  .item .n small { color:var(--dim); font-weight:400; }
  .mini { background:#171728; color:var(--txt); font-size:12.5px; font-weight:700;
          padding:7px 11px; border-radius:9px; border:1px solid var(--line);
          cursor:pointer; width:auto; flex:none; transition:.15s; letter-spacing:.4px; }
  .mini:hover { border-color:var(--neon); color:#fff; }
  .mini.warn { border-color:rgba(255,45,85,.5); color:#ffb3c2; }
  .mini.warn:hover { background:rgba(255,45,85,.2); }
  pre { background:#08080f; border:1px solid var(--line); border-radius:12px;
        padding:13px; font-size:12.5px; max-height:360px; overflow:auto;
        white-space:pre-wrap; word-break:break-word; color:#9fd7ff;
        font-family:ui-monospace,Consolas,monospace; line-height:1.55; }
  /* chat ao vivo */
  .feed { background:#08080f; border:1px solid var(--line); border-radius:12px;
          padding:12px; height:230px; overflow:auto; font-size:14.5px;
          display:flex; flex-direction:column; gap:5px; }
  .feed .ln { color:#c9c9e6; animation:up .2s ease; word-break:break-word; }
  .feed .ln b { color:var(--cyan); }
  .feed .empty { color:var(--dim); font-style:italic; }
  /* teclado de jogo */
  .pad { display:flex; gap:16px; align-items:center; justify-content:center;
         flex-wrap:wrap; margin-top:6px; }
  .dpad { display:grid; grid-template-columns:repeat(3,58px); grid-template-rows:repeat(3,58px); gap:7px; }
  .k { background:linear-gradient(160deg,#171728,#101020); border:1px solid var(--line);
       color:var(--txt); border-radius:14px; font-size:20px; font-weight:700;
       cursor:pointer; display:flex; align-items:center; justify-content:center;
       user-select:none; -webkit-user-select:none; touch-action:none; transition:.1s; }
  .k:hover { border-color:var(--neon); }
  .k.hold { background:linear-gradient(160deg,rgba(255,45,85,.4),rgba(255,122,61,.25));
             border-color:var(--neon); box-shadow:0 0 16px rgba(255,45,85,.5);
             transform:scale(.96); }
  .look { width:150px; height:150px; border-radius:50%;
          background:radial-gradient(circle at 35% 30%,#1c1c30,#0c0c16);
          border:1px solid var(--line); position:relative; cursor:grab;
          touch-action:none; user-select:none; -webkit-user-select:none; }
  .look:active { cursor:grabbing; border-color:var(--cyan);
                 box-shadow:0 0 20px rgba(55,230,255,.4); }
  .look::after { content:'👁'; position:absolute; inset:0; display:flex;
                 align-items:center; justify-content:center; font-size:30px;
                 opacity:.75; pointer-events:none; }
  .side { display:flex; flex-direction:column; gap:9px; }
  .side .k { width:96px; height:46px; font-size:13.5px; letter-spacing:1px; }
  /* toasts */
  #toasts { position:fixed; top:14px; right:14px; z-index:99; display:flex;
            flex-direction:column; gap:9px; max-width:86vw; }
  .toast { padding:12px 16px; border-radius:12px; font-weight:600; font-size:14.5px;
           background:rgba(14,14,24,.95); border:1px solid var(--line);
           box-shadow:0 12px 30px rgba(0,0,0,.5); animation:slide .25s ease;
           letter-spacing:.3px; }
  .toast.ok { border-color:rgba(46,255,139,.6); color:#9dffcb; }
  .toast.bad { border-color:rgba(255,77,77,.6); color:#ffb0b0; }
  .toast.info { border-color:rgba(55,230,255,.5); color:#aef2ff; }
  @keyframes slide { from { opacity:0; transform:translateX(30px);} to { opacity:1; transform:none;} }
  .badge { font-size:11px; background:rgba(255,45,85,.2); border:1px solid rgba(255,45,85,.5);
           color:#ffb3c2; padding:2px 8px; border-radius:99px; letter-spacing:1px; }
  .badge.op { background:rgba(55,230,255,.14); border-color:rgba(55,230,255,.5); color:#aef2ff; }
  @media (max-width:520px) {
    .tab { min-width:0; font-size:12px; padding:11px 4px; letter-spacing:.8px; }
    .dpad { grid-template-columns:repeat(3,52px); grid-template-rows:repeat(3,52px); }
    h1 { font-size:17px; letter-spacing:3px; }
  }
</style>
</head>
<body>
<div class="bg"><div class="orb o1"></div><div class="orb o2"></div><div class="orb o3"></div></div>
<div class="grid"></div>
<div id="toasts"></div>

<div class="wrap">
  <div class="head">
    <div class="ava"><img id="ava" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="></div>
    <div class="txt">
      <h1>AFK Bot</h1>
      <div class="sub" id="sub">carregando…</div>
    </div>
    <button class="btn ghost" onclick="logout()">sair</button>
  </div>

  <div class="tabs">
    <div class="tab act" data-p="painel" onclick="tab('painel')">🎮 Painel</div>
    <div class="tab" data-p="inv" onclick="tab('inv')">🎒 Inventário</div>
    <div class="tab" data-p="ctrl" onclick="tab('ctrl')">🕹 Controles</div>
    <div class="tab" data-p="logs" onclick="tab('logs')">📜 Logs</div>
  </div>

  <!-- ============ PAINEL ============ -->
  <div class="pane act" id="p-painel">
    <div class="card">
      <div class="row">
        <span class="pill hi"><span class="dot" id="dot"></span><b id="st">—</b></span>
        <span class="pill">jogador: <b id="user">—</b></span>
        <span class="pill">versão: <b id="ver">—</b></span>
        <span class="pill">mundo: <b id="dim">—</b></span>
        <span class="pill">modo: <b id="gm">—</b></span>
        <span class="pill">hora: <b id="tod">—</b></span>
        <span class="pill">xp: <b id="xp">—</b></span>
        <span class="pill">no ar: <b id="up">—</b></span>
        <span class="pill">entradas: <b id="spawns">—</b></span>
        <span class="pill">chutes: <b id="kicks">—</b></span>
        <span class="pill">posição: <b id="pos">—</b></span>
        <span class="pill">na mão: <b id="held">—</b></span>
      </div>
      <div class="bars">
        <div class="bar">
          <div class="lbl"><span>❤ vida</span><span id="hpn">—</span></div>
          <div class="track"><div class="fill hp" id="hpbar" style="width:0%"></div></div>
        </div>
        <div class="bar">
          <div class="lbl"><span>🍗 fome</span><span id="fpn">—</span></div>
          <div class="track"><div class="fill fp" id="fpbar" style="width:0%"></div></div>
        </div>
      </div>
      <div class="err" id="lasterr"></div>
    </div>

    <div class="card">
      <b class="t"><span class="em">🌍</span> No servidor agora</b>
      <div class="row" id="players"><span class="pill">carregando…</span></div>
      <div class="hint">o bot se move sozinho a cada ciclo do anti-afk — ele nunca dorme</div>
    </div>

    <div class="card">
      <b class="t"><span class="em">💬</span> Chat ao vivo <span class="badge">tempo real</span></b>
      <div class="feed" id="chatfeed"><span class="empty">abrindo o feed…</span></div>
      <div style="height:11px"></div>
      <input id="txt" type="text" maxlength="256" placeholder="mensagem pro servidor…" autocomplete="off">
      <button class="btn main" onclick="say()">FALAR AGORA</button>
      <div class="grid2" style="margin-top:9px">
        <button class="btn ghost" onclick="quick('oi gente')">oi gente</button>
        <button class="btn ghost" onclick="quick('bom dia galera')">bom dia</button>
        <button class="btn ghost" onclick="quick('daddy ta online')">daddy online</button>
        <button class="btn ghost" onclick="quick('to aqui, dormindo')">to dormindo</button>
        <button class="btn ghost" onclick="quick('volto ja')">volto já</button>
        <button class="btn ghost" onclick="quick('gg')">gg</button>
      </div>
      <div id="msg"></div>
    </div>
  </div>

  <!-- ============ INVENTÁRIO ============ -->
  <div class="pane" id="p-inv">
    <div class="card">
      <b class="t"><span class="em">🛡️</span> Vestindo o bot</b>
      <div class="row" id="armor"></div>
    </div>
    <div class="card">
      <b class="t"><span class="em">🎒</span> Mochila</b>
      <div id="inv"><span class="pill">carregando…</span></div>
      <div class="hint">vestir = peça cai no lugar certo · segurar = vai pra mão · largar = joga fora (com confirmação)</div>
    </div>
  </div>

  <!-- ============ CONTROLES ============ -->
  <div class="pane" id="p-ctrl">
    <div class="card">
      <b class="t"><span class="em">🕹️</span> Mover o personagem <span class="badge">segure o botão</span></b>
      <div class="pad">
        <div class="dpad">
          <div></div>
          <div class="k" data-k="forward">▲</div>
          <div></div>
          <div class="k" data-k="left">◀</div>
          <div class="k" data-k="back">▼</div>
          <div class="k" data-k="right">▶</div>
          <div></div>
          <div class="k" data-k="sneak">🧎</div>
          <div></div>
        </div>
        <div class="look" id="lookpad" title="arrasta pra olhar"></div>
        <div class="side">
          <div class="k" data-k="jump">⬆ PULO</div>
          <div class="k" data-k="sprint">🏃 CORRER</div>
        </div>
      </div>
      <div class="hint">arrasta no círculo pra girar a câmera · segure pra andar · solta ele volta</div>
    </div>

    <div class="card">
      <b class="t"><span class="em">⚔️</span> Ações na hora</b>
      <div class="grid2">
        <button class="btn warn" onclick="act('attack')">atacar bicho perto</button>
        <button class="btn warn" onclick="act('use')">usar item (direito)</button>
        <button class="btn ghost" onclick="act('swing')">balançar braço</button>
        <button class="btn ghost" onclick="act('jump')">pular 1x</button>
        <button class="btn ghost" onclick="act('reconnect')">reconectar</button>
        <button class="btn ghost" onclick="act('heal')">curar <span class="badge op">op</span></button>
        <button class="btn ghost" onclick="act('feed')">comer <span class="badge op">op</span></button>
        <button class="btn ghost" onclick="act('savepos')">salvar posição</button>
        <button class="btn ghost" onclick="act('gotopos')">ir pra posição <span class="badge op">op</span></button>
      </div>
      <div class="hint">hotbar — escolhe o slot da mão:</div>
      <div class="grid2" style="margin-top:9px" id="hotbar"></div>
    </div>

    <div class="card">
      <b class="t"><span class="em">⚙️</span> Sistema do bot</b>
      <div class="grid2">
        <button class="btn warn" id="bAfk" onclick="toggleAfk()">anti-afk: …</button>
        <button class="btn warn" id="bTp" onclick="toggleTp()">anti-tp: …</button>
      </div>
      <div style="height:12px"></div>
      <input id="afkiv" type="number" min="5" max="600" placeholder="intervalo do anti-afk em segundos (5–600)">
      <button class="btn main" onclick="saveInterval()">SALVAR INTERVALO</button>
      <div style="height:12px"></div>
      <input id="recado" type="text" maxlength="256" placeholder="recado automático no chat (vazio = desligado)" autocomplete="off">
      <button class="btn main" onclick="saveRecado()">SALVAR RECADO</button>
      <div class="hint">o bot manda esse texto no chat a cada ciclo do anti-afk</div>
      <div style="height:12px"></div>
      <input id="cmd" type="text" maxlength="256" placeholder="comando livre (ex: /op AFK_Bot, /time set day)" autocomplete="off">
      <button class="btn main" onclick="sendCmd()">ENVIAR COMANDO</button>
      <div id="msg2"></div>
    </div>

    <div class="card">
      <b class="t"><span class="em">🌦️</span> Mundo <span class="badge op">precisa de op</span></b>
      <div class="grid2">
        <button class="btn ghost" onclick="act('gamemode','creative')">criativo</button>
        <button class="btn ghost" onclick="act('gamemode','survival')">sobrevivência</button>
        <button class="btn ghost" onclick="act('gamemode','adventure')">aventura</button>
        <button class="btn ghost" onclick="act('gamemode','spectator')">espectador</button>
        <button class="btn ghost" onclick="act('time','day')">☀ dia</button>
        <button class="btn ghost" onclick="act('time','night')">🌙 noite</button>
        <button class="btn ghost" onclick="act('weather','clear')">limpo</button>
        <button class="btn ghost" onclick="act('weather','rain')">🌧 chuva</button>
        <button class="btn ghost" onclick="act('weather','thunder')">⛈ tempestade</button>
        <button class="btn ghost" onclick="sendCmd2('/tp @e[type=item] @p')">limpar itens do chão</button>
      </div>
      <div class="hint">pra funcionar o bot precisa ser op: manda /op AFK_Bot no comando livre acima (ou pede pro dono do servidor)</div>
    </div>
  </div>

  <!-- ============ LOGS ============ -->
  <div class="pane" id="p-logs">
    <div class="card">
      <b class="t"><span class="em">📜</span> Logs ao vivo</b>
      <div class="row" style="margin-bottom:10px">
        <input id="logfilter" type="text" placeholder="filtrar (ex: kick, erro, tp)" style="flex:1 1 200px">
        <button class="btn ghost" onclick="copyLogs()">copiar</button>
        <button class="btn ghost" id="bfollow" onclick="toggleFollow()">seguir: ligado</button>
      </div>
      <pre id="logs">carregando…</pre>
    </div>
  </div>
</div>

<script>
const KEY = '__KEY__';
let S = {};
let follow = true;
let rawLogs = [];

function toast(text, kind) {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = 'toast ' + (kind || 'info');
  t.textContent = text;
  box.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; }, 3200);
  setTimeout(() => { try { box.removeChild(t); } catch (e) {} }, 3600);
}

function tab(name) {
  document.querySelectorAll('.tab').forEach((el) => {
    el.classList.toggle('act', el.dataset.p === name);
  });
  document.querySelectorAll('.pane').forEach((el) => {
    el.classList.toggle('act', el.id === 'p-' + name);
  });
}

function fmt(s) {
  if (s == null) return '—';
  s = Number(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? (h + 'h ' + m + 'min') : (m + 'min ' + (s % 60) + 's');
}

function miniBtn(text, cls, fn) {
  const b = document.createElement('button');
  b.className = 'mini' + (cls ? ' ' + cls : '');
  b.textContent = text;
  b.onclick = fn;
  return b;
}

function isWearable(id) {
  return id.endsWith('_helmet') || id.endsWith('_chestplate') || id.endsWith('_leggings') ||
         id.endsWith('_boots') || id === 'elytra' || id === 'turtle_helmet' ||
         id === 'carved_pumpkin';
}

function iconFor(id) {
  if (id.includes('sword')) return '⚔️';
  if (id.includes('pickaxe')) return '⛏️';
  if (id.includes('axe')) return '🪓';
  if (id.includes('shovel')) return '🦴';
  if (id.includes('hoe')) return '🌾';
  if (id.includes('helmet')) return '🪖';
  if (id.includes('chestplate') || id === 'elytra') return '🦺';
  if (id.includes('leggings')) return '👖';
  if (id.includes('boots')) return '👢';
  if (id.includes('bow')) return '🏹';
  if (id.includes('arrow')) return '➶';
  if (id.includes('apple') || id.includes('bread') || id.includes('meat') ||
      id.includes('pork') || id.includes('beef') || id.includes('carrot') ||
      id.includes('potato') || id.includes('melon') || id.includes('cookie')) return '🍖';
  if (id.includes('potion') || id.includes('splash')) return '🧪';
  if (id.includes('bucket')) return '🪣';
  if (id.includes('ore') || id.includes('ingot') || id.includes('diamond') ||
      id.includes('iron') || id.includes('gold') || id.includes('emerald')) return '💎';
  if (id.includes('log') || id.includes('wood') || id.includes('planks')) return '🪵';
  if (id.includes('cobble') || id.includes('stone') || id.includes('brick')) return '🧱';
  if (id.includes('torch')) return '🕯️';
  if (id.includes('ender')) return '🌀';
  if (id.includes('shulker')) return '🧰';
  if (id.includes('block') || id.includes('wool') || id.includes('glass')) return '🧊';
  return '📦';
}

function renderInv(s) {
  const armorBox = document.getElementById('armor');
  armorBox.innerHTML = '';
  const inv = s.inventory || { armor: [], items: [] };
  (inv.armor || []).forEach((a) => {
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = a.label + ': ' + (a.name ? (a.name + ' ×' + a.count) : 'vazio');
    if (a.name) pill.appendChild(miniBtn('tirar', 'warn', () => act('unequip', a.dest)));
    armorBox.appendChild(pill);
  });

  const box = document.getElementById('inv');
  box.innerHTML = '';
  const items = inv.items || [];
  if (!items.length) {
    const sp = document.createElement('span');
    sp.className = 'pill';
    sp.textContent = 'mochila vazia';
    box.appendChild(sp);
    return;
  }
  items.forEach((it) => {
    const row = document.createElement('div');
    row.className = 'item';
    const ic = document.createElement('span');
    ic.className = 'ic';
    ic.textContent = iconFor(it.id);
    const n = document.createElement('span');
    n.className = 'n';
    n.innerHTML = '';
    n.appendChild(document.createTextNode(it.name + ' '));
    const small = document.createElement('small');
    small.textContent = '×' + it.count;
    n.appendChild(small);
    const b1 = miniBtn(isWearable(it.id) ? 'vestir' : 'segurar', '', () => act('equip', it.slot));
    const b2 = miniBtn('largar', 'warn', () => {
      if (window.confirm('Largar ' + it.name + ' ×' + it.count + '?')) act('drop', it.slot);
    });
    row.appendChild(ic);
    row.appendChild(n);
    row.appendChild(b1);
    row.appendChild(b2);
    box.appendChild(row);
  });
}

function renderChat(lines) {
  const box = document.getElementById('chatfeed');
  if (!box) return;
  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 40;
  box.innerHTML = '';
  if (!lines || !lines.length) {
    const e = document.createElement('span');
    e.className = 'empty';
    e.textContent = 'ainda não rolou chat por aqui';
    box.appendChild(e);
    return;
  }
  lines.forEach((ln) => {
    const d = document.createElement('div');
    d.className = 'ln';
    d.textContent = ln;
    box.appendChild(d);
  });
  if (atBottom) box.scrollTop = box.scrollHeight;
}

async function loadStatus() {
  try {
    const r = await fetch('/api/status', { cache: 'no-store' });
    if (r.status === 401) { location.reload(); return; }
    const s = await r.json();
    S = s;
    const on = s.status === 'online';
    document.getElementById('dot').className = 'dot ' + (on ? 'on' : 'off');
    document.getElementById('st').textContent = on ? 'DENTRO DO SERVIDOR' : 'OFFLINE';
    document.getElementById('user').textContent = s.username || '—';
    document.getElementById('ver').textContent = s.version || '—';
    document.getElementById('dim').textContent = s.dimension || '—';
    document.getElementById('gm').textContent = s.gameMode || '—';
    document.getElementById('tod').textContent = s.timeOfDay || '—';
    document.getElementById('xp').textContent = (s.xp != null) ? ('nível ' + s.xp) : '—';
    document.getElementById('spawns').textContent = s.spawns ?? '—';
    document.getElementById('kicks').textContent = s.kicks ?? '—';
    document.getElementById('up').textContent = fmt(s.uptimeSeconds);
    document.getElementById('pos').textContent = s.pos ? (s.pos.x + ', ' + s.pos.y + ', ' + s.pos.z) : '—';
    document.getElementById('held').textContent = s.held || '—';

    const hp = (s.health != null) ? s.health : 0;
    const fp = (s.food != null) ? s.food : 0;
    document.getElementById('hpbar').style.width = (hp * 5) + '%';
    document.getElementById('fpbar').style.width = (fp * 5) + '%';
    document.getElementById('hpn').textContent = (s.health != null) ? (hp + ' / 20') : '—';
    document.getElementById('fpn').textContent = (s.food != null) ? (fp + ' / 20') : '—';

    let sub = s.server || '';
    if (s.savedPos) sub += ' | pos salva: ' + s.savedPos.x + ',' + s.savedPos.y + ',' + s.savedPos.z;
    if (s.lastDisconnectAt) sub += ' | última queda: ' + new Date(s.lastDisconnectAt).toLocaleString('pt-BR');
    document.getElementById('sub').textContent = sub;

    if (s.username) {
      document.getElementById('ava').src = 'https://mc-heads.net/avatar/' + encodeURIComponent(s.username) + '/64';
    }

    const errs = [];
    if (s.lastError) errs.push('erro: ' + s.lastError);
    if (s.lastKick) errs.push('chute: ' + s.lastKick);
    document.getElementById('lasterr').textContent = errs.join('  |  ');

    document.getElementById('bAfk').textContent = 'anti-afk: ' + (s.antiAfkOn ? 'LIGADO' : 'DESLIGADO');
    document.getElementById('bAfk').className = 'btn ' + (s.antiAfkOn ? 'on' : 'warn');
    document.getElementById('bTp').textContent = 'anti-tp: ' + (s.antiTpOn ? 'LIGADO' : 'DESLIGADO');
    document.getElementById('bTp').className = 'btn ' + (s.antiTpOn ? 'on' : 'warn');
    const rec = document.getElementById('recado');
    if (document.activeElement !== rec) rec.value = s.recado || '';
    const iv = document.getElementById('afkiv');
    if (document.activeElement !== iv && s.afkInterval) iv.value = s.afkInterval;

    const box = document.getElementById('players');
    box.innerHTML = '';
    const list = s.players || [];
    if (!list.length) {
      const sp = document.createElement('span');
      sp.className = 'pill';
      sp.textContent = on ? 'só o bot' : 'servidor sem bot';
      box.appendChild(sp);
    } else {
      list.forEach((n) => {
        const sp = document.createElement('span');
        sp.className = 'pill';
        sp.textContent = n;
        if (s.username && n !== s.username) {
          sp.appendChild(miniBtn('puxar', '', () => act('tp', n)));
        }
        box.appendChild(sp);
      });
    }

    renderInv(s);
  } catch (e) {}

  try {
    const r = await fetch('/api/chat', { cache: 'no-store' });
    if (r.status === 200) {
      const d = await r.json();
      renderChat(d.lines);
    }
  } catch (e) {}

  try {
    const r = await fetch('/api/logs', { cache: 'no-store' });
    const d = await r.json();
    rawLogs = d.lines || [];
    paintLogs();
  } catch (e) {}
}

function paintLogs() {
  const el = document.getElementById('logs');
  const f = (document.getElementById('logfilter').value || '').toLowerCase();
  const lines = f ? rawLogs.filter((l) => l.toLowerCase().includes(f)) : rawLogs;
  el.textContent = lines.join('\\n') || 'sem eventos ainda';
  if (follow) el.scrollTop = el.scrollHeight;
}

function toggleFollow() {
  follow = !follow;
  document.getElementById('bfollow').textContent = 'seguir: ' + (follow ? 'ligado' : 'desligado');
}

function copyLogs() {
  const text = rawLogs.join('\\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => toast('logs copiados', 'ok'),
      () => toast('não deu pra copiar', 'bad')
    );
  } else {
    toast('cópia não suportada neste navegador', 'bad');
  }
}

async function act(name, value, silent) {
  let url = '/api/action?key=' + encodeURIComponent(KEY) + '&do=' + encodeURIComponent(name);
  if (value !== undefined) url += '&v=' + encodeURIComponent(String(value));
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (r.status === 401) { location.reload(); return { ok: false }; }
    const j = await r.json();
    if (!silent) {
      if (j.ok) toast((j.note ? j.note : 'feito ✓'), 'ok');
      else toast(j.error || 'deu erro', 'bad');
      setTimeout(loadStatus, 400);
    }
    return j;
  } catch (e) {
    if (!silent) toast('sem conexão', 'bad');
    return { ok: false };
  }
}

async function send(text) {
  if (!text) return;
  try {
    const r = await fetch('/say?key=' + encodeURIComponent(KEY) + '&text=' + encodeURIComponent(text));
    const j = await r.json();
    if (j.ok) {
      toast('falou no chat ✓', 'ok');
      document.getElementById('txt').value = '';
      setTimeout(loadStatus, 500);
    } else {
      toast(j.error || 'tenta de novo', 'bad');
    }
  } catch (e) {
    toast('sem conexão', 'bad');
  }
}

async function logout() {
  try { await fetch('/logout', { method: 'POST' }); } catch (e) {}
  location.reload();
}

function say() { send(document.getElementById('txt').value.trim()); }
function quick(t) { send(t); }
function toggleAfk() { act('antiafk', S.antiAfkOn ? '0' : '1'); }
function toggleTp() { act('antiTp', S.antiTpOn ? '0' : '1'); }
function saveRecado() { act('recado', document.getElementById('recado').value.trim()); }
function saveInterval() { act('afkinterval', document.getElementById('afkiv').value); }
function sendCmd() {
  const v = document.getElementById('cmd').value.trim();
  if (v) act('cmd', v);
}
function sendCmd2(v) { act('cmd', v); }

// ——— teclado de jogo: segura e solta ———
document.querySelectorAll('.k[data-k]').forEach((k) => {
  const state = k.dataset.k;
  const down = (e) => {
    e.preventDefault();
    k.classList.add('hold');
    act('press', state, true);
  };
  const up = () => {
    k.classList.remove('hold');
    act('release', state, true);
  };
  k.addEventListener('pointerdown', down);
  k.addEventListener('pointerup', up);
  k.addEventListener('pointercancel', up);
  k.addEventListener('pointerleave', up);
  k.addEventListener('contextmenu', (e) => e.preventDefault());
});

// ——— pad de olhar: arrasta e gira a câmera ———
(function () {
  const pad = document.getElementById('lookpad');
  if (!pad) return;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let yaw = 0;
  let pitch = 0;
  let timer = null;

  const syncBase = () => {
    if (S.look && !dragging) {
      yaw = S.look.yaw;
      pitch = S.look.pitch;
    }
  };
  setInterval(syncBase, 5000);

  const sendLook = () => {
    let y = yaw % (Math.PI * 2);
    if (y > Math.PI) y -= Math.PI * 2;
    if (y < -Math.PI) y += Math.PI * 2;
    act('look', y.toFixed(3) + ',' + pitch.toFixed(3), true);
  };

  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    try { pad.setPointerCapture(e.pointerId); } catch (err) {}
  });
  pad.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    yaw += dx * 0.007;
    pitch += dy * 0.007;
    if (pitch > 1.55) pitch = 1.55;
    if (pitch < -1.55) pitch = -1.55;
    if (!timer) {
      timer = setTimeout(() => { timer = null; sendLook(); }, 130);
    }
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (timer) { clearTimeout(timer); timer = null; }
    sendLook();
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
})();

// ——— hotbar 1..9 ———
(function () {
  const box = document.getElementById('hotbar');
  if (!box) return;
  for (let i = 0; i < 9; i++) {
    const b = document.createElement('button');
    b.className = 'btn ghost';
    b.textContent = 'slot ' + (i + 1);
    b.onclick = () => act('hotbar', i);
    box.appendChild(b);
  }
})();

document.getElementById('txt').addEventListener('keydown', (e) => { if (e.key === 'Enter') say(); });
document.getElementById('cmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendCmd(); });
document.getElementById('logfilter').addEventListener('input', paintLogs);

loadStatus();
setInterval(loadStatus, 5000);
</script>
</body>
</html>`.replace('__KEY__', String(key).replace(/[^\w-]/g, ''));
}

module.exports = function startHealthServer({ getStatus, getLogs, getChat, say, control, controlKey, sitePassword }) {
  const port = Number(process.env.PORT) || 3000;
  const html = dashboardHtml(String(controlKey || ''));
  const loginPage = loginHtml();
  const needPw = !!sitePassword;
  const sessionToken = needPw ? sha('afk-session::' + sitePassword) : '';
  const passwordHash = needPw ? sha(sitePassword) : '';

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (code, obj) => {
      res.writeHead(code, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store'
      });
      res.end(JSON.stringify(obj));
    };

    const cookieVal = (name) => {
      const raw = req.headers.cookie || '';
      for (const part of raw.split(';')) {
        const idx = part.indexOf('=');
        if (idx > 0 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
      }
      return '';
    };
    const authed = () => needPw && cookieVal('afk_session') === sessionToken;
    const keyOk = () => {
      const k = url.searchParams.get('key') || '';
      return !!controlKey && k === controlKey;
    };
    const canApi = () => authed() || keyOk();

    try {
      if (req.method === 'GET' && url.pathname === '/') {
        const page = needPw && !authed() ? loginPage : html;
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store'
        });
        res.end(page);
        return;
      }

      if (req.method === 'POST' && url.pathname === '/login') {
        if (!needPw) return send(200, { ok: true });
        const raw = await readBody(req);
        let given = '';
        try {
          given = String(JSON.parse(raw)?.password ?? '');
        } catch (_) {
          return send(400, { ok: false, error: 'json invalido' });
        }
        const a = Buffer.from(sha(given));
        const b = Buffer.from(passwordHash);
        const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
        if (!ok) return send(403, { ok: false, error: 'senha errada' });
        res.setHeader(
          'set-cookie',
          `afk_session=${sessionToken}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000`
        );
        return send(200, { ok: true });
      }

      if (req.method === 'POST' && url.pathname === '/logout') {
        res.setHeader('set-cookie', 'afk_session=; Path=/; Max-Age=0');
        return send(200, { ok: true });
      }

      // endpoint aberto de monitor: só status básico pra Render e UptimeRobot
      if (req.method === 'GET' && url.pathname === '/health') {
        const st = getStatus();
        return send(200, {
          service: 'aternos-afk-bot',
          status: st.status,
          uptimeSeconds: Math.round(process.uptime()),
          timestamp: new Date().toISOString()
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/status') {
        if (!canApi()) return send(401, { error: 'login required' });
        return send(200, {
          service: 'aternos-afk-bot',
          ...getStatus(),
          uptimeSeconds: Math.round(process.uptime()),
          timestamp: new Date().toISOString()
        });
      }

      if (req.method === 'GET' && (url.pathname === '/api/logs' || url.pathname === '/logs')) {
        if (!canApi()) return send(401, { error: 'login required' });
        return send(200, { lines: typeof getLogs === 'function' ? getLogs() : [] });
      }

      if (req.method === 'GET' && url.pathname === '/api/chat') {
        if (!canApi()) return send(401, { error: 'login required' });
        return send(200, { lines: typeof getChat === 'function' ? getChat() : [] });
      }

      if (req.method === 'GET' && url.pathname === '/api/action') {
        if (!canApi()) return send(401, { error: 'login required' });
        if (typeof control !== 'function') {
          return send(503, { ok: false, error: 'controle indisponivel' });
        }
        const name = url.searchParams.get('do') || '';
        const value = url.searchParams.get('v') || '';
        const result = await control(name, value);
        return send(200, result);
      }

      if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/say') {
        if (!canApi()) return send(401, { ok: false, error: 'login required' });
        let text = url.searchParams.get('text') || '';
        if (!text) {
          const raw = await readBody(req);
          try {
            text = JSON.parse(raw)?.text || '';
          } catch (_) {
            text = raw;
          }
        }
        text = String(text).trim().slice(0, 256);
        if (!text) return send(400, { ok: false, error: 'text vazio' });
        if (typeof say !== 'function') return send(503, { ok: false, error: 'say indisponivel' });
        return send(200, say(text));
      }

      return send(404, { error: 'not found' });
    } catch (err) {
      return send(500, { error: String(err?.message ?? err) });
    }
  });

  server.listen(port, () => {
    console.log(`[health] ouvindo em :${port}`);
  });

  return server;
};
