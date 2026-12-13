# Bot AFK — Aternos

Bot que mantém um servidor Aternos (Minecraft Java) online 24/7: entra no servidor, responde keep-alive, mexe pra não cair de AFK e reconecta sozinho — com health endpoint pro Render não dormir.

## Config (`config.json`)**Modificar no Config.json**

- `host` / `port` — do painel do Aternos → Server → Connect
- `username` — nome do bot (se o servidor tem whitelist: `/whitelist add AFK_Bot`)
- `version` — `26.1` (o bot fala 26.1; o servidor pode ficar em 26.3, veja abaixo). Vazio = detecta automático no ping

## Servidor em 26.3 (obrigatório: ViaBackwards)

O mineflayer ainda não publicou os dados de 26.3 — o bot entra como cliente **26.1** e o servidor traduz. Pra isso, no painel do Aternos:

1. Server → **Software** → Paper 
2. **Plugins** → busca `ViaVersion` → Install
3. **Plugins** → busca `ViaBackwards` → Install (o ViaBackwards 5.12+ tem suporte a server 26.3)
4. **Start** no servidor

Sem os dois plugins o bot leva kick de versão. Com eles, server continua em 26.3 e o bot entra normal.
- `onlineMode` — `false` para o bot entra
- `antiAfk` — `intervalSeconds`, `jitterDegrees`, `jump`, `chatMessage` (vazio = sem chat)
- `reconnect` — backoff em ms (`minDelayMs` / `maxDelayMs`)

No console do bot, o que você digita é enviado como chat no servidor.

## sites

-`render` - web service
-`UptimeRobot` - web  monitor
