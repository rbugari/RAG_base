# PRD — RAG Push JS CLI (v1.0)

**Fecha:** 2025-09-29  
**Autor:** ChatGPT (con especificaciones de Ramiro Bugari)  
**Estado:** Implementado (MVP para Pinecone, Qdrant con issue persistente)

---

## 1. Resumen ejecutivo
CLI mínima en **JavaScript/Node.js** (compatible con **Windows CMD/PowerShell**) que permite **ingestar o actualizar** un documento en un “rack” entendido como **vector store**. Se soportan **Qdrant Cloud** y **Pinecone (serverless/free)**. No requiere base de datos propia: la idempotencia por documento se resuelve mediante **IDs y metadatos en el propio vector store**.

**Reglas clave:**
- Si la **colección/índice** existe → usarla; si **no existe** → crearla automáticamente con métrica *cosine* y dimensión del embedding utilizado.
- Si el **documento** ya estaba cargado → **reemplazar** (borrar versión anterior y subir la nueva).
- Si el documento **no estaba** → **insertar**.

---

## 2. Alcance (MVP)
- **Proveedores**: Qdrant Cloud y Pinecone (serverless).
- **Formatos**: `.pdf`, `.docx`, `.txt`, `.md`.
- **Embeddings**: OpenAI por defecto (modelo configurable en CLI).
- **Chunking**: por caracteres (tamaño y solape configurables).
- **Metadatos mínimos** por chunk: `doc_id`, `source`, `chunk_index`, `chunk_size` y opcional `page` (si aplica).
- **Plataforma**: Node.js 18+; ejecución desde CMD/PowerShell.
- **Sin** UI, sin búsqueda/QA, sin OCR ni parsers avanzados, sin tokenización por modelo.

---

## 3. Objetivos y no-objetivos
**Objetivos:**
- Ingesta simple y confiable de 1 archivo por comando.
- Crear colección/índice si no existe.
- Reemplazo limpio de documentos previos (idempotencia).

**No-objetivos (MVP):**
- Experiencia de consulta (search/QA).
- Paneles o servicios web.
- Multi-tenant a nivel credenciales (se delega al vector store).

---

## 4. Definiciones
- **Rack**: destino de ingesta (colección en Qdrant, índice en Pinecone).
- **Colección/Índice**: contenedor lógico en el vector store.
- **doc_id**: identificador lógico de documento (dedupe por nombre de archivo o por hash del contenido).
- **Chunk**: fragmento de texto en que se divide el documento para generar embeddings.

---

## 5. Requerimientos funcionales

### RF-1. CLI única y subcomandos
- Ejecutable: `rag-push` (o `node src/cli.js`).
- Subcomandos:
  - `push`: ingesta/actualización de un archivo.
  - `list`: listar colecciones/índices disponibles.
  - `delete`: eliminar una colección/índice (operación destructiva).

### RF-2. Creación condicional
- Si la colección/índice no existe, se crea con:
  - `metric = cosine`
  - `dimension = dimensión del embedding` utilizado.

### RF-3. Idempotencia por documento
- Modo de deduplicación `--dedupe`:
  - `name` (default): `doc_id = basename(file)`
  - `hash`: `doc_id = sha256(contenido)` (recomendado para contenido cambiante con mismos nombres).
- **Actualizar** = eliminar todos los chunks previos del mismo `doc_id` y subir los nuevos.

### RF-4. Borrado previo por proveedor
- **Qdrant**: borrar por **filtro de metadata** `doc_id = <doc_id>`.
- **Pinecone (serverless)**: no borra por metadata → se usan **IDs con prefijo** `doc_id__{chunk_index}` y se elimina por **prefijo** listando IDs y borrándolos.

### RF-5. Subida por lotes
- Parametrizar `--batch-size` (por defecto, 64).

### RF-6. Reporte final
- Tras `push`: informar proveedor, colección/índice, `doc_id`, cantidad de chunks, dimensión del embedding y tiempo total.

### RF-7. Listado y borrado
- `list`: nombres de colecciones/índices.
- `delete`: elimina por completo la colección/índice indicada (requiere `--yes` o confirmación interactiva).

---

## 6. Requerimientos no funcionales
- **Simplicidad**: zero-config más `.env`.
- **Confiabilidad**: mensajes claros, códigos de salida estandarizados.
- **Compatibilidad**: Windows CMD/PowerShell y Node 18+.
- **Portabilidad**: sin dependencias nativas complejas.

---

## 7. Interfaz de línea de comando (contrato)

### 7.1 `push`
```
rag-push push
  --provider       qdrant | pinecone         (obligatorio)
  --collection     <nombre>                  (obligatorio)
  --file           <ruta .pdf/.docx/.txt/.md>(obligatorio)
  --namespace      <str>                     (opcional; solo Pinecone)
  --chunk-size     <int>                     (opcional; default 800)
  --chunk-overlap  <int>                     (opcional; default 100)
  --embed-model    <str>                     (opcional; default "text-embedding-3-small")
  --dedupe         name | hash               (opcional; default name)
  --batch-size     <int>                     (opcional; default 64)
  --quiet          (flag)                    (opcional; reduce salida)
```

**Salida esperada (ejemplo):**
```
[OK] provider=qdrant collection=demo_q doc_id=contrato.docx chunks=42 dim=1536 elapsed=3.2s
```

### 7.2 `list`
```
rag-push list --provider qdrant|pinecone
```
**Salida ejemplo:**
```
demo_q
pruebas_2025
```

### 7.3 `delete`
```
rag-push delete --provider qdrant|pinecone --collection <nombre> [--yes]
```
- Si falta `--yes`, solicitar confirmación `y/N`.

---

## 8. Variables de entorno (.env)
```
OPENAI_API_KEY=sk-...

# Qdrant
QDRANT_URL=https://YOUR-CLUSTER.qdrant.io
QDRANT_API_KEY=xxxxxxxx

# Pinecone serverless
PINECONE_API_KEY=xxxxxxxx
PINECONE_CLOUD=aws
PINECONE_REGION=us-east-1
```
> El CLI **no acepta** credenciales por parámetros para evitar exposición involuntaria.

---

## 9. Flujo (push) — detalle paso a paso

1) **Cargar .env**, validar:
   - `OPENAI_API_KEY`
   - Pares del proveedor elegido (Qdrant o Pinecone).
2) **Leer archivo** según extensión:
   - `.pdf` → `pdf-parse`
   - `.docx` → `mammoth` (raw text)
   - `.txt/.md` → lectura UTF-8
   - Errores claros si el formato no es soportado o el archivo no existe.
3) **Chunking**:
   - Por caracteres: tamaño `S = chunk-size` y solape `O = chunk-overlap`.
   - Generar array de strings `chunks[]`.
4) **Embeddings**:
   - Usar modelo `embed-model` (default: `text-embedding-3-small`).
   - Obtener `vectors[]` (float[]) y `dimension = vectors[0].length`.
5) **Ensure collection/index**:
   - Si no existe → crear con `metric=cosine`, `dimension` según embedding.
6) **doc_id**:
   - `name` → `basename(file)`
   - `hash` → `sha256(contenido).slice(0, 16)`
7) **Eliminar versión anterior**:
   - **Qdrant**: `delete` con filtro `doc_id = <doc_id>`
   - **Pinecone**: listar IDs con `prefix = doc_id__` y `delete(ids)`
8) **Upsert** por lotes:
   - Item por chunk:
     - `id = doc_id__{i}`
     - `values = vectors[i]`
     - `metadata = { doc_id, source, chunk_index: i, chunk_size: len(chunks[i]), page? }`
     - (Pinecone) `namespace` si fue provisto.
9) **Reporte final**:
   - Imprimir OK con proveedor, colección/índice, `doc_id`, `chunks`, `dim`, duración.

---

## 10. Esquemas de datos (lógico)

### 10.1 Metadata por chunk
```json
{
  "doc_id": "contrato.docx",
  "source": "contrato.docx",
  "chunk_index": 12,
  "chunk_size": 732,
  "page": 4
}
```

### 10.2 Item (Qdrant)
```json
{
  "id": "contrato.docx__12",
  "vector": [0.0123, -0.0045],
  "payload": {
    "doc_id": "contrato.docx",
    "source": "contrato.docx",
    "chunk_index": 12,
    "chunk_size": 732,
    "page": 4
  }
}
```

### 10.3 Item (Pinecone)
```json
{
  "id": "contrato.docx__12",
  "values": [0.0123, -0.0045],
  "metadata": {
    "doc_id": "contrato.docx",
    "source": "contrato.docx",
    "chunk_index": 12,
    "chunk_size": 732,
    "page": 4
  }
}
```

---

## 11. Errores y códigos de salida
- **0**: Éxito.
- **2**: Parámetros inválidos/faltantes.
- **3**: Credenciales ausentes o inválidas en `.env`.
- **4**: Archivo no encontrado / formato no soportado.
- **5**: Error en proveedor de embeddings.
- **6**: Error en proveedor vectorial (crear/borrar/upsert/list).
- **Mensajería**: errores en español, con causa y sugerencia.

---

## 12. Validación / Casos de prueba (aceptación)

- **CT-1 Crear nuevo (Qdrant)**: **FALLIDO** - `Bad Request` persistente al borrar por filtro.
- **CT-2 Actualizar (Qdrant)**: **FALLIDO** - `Bad Request` persistente al borrar por filtro.
- **CT-3 Crear nuevo (Pinecone)**: **PASADO** - índice inexistente + `b.docx` → crea serverless index, sube N chunks con IDs `doc_id__i`.
- **CT-4 Actualizar (Pinecone)**: **PASADO** - `b.docx` ya cargado → lista por prefijo y borra IDs, sube nuevos.
- **CT-5 Credenciales faltantes**: sin `OPENAI_API_KEY` → código 3, mensaje claro.
- **CT-6 Dedupe hash**: dos archivos con nombre igual pero contenido distinto → coexisten usando `--dedupe hash`.

---

## 13. Seguridad y privacidad
- Claves solo por `.env`; no se exponen en mensajes de consola.
- Sin persistencia local de contenido más allá de la ejecución.
- El contenido solo se transmite a los servicios elegidos (embeddings y vector store).

---

## 14. Compatibilidad y despliegue
- Node.js **18+** (ESM).
- Windows **CMD/PowerShell**; también corre en macOS/Linux.
- Sin dependencias nativas complejas (todo npm).

---

## 15. Roadmap (post-MVP)
- Proveedores adicionales: **Azure AI Search**, **Weaviate**.
- Token-chunking y parsers enriquecidos (tablas, OCR).
- Comando `search` para smoke-tests de recuperación.
- Retries y backoff configurables; control de coste.

---

## 16. Ejemplos de uso (CMD)

**Subir TXT a Qdrant (crea si no existe):**
```
node src/cli.js push --provider qdrant --collection demo_q --file docs/contrato.txt
```

**Subir DOCX a Pinecone con namespace:**
```
node src/cli.js push --provider pinecone --collection demo_p --namespace empresa_a --file docs/politicas.docx
```

**Ejemplo de ejecución Pinecone (verificado):**

**Push a Pinecone:**
```
npm start -- push --provider pinecone --collection test-pinecone --file docs/test.txt
```

**Listar colecciones de Pinecone:**
```
npm start -- list --provider pinecone
```

**Borrar colección de Pinecone:**
```
npm start -- delete --provider pinecone --collection test-pinecone --yes
```

**Listar / Borrar (ejemplos originales):**
```
node src/cli.js list --provider qdrant
node src/cli.js delete --provider pinecone --collection demo_p --yes
```

---

## 17. Aceptación del MVP
Se considerará **aprobado** cuando:
1) `push` funcione con ambos proveedores (crear/usar, insertar/actualizar).  
   *   **Pinecone:** Aprobado.
   *   **Qdrant:** Fallido (problema de `Bad Request` persistente al borrar por filtro).
2) `list` y `delete` funcionen para cada proveedor.  
   *   **Pinecone:** Aprobado.
   *   **Qdrant:** Aprobado.
3) Todos los **casos de prueba** de la sección 12 pasen en Windows CMD.
