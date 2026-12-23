# LUDATOM Desktop (Electron)

Shell desktop que carrega a aplicação web do LUDATOM (mesma conta, mesmas campanhas e mesmos dados persistidos).

```bash
cd desktop
npm install                 # baixa o Electron (~100 MB)
npm start                   # usa LUDATOM_URL (padrão http://localhost:3000)
LUDATOM_URL=https://seu-dominio npm start

npm run dist:win            # instalador NSIS para Windows (rodar no Windows ou com Wine)
npm run dist                # artefatos da plataforma atual (AppImage/dmg/NSIS)
```

Os artefatos são gerados em `desktop/dist/`. Não há código de servidor aqui: qualquer evolução do LUDATOM web chega
automaticamente ao aplicativo.

Notas:

- Microfone é liberado para o chat de voz (WebRTC) via `setPermissionRequestHandler`.
- Links externos abrem no navegador padrão.
- Offline: o service worker da PWA também atua no Electron, então o shell carrega em cache; o estado da mesa continua
  dependendo do servidor, por design.
- Requer Windows 10+ (alvo inicial declarado no escopo), macOS 11+ ou uma distribuição Linux com AppImage.
