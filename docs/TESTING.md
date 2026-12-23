# Testes e qualidade

## Automatizados (executados neste repositório)

```bash
node --test --experimental-strip-types tests/core.test.ts   # núcleo: dados, visão, grade, permissões
npm run lint
npm run typecheck
npm run build
```

`tests/core.test.ts` cobre:

- **Dados**: parser de fórmulas (`2d6+1d8-1+4d6kh3`), rejeição de fórmulas inválidas, RNG injetável garantindo que o
  resultado lógico é o registrado, manutenção de maiores/menores (`kh`/`kl`), vantagem.
- **Visão/iluminação**: parede bloqueia linha de visão; porta aberta não bloqueia; porta fechada e janela bloqueiam;
  polígono de visibilidade nunca excede o raio; células atrás de parede não são visíveis.
- **Grade**: distância quadrada com custo diagonal 1 e 1,5; distância hexagonal; ida e volta pixel↔célula.
- **Permissões**: capacidades padrão por papel; movimento de token (mestre, dono, estranho, política `gm`/`all`);
  tokens ocultos e visibilidade `gm` nunca expostos a jogadores.

## Verificações de integração (roteiro manual reproduzível)

O ambiente de desenvolvimento não possui navegador automatizado; por isso o roteiro abaixo é executável por qualquer
pessoa em minutos, com duas janelas (uma normal e uma anônima).

### 1. Contas e acesso
1. Criar conta → deve virar `superadmin` (primeira conta) e abrir o painel.
2. Sair, entrar novamente; ativar 2FA, sair e entrar com código TOTP.
3. Errar a senha 8 vezes → deve aparecer bloqueio temporário (429).
4. Em Configurações, ativar 2FA e encerrar outras sessões.

### 2. Campanha e convite
1. Criar campanha com sistema “Últimos Dias”. Deve abrir a preparação com 1 mapa e 1 modelo de ficha.
2. Aba Participantes → gerar convite de jogador.
3. Na janela anônima, criar outra conta e entrar com o código.
4. Verificar que a mesa aparece para os dois e que o contador de participantes é 2.

### 3. Mesa em tempo real
1. Ambos abrem “Abrir mesa”. Cabeçalho deve mostrar “● em tempo real”.
2. Mestre: aba Mestre → “Adicionar token ao mapa”, crie um token vinculado ao personagem do jogador (mover = dono).
3. Jogador: arrastar o próprio token. O mestre deve ver o movimento em menos de 1 s.
4. Jogador tenta arrastar um token de NPC (mover = gm): nada acontece; a API rejeita com 403.
5. Mestre cria parede e porta; testar “Visão de jogador” para conferir neblina e linha de visão.

### 4. Dados, fichas e combate
1. Jogador rola `2d20kh1+3` três vezes; conferir histórico e animação. Mestre rola em modo “secreta” → jogador não vê.
2. Jogador edita a ficha e o inventário; mestre recarrega a página e os dados persistem.
3. Mestre inicia combate, adiciona dois combatentes, avança turnos; o jogador vê a rodada e os PV.
4. Mestre cria entrada de diário com visibilidade “Só o mestre” → não deve aparecer para o jogador em nenhuma aba.

### 5. Sincronização e recuperação
1. Com a mesa aberta, desligar a rede do jogador por 15 s e religar: o status deve voltar a “em tempo real” e o estado
   deve convergir (o cursor do SSE é reenviado).
2. Fechar e reabrir a aba: o estado é restaurado do banco.
3. Mestre cria backup em Preparação → Backups, altera o mapa e restaura o backup: o mapa volta ao estado anterior e um
   snapshot `pre-restore` é criado.

### 6. Cenário de 20 jogadores (procedimento)

Para validar o limite de 20 participantes + mestre sem simulação falsa:

1. Gere **20 convites** (aba Participantes) e abra cada um em um perfil/aba anônima distinta, criando contas de teste.
   Alternativamente, use dois navegadores com perfis separados e scripts de `fetch` autenticados com o cookie de sessão.
2. Verifique que todos aparecem como “online” no cabeçalho da mesa (contagem de presença).
3. Mestre move um token; cronometre a convergência em 3 abas (esperado < 1 s em rede local).
4. Cada jogador executa 20 movimentos + 5 rolagens (≈500 comandos): observe `/api/health` e os logs; esperado é
   permanecer responsivo, com o limitador permitindo 900 comandos/minuto por usuário e 900 por campanha.
5. Com 20 jogadores ativos, um 21º convite de jogador deve entrar em **lista de espera** (`status = waiting`).
6. Mestre oculta um token e uma entrada do diário; confirme nas 20 abas que o conteúdo não aparece (o servidor filtra
   `/state` e o SSE, não apenas a interface).
7. Encerre uma aba abruptamente e confirme que a presença expira em ~45 s.

Resultados esperados: nenhuma divergência de posição após reconexão, nenhum vazamento de conteúdo do mestre, nenhum erro
500 nos logs. Registre latência e uso de memória do processo para dimensionar a instância.

### 7. Administração e segurança
1. Promover uma segunda conta a `moderator`, entrar como ela e confirmar que o painel mostra denúncias, mas **não**
   mostra usuários/logs.
2. Publicar um recurso na biblioteca, denunciá-lo em outra conta e resolver a denúncia como moderador.
3. Como `admin`, desativar a conta de teste: as sessões devem ser encerradas e o login bloqueado.
4. Tentar acessar `/api/admin` com conta comum → 403.
5. Enviar arquivo com extensão `.png` mas conteúdo HTML → 415 (assinatura binária inválida).

### 8. PWA, 3D, áudio, voz, IA e Obsidian
- **PWA**: instalar pelo Chrome, abrir offline → a página inicial e a documentação devem carregar do cache; o shell da mesa
  requer rede (estado vem do banco, por design).
- **3D**: “Explorar 3D”, clicar para capturar o mouse, andar com W/A/S/D; paredes devem colidir e portas fechadas devem
  bloquear. Alternar qualidade Baixa/Alta.
- **Áudio**: acionar ambiência e efeitos; com dois tokens distantes, o efeito disparado pelo mestre deve ficar mais baixo
  na aba do jogador distante.
- **Voz**: dois participantes entram na voz e conversam; “Proximidade” atenua; “Rádio” mantém volume cheio.
- **IA**: configurar um NPC com comportamento “Perseguir”, aproximar um personagem com linha de visão e usar “Rodar passo
  de IA agora”. O token deve aproximar-se sem atravessar paredes.
- **Geração por IA**: sem `OPENAI_API_KEY`, a rota deve responder 501 com a instrução de configuração.
- **Obsidian**: gerar token, configurar o plugin, rodar “puxar” e “enviar”; simular conflito editando a mesma nota nos
  dois lados e confirmar que o plugin avisa e não sobrescreve o LUDATOM.

## O que ainda não possui teste automatizado

- Fluxos de UI (sem Playwright/Cypress nesta instância).
- Testes de carga automatizados (procedimento manual acima; pode ser convertido em script de `fetch` com cookies).
- Regressão de WebRTC/Web Audio (dependem de hardware e permissões).
- Cobertura de rotas de API por testes de integração com banco real (documentada manualmente).

Esses pontos estão declarados para não haver falsa impressão de cobertura completa.
