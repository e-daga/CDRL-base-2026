# CDRL-base-2026 - M09 seguridad NoSQL y auditoria (Semana 10)

## Actividad M11: timeout y reintentos

[Ejecucion, backoff, timeout y metricas](docs/M11-ejecucion.md).

## Actividad M12: fallo, recuperacion y rollback

[Runbook y escenario controlado](docs/M12-fallo-recuperacion-runbook.md).
La demo y su prueba usan colecciones sinteticas aisladas; no modifican scripts
generales de entrega.

## Actividad Semana 11-0: HTTP

API local de consulta: `npm run serve:http`. Pruebas: `npm run test:http`.
[Endpoints, metodos, codigos y reproduccion](docs/Semana11-HTTP.md).
[Reporte PDF con las 18 capturas](docs/Semana11-HTTP.pdf).
Se incorpora en esta actividad; M09 no tenia servidor HTTP. Solo escucha en
127.0.0.1 y usa la cuenta MongoDB reader, sin modificar los tags anteriores.

## Entrega actual M09

Ejecutar `make setup && make verify && make run`. Se mantienen todas las suites
M01-M08. M09 verifica cuentas MongoDB por coleccion/operacion, rechazos reales,
auditoria de alertas sin secretos y una remediacion de privilegios excesivos.
Las consultas de run usan reader; los experimentos preparan y limpian fixtures
con mantenimiento. No se usa root para operaciones de servicio.

- [ADR: controles, evidencia y limites](docs/ADR-009-seguridad-nosql-auditoria.md).
- [Matriz de permisos](docs/M09-permisos-mongo.md).
- [Auditoria de alertas](docs/M06-auditoria.md).
- [Manifiesto M09](evidence/m09-nosql-security-audit.json).

Resultados: artifacts/m09-verify.json, artifacts/m09-security.json y evidencia
ejecutada evidence/m09-nosql-security-audit-local.json. Tag de entrega: week-10-final-v2.
El tag week-10-final se conserva como version anterior; v2 corrige las fechas
del fixture de la demo sin cambiar ni desactivar el validador temporal.
La auditoria cubre el flujo de alertas, no cualquier acceso directo a MongoDB;
operator conserva update para reconciliar intenciones y no ofrece inmutabilidad.
Ver ADR para errores, aislamiento, rotacion y limites de despliegue.

## Entrega anterior M08

Ejecutar `make setup && make verify && make run`. Se conservan todas las pruebas
M01-M07. M08 agrega paginacion estable ante inserciones y un benchmark real de
40.000 documentos, 180 muestras, p50/p95 y planes de ejecucion. No exige un
porcentaje de mejora ni modifica los eventos de la aplicacion.

- [ADR: decision, mediciones y limites](docs/ADR-008-paginacion-rendimiento.md).
- [Paginacion de Francesco](docs/M08-paginacion.md).
- [Benchmark de Jonathan](docs/M08-benchmark-comparacion.md).
- [Manifiesto M08](evidence/m08-pagination-performance.json).

Resultados: artifacts/m08-verify.json, artifacts/m08-benchmark.json y evidencia
ejecutada evidence/m08-pagination-performance-local.json. make run repite el
benchmark; verify conserva su propia medicion dentro de su reporte.
Tag semanal: week-09-final. Entregar el SHA real, log de make verify y evidencia
ejecutada. No reemplazar tags ni subir secretos. Ver ADR para limites de la medicion.

## Entrega anterior M07

Ejecutar `make setup && make verify && make run`. Se conservan las pruebas
M01-M06. La demo usa colecciones aisladas: inspeccion, migracion parcial,
reanudacion, segunda ejecucion y rollback. No migra los events compartidos.

- [ADR: compatibilidad, rollback y limites](docs/ADR-007-evolucion-compatible.md).
- [Contrato de Francesco](docs/M07-compatibilidad.md).
- [Migracion de Jonathan](docs/M07-migracion-rollback.md).
- [Manifiesto M07](evidence/m07-compatible-evolution.json).
- Resultados: `artifacts/m07-verify.json`, `artifacts/m07-migration.json`
  y `evidence/m07-compatible-evolution-local.json`.
- Tag semanal: `week-08-final` (el hito se llama M07, la tarea es Semana 08).

Los consumidores estrictos M05 deben usar `shape: "legacy"`. El firmware
desconocido se representa con null y marcas explicitas, nunca con una version
inventada. Un rollback con conflictos pendientes no se reporta como exito.
No se afirma despliegue AWS ni compatibilidad universal de lectores directos.

## Entrega anterior M06

Ejecutar `make setup && make verify && make run`. Se conservan las pruebas
anteriores. MongoDB admite eventos v1/v2 y audita operaciones identificables.
La recuperacion usa exclusivamente un fixture sintetico en la coleccion
`m06_recovery_fixture`; no borra eventos ni alertas de la aplicacion.

- [Reporte y procedimiento M06](docs/ADR-006-evolucion-auditoria-recuperacion.md).
- [Evolucion de Francesco](docs/M06-evolucion-documental.md).
- [Auditoria de Jonathan](docs/M06-auditoria.md).
- [Manifiesto](evidence/m06-evolution-audit-recovery.json).
- Resultados: `artifacts/m06-verify.json`, `artifacts/m06-recovery.json`
  y `artifacts/m06-fixture-backup.json`.
- Evidencia ejecutada: `evidence/m06-evolution-audit-recovery-local.json`.
- Tag semanal: `week-06-final`. Actions adjunta log y JSON del SHA exacto.

El tiempo medido es de un fixture, no de toda la base. No se afirma AWS,
alta disponibilidad ni un historial de auditoria inmutable.

## Entrega anterior M05

MongoDB implementa eventos y alertas con validacion del servidor, indices,
CRUD y reintentos idempotentes. PostgreSQL y las pruebas M01-M04 se conservan.
Requisitos: Docker Compose, Node.js 20.19 o superior y GNU Make.

Ejecutar `make setup && make verify && make run`. En PowerShell, ejecutar
cada comando en una linea y comprobar que termine sin errores.
El setup genera secretos locales en `.env` ignorado, inicializa ambos motores
y carga fixtures sinteticos. No compartir ese archivo ni cadenas de conexion.
Los clientes MongoDB usan una cuenta de aplicacion separada del administrador.
Las suites se ejecutan en serie, sin omitir ni desactivar pruebas.

- [Reporte, alcance y limitaciones M05](docs/ADR-005-almacen-documental.md).
- [Modelo documental de Francesco](docs/M05-modelo-documental.md).
- [CRUD y consultas de Jonathan](docs/M05-crud-consultas.md).
- [Manifiesto de evidencia](evidence/m05-document-store.json).
- Reportes ejecutados: `artifacts/m05-verify.json`, `artifacts/m05-queries.json`
  y `evidence/m05-document-store-local.json`.
- Entrega: URL del repo, `week-05-final`, SHA del commit, salida de
  `make verify` y evidencia ejecutada. Actions publica los JSON y el log
  del SHA exacto; el manifiesto no inventa un SHA antes de crear el commit.

Q1 y cuatro variantes Q2 se verifican con planes ganadores reales, sin hint.
Es una implementacion local con datos pequenos, no una prueba de escala,
alta disponibilidad o despliegue AWS.

## Antecedente M04

M04 compara document (MongoDB), graph (Neo4j), column (Cassandra) y object
(S3) con una matriz ponderada reproducible. MongoDB obtiene 83/100 frente
a Cassandra 80/100; la seleccion es condicional y cambia si escala recibe
mas peso. No se afirma haber ejecutado benchmarks de esos motores.

## Entrega anterior M04

Ejecutar `make setup && make verify && make run`. Se conservan las pruebas
de M01-M03 y se agregan las de decision NoSQL; fallos, skips y TODOs impiden
aprobar. `npm run compare:nosql` permite revisar solo el calculo, sin levantar
otro motor. El comando `make run` muestra datos del respaldo PostgreSQL y
la clasificacion M04, sus supuestos y sensibilidad.

- [ADR de la seleccion y alternativa descartada](docs/ADR-004-decision-nosql.md).
- [Carga y consultas](docs/M04-carga-y-consultas.md).
- [Matriz con veinte hipotesis falsables y fuentes](docs/m04-nosql-matrix.json).
- `artifacts/m04-comparison.json`: calculo y sensibilidad.
- `artifacts/m04-verify.json`: pruebas, revision, comparacion y secretos.
- `evidence/m04-nosql-decision.json`: manifiesto versionado.
- `evidence/m04-nosql-decision-local.json`: evidencia ejecutada con SHA exacto.

Entregar URL, tag `week-04-final`, SHA de `git rev-parse week-04-final^{commit}`,
salida `artifacts/m04-verify.log` y evidencia ejecutada. Actions adjunta el
paquete `m04-delivery-SHA` del tag. Los reportes versionados son instantaneas
del commit indicado en su interior; el paquete del tag corresponde al SHA final.
Los objetivos de rendimiento y costo son hipotesis, no resultados medidos.

## Base conservada M01-M03

Proyecto de equipo Cloud Data Reliability Lab. Conserva M01 (contrato de
telemetria), M02 (modelo operativo) y agrega M03 (roles separados y secretos).

## Ejecutar la entrega

Requisitos: Git, Node.js 20.12 o superior, npm, GNU Make y Docker con Compose.
Docker Desktop debe estar iniciado en Windows. La primera ejecucion necesita
Internet para npm y las imagenes de PostgreSQL y Gitleaks.

```sh
make setup && make verify && make run
```

En PowerShell que no admite &&, ejecutar cada comando por separado y continuar
solo si el anterior termino correctamente. Si no esta instalado Make:

```sh
npm ci
npm run setup:db
npm run verify
npm run run
```

Estas alternativas ejecutan los mismos scripts de Node; GitHub Actions ejecuta
los comandos make de la consigna.

El setup genera .env ignorado con cinco secretos aleatorios distintos, levanta
PostgreSQL 16, aplica migraciones con checksum, configura cuentas y carga el seed.
Si el puerto 5432 esta ocupado, establecer POSTGRES_PORT antes del primer setup.
No copiar contrasenas a .env.example. El ejemplo no se usa como fuente de secretos.

El bootstrap requiere una cuenta administrativa para crear roles y transferir
propiedad (migraciones historicas 001-003 y correccion 004). Despues, migraciones
y seed usan la cuenta migrator. La aplicacion de demostracion usa reader.
Repetir setup no borra datos ni cambia los checksums de migraciones anteriores.
Para un volumen previo de M01/M02, conservar la credencial administrativa local
e incorporar las cuatro credenciales nuevas mediante variables de entorno;
no cambiar POSTGRES_USER/POSTGRES_PASSWORD creyendo que eso reinicializa el volumen.

## Permisos declarados

| Rol | Operaciones permitidas |
| --- | --- |
| migrator | Propietario de las tablas; crea, altera y elimina objetos; migra y carga fixtures |
| writer | INSERT en devices/telemetry_events; SELECT, INSERT y UPDATE en device_status |
| reader | SELECT en las cuatro tablas de aplicacion |
| operator | SELECT, INSERT y UPDATE en telemetry_alerts |

Cada rol tiene una cuenta independiente, sin SUPERUSER, CREATEDB, CREATEROLE,
REPLICATION ni BYPASSRLS. Las cuentas de servicio no heredan privilegios de
otras funciones. writer, reader y operator no pueden borrar datos, cambiar
tablas, leer schema_migrations ni asumir el rol migrator.
Las tablas futuras creadas por role_migrator dan SELECT al lector por defecto;
el escritor y el operador necesitan un GRANT explicito para objetos nuevos.

## Verificacion

make verify prepara el entorno, ejecuta las suites reales M01/M02/M03 y exige:
casos normales, al menos dos limites y tres accesos denegados, un fallo
declarado y una rotacion. Un test fallido, omitido o pendiente impide aprobar.
Las denegaciones se prueban ejecutando SQL con cuentas propias y comprobando
SQLSTATE 42501. Los fixtures son sinteticos y las pruebas revierten sus cambios.

El escaner Gitleaks 8.30.1 esta fijado por digest de imagen. Revisa el historial
completo de todas las referencias locales y los archivos actuales. No usa
excepciones ni baselines, y una credencial ficticia temporal comprueba que el
detector realmente rechaza secretos. Los reportes no incluyen valores secretos.

Resultados:
- artifacts/m03-verify.json: resultado, SHA, pruebas, permisos, rotacion y escaneo.
- evidence/m03-roles-secrets.json: manifiesto versionado de la entrega.
- evidence/m03-roles-secrets-local.json: evidencia ejecutada con el SHA exacto.
- artifacts/m01-verify.json y artifacts/m02-verify.json: regresiones de hitos anteriores.

Los reportes versionados indican el commit sobre el que se ejecutaron. La
ejecucion de Actions del tag week-03-final entrega los JSON y el log del SHA
final como artefacto descargable. No se incrusta el SHA de un commit dentro
de ese mismo commit.

## Secretos y entorno

La configuracion usa variables separadas, nunca cadenas de conexion.
Consultar [rotacion y respuesta ante exposicion](docs/M03-rotacion-secretos.md).
Para rotar localmente una cuenta:

```sh
npm run rotate:secret -- writer
```

Docker Compose es el entorno validado. Con un Learner Lab disponible, usar
CDRL_DATABASE_MODE=external e inyectar las cinco cuentas y sus secretos.
La conexion externa exige TLS con validacion de certificado. No se afirma
haber desplegado ni validado AWS Academy.

La historia M01/M02 conserva un valor publico de desarrollo. M03 lo retira
del codigo actual y usa credenciales nuevas, manteniendo los commits originales.
Un escaneo sin hallazgos no garantiza la ausencia de todo secreto posible.

## Documentacion y entrega

- [ADR M03](docs/ADR-003-roles-y-secretos.md).
- [Rotacion](docs/M03-rotacion-secretos.md).
- [Entrega, autoria y defensa](docs/M03-entrega-y-defensa.md).
- [ADR M01](docs/ADR-001-contrato-telemetria-postgresql.md).
- [ADR M02](docs/ADR-002-modelo-relacional-operativo.md).

### M12: ensayo operativo

La verificacion reproduce los casos M12 de carga y fallo/recuperacion junto con las pruebas existentes. Ejecuta `make setup && make verify && make run`; `make verify` genera el benchmark, ejecuta el fallo controlado y actualiza el informe y la evidencia integrada. Consulta [informe M12](docs/M12-ensayo-operativo.md), [runbook de fallo y rollback](docs/M12-fallo-recuperacion-runbook.md), `artifacts/m12-operational-drill.json` y `evidence/m12-operational-drill.json`. El ensayo requiere Docker Compose activo y usa solo fixtures sintéticos.

La entrega historica M03 usa URL del repositorio, tag week-03-final, SHA exacto, salida de make verify
y evidencia generada. git rev-parse week-03-final^{commit} devuelve el SHA.
No usar force push ni borrar/recrear los tags finales.

Para detener PostgreSQL conservando datos: docker compose down.
make clean elimina el volumen local: usarlo solo cuando se quiera borrar esa base.
