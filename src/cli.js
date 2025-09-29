#!/usr/bin/env node

import 'dotenv/config';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';
import { getClient, chunkText, getDocId } from './utils.js';
import { parseFile } from './parser.js';
import { generateEmbeddings } from './embedding.js';
import path from 'path';

yargs(hideBin(process.argv))
  .command('push', 'Ingest or update a document in the vector store', (yargs) => {
    return yargs
      .option('provider', {
        describe: 'Vector store provider',
        choices: ['qdrant', 'pinecone'],
        demandOption: true,
      })
      .option('collection', {
        describe: 'Name of the collection/index',
        type: 'string',
        demandOption: true,
      })
      .option('file', {
        describe: 'Path to the file to ingest',
        type: 'string',
        demandOption: true,
      })
      .option('namespace', {
        describe: 'Namespace (for Pinecone)',
        type: 'string',
      })
      .option('chunk-size', {
        describe: 'Chunk size for text splitting',
        type: 'number',
        default: 800,
      })
      .option('chunk-overlap', {
        describe: 'Chunk overlap for text splitting',
        type: 'number',
        default: 100,
      })
      .option('embed-model', {
        describe: 'OpenAI embedding model',
        type: 'string',
        default: 'text-embedding-3-small',
      })
      .option('dedupe', {
        describe: 'Deduplication strategy',
        choices: ['name', 'hash'],
        default: 'name',
      })
      .option('batch-size', {
        describe: 'Batch size for upserting',
        type: 'number',
        default: 64,
      })
      .option('quiet', {
        describe: 'Reduce console output',
        type: 'boolean',
      });
  }, async (argv) => {
    const startTime = Date.now();
    if (!argv.quiet) {
      console.log(`Starting push for file: ${argv.file}`);
    }

    try {
      const client = getClient(argv.provider);
      const fileContent = await parseFile(argv.file);
      const docId = getDocId({
        filePath: argv.file,
        dedupeStrategy: argv.dedupe,
        content: fileContent,
      });

      if (!argv.quiet) console.log(`Processing document with doc_id: ${docId}`);

      const chunks = chunkText({
        text: fileContent,
        chunkSize: argv.chunkSize,
        chunkOverlap: argv.chunkOverlap,
      });

      if (!argv.quiet) console.log(`Document split into ${chunks.length} chunks. Generating embeddings...`);

      const { vectors, dimension } = await generateEmbeddings({
        chunks: chunks,
        model: argv.embedModel,
      });

      if (!argv.quiet) console.log(`Embeddings generated with dimension ${dimension}.`);

      await client.ensureCollection(argv.collection, dimension);

      if (!argv.quiet) console.log(`Deleting old entries for doc_id: ${docId}...`);
      await client.deleteByDocId(argv.collection, docId, argv.namespace);

      if (!argv.quiet) console.log(`Upserting ${chunks.length} new chunks...`);
      await client.upsert(argv.collection, {
        vectors,
        chunks,
        docId,
        source: path.basename(argv.file),
        namespace: argv.namespace,
      });

      const endTime = Date.now();
      const elapsed = ((endTime - startTime) / 1000).toFixed(1);

      console.log(`[OK] provider=${argv.provider} collection=${argv.collection} doc_id=${docId} chunks=${chunks.length} dim=${dimension} elapsed=${elapsed}s`);

    } catch (error) {
      console.error(`\nAn unexpected error occurred during the push operation: ${error.message}`);
      process.exit(1); // General error
    }
  })
  .command('list', 'List available collections/indexes', (yargs) => {
    return yargs
      .option('provider', {
        describe: 'Vector store provider',
        choices: ['qdrant', 'pinecone'],
        demandOption: true,
      });
  }, async (argv) => {
    const client = getClient(argv.provider);
    const collections = await client.listCollections();

    if (!collections || collections.length === 0) {
      console.log(`No collections/indexes found for provider ${argv.provider}.`);
      return;
    }

    collections.forEach(c => console.log(c));
  })
  .command('delete', 'Delete a collection/index', (yargs) => {
    return yargs
      .option('provider', {
        describe: 'Vector store provider',
        choices: ['qdrant', 'pinecone'],
        demandOption: true,
      })
      .option('collection', {
        describe: 'Name of the collection/index to delete',
        type: 'string',
        demandOption: true,
      })
      .option('yes', {
        describe: 'Confirm deletion without a prompt',
        type: 'boolean',
        default: false,
      });
  }, async (argv) => {
    if (!argv.yes) {
      console.log(`This is a destructive operation. To delete the collection '${argv.collection}', run the same command with the --yes flag.`);
      return;
    }

    const client = getClient(argv.provider);
    console.log(`Deleting collection/index '${argv.collection}' from ${argv.provider}...`);
    await client.deleteCollection(argv.collection);
    console.log(`[OK] Collection/index '${argv.collection}' has been deleted successfully.`);
  })
  .demandCommand(1, 'You need at least one command before moving on')
  .help()
  .argv;
