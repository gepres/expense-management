# AGENTS.md

Reglas para agentes de código (Codex, Claude Code u otros) en la web de Gastos.
Las convenciones técnicas están en `CLAUDE.md`. Léelo antes de cambiar código.

## Despliegues: solo desde commits

1. **Nada llega a producción sin un commit pusheado.** Antes de publicar, el cambio
   está en una rama con PR y `git status` está limpio, salvo archivos locales ignorados.
2. **Cada despliegue referencia su SHA.** En la tarjeta de Foundry vincula el commit o
   el PR con `link_repo` y escribe en el avance el SHA y la versión publicada.
3. **`main` despliega solo.** `firebase-hosting-merge.yml` publica Hosting en cada push a
   `main`. No hagas push directo a `main`: integra por PR. La configuración pública de
   Firebase está en las variables del repositorio en GitHub y `.env.production` está
   versionado. Los dos workflows fallan si falta `VITE_FIREBASE_API_KEY`.
4. **Despliegue manual, solo en urgencias:** `npm run build && firebase deploy --only hosting`
   desde un checkout limpio del SHA que se publica. Las carpetas temporales van fuera del
   repositorio, no en `.firebase/`.
5. **Reglas de Firestore:** `firestore.rules` se publica desde este repositorio y con un
   commit, igual que el código.
6. **Servicios externos** (Meta, Twilio, Cloud Scheduler, variables de Vercel): no se apagan
   ni se cambian sin una decisión registrada y aceptada por una persona.

## Tablero (Foundry · tablero GIYC)

- Un cambio, una tarjeta. El trabajo que queda fuera del alcance de una tarjeta va en una
  tarjeta nueva, no en los comentarios de otra.
- Las decisiones (atrasos, proveedores, modelos, apagar un servicio) se registran con
  `record_decision`. Las que afectan a producción esperan a que una persona las acepte.
- `done` lo decide una persona.
