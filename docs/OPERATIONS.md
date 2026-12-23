# Operação, implantação e custos

## Variáveis de ambiente

| Variável | Obrigatória | Efeito |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | Conexão PostgreSQL |
| `NODE_ENV` | — | `production` ativa cookies `secure` |
| `RESEND_API_KEY` + `LUDATOM_MAIL_FROM` | — | Envio real de e-mails (verificação, recuperação) |
| `LUDATOM_INSECURE_DEV_RESET` | — | `1` devolve o link de recuperação na resposta da API. **Somente desenvolvimento.** |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | Login com Google (redirect: `https://SEU_HOST/api/auth/oauth/google/callback`) |
| `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` | — | Login com Discord (redirect: `https://SEU_HOST/api/auth/oauth/discord/callback`) |
| `OPENAI_API_KEY` | — | Geração de imagens por IA (rota responde 501 sem a chave) |
| `OPENAI_IMAGE_MODEL` | — | Modelo usado (padrão `gpt-image-1`) |
| `NEXT_PUBLIC_ICE_SERVERS` | — | Servidores ICE para voz, separados por vírgula; formato `turn:host:3478\|usuario\|senha` |

Nunca versione segredos. `.env` está no `.gitignore`; use `.env.example` como referência.

## Implantação

### Opção A — Node.js (VPS, Docker, PaaS)

```bash
npm ci
npm run build
npx drizzle-kit push        # ou aplique as migrações versionadas
npm run start               # porta 3000
```

Coloque atrás de um proxy reverso com TLS (Caddy, Nginx, Traefik). Requisitos do proxy:

- **SSE**: desative buffering (`proxy_buffering off`) e aumente `proxy_read_timeout` (ex.: 1h) para `/api/campaigns/*/stream`.
- **Uploads**: permita corpos de até 8 MB.
- Cabeçalhos: repasse `X-Forwarded-For` (usado no rate limit e na auditoria).

### Opção B — Serverless

Funciona, com ressalvas: o SSE precisa de função de longa duração (streaming) e o rate limiter/presença em memória
deixam de ser confiáveis com múltiplas instâncias. Para serverless, mova o limitador e o barramento para Redis e prefira
o modo de polling curto do SSE.

### Checklist pós-deploy

1. `GET /api/health` → `{ status: "ok", database: "up" }`.
2. Criar a primeira conta → deve receber `superadmin`.
3. Abrir `/app` → sistemas e biblioteca já populados (seed idempotente).
4. Criar campanha, gerar convite, entrar com outra conta em outra máquina/aba anônima.
5. Confirmar sincronização de token entre as duas sessões e o status “em tempo real”.
6. Testar PWA: instalar o app (Chrome/Edge) e abrir offline (shell em cache).

## Custos (gratuito para o usuário ≠ infraestrutura gratuita)

| Item | Observação de custo |
| --- | --- |
| Servidor de aplicação | Node.js; 1 vCPU / 1 GB atende mesas pequenas. Escala com sessões simultâneas. |
| PostgreSQL | 1 banco; crescimento principal: `uploads` (arquivos) e `room_events` (log). |
| Armazenamento de uploads | Cada arquivo é guardado em `bytea` (sem custo de storage externo, mas soma no tamanho do banco). |
| Tráfego | Mapas/imagens servidos pela aplicação; use cache/CDN para reduzir egresso. |
| E-mail transacional (Resend ou similar) | Opcional; plano gratuito costuma bastar para verificação/recuperação. |
| Provedor de IA | Opcional e pago por uso; desabilitado por padrão. |
| TURN (voz) | Opcional; necessário para voz atrás de NAT simétrico. Servidores públicos gratuitos existem, com limites. |
| Domínio e TLS | TLS gratuito (Let's Encrypt/Caddy). Domínio é o único custo fixo típico. |

Controle de custo embutido no código: limite de 8 MB por upload, deduplicação por SHA-256, `pruneOldEvents` para manter o
log de eventos limitado, snapshots limitados a 25 por campanha e imagens geradas salvas com tamanho fixo.

## Observabilidade

- `GET /api/health` (inclui checagem de banco) para sondas de liveness/readiness.
- Logs de erro do servidor: prefixo `[ludatom]` (inclui falhas de e-mail, OAuth e laço SSE).
- Auditoria de aplicação: tabela `audit_logs` (visível no painel administrativo).
- Métricas sugeridas (não incluídas): contagem de conexões SSE ativas, latência de `/command`, tamanho de `room_events`.

## Retenção e manutenção

- `room_events`: manter ~4.000 eventos por campanha (`pruneOldEvents`, pode ser chamada por cron).
- `snapshots`: 25 mais recentes por campanha (poda automática).
- `uploads`: sem expurgo automático; remova arquivos órfãos conforme a política da instância.
- `sessions`: sessões expiradas podem ser removidas periodicamente (`delete from sessions where expires_at < now() - interval '30 days'`).

## Aplicativo desktop (Electron)

```bash
cd desktop
npm install            # baixa o Electron
npm start              # abre o LUDATOM em janela própria
npm run dist           # gera instalador Windows (NSIS) + pasta unpacked
```

O shell carrega `LUDATOM_URL` (padrão `http://localhost:3000`) e compartilha a mesma conta e campanhas do servidor web.
Defina `LUDATOM_URL=https://seu-dominio` antes de empacotar para produção. O instalador exige Windows para o alvo NSIS
(no Linux/macOS o `electron-builder` gera os artefatos da plataforma corrente).

## Integração com Obsidian

1. Em **Configurações → Integração com Obsidian**, crie uma integração (escolha a campanha) e copie o token.
2. Copie a pasta `integrations/obsidian/` para `<seu cofre>/.obsidian/plugins/ludatom/`.
3. No Obsidian, ative o plugin em *Community plugins → Installed plugins*.
4. No plugin, configure a URL do servidor (ex.: `https://seu-dominio`), cole o token e a pasta de destino.
5. Use os comandos **“LUDATOM: puxar notas”** e **“LUDATOM: enviar notas”**.

O plugin só acessa a pasta escolhida e o token revogável. Conflitos nunca sobrescrevem o LUDATOM: quando a nota local
mudou depois da última sincronização e o texto diverge, o plugin grava um arquivo `.conflict.md` e informa no aviso.
