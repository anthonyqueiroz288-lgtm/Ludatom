# API do LUDATOM

Todas as rotas exigem sessão válida (cookie `ludatom_session`) salvo indicação em contrário. Erros retornam
`{ "error": "mensagem" }` com o status HTTP correspondente. Entradas são validadas com Zod.

## Autenticação

| Método | Rota | Corpo / Parâmetros | Descrição |
| --- | --- | --- | --- |
| POST | `/api/auth/register` | `{ email, password, displayName }` | Cria conta. Primeiro usuário = `superadmin`. |
| POST | `/api/auth/login` | `{ email, password, totp? }` | Login; `requires2fa: true` quando 2FA é exigido. |
| POST | `/api/auth/logout` | — | Revoga a sessão atual. |
| POST | `/api/auth/forgot` | `{ email }` | Solicita recuperação (resposta genérica). |
| POST | `/api/auth/reset` | `{ token, password }` | Redefine senha e revoga todas as sessões. |
| POST | `/api/auth/verify-email` | `{ token }` | Confirma e-mail. |
| POST | `/api/auth/resend-verification` | — | Reenvia verificação (autenticado). |
| POST | `/api/auth/2fa-setup` | — | Gera secret e URI `otpauth://`. |
| POST | `/api/auth/2fa-enable` | `{ code }` | Confirma e ativa o 2FA. |
| POST | `/api/auth/2fa-disable` | `{ password }` | Desativa o 2FA. |
| POST | `/api/auth/revoke-sessions` | — | Encerra as outras sessões. |
| GET | `/api/auth/providers` | — | Quais provedores OAuth/e-mail estão configurados. |
| GET | `/api/auth/session` | — | Usuário atual (ou `null`). |
| PATCH | `/api/auth/session` | `{ displayName?, bio?, locale?, theme?, avatarUrl? }` | Atualiza perfil. |
| GET | `/api/auth/oauth/{google\|discord}` | — | Inicia o fluxo OAuth (302). |
| GET | `/api/auth/oauth/{provider}/callback` | `?code&state` | Conclui o fluxo e cria sessão. |

## Campanhas

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/campaigns` | Campanhas do usuário, públicas descobertas e sistemas disponíveis. |
| POST | `/api/campaigns` | Cria campanha + mapa inicial + modelo de ficha do sistema. |
| GET | `/api/campaigns/{id}` | Detalhes, participantes, convites (mestre) e contagem de mapas. |
| PATCH | `/api/campaigns/{id}` | Atualiza nome, descrição, visibilidade, vagas, senha, capa. |
| DELETE | `/api/campaigns/{id}` | Arquiva a campanha (mestre responsável). |
| POST | `/api/campaigns/{id}/join` | Entra em campanha pública (senha/aprovação/lista de espera). |
| POST | `/api/invites/{code}` | Entra usando código de convite. |
| GET | `/api/campaigns/{id}/state` | **Estado da mesa filtrado por papel**. |
| POST | `/api/campaigns/{id}/command` | Executa um comando do barramento. |
| GET | `/api/campaigns/{id}/stream?cursor=n` | SSE de eventos (`Last-Event-ID` também aceito). |
| GET | `/api/campaigns/{id}/export` | Exporta JSON completo (mestre). |
| POST | `/api/campaigns/import` | Cria nova campanha a partir de um JSON exportado. |

## Comandos (`POST /api/campaigns/{id}/command`)

Formato: `{ "type": "<comando>", ...campos }`. Todos validados por `commandSchema` em `src/lib/commands/schemas.ts`.

**Mapas** — `map.create`, `map.update`, `map.fog` (`action: reveal|hide|reset|mode|toggle`, `cells` ou `rect`),
`map.delete`, `map.duplicate`, `map.import` (`libraryMapId`), `scene.set`.

**Tokens** — `token.create`, `token.move`, `token.update`, `token.delete`.

**Dados, chat, áudio, voz** — `dice.roll` (`formula`, `mode: public|private|gm`, `label?`), `chat.send`
(`channel: public|gm|direct`, `recipientId?`), `audio.trigger` (`sound`, `x?`, `y?`), `voice.signal` (`targetUserId`, `data`),
`ai.step` (`mapId`).

**Fichas e inventário** — `character.create`, `character.update`, `character.delete`, `template.save`, `template.delete`,
`inventory.add`, `inventory.update`, `inventory.remove`, `inventory.transfer`.

**Combate** — `combat.start`, `combat.add`, `combat.update`, `combat.remove`, `combat.next` (`direction: 1|-1`), `combat.end`.

**Diário e eventos** — `journal.save`, `journal.delete`, `event.schedule`, `event.trigger`, `event.delete`.

**Mesa** — `member.invite`, `member.update` (papel/status/permissões), `member.remove`, `snapshot.create`,
`snapshot.restore`, `settings.update`.

Resposta: `{ ok: true, ... }` com os dados do comando (ex.: `{ rollId, result }`).

## Biblioteca e comunidade

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/library?q=&kind=&category=&sort=&mine=&favorites=` | Busca com facetas e favoritos do usuário. |
| POST | `/api/library` | Publica recurso (autoria e licença registradas). |
| PATCH | `/api/library/{id}` | Edita metadados (dono ou staff). |
| DELETE | `/api/library/{id}` | Remove (dono ou staff). |
| GET | `/api/library/{id}/interact` | Recurso + comentários + favorito/avaliação do usuário. |
| POST | `/api/library/{id}/interact` | `{ type: favorite\|rate\|comment\|report, ... }`. |
| GET | `/api/library/maps` | Mapas-template disponíveis para importação. |

## Arquivos

| Método | Rota | Descrição |
| --- | --- | --- |
| POST | `/api/uploads` | `multipart/form-data` com `file`. Allowlist + assinatura binária + deduplicação por SHA-256. |
| GET | `/api/uploads/{id}` | Conteúdo com `nosniff` e CSP `sandbox`. |

## Integrações

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/integrations/obsidian` | Lista configurações (token mascarado). |
| POST | `/api/integrations/obsidian` | Cria configuração e devolve o token **uma única vez**. |
| GET | `/api/integrations/obsidian/{id}` | Vínculos e último log de sincronização. |
| DELETE | `/api/integrations/obsidian/{id}` | Revoga o token. |
| GET | `/api/v1/notes` | (Bearer) Notas da campanha vinculada, com hash e caminho. |
| POST | `/api/v1/notes` | (Bearer) Envia notas do cofre; conflitos são reportados, nunca sobrescritos. |
| POST | `/api/ai/generate` | Gera imagem (`prompt`, `kind`, `size`); 501 se `OPENAI_API_KEY` ausente. |

## Administração

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/admin` | Estatísticas, denúncias, usuários e logs (escopo conforme o papel). |
| POST | `/api/admin/set-role` | `{ userId, role }` — superadmin. |
| POST | `/api/admin/disable-user` / `enable-user` | `{ userId }` — admin. |
| POST | `/api/admin/revoke-user-sessions` | `{ userId }` — admin. |
| POST | `/api/admin/resolve-report` | `{ reportId, status, notes? }` — moderador. |
| POST | `/api/admin/delete-asset` | `{ assetId }` — moderador. |
| POST | `/api/admin/delete-campaign` | `{ campaignId }` — superadmin. |
| POST | `/api/admin/global-setting` | `{ key, value }` — superadmin. |

## Outros

- `GET /api/friends` — amigos, pedidos recebidos/enviados, bloqueios.
- `POST /api/friends` — `{ action: request|accept|decline|remove|block|unblock, handle?, id?, userId? }`.
- `GET /api/health` — `{ status, database, time }` (503 se o banco estiver indisponível).
