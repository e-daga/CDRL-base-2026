# M12 - Carga y rendimiento

Alcance: solo el ensayo de carga, sus metricas y la linea base. No incluye
escenarios de fallo, recuperacion, rollback ni runbooks.

## Ejecucion

```bash
npm run bench:m12
```

Requiere MongoDB disponible (`make setup`) y las credenciales ya presentes en
`.env`. El script no ejecuta `init` ni `seed`, no lee `.env` para volcarlo en
ningun archivo y no cambia los scripts generales de entrega.

Salidas:

| Archivo | Contenido |
| --- | --- |
| `artifacts/m12-load-benchmark.json` | Reporte completo: configuracion, entorno, resumenes y todas las muestras. |
| `evidence/m12-load-performance-local.json` | Evidencia de la ejecucion: cifras principales, hash SHA-256 del artifact, comprobaciones de seguridad. Lo ignora Git (`evidence/*-local.json`). |
| `evidence/m12-load-performance.json` | Descripcion versionable de la entrega (sin cifras de una maquina concreta). |

Si la ejecucion falla, `artifacts/m12-load-benchmark.json` queda con
`status: "failed"` y solo la clase del error, sin tiempos ni mensajes.

## Que se mide

Mezcla determinista (semilla fija) de tres operaciones sobre una coleccion
sintetica aislada `m12_load_<uuid>`:

| Operacion | Peso | Detalle |
| --- | --- | --- |
| `page_read` | 60 % | Pagina de 50 eventos por cursor (M08), profundidades 0, 20 y 80. |
| `point_read` | 25 % | Lectura por `event_id` (indice unico). |
| `ingest_write` | 15 % | Insercion de un evento sintetico validado con `normalizeEventDocument`. |

Fases:

1. **Calentamiento** (60 ops): no entra en las muestras.
2. **Linea base** (600 ops, concurrencia 1): misma mezcla, fixture y semilla base.
   Es la referencia para comparar.
3. **Carga** (3000 ops, concurrencia 8): mismas operaciones con trabajadores
   concurrentes.

Por fase y por operacion se guardan: tamano de muestra, p50, p95, minimo,
maximo, media, tasa de errores (con tipos de error) y operaciones por segundo.
Los percentiles usan interpolacion lineal tipo 7 (`percentile` de M08) sobre
operaciones exitosas; las fallidas solo cuentan en la tasa de errores. No hay
reintentos: cada fallo es un error. El campo `comparison` expresa la carga
frente a la linea base (cambio porcentual de p50/p95, diferencia de tasa de
errores en puntos y razon de rendimiento). `previousRun` compara contra la
ejecucion anterior de `artifacts/m12-load-benchmark.json` solo si tiene el mismo
fixture, mezcla, concurrencia y tamano de muestra.

## Parametros

Opcionales, solo numeros (`M12_*`). Ejemplo: `M12_LOAD_OPERATIONS=10000 M12_CONCURRENCY=16 npm run bench:m12`.

| Variable | Defecto | Rango |
| --- | --- | --- |
| `M12_SEED` | 20261201 | 0 - 2^31 |
| `M12_TARGET_DOCUMENTS` | 20000 | 1000 - 200000 |
| `M12_OTHER_DOCUMENTS` | 5000 | 0 - 100000 |
| `M12_WARMUP_OPERATIONS` | 60 | 0 - 10000 |
| `M12_BASELINE_OPERATIONS` | 600 | 20 - 50000 |
| `M12_LOAD_OPERATIONS` | 3000 | 20 - 200000 |
| `M12_CONCURRENCY` | 8 | 1 - 64 |
| `M12_OPERATION_TIMEOUT_MS` | 10000 | 100 - 120000 |

## Seguridad

- Los datos son sinteticos (`dev_load_*`, `source: synthetic-load-m12`). `events`
  y `alerts` no se modifican: se cuentan antes y despues y el reporte registra
  `applicationDataModified`. La coleccion sintetica se elimina en un bloque
  `finally` y se verifica su ausencia.
- Cuenta: `cdrl_app` (`readWrite` solo sobre la base `cdrl`). El script se
  niega a correr con la cuenta root del contenedor o con cualquier usuario
  `root`/`admin`, o con `authSource` `admin`.
- El reporte no contiene host, puerto, usuario, contrasenas ni cadenas de
  conexion. De los errores solo se guarda la clase. Antes de escribir, el
  reporte se valida contra claves sospechosas, URIs con credenciales y el valor
  de cualquier variable `*PASSWORD`/`*SECRET`/`*TOKEN` del entorno.

## Limitaciones

- La cuenta `cdrl_app` es la de mantenimiento (como en M08): no es
  administradora, pero tiene `readWrite` en toda la base. Las cuentas por
  coleccion de M09 (`ingest`, `reader`, ...) no pueden crear ni eliminar la
  coleccion sintetica, y ampliarlas implicaria tocar `mongo/init.js`, fuera del
  alcance de M12.
- Benchmark sintetico y local; cliente y servidor comparten maquina, y las
  latencias incluyen la espera por el pool de conexiones (`maxPoolSize` igual a
  la concurrencia).
- No se imponen umbrales de tiempo como criterio de aprobacion; la linea base
  sirve para comparar, no para aprobar o reprobar.
- Solo MongoDB. PostgreSQL no forma parte de este ensayo.
- El workflow de GitHub no sube los archivos de M12; agregarlos requeriria
  cambiar `.github/workflows`, que esta fuera del alcance.

Pruebas: `node --test tests/m12-load.test.mjs`.
