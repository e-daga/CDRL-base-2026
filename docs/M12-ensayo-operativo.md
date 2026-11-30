# M12 — Ensayo operativo integrado

Generado: 2026-11-30T04:55:06.730Z. Estado: **completed**.

## Reproducción

Desde la raíz del repositorio, ejecutar `make setup && make verify && make run`. `make verify` ejecuta las pruebas, el benchmark con MongoDB y el fallo controlado; al terminar genera los artefactos y esta evidencia.

## Requisitos y comprobación

| Requisito | Prueba o evidencia |
| --- | --- |
| Carga reproducible y p50/p95 | `tests/m12-load.test.mjs`; `artifacts/m12-load-benchmark.json`; `evidence/m12-load-performance-local.json` |
| Fallo, recuperación y rollback | `tests/m12-failure-recovery.test.mjs`; `artifacts/m12-failure-recovery.json`; `docs/M12-fallo-recuperacion-runbook.md` |
| Arranque y verificación por un tercero | `Makefile`; `scripts/verify.mjs`; comandos de reproducción anteriores |

## Resultados de esta ejecución

| Fase | Operaciones | Concurrencia | p50 | p95 | Errores | Operaciones/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Línea base | 600 | 1 | 11.0613 ms | 20.42468 ms | 0.00% | 83.35813 |
| Carga | 3000 | 8 | 38.581 ms | 98.17728 ms | 0.00% | 161.9106 |

El ensayo controlado inyectó injected transient write interruption; 0 documentos quedaron pendientes tras reanudar, el rollback dejó 0 conflictos y 0 diferencias. Los eventos de aplicación permanecieron intactos. La cobertura M12 ejecutó 17 pruebas: 8 normales, 4 límites, 4 fallos declarados y 1 escenario(s) de fallo controlado.

## Límites

- El benchmark usa fixtures sintéticos y MongoDB local; no representa carga de producción.
- Cliente y servidor comparten recursos de la máquina; la latencia incluye espera del pool.
- La fase concurrente aumenta throughput y también latencia p95 frente a la línea base secuencial.
- Los resultados describen esta muestra y este entorno, sin extrapolar capacidad general.

Los resultados completos están en `artifacts/m12-operational-drill.json`; la evidencia versionada está en `evidence/m12-operational-drill.json` y el resumen de verificación en `evidence/m12-verify-output.txt`. El procedimiento para diagnóstico, recuperación y rollback está en `docs/M12-fallo-recuperacion-runbook.md`.
