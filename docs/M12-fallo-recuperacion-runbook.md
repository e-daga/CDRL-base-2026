# M12 - Fallo controlado, recuperacion y rollback

## Alcance

Este laboratorio inyecta una interrupcion en la segunda escritura de una
migracion M07, despues de que la primera escritura y su entrada de diario
quedaron confirmadas. Reanuda con el mismo `run-id`, verifica el resultado y
revierte los dos cambios. Solo usa una coleccion de fixture y un diario
temporales con nombres unicos. No simula la caida de MongoDB ni autoriza
ejecutar la demo contra datos de usuarios.

La demostracion crea `artifacts/m12-failure-recovery.json`:

```powershell
node scripts/m12-failure-demo.mjs
```

La prueba reproducible es
[`tests/m12-failure-recovery.test.mjs`](../tests/m12-failure-recovery.test.mjs).
La implementacion del escenario esta en
[`src/m12-failure-recovery.mjs`](../src/m12-failure-recovery.mjs).
El artefacto registra fases, conteos y hashes, no documentos completos,
mensajes de driver, cadenas de conexion ni credenciales.

## Diagnostico

1. Confirma el estado local sin imprimir `.env` ni copiar cadenas de conexion.
   La demo levanta MongoDB mediante `scripts/mongo.mjs up`; si falla, revisa el
   estado de Docker y la disponibilidad del servicio por los canales locales
   habituales. No publiques los logs de inicio con valores de entorno.
2. Ejecuta la demo y verifica `status: passed`, una escritura aplicada y una
   pendiente al inyectar el fallo, `remainingAfterResume: 0` y hashes iguales
   antes y despues del rollback.
   **Evidencia:** `artifacts/m12-failure-recovery.json`;
   **prueba:** `[M12][controlled failure]` en
   [`tests/m12-failure-recovery.test.mjs`](../tests/m12-failure-recovery.test.mjs).
3. Si el experimento falla, no limpies colecciones a mano ni intentes recuperar
   la base compartida. Conserva el `run-id` y el diario de la operacion real.
   Para una migracion M07 real, confirma su alcance, coleccion y estados del
   diario antes de elegir reanudar o revertir. No se imprime el `run-id` del
   fixture en este runbook porque cambia en cada ejecucion.

## Recuperacion tras interrupcion

1. Para el laboratorio, vuelve a ejecutar `node scripts/m12-failure-demo.mjs`.
   Cada corrida crea un fixture propio, inyecta el fallo y prueba la
   recuperacion de principio a fin; no afecta corridas anteriores.
2. Para una migracion M07 operativa autorizada, reanuda con **el mismo**
   `run-id`, la misma coleccion y el mismo filtro exacto que se usaron al
   iniciarla. Sigue el procedimiento y las restricciones de
   [`docs/M07-migracion-rollback.md`](./M07-migracion-rollback.md). Nunca uses
   un filtro vacio ni cambies el alcance para “completar” la corrida.
3. Comprueba que no queden documentos pendientes y que la segunda ejecucion
   no introduzca cambios. En el laboratorio, lo verifican
   `remainingAfterResume: 0`, `replayChanged: 0` y los conteos de la prueba
   `[M12][controlled failure]`.

## Rollback

1. Si se decide cancelar una migracion autorizada, ejecuta el rollback con el
   **mismo `run-id`** y diario. El comando existente se documenta en
   [`docs/M07-migracion-rollback.md`](./M07-migracion-rollback.md); no reviertas
   campos manualmente ni elimines el diario.
2. Acepta solo `unresolved_conflicts: 0`. El rollback compara el estado actual
   con el hash que la corrida escribio; si hay cambios posteriores, los deja
   intactos y reporta conflicto. No fuerces esos casos: inspeccion y
   reconciliacion requieren aprobacion explicita.
3. En el laboratorio, verifica `reverted: 2`, `replayReverted: 0`,
   `differencesAfterRollback: 0` e igualdad de los hashes.
   **Evidencia:** `artifacts/m12-failure-recovery.json`;
   **pruebas complementarias:** rollback con modificaciones posteriores y
   concurrencia en
   [`tests/m07-migracion.test.mjs`](../tests/m07-migracion.test.mjs).

## Comprobaciones de seguridad

- Los nombres de ambas colecciones incluyen un UUID; se comprueba que no
  existan antes de crearlas y se eliminan unicamente las creadas por esa
  ejecucion. El contrato de `events` se exige antes de crear el fixture.
- El filtro se fija a `source: synthetic-m12`. El flujo nunca escribe en
  `events`, `alerts` ni en colecciones de la aplicacion; la prueba comprueba
  que el conteo de `events` no cambia y que ambos fixtures temporales se
  limpian.
- No guardar ni incluir secretos en reportes. La prueba inspecciona el JSON de
  evidencia para rechazar URI MongoDB y campos/patrones de credenciales. La
  comprobacion del escaner del repositorio puede ejecutarse con
  `npm run scan:secrets`; no compartas su salida si contiene rutas o datos
  locales sensibles.
- El laboratorio es local y sintetico; no representa un procedimiento de
  recuperacion de produccion, un backup de base completa ni una medicion RTO/RPO.
